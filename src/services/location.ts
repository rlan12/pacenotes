import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import type { Fix, LngLat } from '@/core/types';

export type PermissionState = 'unknown' | 'granted' | 'denied';

export async function ensureForegroundPermission(): Promise<PermissionState> {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.granted) return 'granted';
    if (!current.canAskAgain) return 'denied';
    const asked = await Location.requestForegroundPermissionsAsync();
    return asked.granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function currentPosition(): Promise<LngLat | null> {
  try {
    const last = await Location.getLastKnownPositionAsync();
    if (last) return [last.coords.longitude, last.coords.latitude];
    const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return [now.coords.longitude, now.coords.latitude];
  } catch {
    return null;
  }
}

function toFix(loc: Location.LocationObject): Fix {
  return {
    t: loc.timestamp,
    coord: [loc.coords.longitude, loc.coords.latitude],
    speed: loc.coords.speed != null && loc.coords.speed >= 0 ? loc.coords.speed : null,
    accuracy: loc.coords.accuracy,
    heading: loc.coords.heading != null && loc.coords.heading >= 0 ? loc.coords.heading : null,
  };
}

/**
 * Streams high-accuracy GPS fixes while `active`. Uses the fastest update
 * rate the device offers (typically 1 Hz on phones). For leaderboard-grade
 * timing, an external 10–25 Hz GNSS receiver can feed the same callback.
 */
export function useFixStream(active: boolean, onFix: (fix: Fix) => void) {
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const cb = useRef(onFix);
  useEffect(() => {
    cb.current = onFix;
  });

  useEffect(() => {
    if (!active) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const p = await ensureForegroundPermission();
      if (cancelled) return;
      setPermission(p);
      if (p !== 'granted') return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 200, distanceInterval: 0 },
        (loc) => cb.current(toFix(loc)),
      );
      if (cancelled) sub.remove();
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [active]);

  return permission;
}
