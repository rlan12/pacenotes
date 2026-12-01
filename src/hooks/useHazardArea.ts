import { useEffect } from 'react';

import type { LngLat } from '@/core/types';
import { hasBackend } from '@/services/config';
import { fetchNear, insideCircle } from '@/services/hazards';
import { useApp } from '@/state/store';

import { useSession } from './useSession';

const REFRESH_MS = 2 * 60_000;

/**
 * Keeps shared hazards around a point up to date while the screen is open
 * (on open, then every two minutes). Does nothing without an account.
 */
export function useHazardArea(center: LngLat | null, radiusM: number) {
  const { user } = useSession();
  const lng = center?.[0];
  const lat = center?.[1];

  useEffect(() => {
    if (!hasBackend || !user || lng === undefined || lat === undefined) return;
    let cancelled = false;
    const c: LngLat = [lng, lat];
    const load = async () => {
      try {
        const remote = await fetchNear(c, radiusM);
        if (!cancelled) useApp.getState().mergeRemoteHazards(remote, insideCircle(c, radiusM));
      } catch {
        // Offline: keep what we have.
      }
    };
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [user, lng, lat, radiusM]);
}
