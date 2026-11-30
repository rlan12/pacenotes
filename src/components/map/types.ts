import type { Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import type { Gate, Hazard, LngLat } from '@/core/types';
import type { MapLight } from '@/state/store';

export interface MapRoute {
  id: string;
  coords: LngLat[];
  hue?: number;
  /** Highlighted route; others are drawn dimmed. */
  active?: boolean;
}

export interface MapCar {
  coord: LngLat;
  bearing: number;
}

export interface MapHandle {
  flyTo(center: LngLat, zoom?: number, opts?: { pitch?: number; heading?: number; duration?: number }): void;
  fitTo(coords: LngLat[], padding?: { top?: number; bottom?: number; left?: number; right?: number }): void;
}

export interface MapCanvasProps {
  ref?: Ref<MapHandle>;
  style?: StyleProp<ViewStyle>;
  initialCenter?: LngLat;
  initialZoom?: number;
  initialPitch?: number;
  /** Frame these coordinates when the map first loads (overrides centre/zoom). */
  initialBounds?: LngLat[];
  light?: MapLight;
  show3dBuildings?: boolean;
  terrain?: boolean;
  routes?: MapRoute[];
  gates?: Gate[];
  waypoints?: LngLat[];
  hazards?: Hazard[];
  /** The driver's car (live GPS or simulation), drawn as a 3D chevron. */
  car?: MapCar | null;
  /** Reference run ("ghost") position. */
  ghost?: MapCar | null;
  /** When set, the camera chases the car like an in-car navigation display. */
  chase?: boolean;
  /** Show the system location puck. */
  showUser?: boolean;
  onPress?: (coord: LngLat) => void;
  onLongPress?: (coord: LngLat) => void;
  onRoutePress?: (routeId: string) => void;
  onHazardPress?: (hazardId: string) => void;
  /** Flat preview only: keep the view fixed (e.g. while placing points). */
  fixedView?: boolean;
  /** Extra space at the bottom covered by UI, so content stays visible. */
  bottomInset?: number;
}

export function resolveLight(light: MapLight = 'auto', date = new Date()): 'dawn' | 'day' | 'dusk' | 'night' {
  if (light !== 'auto') return light;
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 17.5) return 'day';
  if (h >= 17.5 && h < 19.5) return 'dusk';
  return 'night';
}
