import { detectCrossing } from './gates';
import { cumulativeDistances, haversine, projectOntoRoute } from './geo';
import type { Fix, Gate, LngLat, Run, TrackKind } from './types';

export interface TimedTrack {
  route: LngLat[];
  gates: Gate[];
  kind: TrackKind;
  laps: number;
  lengthMeters: number;
}

export type TimerState = 'armed' | 'running' | 'finished';

export type TimerEvent =
  | { type: 'start'; t: number }
  | { type: 'sector'; index: number; t: number; elapsedMs: number; deltaMs: number | null }
  | { type: 'lap'; lap: number; t: number; lapMs: number; elapsedMs: number }
  | { type: 'finish'; t: number; totalMs: number }
  | { type: 'offroute'; t: number };

export interface TimerOptions {
  /** Reference run for live deltas (usually the driver's best). */
  reference?: ReferenceProfile | null;
  /** Reference split times for sector deltas. */
  referenceSplitsMs?: number[] | null;
  checkpointSpacing?: number;
  checkpointRadius?: number;
  offRouteMeters?: number;
  /** Fastest speed we accept between fixes before calling it a GPS glitch (m/s). */
  maxPlausibleSpeed?: number;
}

export type RunOutcome = Pick<
  Run,
  'startedAt' | 'totalMs' | 'splitsMs' | 'lapsMs' | 'valid' | 'invalidReasons' | 'maxSpeedMps' | 'avgSpeedMps' | 'trace'
> & { coverage: number };

/**
 * Turns a stream of GPS fixes into a timed run.
 *
 * armed ──(cross start)──▶ running ──(cross finish / final lap)──▶ finished
 *
 * Gates must be crossed in order. While running we also check the car stays
 * on the route and passes every checkpoint, so a shortcut cannot set a time.
 */
export class RunTimer {
  state: TimerState = 'armed';
  startT = 0;
  finishT = 0;
  lap = 0;
  /** Distance along the route within the current lap. */
  distanceAlong = 0;
  /** Distance from the route centre line, metres. */
  offset = Infinity;
  speed = 0;
  maxSpeed = 0;

  readonly splitsMs: number[] = [];
  readonly lapsMs: number[] = [];
  readonly trace: Fix[] = [];

  private readonly cum: number[];
  private readonly sequence: Gate[];
  private seqIndex = 0;
  private hint: number | undefined;
  private prev: Fix | null = null;
  private lapStartT = 0;
  private checkpointsHit = new Set<number>();
  private checkpointsTotal: number;
  private offRouteSince: number | null = null;
  private offRouteMs = 0;
  private glitches = 0;
  private accuracySum = 0;
  private accuracyCount = 0;
  private lastTraceT = 0;
  private readonly opts: Required<Omit<TimerOptions, 'reference' | 'referenceSplitsMs'>>;
  private readonly reference: ReferenceProfile | null;
  private readonly referenceSplits: number[] | null;

  constructor(
    private readonly track: TimedTrack,
    options: TimerOptions = {},
  ) {
    this.cum = cumulativeDistances(track.route);
    this.opts = {
      checkpointSpacing: options.checkpointSpacing ?? 100,
      checkpointRadius: options.checkpointRadius ?? 35,
      offRouteMeters: options.offRouteMeters ?? 60,
      maxPlausibleSpeed: options.maxPlausibleSpeed ?? 95,
    };
    this.reference = options.reference ?? null;
    this.referenceSplits = options.referenceSplitsMs ?? null;
    this.sequence = gateSequence(track);
    const laps = track.kind === 'circuit' ? Math.max(1, track.laps) : 1;
    this.checkpointsTotal = Math.max(1, Math.ceil(track.lengthMeters / this.opts.checkpointSpacing)) * laps;
  }

  /** Progress across all laps, metres. */
  get progress(): number {
    return this.lap * this.track.lengthMeters + this.distanceAlong;
  }

  get totalDistance(): number {
    const laps = this.track.kind === 'circuit' ? Math.max(1, this.track.laps) : 1;
    return this.track.lengthMeters * laps;
  }

  elapsedAt(t: number): number {
    if (this.state === 'armed') return 0;
    if (this.state === 'finished') return this.finishT - this.startT;
    return Math.max(0, t - this.startT);
  }

  /** Live gap to the reference run at the current position (ms, + = slower). */
  liveDelta(t: number): number | null {
    if (!this.reference || this.state !== 'running') return null;
    const refT = timeAtProgress(this.reference, this.progress);
    return refT === null ? null : this.elapsedAt(t) - refT;
  }

  /** Name of the gate the timer is waiting for next. */
  get nextGate(): Gate | null {
    return this.sequence[this.seqIndex] ?? null;
  }

