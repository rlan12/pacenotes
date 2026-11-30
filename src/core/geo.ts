import type { LngLat } from './types';

export const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export const toRad = (deg: number) => deg * RAD;
export const toDeg = (rad: number) => rad * DEG;

/** Great-circle distance between two points in metres. */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const lat1 = a[1] * RAD;
  const lat2 = b[1] * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north in [0, 360). */
export function bearing(a: LngLat, b: LngLat): number {
  const lat1 = a[1] * RAD;
  const lat2 = b[1] * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Point reached by travelling `distance` metres from `origin` on `bearingDeg`. */
export function destination(origin: LngLat, bearingDeg: number, distance: number): LngLat {
  const d = distance / EARTH_RADIUS_M;
  const brng = bearingDeg * RAD;
  const lat1 = origin[1] * RAD;
  const lng1 = origin[0] * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lng2 =
    lng1 + Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [((toDeg(lng2) + 540) % 360) - 180, toDeg(lat2)];
}

/** Signed smallest difference b - a between two headings, in (-180, 180]. */
export function headingDelta(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Local flat projection (equirectangular) around an origin. Accurate to well
 * under a centimetre over the few kilometres a track spans, and much cheaper
 * than spherical maths in tight loops.
 */
export interface LocalFrame {
  toXY(p: LngLat): [number, number];
  toLngLat(xy: [number, number]): LngLat;
}

export function localFrame(origin: LngLat): LocalFrame {
  const cosLat = Math.cos(origin[1] * RAD);
  const k = EARTH_RADIUS_M * RAD;
  return {
    toXY: (p) => [(p[0] - origin[0]) * k * cosLat, (p[1] - origin[1]) * k],
    toLngLat: ([x, y]) => [origin[0] + x / (k * cosLat), origin[1] + y / k],
  };
}

/** Cumulative distance at each vertex of a polyline; first entry is 0. */
export function cumulativeDistances(line: LngLat[]): number[] {
  const out = new Array<number>(line.length);
  let total = 0;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) total += haversine(line[i - 1], line[i]);
    out[i] = total;
  }
  return out;
}

export function lineLength(line: LngLat[]): number {
  const c = cumulativeDistances(line);
  return c.length ? c[c.length - 1] : 0;
}

/** Point at `distance` metres along the line (clamped to the ends). */
export function pointAlong(line: LngLat[], cum: number[], distance: number): LngLat {
  if (line.length === 0) throw new Error('pointAlong: empty line');
  if (distance <= 0) return line[0];
  const total = cum[cum.length - 1];
  if (distance >= total) return line[line.length - 1];
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= distance) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const t = seg > 0 ? (distance - cum[lo]) / seg : 0;
  return [line[lo][0] + (line[hi][0] - line[lo][0]) * t, line[lo][1] + (line[hi][1] - line[lo][1]) * t];
}

/** Route bearing at `distance` metres along the line. */
export function bearingAlong(line: LngLat[], cum: number[], distance: number, window = 8): number {
  const total = cum[cum.length - 1];
  const a = pointAlong(line, cum, Math.max(0, Math.min(total - window, distance - window / 2)));
  const b = pointAlong(line, cum, Math.min(total, Math.max(window, distance + window / 2)));
  return bearing(a, b);
}

/** Resample a polyline at a fixed spacing (metres). Keeps the final vertex. */
export function resample(line: LngLat[], spacing: number): LngLat[] {
  if (line.length < 2) return line.slice();
  const cum = cumulativeDistances(line);
  const total = cum[cum.length - 1];
  const out: LngLat[] = [];
  for (let d = 0; d < total; d += spacing) out.push(pointAlong(line, cum, d));
  out.push(line[line.length - 1]);
  return out;
}

export interface Projection {
  /** Distance along the route of the closest point, metres. */
  distance: number;
  /** Perpendicular distance from the route, metres. */
  offset: number;
  /** Index of the segment start vertex. */
  index: number;
  point: LngLat;
}

/**
 * Project a point onto the route. When `hintIndex` is given, only a window of
 * segments around it is searched. That keeps the projection on the right
 * section of road where a track doubles back on itself (hairpins, loops).
 */
export function projectOntoRoute(
  p: LngLat,
  line: LngLat[],
  cum: number[],
  hintIndex?: number,
  windowBackMeters = 60,
  windowForwardMeters = 400,
): Projection {
  const frame = localFrame(p);
  let start = 0;
  let end = line.length - 1;
  if (hintIndex !== undefined) {
    const h = Math.max(0, Math.min(line.length - 1, hintIndex));
    start = h;
    while (start > 0 && cum[h] - cum[start] < windowBackMeters) start--;
    end = h;
    while (end < line.length - 1 && cum[end] - cum[h] < windowForwardMeters) end++;
  }
  let best: Projection = { distance: 0, offset: Infinity, index: 0, point: line[0] };
  for (let i = start; i < end; i++) {
    const [ax, ay] = frame.toXY(line[i]);
    const [bx, by] = frame.toXY(line[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const offset = Math.hypot(cx, cy);
    if (offset < best.offset) {
      best = {
        offset,
        index: i,
        distance: cum[i] + (cum[i + 1] - cum[i]) * t,
        point: frame.toLngLat([cx, cy]),
      };
    }
  }
  if (line.length === 1) best = { distance: 0, offset: haversine(p, line[0]), index: 0, point: line[0] };
  return best;
}

/**
 * Intersection of segments p0→p1 and q0→q1 in a planar frame.
 * Returns the parameter along p (0..1) or null when they do not cross.
 */
export function segmentIntersection(
  p0: [number, number],
  p1: [number, number],
  q0: [number, number],
  q1: [number, number],
): { t: number; u: number } | null {
  const rx = p1[0] - p0[0];
  const ry = p1[1] - p0[1];
  const sx = q1[0] - q0[0];
  const sy = q1[1] - q0[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qpx = q0[0] - p0[0];
  const qpy = q0[1] - p0[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

export interface BBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export function bbox(line: LngLat[]): BBox {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of line) {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLng, minLat, maxLng, maxLat };
}

export function centroid(line: LngLat[]): LngLat {
  const b = bbox(line);
  return [(b.minLng + b.maxLng) / 2, (b.minLat + b.maxLat) / 2];
}

/**
 * Radius (metres) of the circle through three planar points. Returns
 * Infinity for collinear points, and a signed curvature direction:
 * positive = turning left (counter-clockwise), negative = right.
 */
export function circumradius(
  a: [number, number],
  b: [number, number],
  c: [number, number],
): { radius: number; sign: number } {
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(cross) < 1e-9) return { radius: Infinity, sign: 0 };
  return { radius: (ab * bc * ca) / (2 * Math.abs(cross)), sign: Math.sign(cross) };
}
