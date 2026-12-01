import { CalloutEngine } from '../callouts';
import { destination } from '../geo';
import {
  applyVote,
  checkPublicReport,
  findDuplicate,
  HAZARD_RULES,
  hazardVisibility,
  normalizeHazard,
  spokenHazards,
  stillTherePrompt,
  visibleHazards,
} from '../hazardRules';
import { createTrack, newHazard } from '../track';
import type { Hazard } from '../types';
import { ORIGIN, sprintRoute } from './fixtures';

const T0 = Date.UTC(2027, 0, 10, 12);
const everything = { showUnconfirmed: true, speakUnconfirmed: true };

/** Someone else's public report that nobody has confirmed. */
const theirs = (id: string, extra: Partial<Hazard> = {}) =>
  newHazard(id, 'pothole', ORIGIN, { scope: 'public', status: 'unconfirmed', mine: false, ...extra }, T0);

describe('unconfirmed hazard settings', () => {
  const personal = newHazard('p', 'bump', ORIGIN, {}, T0);
  const confirmed = theirs('c', { status: 'confirmed' });
  const tentative = theirs('t');
  const myReport = newHazard('m', 'gravel', ORIGIN, { scope: 'public', status: 'unconfirmed' }, T0);
  const all = [personal, confirmed, tentative, myReport];
  const ids = (hs: Hazard[]) => hs.map((h) => h.id);

  it('shows and speaks everything by default', () => {
    expect(ids(visibleHazards(all, everything, T0))).toEqual(['p', 'c', 't', 'm']);
    expect(ids(spokenHazards(all, everything, T0))).toEqual(['p', 'c', 't', 'm']);
  });

  it('can show unconfirmed reports without speaking them', () => {
    const prefs = { showUnconfirmed: true, speakUnconfirmed: false };
    expect(ids(visibleHazards(all, prefs, T0))).toEqual(['p', 'c', 't', 'm']);
    expect(ids(spokenHazards(all, prefs, T0))).toEqual(['p', 'c', 'm']);
  });

  it('can ignore unconfirmed reports entirely (and then never speaks them)', () => {
    const prefs = { showUnconfirmed: false, speakUnconfirmed: true };
    expect(ids(visibleHazards(all, prefs, T0))).toEqual(['p', 'c', 'm']);
    expect(ids(spokenHazards(all, prefs, T0))).toEqual(['p', 'c', 'm']);
  });

  it('always shows your own and personal hazards, and hides expired ones', () => {
    expect(hazardVisibility(myReport, { showUnconfirmed: false, speakUnconfirmed: false }, T0)).toEqual({ show: true, speak: true });
    expect(hazardVisibility(personal, everything, personal.expiresAt + 1).show).toBe(false);
  });

  it('hides a report from you once you say it is gone', () => {
    expect(hazardVisibility({ ...tentative, myVote: 'clear' }, everything, T0).show).toBe(false);
  });

  it('calls unconfirmed reports "possible"', () => {
    const track = createTrack({ id: 't', name: 'T', kind: 'sprint', visibility: 'private', waypoints: [], route: sprintRoute(), authorName: 'x' });
    const on = (h: Hazard, at: number) => ({ ...h, coord: track.route[at], expiresAt: Date.now() + 3_600_000 });
    const engine = new CalloutEngine(track.route, [], [on(tentative, 20), on(confirmed, 60)], {}, track.lengthMeters);
    const speech = engine.upcoming(3).map((c) => c.speech);
    expect(speech).toEqual(['Possible pothole', 'Caution, pothole', 'Finish']);
  });
});

