import { circumradius, cumulativeDistances, destination, localFrame, pointAlong, resample } from './geo';
import type { Fix, LngLat, TrackKind } from './types';

/**
 * Generates a believable drive along a route so timing, callouts and the HUD
 * can be tested at a desk. Speed comes from a simple physics model: corner
 * speed is limited by lateral grip, and the car accelerates and brakes at
 * fixed rates between corners.
 */
export interface SimOptions {
  /** Top speed, m/s. */
  vMax?: number;
  /** Lateral grip, m/s². */
  lateralAccel?: number;
  accel?: number;
  brake?: number;
  /** Output fix rate, Hz. */
  hz?: number;
  /** Random GPS noise, metres (1-sigma-ish). */
  noise?: number;
  laps?: number;
  kind?: TrackKind;
  startTime?: number;
  /** Seeded RNG so tests are repeatable. */
  seed?: number;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Speed profile (m/s) at each resampled point. */
export function speedProfile(points: LngLat[], spacing: number, opts: Required<Pick<SimOptions, 'vMax' | 'lateralAccel' | 'accel' | 'brake'>>) {
  const frame = localFrame(points[0]);
  const xy = points.map((p) => frame.toXY(p));
  const n = xy.length;
  const limit = new Array<number>(n).fill(opts.vMax);
  const chord = 3;
  for (let i = chord; i < n - chord; i++) {
    const { radius } = circumradius(xy[i - chord], xy[i], xy[i + chord]);
    if (Number.isFinite(radius)) limit[i] = Math.min(opts.vMax, Math.sqrt(opts.lateralAccel * radius));
  }
  const v = limit.slice();
  v[0] = Math.min(v[0], 8);
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * opts.accel * spacing));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * opts.brake * spacing));
  return v.map((s) => Math.max(4, s));
}

export function simulateDrive(route: LngLat[], options: SimOptions = {}): Fix[] {
  const o = {
    vMax: 36,
    lateralAccel: 7,
    accel: 3.5,
    brake: 7,
    hz: 1,
    noise: 1.5,
    laps: 1,
    kind: 'sprint' as TrackKind,
    startTime: Date.now(),
    seed: 7,
    ...options,
  };
  const spacing = 5;
  const lap = resample(route, spacing);
  // Circuits: drive every lap, then a little past the line to trip it.
  const laps = o.kind === 'circuit' ? Math.max(1, o.laps) : 1;
  let path: LngLat[] = [];
  for (let i = 0; i < laps; i++) path = path.concat(i === 0 ? lap : lap.slice(1));
  if (o.kind === 'circuit') path = path.concat(lap.slice(1, 12));
  // Run out past a sprint finish so the finish gate is crossed cleanly.
  if (o.kind === 'sprint' && path.length >= 2) {
    const a = path[path.length - 2];
    const b = path[path.length - 1];
    const frame = localFrame(a);
    const [bx, by] = frame.toXY(b);
    const heading = (Math.atan2(bx, by) * 180) / Math.PI;
    for (let d = spacing; d <= 40; d += spacing) path.push(destination(b, heading, d));
  }

  const speeds = speedProfile(path, spacing, o);
  const cum = cumulativeDistances(path);
  // Time at each sample point.
  const times = new Array<number>(path.length).fill(0);
  for (let i = 1; i < path.length; i++) {
    const avg = (speeds[i] + speeds[i - 1]) / 2;
    times[i] = times[i - 1] + (cum[i] - cum[i - 1]) / avg;
  }

  const rand = rng(o.seed);
  const fixes: Fix[] = [];
  const dt = 1 / o.hz;
  const end = times[times.length - 1];
  let j = 0;
  for (let t = 0; t <= end; t += dt) {
    while (j < times.length - 2 && times[j + 1] < t) j++;
    const f = (t - times[j]) / Math.max(1e-6, times[j + 1] - times[j]);
    const dist = cum[j] + (cum[j + 1] - cum[j]) * Math.min(1, Math.max(0, f));
    const speed = speeds[j] + (speeds[j + 1] - speeds[j]) * Math.min(1, Math.max(0, f));
    let coord = pointAlong(path, cum, dist);
    if (o.noise > 0) coord = destination(coord, rand() * 360, rand() * o.noise);
    fixes.push({ t: Math.round(o.startTime + t * 1000), coord, speed, accuracy: 4 + rand() * 2 });
  }
  return fixes;
}
