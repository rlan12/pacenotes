import { circumradius, localFrame, resample } from './geo';
import type { LngLat, PaceNote, TurnGrade, TurnModifier } from './types';

/**
 * Turns road geometry into rally-style pace notes ("Left 4 tightens, 100,
 * Right 2 into Hairpin left"). This is plain geometry, not AI: we measure
 * how sharply the road bends, find each corner, and grade it by radius.
 */

export interface PaceNoteOptions {
  /** Resample spacing in metres. */
  spacing?: number;
  /** Chord half-length (in samples) used to measure radius. */
  chordSamples?: number;
  /** Radius above which the road counts as straight, metres. */
  straightRadius?: number;
  /** Ignore bends with less total heading change than this, degrees. */
  minAngle?: number;
}

const DEFAULTS: Required<PaceNoteOptions> = {
  spacing: 5,
  chordSamples: 3,
  straightRadius: 260,
  minAngle: 14,
};

/** Radius thresholds (metres) for grades 1..6. */
const GRADE_RADII: [TurnGrade, number][] = [
  [1, 20],
  [2, 35],
  [3, 55],
  [4, 85],
  [5, 130],
  [6, 200],
];

export function gradeFor(minRadius: number, angle: number, length: number): TurnGrade {
  if (angle >= 135 && minRadius < 28) return 'hairpin';
  if (angle >= 70 && angle <= 115 && minRadius < 22 && length < 40) return 'square';
  for (const [grade, r] of GRADE_RADII) if (minRadius < r) return grade;
  return angle < 35 ? 'kink' : 6;
}

/** Signed curvature (1/m) at each resampled point; positive = left. */
export function curvatureProfile(points: [number, number][], chord: number): number[] {
  const n = points.length;
  const k = new Array<number>(n).fill(0);
  for (let i = chord; i < n - chord; i++) {
    const { radius, sign } = circumradius(points[i - chord], points[i], points[i + chord]);
    k[i] = Number.isFinite(radius) ? sign / radius : 0;
  }
  return k;
}

function smooth(values: number[], half: number): number[] {
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      sum += values[j];
      count++;
    }
    out[i] = sum / count;
  }
  return out;
}

interface Segment {
  start: number;
  end: number;
  sign: number;
}

export function generatePaceNotes(route: LngLat[], options: PaceNoteOptions = {}): PaceNote[] {
  const opts = { ...DEFAULTS, ...options };
  if (route.length < 2) return [];
  const samples = resample(route, opts.spacing);
  if (samples.length < opts.chordSamples * 2 + 3) return [];
  const frame = localFrame(samples[0]);
  const pts = samples.map((p) => frame.toXY(p));
  const kappa = smooth(curvatureProfile(pts, opts.chordSamples), 2);
  const threshold = 1 / opts.straightRadius;

  // 1. Find runs of points that bend the same way more sharply than "straight".
  const segments: Segment[] = [];
  let current: Segment | null = null;
  for (let i = 0; i < kappa.length; i++) {
    const sign = Math.abs(kappa[i]) > threshold ? Math.sign(kappa[i]) : 0;
    if (sign !== 0 && current && current.sign === sign) {
      current.end = i;
    } else {
      if (current) segments.push(current);
      current = sign !== 0 ? { start: i, end: i, sign } : null;
    }
  }
  if (current) segments.push(current);

  // 2. Merge same-direction segments split by a short wobble (< 15 m).
  const merged: Segment[] = [];
  const gapSamples = Math.round(15 / opts.spacing);
  for (const s of segments) {
    const last = merged[merged.length - 1];
    if (last && last.sign === s.sign && s.start - last.end <= gapSamples) last.end = s.end;
    else merged.push({ ...s });
  }

  // 3. Measure and grade each corner.
  const notes: PaceNote[] = [];
  for (const s of merged) {
    let angleRad = 0;
    let maxK = 0;
    for (let i = s.start; i <= s.end; i++) {
      angleRad += kappa[i] * opts.spacing;
      maxK = Math.max(maxK, Math.abs(kappa[i]));
    }
    const angle = Math.abs((angleRad * 180) / Math.PI);
    if (angle < opts.minAngle) continue;
    const length = (s.end - s.start + 1) * opts.spacing;
    const minRadius = maxK > 0 ? 1 / maxK : Infinity;
    const grade = gradeFor(minRadius, angle, length);

    const modifiers: TurnModifier[] = [];
    const mid = Math.floor((s.start + s.end) / 2);
    let firstMax = 0;
    let secondMax = 0;
    for (let i = s.start; i <= s.end; i++) {
      const a = Math.abs(kappa[i]);
      if (i <= mid) firstMax = Math.max(firstMax, a);
      else secondMax = Math.max(secondMax, a);
    }
    if (grade !== 'hairpin' && grade !== 'square' && grade !== 'kink' && length >= 30) {
      if (secondMax > firstMax * 1.6) modifiers.push('tightens');
      else if (firstMax > secondMax * 1.6) modifiers.push('opens');
    }
    if (grade !== 'kink' && (length > 140 || (angle > 110 && length > 70 && grade !== 'hairpin'))) {
      modifiers.push('long');
    }

    notes.push({
      id: `n${notes.length + 1}`,
      distance: s.start * opts.spacing,
      endDistance: s.end * opts.spacing,
      direction: s.sign > 0 ? 'left' : 'right',
      grade,
      modifiers,
      angle: Math.round(angle),
      minRadius: Math.round(minRadius),
    });
  }

  // 4. Link corners: "into" when the next follows immediately, else a distance.
  for (let i = 0; i < notes.length - 1; i++) {
    const gap = notes[i + 1].distance - notes[i].endDistance;
    if (gap < 25) notes[i].into = true;
    else if (gap >= 60) notes[i].distanceToNext = roundCallDistance(gap);
  }
  return notes;
}

