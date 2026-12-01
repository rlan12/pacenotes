/**
 * Geometry for pace-note turn arrows. Pure TypeScript (no React Native) so
 * it can be unit-tested and rendered outside the app.
 *
 * An arrow is a straight stem, a circular arc whose sweep and radius follow
 * the corner grade, a short exit and a solid arrowhead. The finished shape is
 * measured and scaled to fill the box, then centred, so every grade sits in
 * the middle of its tile at the same visual size.
 */

export type GlyphGrade = 'hairpin' | 'square' | 'kink' | 1 | 2 | 3 | 4 | 5 | 6;
export type GlyphDirection = 'left' | 'right';

/** Sweep (degrees) and arc radius (stem lengths) for each grade. */
const SHAPES: Record<string, { sweep: number; radius: number }> = {
  kink: { sweep: 20, radius: 2.2 },
  '6': { sweep: 35, radius: 1.5 },
  '5': { sweep: 55, radius: 1.05 },
  '4': { sweep: 75, radius: 0.78 },
  '3': { sweep: 95, radius: 0.58 },
  '2': { sweep: 120, radius: 0.46 },
  '1': { sweep: 145, radius: 0.38 },
  square: { sweep: 90, radius: 0.1 },
  hairpin: { sweep: 180, radius: 0.4 },
};

const STEM = 0.9;
const EXIT = 0.5;
const HEAD_LENGTH = 0.46;
const HEAD_HALF_WIDTH = 0.34;

export interface TurnGlyphGeometry {
  /** Stroke path for the stem, arc and exit. */
  shaft: string;
  /** Closed path for the filled arrowhead. */
  head: string;
  /** Stroke width in output pixels. */
  strokeWidth: number;
}

type P = [number, number];

/**
 * @param size output box size in pixels (square)
 * @param padding fraction of the box kept clear on each side
 */
export function turnGlyphGeometry(grade: GlyphGrade, direction: GlyphDirection, size: number, padding = 0.16): TurnGlyphGeometry {
  const { sweep, radius } = SHAPES[String(grade)] ?? SHAPES['4'];
  const dir = direction === 'right' ? 1 : -1;
  const theta = (sweep * Math.PI) / 180;

  // Model space: y up, start at the origin heading north.
  const stemEnd: P = [0, STEM];
  // Turning right, the circle's centre is to the right (+x) of the stem.
  const centre: P = [dir * radius, STEM];
  const arcAt = (a: number): P => {
    // a = 0 at the stem end; the angle from the centre starts pointing at -x (right turn).
    const start = dir > 0 ? Math.PI : 0;
    const ang = start - dir * a;
    return [centre[0] + Math.cos(ang) * radius, centre[1] + Math.sin(ang) * radius];
  };
  const arcEnd = arcAt(theta);
  // Heading after the arc: started north (90°), turned by theta clockwise for right.
  const heading = Math.PI / 2 - dir * theta;
  const fwd: P = [Math.cos(heading), Math.sin(heading)];
  const perp: P = [-fwd[1], fwd[0]];
  const tip: P = [arcEnd[0] + fwd[0] * (EXIT + HEAD_LENGTH * 0.35), arcEnd[1] + fwd[1] * (EXIT + HEAD_LENGTH * 0.35)];
  const headBase: P = [tip[0] - fwd[0] * HEAD_LENGTH, tip[1] - fwd[1] * HEAD_LENGTH];
  // The shaft stops inside the arrowhead so its rounded cap never pokes out.
  const shaftEnd: P = [tip[0] - fwd[0] * HEAD_LENGTH * 0.6, tip[1] - fwd[1] * HEAD_LENGTH * 0.6];
  const headLeft: P = [headBase[0] + perp[0] * HEAD_HALF_WIDTH, headBase[1] + perp[1] * HEAD_HALF_WIDTH];
  const headRight: P = [headBase[0] - perp[0] * HEAD_HALF_WIDTH, headBase[1] - perp[1] * HEAD_HALF_WIDTH];

  // Bounding box over everything that is drawn (arc sampled for its extremes).
  const pts: P[] = [[0, 0], stemEnd, tip, headLeft, headRight, shaftEnd];
  for (let i = 0; i <= 32; i++) pts.push(arcAt((theta * i) / 32));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  const strokeWidth = size * 0.105;
  // Leave room for half the stroke on every side.
  const avail = size * (1 - 2 * padding) - strokeWidth;
  const scale = avail / Math.max(maxX - minX, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const out = ([x, y]: P): P => [size / 2 + (x - cx) * scale, size / 2 - (y - cy) * scale];
  const f = (p: P) => {
    const [x, y] = out(p);
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };

  // On screen (y down) a right turn runs clockwise: SVG sweep-flag 1.
  const r = (radius * scale).toFixed(2);
  const largeArc = sweep > 180 ? 1 : 0;
  const sweepFlag = dir > 0 ? 1 : 0;
  const shaft = `M${f([0, 0])}L${f(stemEnd)}A${r} ${r} 0 ${largeArc} ${sweepFlag} ${f(arcEnd)}L${f(shaftEnd)}`;
  const head = `M${f(tip)}L${f(headLeft)}L${f(headRight)}Z`;
  return { shaft, head, strokeWidth };
}
