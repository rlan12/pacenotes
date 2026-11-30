import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { chooseAttribution, normalizeCode, type Attribution, type AttributionSource } from '@/core/affiliate';
import type { Units } from '@/core/format';
import type { Hazard, Run, Track } from '@/core/types';

/** Bump when the safety agreement text changes; users must accept again. */
export const AGREEMENT_VERSION = 1;

export type MapLight = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';

export interface Settings {
  driverName: string;
  units: Units;
  voiceEnabled: boolean;
  callDistances: boolean;
  /** Seconds of warning before each corner. */
  leadSeconds: number;
  voiceRate: number;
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
      resetAll: () => set({ agreement: null, settings: defaultSettings, tracks: {}, runs: [], hazards: [], referral: null, referralClaim: null }),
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
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ agreement, settings, tracks, runs, hazards, referral, referralClaim }) => ({
        agreement,
        settings,
        tracks,
        runs,
        hazards,
        referral,
        referralClaim,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, settings: { ...defaultSettings, ...(p.settings ?? {}) } };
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
