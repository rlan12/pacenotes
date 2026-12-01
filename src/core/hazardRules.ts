import { haversine } from './geo';
import { HAZARD_TTL_HOURS } from './track';
import type { Hazard, HazardType, HazardVote, LngLat } from './types';

/**
 * Rules for reporting and verifying hazards, Waze-style.
 *
 * Public reports are rate-limited, must be made from near the spot, and start
 * out unconfirmed. Other drivers passing the spot are asked "Still there?";
 * one confirmation makes a report confirmed and two "gone" answers remove it.
 * Personal hazards are only on your phone, are never shared and have no limits.
 *
 * The server applies the same limits (supabase/migrations/0003), so these are
 * for instant feedback, not the only line of defence.
 */
export const HAZARD_RULES = {
  /** Minimum time between two public reports. */
  cooldownMs: 30_000,
  maxPerHour: 10,
  maxPerRun: 5,
  /** You must be this close to the spot to report it publicly. */
  maxReportDistanceM: 150,
  /** A report of the same type this close to an existing one confirms it instead. */
  mergeRadiusM: 50,
  /** Passing this close to an unconfirmed hazard asks "Still there?". */
  promptRadiusM: 30,
  /** How long the "Still there?" card stays up. */
  promptMs: 6_000,
  confirmationsNeeded: 1,
  denialsToRemove: 2,
} as const;

export interface HazardPrefs {
  showUnconfirmed: boolean;
  speakUnconfirmed: boolean;
}

/** Someone else's public report that nobody has confirmed yet. */
export function isTentative(h: Hazard): boolean {
  return h.scope === 'public' && h.status === 'unconfirmed' && !h.mine;
}

/** A public report still waiting for confirmation (yours or someone else's). */
export function isUnconfirmed(h: Hazard): boolean {
  return h.scope === 'public' && h.status === 'unconfirmed';
}

/**
 * Whether a hazard is drawn on the map and whether it is called out.
 * Confirmed, personal and your own hazards are always shown and spoken.
 */
export function hazardVisibility(h: Hazard, prefs: HazardPrefs, now = Date.now()): { show: boolean; speak: boolean } {
  if (h.expiresAt <= now) return { show: false, speak: false };
  // You said it's gone: stop showing it to you, whatever others say.
  if (h.myVote === 'clear' && !h.mine) return { show: false, speak: false };
  if (!isTentative(h)) return { show: true, speak: true };
  const show = prefs.showUnconfirmed;
  return { show, speak: show && prefs.speakUnconfirmed };
}

export function visibleHazards(hazards: Hazard[], prefs: HazardPrefs, now = Date.now()): Hazard[] {
  return hazards.filter((h) => hazardVisibility(h, prefs, now).show);
}

export function spokenHazards(hazards: Hazard[], prefs: HazardPrefs, now = Date.now()): Hazard[] {
  return hazards.filter((h) => hazardVisibility(h, prefs, now).speak);
}

/* ------------------------------- reporting ------------------------------- */

export type ReportBlock = 'no_location' | 'too_far' | 'cooldown' | 'hour_limit' | 'run_limit';

export type ReportCheck = { ok: true } | { ok: false; reason: ReportBlock; waitMs?: number };

export interface ReportInput {
  /** Where the hazard is. */
  at: LngLat;
  /** Where the reporter is now, if known. */
  from: LngLat | null;
  /** Times of your recent public reports (any order). */
  log: number[];
  /** Public reports made during the current run, if in one. */
  runCount?: number;
  now?: number;
}

/** Checks the limits for a public report. Personal hazards skip this. */
export function checkPublicReport({ at, from, log, runCount = 0, now = Date.now() }: ReportInput): ReportCheck {
  if (!from) return { ok: false, reason: 'no_location' };
  if (haversine(at, from) > HAZARD_RULES.maxReportDistanceM) return { ok: false, reason: 'too_far' };
  const recent = log.filter((t) => now - t < 3_600_000 && t <= now).sort((a, b) => b - a);
  if (recent.length && now - recent[0] < HAZARD_RULES.cooldownMs) {
    return { ok: false, reason: 'cooldown', waitMs: HAZARD_RULES.cooldownMs - (now - recent[0]) };
  }
  if (runCount >= HAZARD_RULES.maxPerRun) return { ok: false, reason: 'run_limit' };
  if (recent.length >= HAZARD_RULES.maxPerHour) {
    return { ok: false, reason: 'hour_limit', waitMs: 3_600_000 - (now - recent[recent.length - 1]) };
  }
  return { ok: true };
}

