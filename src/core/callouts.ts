import { cumulativeDistances, projectOntoRoute } from './geo';
import { isTentative } from './hazardRules';
import { formatCallDistance, noteSpeech, type CalloutStyle } from './paceNotes';
import type { Hazard, HazardType, LngLat, PaceNote } from './types';

export const HAZARD_LABELS: Record<HazardType, string> = {
  bump: 'Bump',
  pothole: 'Pothole',
  gravel: 'Gravel',
  debris: 'Debris',
  water: 'Water',
  crest: 'Crest',
  narrow: 'Narrows',
  spotter: 'Spotter',
  other: 'Hazard',
};

export interface Callout {
  id: string;
  kind: 'note' | 'hazard' | 'finish';
  /** Distance along the route the callout refers to. */
  distance: number;
  /** What to say out loud. */
  speech: string;
  /** Notes included in this callout (chained "into" notes are grouped). */
  notes: PaceNote[];
  hazard?: Hazard;
  /** An unconfirmed report from another driver ("Possible pothole"). */
  tentative?: boolean;
}

export interface CalloutOptions {
  /** Seconds of warning before reaching a corner at the current speed. */
  leadSeconds: number;
  /** Never call later than this many metres before a corner. */
  minLeadMeters: number;
  /** Never call earlier than this many metres before a corner. */
  maxLeadMeters: number;
  /** Hazards further than this from the racing line are ignored. */
  hazardCorridorMeters: number;
  /** Whether straight distances ("100") are appended. */
  callDistances: boolean;
  units: 'metric' | 'imperial';
  /** How corner grades are called (numbers, reversed numbers or words). */
  style: CalloutStyle;
}

export const DEFAULT_CALLOUT_OPTIONS: CalloutOptions = {
  leadSeconds: 4,
  minLeadMeters: 50,
  maxLeadMeters: 350,
  hazardCorridorMeters: 25,
  callDistances: true,
  units: 'metric',
  style: 'standard',
};

interface Pending {
  distance: number;
  callout: Callout;
}

/**
 * Decides when each callout should be spoken. Feed it the car's distance
 * along the route and current speed; it returns callouts that just became
 * due. The lead distance scales with speed so a corner is always called a
 * few seconds before you reach it.
 */
export class CalloutEngine {
  private queue: Pending[] = [];
  private cursor = 0;
  readonly options: CalloutOptions;

  constructor(
    route: LngLat[],
    notes: PaceNote[],
    hazards: Hazard[],
    options: Partial<CalloutOptions> = {},
    lengthMeters?: number,
  ) {
    this.options = { ...DEFAULT_CALLOUT_OPTIONS, ...options };
    const cum = cumulativeDistances(route);
    const total = lengthMeters ?? cum[cum.length - 1] ?? 0;
    this.queue = buildQueue(route, cum, notes, hazards, this.options, total);
  }

  /** Lead distance at a given speed. */
  leadFor(speedMps: number): number {
    const { leadSeconds, minLeadMeters, maxLeadMeters } = this.options;
    return Math.max(minLeadMeters, Math.min(maxLeadMeters, speedMps * leadSeconds));
  }

  /** Returns callouts that became due since the previous update. */
  update(distanceAlong: number, speedMps: number): Callout[] {
    const lead = this.leadFor(Math.max(0, speedMps));
    const due: Callout[] = [];
    while (this.cursor < this.queue.length) {
      const next = this.queue[this.cursor];
      if (next.distance < distanceAlong - 10) {
        // Already past it (GPS jump or late start): skip silently.
        this.cursor++;
        continue;
      }
      if (next.distance - distanceAlong <= lead) {
        due.push(next.callout);
        this.cursor++;
        continue;
      }
      break;
    }
    return due;
  }

  /** Upcoming callouts for display, nearest first. */
  upcoming(count = 3): Callout[] {
    return this.queue.slice(this.cursor, this.cursor + count).map((p) => p.callout);
  }

  /** Restart from the beginning (new lap or new attempt). */
  reset(distanceAlong = 0) {
    this.cursor = 0;
    while (this.cursor < this.queue.length && this.queue[this.cursor].distance < distanceAlong) this.cursor++;
  }
}

function buildQueue(
  route: LngLat[],
  cum: number[],
  notes: PaceNote[],
  hazards: Hazard[],
  opts: CalloutOptions,
  total: number,
): Pending[] {
  const items: Pending[] = [];

  // Group chained corners into a single call: "Left 3 into right 5".
  for (let i = 0; i < notes.length; i++) {
    const group = [notes[i]];
    while (group.length < 3 && group[group.length - 1].into && i + 1 < notes.length) {
      group.push(notes[++i]);
    }
    const last = group[group.length - 1];
    let speech = group.map((n) => noteSpeech(n, opts.style)).join(' into ');
    if (opts.callDistances && last.distanceToNext) {
      speech += `, ${formatCallDistance(last.distanceToNext, opts.units)}`;
    }
    items.push({
      distance: group[0].distance,
      callout: { id: `c-${group[0].id}`, kind: 'note', distance: group[0].distance, speech, notes: group },
    });
  }

  const now = Date.now();
  for (const h of hazards) {
    if (h.expiresAt < now) continue;
    const proj = projectOntoRoute(h.coord, route, cum);
    if (proj.offset > opts.hazardCorridorMeters) continue;
    const tentative = isTentative(h);
    const label = HAZARD_LABELS[h.type].toLowerCase();
    items.push({
      distance: proj.distance,
      callout: {
        id: `h-${h.id}`,
        kind: 'hazard',
        distance: proj.distance,
        speech: tentative ? `Possible ${label}` : `Caution, ${label}`,
        notes: [],
        hazard: h,
        tentative,
      },
    });
  }

  if (total > 0) {
    items.push({
      distance: total,
      callout: { id: 'finish', kind: 'finish', distance: total, speech: 'Finish', notes: [] },
    });
  }

  // Hazards sort ahead of a corner at the same spot so the warning comes first.
  const rank = { hazard: 0, note: 1, finish: 2 } as const;
  return items.sort((a, b) => a.distance - b.distance || rank[a.callout.kind] - rank[b.callout.kind]);
}
