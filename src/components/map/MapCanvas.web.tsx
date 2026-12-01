import { useImperativeHandle } from 'react';

import { MapUnavailable } from './MapUnavailable';
import type { MapCanvasProps } from './types';

/** Web build: Mapbox's native SDK is unavailable, so show the vector preview. */
export function MapCanvas({ ref, routes = [], gates = [], hazards = [], waypoints = [], car, onPress, onLongPress, onHazardPress, style, initialCenter, initialZoom, bottomInset, fixedView }: MapCanvasProps) {
  useImperativeHandle(ref, () => ({ flyTo() {}, fitTo() {} }));
  return (
    <MapUnavailable
      style={style}
      routes={routes}
      gates={gates}
      hazards={hazards}
      waypoints={waypoints}
      car={car}
      onPress={onPress}
      onLongPress={onLongPress}
      onHazardPress={onHazardPress}
      center={initialCenter}
      zoom={initialZoom}
      bottomInset={bottomInset}
      fixedView={fixedView}
    />
  );
}