  push(fix: Fix): TimerEvent[] {
    const events: TimerEvent[] = [];
    const prev = this.prev;
    this.prev = fix;
    if (fix.accuracy != null) {
      this.accuracySum += fix.accuracy;
      this.accuracyCount++;
    }

    // Speed from the device when available, otherwise from the last two fixes.
    if (prev && fix.t > prev.t) {
      const derived = haversine(prev.coord, fix.coord) / ((fix.t - prev.t) / 1000);
      if (derived > this.opts.maxPlausibleSpeed && this.state === 'running') this.glitches++;
      this.speed = fix.speed != null && fix.speed >= 0 ? fix.speed : derived;
      if (this.state === 'running' && derived <= this.opts.maxPlausibleSpeed) {
        this.maxSpeed = Math.max(this.maxSpeed, this.speed);
      }
    }

    this.updateProjection(fix);

    if (this.state === 'finished' || !prev) return events;

    const gate = this.sequence[this.seqIndex];
    if (!gate) return events;
    // Count this fix toward route coverage before a finish can end the run.
    if (this.state === 'running') this.trackCheckpoints(fix, events);
    const crossing = detectCrossing(prev, fix, gate);
    if (crossing) events.push(...this.onGate(gate, crossing.t, prev, fix));

    if (this.state === 'running') {
      this.trackCheckpoints(fix, events);
      if (fix.t - this.lastTraceT >= 900) {
        this.trace.push(fix);
        this.lastTraceT = fix.t;
      }
    }
    return events;
  }

  private updateProjection(fix: Fix) {
    let proj = projectOntoRoute(fix.coord, this.track.route, this.cum, this.hint);
    if (this.hint !== undefined && proj.offset > 80) {
      // Lost the thread (e.g. after a long GPS gap): search the whole route.
      proj = projectOntoRoute(fix.coord, this.track.route, this.cum);
    }
    this.offset = proj.offset;
    if (this.state === 'running') {
      this.hint = proj.index;
      this.distanceAlong = proj.distance;
    } else {
      this.distanceAlong = proj.distance;
    }
  }

  private onGate(gate: Gate, t: number, prev: Fix, fix: Fix): TimerEvent[] {
    const events: TimerEvent[] = [];
    this.seqIndex++;
    if (this.state === 'armed') {
      this.state = 'running';
      this.startT = t;
      this.lapStartT = t;
      this.hint = 0;
      this.trace.push({ ...prev }, { ...fix });
      this.lastTraceT = fix.t;
      events.push({ type: 'start', t });
      return events;
    }

    const elapsedMs = t - this.startT;
    // Crossing a gate proves the car was at that point of the route, which
    // matters for short final checkpoint buckets at 1 Hz GPS.
    this.markCheckpoint(gate.distance);
    const isLapLine = gate.kind === 'startfinish';
    const isFinish = gate.kind === 'finish' || (isLapLine && this.seqIndex >= this.sequence.length);

    if (gate.kind === 'sector') {
      const index = this.splitsMs.length;
      this.splitsMs.push(elapsedMs);
      const ref = this.referenceSplits?.[index];
      events.push({ type: 'sector', index, t, elapsedMs, deltaMs: ref != null ? elapsedMs - ref : null });
    }

    if (isLapLine) {
      const lapMs = t - this.lapStartT;
      this.lapsMs.push(lapMs);
      this.splitsMs.push(elapsedMs);
      this.lapStartT = t;
      this.lap++;
      this.hint = 0;
      this.distanceAlong = 0;
      events.push({ type: 'lap', lap: this.lap, t, lapMs, elapsedMs });
    } else if (gate.kind === 'finish') {
      this.splitsMs.push(elapsedMs);
    }

    if (isFinish) {
      this.state = 'finished';
      this.finishT = t;
      this.trace.push({ ...fix });
      if (this.track.kind === 'circuit') this.lap = Math.max(0, this.lap - 1);
      this.distanceAlong = this.track.lengthMeters;
      events.push({ type: 'finish', t, totalMs: elapsedMs });
    }
    return events;
  }

  private markCheckpoint(distance: number) {
    const perLap = Math.max(1, Math.ceil(this.track.lengthMeters / this.opts.checkpointSpacing));
    const bucket = Math.max(0, Math.min(perLap - 1, Math.floor(distance / this.opts.checkpointSpacing)));
    this.checkpointsHit.add(this.lap * perLap + bucket);
  }