export function reportBlockMessage(check: ReportCheck): string | null {
  if (check.ok) return null;
  const wait = check.waitMs ? Math.ceil(check.waitMs / 1000) : 0;
  switch (check.reason) {
    case 'no_location':
      return 'Your location is needed to report for everyone';
    case 'too_far':
      return `Move within ${HAZARD_RULES.maxReportDistanceM} m of the spot to report it for everyone`;
    case 'cooldown':
      return `Wait ${wait}s before reporting again`;
    case 'hour_limit':
      return `Hourly limit reached · try again in ${Math.ceil(wait / 60)} min`;
    case 'run_limit':
      return `Limit of ${HAZARD_RULES.maxPerRun} reports per run reached`;
  }
}

/** Keeps only the last hour of report times. */
export function pruneReportLog(log: number[], now = Date.now()): number[] {
  return log.filter((t) => now - t < 3_600_000 && t <= now);
}

/** An active public hazard of the same type close enough to count as the same one. */
export function findDuplicate(hazards: Hazard[], type: HazardType, at: LngLat, now = Date.now()): Hazard | null {
  let best: Hazard | null = null;
  let bestD = Infinity;
  for (const h of hazards) {
    if (h.scope !== 'public' || h.type !== type || h.expiresAt <= now) continue;
    const d = haversine(h.coord, at);
    if (d <= HAZARD_RULES.mergeRadiusM && d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/* ------------------------------ verification ----------------------------- */

/**
 * The next hazard to ask "Still there?" about: someone else's unconfirmed
 * report within a few metres that you haven't answered or been asked about.
 */
export function stillTherePrompt(hazards: Hazard[], car: LngLat, asked: ReadonlySet<string>, now = Date.now()): Hazard | null {
  for (const h of hazards) {
    if (!isTentative(h) || h.myVote || asked.has(h.id) || h.expiresAt <= now) continue;
    if (haversine(h.coord, car) <= HAZARD_RULES.promptRadiusM) return h;
  }
  return null;
}

/**
 * Applies your answer locally. Returns null when the hazard should be
 * removed. The server keeps the shared count; this mirrors it for instant
 * feedback.
 */
export function applyVote(h: Hazard, vote: HazardVote, now = Date.now()): Hazard | null {
  if (h.mine || h.myVote === vote) return h;
  const undo = h.myVote;
  let confirmations = h.confirmations - (undo === 'confirm' ? 1 : 0);
  let denials = h.denials - (undo === 'clear' ? 1 : 0);
  if (vote === 'confirm') confirmations++;
  else denials++;
  if (denials >= HAZARD_RULES.denialsToRemove) return null;
  // The reporter counts as the first confirmation.
  const confirmed = h.status === 'confirmed' || confirmations - 1 >= HAZARD_RULES.confirmationsNeeded;
  return {
    ...h,
    confirmations,
    denials,
    myVote: vote,
    status: confirmed ? 'confirmed' : 'unconfirmed',
    expiresAt: vote === 'confirm' ? Math.max(h.expiresAt, now + HAZARD_TTL_HOURS[h.type] * 3_600_000) : h.expiresAt,
  };
}

/** Fills in fields added after a hazard was saved, for data from older versions. */
export function normalizeHazard(h: Partial<Hazard> & Pick<Hazard, 'id' | 'type' | 'coord' | 'reportedAt' | 'expiresAt'>): Hazard {
  return {
    confirmations: 1,
    denials: 0,
    // Hazards from before verification existed never left the phone.
    scope: 'personal',
    status: 'confirmed',
    mine: true,
    ...h,
  } as Hazard;
}