describe('public report limits', () => {
  const near = destination(ORIGIN, 90, 60);
  const far = destination(ORIGIN, 90, HAZARD_RULES.maxReportDistanceM + 20);

  it('needs your location and for you to be near the spot', () => {
    expect(checkPublicReport({ at: ORIGIN, from: null, log: [], now: T0 })).toEqual({ ok: false, reason: 'no_location' });
    expect(checkPublicReport({ at: ORIGIN, from: far, log: [], now: T0 })).toEqual({ ok: false, reason: 'too_far' });
    expect(checkPublicReport({ at: ORIGIN, from: near, log: [], now: T0 })).toEqual({ ok: true });
  });

  it('enforces a cooldown between reports', () => {
    const r = checkPublicReport({ at: ORIGIN, from: near, log: [T0 - 10_000], now: T0 });
    expect(r).toEqual({ ok: false, reason: 'cooldown', waitMs: 20_000 });
    expect(checkPublicReport({ at: ORIGIN, from: near, log: [T0 - 31_000], now: T0 }).ok).toBe(true);
  });

  it('limits reports per run and per hour', () => {
    expect(checkPublicReport({ at: ORIGIN, from: near, log: [], runCount: HAZARD_RULES.maxPerRun, now: T0 })).toEqual({
      ok: false,
      reason: 'run_limit',
    });
    const hour = Array.from({ length: HAZARD_RULES.maxPerHour }, (_, i) => T0 - 60_000 * (i + 1));
    const r = checkPublicReport({ at: ORIGIN, from: near, log: hour, now: T0 });
    expect(r.ok === false && r.reason).toBe('hour_limit');
    // Reports older than an hour no longer count.
    expect(checkPublicReport({ at: ORIGIN, from: near, log: hour.map((t) => t - 3_600_000), now: T0 }).ok).toBe(true);
  });

  it('treats a nearby report of the same type as the same hazard', () => {
    const existing = theirs('x');
    expect(findDuplicate([existing], 'pothole', destination(ORIGIN, 0, 30), T0)?.id).toBe('x');
    expect(findDuplicate([existing], 'pothole', destination(ORIGIN, 0, 80), T0)).toBeNull();
    expect(findDuplicate([existing], 'gravel', ORIGIN, T0)).toBeNull();
    // Personal hazards never absorb public reports.
    expect(findDuplicate([newHazard('p', 'pothole', ORIGIN, {}, T0)], 'pothole', ORIGIN, T0)).toBeNull();
  });
});

describe('verification', () => {
  it('asks once, only about other drivers’ unconfirmed reports you are passing', () => {
    const h = theirs('a');
    const mine = newHazard('b', 'pothole', ORIGIN, { scope: 'public', status: 'unconfirmed' }, T0);
    const close = destination(ORIGIN, 45, 20);
    expect(stillTherePrompt([mine, h], close, new Set(), T0)?.id).toBe('a');
    expect(stillTherePrompt([h], close, new Set(['a']), T0)).toBeNull();
    expect(stillTherePrompt([h], destination(ORIGIN, 45, 60), new Set(), T0)).toBeNull();
    expect(stillTherePrompt([{ ...h, myVote: 'confirm' }], close, new Set(), T0)).toBeNull();
  });

  it('one confirmation confirms; two "gone" answers remove', () => {
    const h = theirs('a');
    const confirmed = applyVote(h, 'confirm', T0)!;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.myVote).toBe('confirm');
    expect(applyVote({ ...h, denials: 1 }, 'clear', T0)).toBeNull();
    expect(applyVote(h, 'clear', T0)?.denials).toBe(1);
  });

  it('ignores votes on your own reports', () => {
    const mine = newHazard('m', 'pothole', ORIGIN, { scope: 'public', status: 'unconfirmed' }, T0);
    expect(applyVote(mine, 'confirm', T0)).toBe(mine);
  });

  it('upgrades hazards saved by older versions as personal and confirmed', () => {
    const old = { id: 'o', type: 'bump' as const, coord: ORIGIN, reportedAt: T0, expiresAt: T0 + 1, confirmations: 1 };
    expect(normalizeHazard(old)).toMatchObject({ scope: 'personal', status: 'confirmed', mine: true, denials: 0 });
  });
});
