import { bearingAlong, cumulativeDistances, destination, headingDelta, localFrame, pointAlong, segmentIntersection } from './geo';
import type { Fix, Gate, GateKind, LngLat, TrackKind } from './types';

/** Default gate width. Wide enough for GPS error on a two-lane road. */
export const DEFAULT_GATE_WIDTH_M = 30;

export function makeGate(
  route: LngLat[],
  cum: number[],
  distance: number,
  kind: GateKind,
  id: string,
  width = DEFAULT_GATE_WIDTH_M,
): Gate {
  const center = pointAlong(route, cum, distance);
  const brng = bearingAlong(route, cum, distance, 16);
  return {
    id,
    kind,
    a: destination(center, (brng + 270) % 360, width / 2),
    b: destination(center, (brng + 90) % 360, width / 2),
    distance,
    bearing: brng,
  };
}

/**
 * Builds start / finish / sector gates for a route.
 * Sprints get a start and a finish; circuits share one start-finish gate.
 * Sector gates split the track into equal parts for live deltas.
 */
export function buildGates(route: LngLat[], kind: TrackKind, sectors = 3): Gate[] {
  const cum = cumulativeDistances(route);
  const total = cum[cum.length - 1];
  // Keep gates a little inside the route so the bearing is well-defined.
  const inset = Math.min(15, total * 0.02);
  const gates: Gate[] = [];
  if (kind === 'circuit') {
    gates.push(makeGate(route, cum, inset, 'startfinish', 'sf'));
  } else {
    gates.push(makeGate(route, cum, inset, 'start', 'start'));
  }
  const count = Math.max(1, Math.floor(sectors));
  for (let i = 1; i < count; i++) {
    gates.push(makeGate(route, cum, (total * i) / count, 'sector', `s${i}`));
  }
  if (kind === 'sprint') {
    gates.push(makeGate(route, cum, total - inset, 'finish', 'finish'));
  }
  return gates;
}

export interface Crossing {
  gateId: string;
  /** Interpolated time of the crossing, epoch ms. */
  t: number;
  /** Where along the gate the car crossed (0 = end a, 1 = end b). */
  position: number;
}

/**
 * Detects whether the car crossed `gate` between two fixes. The crossing time
 * is linearly interpolated between the fixes, which at 1 Hz GPS improves
 * timing resolution from ~1 s to a few hundredths.
 *
 * Crossings against the direction of travel are ignored (more than 100°
 * away from the gate bearing), so reversing back over a line does nothing.
 */
export function detectCrossing(prev: Fix, next: Fix, gate: Gate): Crossing | null {
  if (next.t <= prev.t) return null;
  const frame = localFrame(gate.a);
  const p0 = frame.toXY(prev.coord);
  const p1 = frame.toXY(next.coord);
  const q0 = frame.toXY(gate.a);
  const q1 = frame.toXY(gate.b);
  const hit = segmentIntersection(p0, p1, q0, q1);
  if (!hit) return null;
  const travel = (Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) * 180) / Math.PI;
  if (Math.abs(headingDelta(gate.bearing, (travel + 360) % 360)) > 100) return null;
  return { gateId: gate.id, t: prev.t + (next.t - prev.t) * hit.t, position: hit.u };
}
