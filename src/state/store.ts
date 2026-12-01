import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { chooseAttribution, normalizeCode, type Attribution, type AttributionSource } from '@/core/affiliate';
import type { Units } from '@/core/format';
import { applyVote, normalizeHazard, pruneReportLog, type HazardPrefs } from '@/core/hazardRules';
import type { CalloutStyle } from '@/core/paceNotes';
import type { Hazard, HazardVote, Run, Track } from '@/core/types';

import { throttledStorage } from './storage';

/** Bump when the safety agreement text changes; users must accept again. */
export const AGREEMENT_VERSION = 1;

export type MapLight = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';
/** What happens to music from other apps (Spotify, etc.) while a callout plays. */
export type MusicMode = 'duck' | 'mix' | 'pause';

export interface Settings {
  driverName: string;
  units: Units;
  voiceEnabled: boolean;
  callDistances: boolean;
  /** Seconds of warning before each corner. */
  leadSeconds: number;
  voiceRate: number;
  /** Numbers (1 = tightest), reversed numbers (6 = tightest) or words. */
  calloutStyle: CalloutStyle;
  musicMode: MusicMode;
  /** Callout loudness, 0.2–1. Lower keeps more of your music audible. */
  calloutVolume: number;
  /** Show other drivers' reports that nobody has confirmed yet. */
  showUnconfirmedHazards: boolean;
  /** Call out those unconfirmed reports ("Possible pothole"). */
  speakUnconfirmedHazards: boolean;
  mapLight: MapLight;
  show3dBuildings: boolean;
  terrain: boolean;
  /** Live location sharing with your crew. Off unless the user turns it on. */
  shareLiveLocation: boolean;
}

export interface AgreementRecord {
  version: number;
  acceptedAt: number;
}

interface AppState {
  hydrated: boolean;
  agreement: AgreementRecord | null;
  settings: Settings;
  tracks: Record<string, Track>;
  runs: Run[];
  hazards: Hazard[];
  /** Times of your recent public hazard reports, for rate limiting. */
  reportLog: number[];
  /** Partner referral captured from a link or typed code, until it is claimed. */
  referral: Attribution | null;
  /** What the server said when the referral was last claimed, and for which account. */
  referralClaim: { code: string; userId: string; result: string; at: number } | null;

  acceptAgreement: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
  saveTrack: (track: Track) => void;
  deleteTrack: (id: string) => void;
  addRun: (run: Run) => void;
  deleteRun: (id: string) => void;
  addHazard: (hazard: Hazard) => void;
  confirmHazard: (id: string, extendMs?: number) => void;
  removeHazard: (id: string) => void;
  updateHazard: (id: string, patch: Partial<Hazard>) => void;
  /** Records your "Still there?" answer; may remove the hazard. */
  voteHazard: (id: string, vote: HazardVote) => void;
  logReport: (at?: number) => void;
  /** Replaces shared hazards inside an area with what the server returned. */
  mergeRemoteHazards: (remote: Hazard[], inArea: (h: Hazard) => boolean) => void;
  resetAll: () => void;
  captureReferral: (raw: string, source: AttributionSource) => string | null;
  setReferralClaim: (claim: AppState['referralClaim']) => void;
}

