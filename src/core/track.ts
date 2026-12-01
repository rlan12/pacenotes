import { buildGates } from './gates';
import { haversine, lineLength, resample } from './geo';
import { generatePaceNotes } from './paceNotes';
import type { Hazard, HazardType, LngLat, Track, TrackKind, Visibility } from './types';

/** Two route ends closer than this are treated as a closed loop. */
export const LOOP_CLOSE_METERS = 60;

export function isClosedLoop(route: LngLat[]): boolean {
  return route.length > 3 && haversine(route[0], route[route.length - 1]) < LOOP_CLOSE_METERS;
}

/**
 * Normalises route geometry: drops duplicate vertices and densifies long
 * segments so projection, gates and callouts behave consistently.
 */
export function normaliseRoute(route: LngLat[], spacing = 8): LngLat[] {
  const deduped = route.filter((p, i) => i === 0 || haversine(route[i - 1], p) > 0.5);
  return deduped.length >= 2 ? resample(deduped, spacing) : deduped;
}

export interface NewTrackInput {
  id: string;
  name: string;
  description?: string;
  kind: TrackKind;
  laps?: number;
  visibility: Visibility;
  waypoints: LngLat[];
  route: LngLat[];
  authorName: string;
  sectors?: number;
}

export function createTrack(input: NewTrackInput, now = Date.now()): Track {
  let route = normaliseRoute(input.route);
  if (input.kind === 'circuit' && route.length > 2 && haversine(route[0], route[route.length - 1]) > 1) {
    route = [...route, route[0]];
  }
  const lengthMeters = lineLength(route);
  const sectors = input.sectors ?? (lengthMeters > 1500 ? 3 : lengthMeters > 600 ? 2 : 1);
  return {
    id: input.id,
    name: input.name.trim() || 'Untitled track',
    description: input.description?.trim() || undefined,
    kind: input.kind,
    laps: input.kind === 'circuit' ? Math.max(1, input.laps ?? 3) : 1,
    visibility: input.visibility,
    waypoints: input.waypoints,
    route,
    lengthMeters,
    gates: buildGates(route, input.kind, sectors),
    notes: generatePaceNotes(route),
    authorName: input.authorName,
    createdAt: now,
    updatedAt: now,
    remoteId: null,
    hue: hashHue(input.id),
  };
}

export function hashHue(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** How long a report stays live before it must be re-confirmed. */
export const HAZARD_TTL_HOURS: Record<HazardType, number> = {
  bump: 24 * 90,
  pothole: 24 * 30,
  crest: 24 * 365,
  narrow: 24 * 365,
  gravel: 24 * 3,
  debris: 12,
  water: 12,
  spotter: 6,
  other: 24,
};

export function newHazard(
  id: string,
  type: HazardType,
  coord: LngLat,
  extra: Partial<Hazard> = {},
  now = Date.now(),
): Hazard {
  return {
    id,
    type,
    coord,
    reportedAt: now,
    confirmations: 1,
    denials: 0,
    expiresAt: now + HAZARD_TTL_HOURS[type] * 3_600_000,
    // Personal unless stated otherwise: only on this phone, never shared.
    scope: 'personal',
    status: 'confirmed',
    mine: true,
    ...extra,
  };
}
