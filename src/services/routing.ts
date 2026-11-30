import type { LngLat } from '@/core/types';

import { config, hasMapbox } from './config';

export interface SnapResult {
  route: LngLat[];
  snapped: boolean;
  /** Road names along the route, when the routing service provides them. */
  roadNames: string[];
  error?: string;
}

const MAX_WAYPOINTS = 25;

/**
 * Snaps user-placed points to the road network with the Mapbox Directions
 * API. With no token (or offline) it falls back to straight lines so the
 * builder keeps working; the user can snap later.
 */
export async function snapToRoads(waypoints: LngLat[], signal?: AbortSignal): Promise<SnapResult> {
  if (waypoints.length < 2) return { route: waypoints, snapped: false, roadNames: [] };
  if (!hasMapbox) return { route: waypoints, snapped: false, roadNames: [], error: 'No Mapbox token configured' };

  // The Directions API takes at most 25 coordinates per request; chain requests.
  const chunks: LngLat[][] = [];
  for (let i = 0; i < waypoints.length - 1; i += MAX_WAYPOINTS - 1) {
    chunks.push(waypoints.slice(i, i + MAX_WAYPOINTS));
  }

  const route: LngLat[] = [];
  const names = new Set<string>();
  try {
    for (const chunk of chunks) {
      const coords = chunk.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
      const params = new URLSearchParams({
        geometries: 'geojson',
        overview: 'full',
        steps: 'true',
        continue_straight: 'true',
        access_token: config.mapboxToken,
      });
      const res = await fetch(`https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?${params}`, { signal });
      if (!res.ok) throw new Error(`Directions request failed (${res.status})`);
      const json = (await res.json()) as {
        routes?: { geometry: { coordinates: LngLat[] }; legs: { steps: { name: string }[] }[] }[];
      };
      const best = json.routes?.[0];
      if (!best) throw new Error('No drivable route between those points');
      const pts = best.geometry.coordinates;
      route.push(...(route.length ? pts.slice(1) : pts));
      for (const leg of best.legs) for (const step of leg.steps) if (step.name) names.add(step.name);
    }
    return { route, snapped: true, roadNames: [...names] };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { route: waypoints, snapped: false, roadNames: [], error: (e as Error).message };
  }
}