const defaultSettings: Settings = {
  driverName: 'Driver',
  units: 'imperial',
  voiceEnabled: true,
  callDistances: true,
  leadSeconds: 4,
  voiceRate: 1.05,
  calloutStyle: 'standard',
  musicMode: 'duck',
  calloutVolume: 1,
  showUnconfirmedHazards: true,
  speakUnconfirmedHazards: true,
  mapLight: 'auto',
  show3dBuildings: true,
  terrain: true,
  shareLiveLocation: false,
};

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      hydrated: false,
      agreement: null,
      settings: defaultSettings,
      tracks: {},
      runs: [],
      hazards: [],
      reportLog: [],
      referral: null,
      referralClaim: null,

      acceptAgreement: () => set({ agreement: { version: AGREEMENT_VERSION, acceptedAt: Date.now() } }),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      saveTrack: (track) => set((s) => ({ tracks: { ...s.tracks, [track.id]: { ...track, updatedAt: Date.now() } } })),
      deleteTrack: (id) =>
        set((s) => {
          const tracks = { ...s.tracks };
          delete tracks[id];
          return { tracks, runs: s.runs.filter((r) => r.trackId !== id) };
        }),
      addRun: (run) => set((s) => ({ runs: [run, ...s.runs] })),
      deleteRun: (id) => set((s) => ({ runs: s.runs.filter((r) => r.id !== id) })),
      addHazard: (hazard) => set((s) => ({ hazards: [hazard, ...s.hazards] })),
      confirmHazard: (id, extendMs = 24 * 3_600_000) =>
        set((s) => ({
          hazards: s.hazards.map((h) =>
            h.id === id ? { ...h, confirmations: h.confirmations + 1, expiresAt: Math.max(h.expiresAt, Date.now() + extendMs) } : h,
          ),
        })),
      removeHazard: (id) => set((s) => ({ hazards: s.hazards.filter((h) => h.id !== id) })),
      updateHazard: (id, patch) => set((s) => ({ hazards: s.hazards.map((h) => (h.id === id ? { ...h, ...patch } : h)) })),
      voteHazard: (id, vote) =>
        set((s) => ({
          hazards: s.hazards.flatMap((h) => {
            if (h.id !== id) return [h];
            const next = applyVote(h, vote);
            return next ? [next] : [];
          }),
        })),
      logReport: (at = Date.now()) => set((s) => ({ reportLog: [...pruneReportLog(s.reportLog, at), at] })),
      mergeRemoteHazards: (remote, inArea) =>
        set((s) => {
          const byRemote = new Map(remote.map((h) => [h.remoteId, h]));
          const kept: Hazard[] = [];
          for (const h of s.hazards) {
            if (!h.remoteId) kept.push(h);
            else if (byRemote.has(h.remoteId)) {
              // Keep the local id (and anything the server doesn't know).
              kept.push({ ...h, ...byRemote.get(h.remoteId)!, id: h.id });
              byRemote.delete(h.remoteId);
            } else if (!inArea(h)) kept.push(h);
            // Shared hazards in the area the server no longer returns were removed or expired.
          }
          return { hazards: [...byRemote.values(), ...kept] };
        }),
      resetAll: () =>
        set({ agreement: null, settings: defaultSettings, tracks: {}, runs: [], hazards: [], reportLog: [], referral: null, referralClaim: null }),
      captureReferral: (raw, source) => {
        const code = normalizeCode(raw);
        if (!code) return null;
        const now = Date.now();
        set((s) => {
          const next = chooseAttribution(s.referral, { code, source, capturedAt: now }, now);
          return next === s.referral ? s : { referral: next, referralClaim: null };
        });
        return code;
      },
      setReferralClaim: (referralClaim) => set({ referralClaim }),
    }),
    {
      name: 'pacenote-v1',
      version: 1,
      // Writes are batched (see storage.ts) so typing or quick taps don't
      // rewrite every track and run to disk each time.
      storage: createJSONStorage(() => throttledStorage(AsyncStorage)),
      partialize: ({ agreement, settings, tracks, runs, hazards, reportLog, referral, referralClaim }) => ({
        agreement,
        settings,
        tracks,
        runs,
        hazards,
        reportLog,
        referral,
        referralClaim,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return {
          ...current,
          ...p,
          settings: { ...defaultSettings, ...(p.settings ?? {}) },
          hazards: (p.hazards ?? []).map(normalizeHazard),
          reportLog: p.reportLog ?? [],
        };
      },
      onRehydrateStorage: () => () => {
        useApp.setState({ hydrated: true });
      },
    },
  ),
);

export const hasValidAgreement = (a: AgreementRecord | null) => !!a && a.version >= AGREEMENT_VERSION;

/* ------------------------------- selectors ------------------------------- */

export interface LeaderboardRow {
  rank: number;
  driverName: string;
  run: Run;
  isYou: boolean;
}

/** Best valid, non-simulated run per driver, fastest first. */
export function leaderboard(runs: Run[], trackId: string, you: string): LeaderboardRow[] {
  const best = new Map<string, Run>();
  for (const r of runs) {
    if (r.trackId !== trackId || !r.valid || r.simulated) continue;
    const prev = best.get(r.driverName);
    if (!prev || r.totalMs < prev.totalMs) best.set(r.driverName, r);
  }
  return [...best.values()]
    .sort((a, b) => a.totalMs - b.totalMs)
    .map((run, i) => ({ rank: i + 1, driverName: run.driverName, run, isYou: run.driverName === you }));
}

/** Your fastest valid run, used as the reference for live deltas. */
export function personalBest(runs: Run[], trackId: string, driver: string, includeSimulated: boolean): Run | null {
  let best: Run | null = null;
  for (const r of runs) {
    if (r.trackId !== trackId || !r.valid || r.driverName !== driver) continue;
    if (r.simulated && !includeSimulated) continue;
    if (!best || r.totalMs < best.totalMs) best = r;
  }
  return best;
}

export function activeHazards(hazards: Hazard[], now = Date.now()): Hazard[] {
  return hazards.filter((h) => h.expiresAt > now);
}

export function hazardPrefs(settings: Settings): HazardPrefs {
  return { showUnconfirmed: settings.showUnconfirmedHazards, speakUnconfirmed: settings.speakUnconfirmedHazards };
}