  private trackCheckpoints(fix: Fix, events: TimerEvent[]) {
    if (this.offset <= this.opts.checkpointRadius) this.markCheckpoint(this.distanceAlong);
    if (this.offset > this.opts.offRouteMeters) {
      if (this.offRouteSince === null) {
        this.offRouteSince = fix.t;
        events.push({ type: 'offroute', t: fix.t });
      }
    } else if (this.offRouteSince !== null) {
      this.offRouteMs += fix.t - this.offRouteSince;
      this.offRouteSince = null;
    }
  }

  /** Final result. Only meaningful once `state === 'finished'`. */
  result(): RunOutcome {
    const totalMs = this.finishT - this.startT;
    const coverage = Math.min(1, this.checkpointsHit.size / this.checkpointsTotal);
    const reasons: string[] = [];
    if (this.state !== 'finished') reasons.push('Run not finished');
    if (coverage < 0.9) reasons.push(`Missed part of the route (${Math.round(coverage * 100)}% covered)`);
    if (this.offRouteMs > 5000) reasons.push(`Left the route for ${Math.round(this.offRouteMs / 1000)}s`);
    if (this.glitches > 2) reasons.push(`GPS jumped ${this.glitches} times`);
    const meanAccuracy = this.accuracyCount ? this.accuracySum / this.accuracyCount : 0;
    if (meanAccuracy > 30) reasons.push(`Poor GPS accuracy (±${Math.round(meanAccuracy)} m)`);
    if (totalMs > 0 && this.totalDistance / (totalMs / 1000) > this.opts.maxPlausibleSpeed) {
      reasons.push('Implausibly fast');
    }
    return {
      startedAt: this.startT,
      totalMs,
      splitsMs: [...this.splitsMs],
      lapsMs: [...this.lapsMs],
      valid: reasons.length === 0,
      invalidReasons: reasons,
      maxSpeedMps: this.maxSpeed,
      avgSpeedMps: totalMs > 0 ? this.totalDistance / (totalMs / 1000) : 0,
      trace: [...this.trace],
      coverage,
    };
  }
}

/** Order the timer expects gates to be crossed. */
export function gateSequence(track: Pick<TimedTrack, 'gates' | 'kind' | 'laps'>): Gate[] {
  const sorted = [...track.gates].sort((a, b) => a.distance - b.distance);
  if (track.kind === 'sprint') return sorted;
  const sf = sorted.find((g) => g.kind === 'startfinish');
  if (!sf) throw new Error('Circuit has no start-finish gate');
  const sectors = sorted.filter((g) => g.kind === 'sector');
  const seq: Gate[] = [sf];
  for (let lap = 0; lap < Math.max(1, track.laps); lap++) seq.push(...sectors, sf);
  return seq;
}

/** Elapsed time against progress, for live deltas and ghost cars. */
export interface ReferenceProfile {
  progress: number[];
  elapsedMs: number[];
}

/** Replays a recorded trace through a fresh timer to get its profile. */
export function buildReferenceProfile(track: TimedTrack, trace: Fix[]): ReferenceProfile | null {
  const timer = new RunTimer(track);
  const progress: number[] = [];
  const elapsedMs: number[] = [];
  for (const fix of trace) {
    timer.push(fix);
    if (timer.state === 'running' || (timer.state === 'finished' && progress.length)) {
      const p = timer.progress;
      if (!progress.length || p > progress[progress.length - 1]) {
        progress.push(p);
        elapsedMs.push(timer.elapsedAt(fix.t));
      }
    }
  }
  return progress.length >= 2 ? { progress, elapsedMs } : null;
}

export function timeAtProgress(profile: ReferenceProfile, p: number): number | null {
  const { progress, elapsedMs } = profile;
  if (p < progress[0] || p > progress[progress.length - 1]) return null;
  let lo = 0;
  let hi = progress.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (progress[mid] <= p) lo = mid;
    else hi = mid;
  }
  const span = progress[hi] - progress[lo];
  const f = span > 0 ? (p - progress[lo]) / span : 0;
  return elapsedMs[lo] + (elapsedMs[hi] - elapsedMs[lo]) * f;
}

/** Inverse of `timeAtProgress`: where the reference car was at an elapsed time. */
export function progressAtTime(profile: ReferenceProfile, ms: number): number | null {
  const { progress, elapsedMs } = profile;
  if (ms < elapsedMs[0]) return progress[0];
  if (ms > elapsedMs[elapsedMs.length - 1]) return null;
  let lo = 0;
  let hi = elapsedMs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (elapsedMs[mid] <= ms) lo = mid;
    else hi = mid;
  }
  const span = elapsedMs[hi] - elapsedMs[lo];
  const f = span > 0 ? (ms - elapsedMs[lo]) / span : 0;
  return progress[lo] + (progress[hi] - progress[lo]) * f;
}