/** Rounds a straight to a callable distance: 50s up to 500 m, then 100s. */
export function roundCallDistance(meters: number): number {
  if (meters < 500) return Math.max(50, Math.round(meters / 50) * 50);
  return Math.round(meters / 100) * 100;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * How corner grades are called:
 * - standard: 1 is the tightest corner, 6 the fastest
 * - reversed: 6 is the tightest, 1 the fastest
 * - words:    flat, easy, medium, hard, tight, very tight
 * Kinks, squares and hairpins are named the same way in every style.
 */
export type CalloutStyle = 'standard' | 'reversed' | 'words';

export const CALLOUT_STYLES: { value: CalloutStyle; label: string; hint: string }[] = [
  { value: 'standard', label: '1–6', hint: '1 is the tightest corner, 6 the fastest' },
  { value: 'reversed', label: '6–1', hint: '6 is the tightest corner, 1 the fastest' },
  { value: 'words', label: 'Words', hint: 'Flat, easy, medium, hard, tight, very tight' },
];

/** Word for each numbered grade, fastest to tightest. */
export const GRADE_WORDS: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  6: 'flat',
  5: 'easy',
  4: 'medium',
  3: 'hard',
  2: 'tight',
  1: 'very tight',
};

/** How a numbered grade is said in the chosen style ("4", "3" or "medium"). */
export function gradeName(grade: 1 | 2 | 3 | 4 | 5 | 6, style: CalloutStyle = 'standard'): string {
  if (style === 'reversed') return String(7 - grade);
  if (style === 'words') return GRADE_WORDS[grade];
  return String(grade);
}

/** Short label for the turn itself, e.g. "Left 4", "Left medium", "Hairpin right". */
export function noteLabel(note: PaceNote, style: CalloutStyle = 'standard'): string {
  const dir = note.direction;
  switch (note.grade) {
    case 'hairpin':
      return `Hairpin ${dir}`;
    case 'square':
      return `Square ${dir}`;
    case 'kink':
      return `Kink ${dir}`;
    default:
      return `${cap(dir)} ${gradeName(note.grade, style)}`;
  }
}

/** Full spoken form of a note, without the trailing distance. */
export function noteSpeech(note: PaceNote, style: CalloutStyle = 'standard'): string {
  const parts = [noteLabel(note, style), ...note.modifiers];
  return parts.join(' ');
}

/** Converts a distance to the user's units for calling ("100" or "300 feet"). */
export function formatCallDistance(meters: number, units: 'metric' | 'imperial'): string {
  if (units === 'metric') return `${meters}`;
  const feet = Math.round((meters * 3.28084) / 50) * 50;
  return feet >= 1000 ? `${(feet / 5280).toFixed(1).replace(/\.0$/, '')} mile` : `${feet} feet`;
}

export interface TrackStats {
  corners: number;
  hairpins: number;
  tightest: PaceNote | null;
  /** 0..1 how much of the track is spent cornering. */
  twistiness: number;
}

export function trackStats(notes: PaceNote[], lengthMeters: number): TrackStats {
  let tightest: PaceNote | null = null;
  let cornering = 0;
  for (const n of notes) {
    if (!tightest || n.minRadius < tightest.minRadius) tightest = n;
    cornering += n.endDistance - n.distance;
  }
  return {
    corners: notes.filter((n) => n.grade !== 'kink').length,
    hairpins: notes.filter((n) => n.grade === 'hairpin').length,
    tightest,
    twistiness: lengthMeters > 0 ? Math.min(1, cornering / lengthMeters) : 0,
  };
}
