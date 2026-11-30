import Mapbox, {
  Camera,
  CircleLayer,
  FillExtrusionLayer,
  LineLayer,
  LocationPuck,
  MapView,
  RasterDemSource,
  ShapeSource,
  StyleImport,
  SymbolLayer,
  Terrain,
} from '@rnmapbox/maps';
import { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { bbox } from '@/core/geo';
import type { LngLat } from '@/core/types';
import { config, hasMapbox } from '@/services/config';
import { colors } from '@/theme';

import { chevronFC, gateLinesFC, gatesFC, hazardsFC, routesFC, waypointsFC } from './features';
import { MapUnavailable } from './MapUnavailable';
import { resolveLight, type MapCanvasProps } from './types';

if (hasMapbox) {
  Mapbox.setAccessToken(config.mapboxToken);
  Mapbox.setTelemetryEnabled(false);
}

const DEFAULT_CENTER: LngLat = [-105.0, 39.7];

/**
 * The main map: Mapbox Standard style with 3D buildings, terrain and
 * time-of-day lighting, plus Pacenote's own layers (glowing routes,
 * extruded timing gates, hazards, and a 3D car chevron).
 */
export function MapCanvas({
  ref,
  style,
  initialCenter = DEFAULT_CENTER,
  initialZoom = 14,
  initialPitch = 55,
  initialBounds,
  light = 'auto',
  show3dBuildings = true,
  terrain = true,
  routes = [],
  gates = [],
  waypoints = [],
  hazards = [],
  car,
  ghost,
  chase,
  showUser = true,
  onPress,
  onLongPress,
  onRoutePress,
  onHazardPress,
  bottomInset = 0,
  fixedView,
}: MapCanvasProps) {
  const camera = useRef<Camera>(null);
  const { height } = useWindowDimensions();

  useImperativeHandle(ref, () => ({
    flyTo(center, zoom, opts) {
      camera.current?.setCamera({
        centerCoordinate: center,
        zoomLevel: zoom,
        pitch: opts?.pitch,
        heading: opts?.heading,
        animationMode: 'flyTo',
        animationDuration: opts?.duration ?? 1400,
      });
    },
    fitTo(coords, padding) {
      if (coords.length === 0) return;
      const b = bbox(coords);
      camera.current?.fitBounds(
        [b.maxLng, b.maxLat],
        [b.minLng, b.minLat],
        [padding?.top ?? 120, padding?.right ?? 48, padding?.bottom ?? 120 + bottomInset, padding?.left ?? 48],
        1200,
      );
    },
  }));

  // Chase camera: sits behind and above the car, looking down the road.
  useEffect(() => {
    if (!chase || !car) return;
    camera.current?.setCamera({
      centerCoordinate: car.coord,
      heading: car.bearing,
      pitch: 68,
      zoomLevel: 17.2,
      padding: { paddingTop: height * 0.42, paddingBottom: 0, paddingLeft: 0, paddingRight: 0 },
      animationMode: 'linearTo',
      animationDuration: 950,
    });
  }, [chase, car, height]);

  const routeShape = useMemo(() => routesFC(routes), [routes]);
  const gateShape = useMemo(() => gatesFC(gates), [gates]);
  const gateLineShape = useMemo(() => gateLinesFC(gates), [gates]);
  const hazardShape = useMemo(() => hazardsFC(hazards), [hazards]);
  const waypointShape = useMemo(() => waypointsFC(waypoints), [waypoints]);
  const carShape = useMemo(() => chevronFC(car), [car]);
  const ghostShape = useMemo(() => chevronFC(ghost), [ghost]);
  const preset = resolveLight(light);

  if (!hasMapbox) {
    return (
      <MapUnavailable
        style={style}
        routes={routes}
        gates={gates}
        hazards={hazards}
        car={car}
        waypoints={waypoints}
        onPress={onPress}
        center={initialCenter}
        zoom={initialZoom}
        bottomInset={bottomInset}
        fixedView={fixedView}
      />
    );
  }

  return (
    <View style={[styles.fill, style]}>
      <MapView
        style={styles.fill}
        styleURL="mapbox://styles/mapbox/standard"
        projection="globe"
        scaleBarEnabled={false}
        compassEnabled={false}
        logoPosition={{ bottom: bottomInset + 6, left: 12 }}
        attributionPosition={{ bottom: bottomInset + 6, right: 12 }}
        pitchEnabled
        onPress={(f) => onPress?.(f.geometry.coordinates as LngLat)}
        onLongPress={(f) => onLongPress?.(f.geometry.coordinates as LngLat)}>
        <StyleImport
          id="basemap"
          existing
          config={{
            lightPreset: preset,
            theme: 'default',
            show3dObjects: show3dBuildings,
            show3dBuildings,
            show3dLandmarks: show3dBuildings,
            show3dTrees: show3dBuildings,
            showPointOfInterestLabels: !chase,
            showTransitLabels: false,
            showPedestrianRoads: false,
          }}
        />
        <Camera
          ref={camera}
          defaultSettings={
            initialBounds && initialBounds.length > 1
              ? (() => {
                  const b = bbox(initialBounds);
                  return {
                    bounds: { ne: [b.maxLng, b.maxLat], sw: [b.minLng, b.minLat], paddingTop: 40, paddingBottom: 40 + bottomInset, paddingLeft: 30, paddingRight: 30 },
                    pitch: initialPitch,
                  };
                })()
              : { centerCoordinate: initialCenter, zoomLevel: initialZoom, pitch: initialPitch }
          }
        />
        {terrain ? (
          <RasterDemSource id="pn-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={514} maxZoomLevel={14}>
            <Terrain style={{ exaggeration: 1.25 }} />
          </RasterDemSource>
        ) : null}

        <ShapeSource
          id="pn-routes"
          shape={routeShape}
          lineMetrics
          onPress={(e) => {
            const id = e.features[0]?.properties?.id;
            if (id) onRoutePress?.(String(id));
          }}
          hitbox={{ width: 24, height: 24 }}>
          <LineLayer
            id="pn-route-glow"
            slot="middle"
            style={{
              lineColor: ['get', 'color'],
              lineWidth: ['interpolate', ['linear'], ['zoom'], 10, 6, 16, 22],
              lineOpacity: ['case', ['==', ['get', 'active'], 1], 0.28, 0.12],
              lineBlur: 8,
              lineEmissiveStrength: 1,
              lineJoin: 'round',
              lineCap: 'round',
            }}
          />
          <LineLayer
            id="pn-route-casing"
            slot="middle"
            style={{
              lineColor: '#0A1430',
              lineWidth: ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 12],
              lineOpacity: 0.9,
              lineEmissiveStrength: 1,
              lineJoin: 'round',
              lineCap: 'round',
            }}
          />
          <LineLayer
            id="pn-route-line"
            slot="middle"
            style={{
              lineColor: ['get', 'color'],
              lineWidth: ['interpolate', ['linear'], ['zoom'], 10, 2.5, 16, 7],
              lineOpacity: ['case', ['==', ['get', 'active'], 1], 1, 0.7],
              lineEmissiveStrength: 1,
              lineJoin: 'round',
              lineCap: 'round',
            }}
          />
        </ShapeSource>

        <ShapeSource id="pn-gate-lines" shape={gateLineShape}>
          <LineLayer
            id="pn-gate-paint"
            slot="middle"
            style={{ lineColor: ['get', 'color'], lineWidth: 5, lineEmissiveStrength: 1, lineDasharray: [1, 0.6] }}
          />
        </ShapeSource>
        <ShapeSource id="pn-gates" shape={gateShape}>
          <FillExtrusionLayer
            minZoomLevel={0}
            maxZoomLevel={24}
            id="pn-gate-arches"
            style={{
              fillExtrusionColor: ['get', 'color'],
              fillExtrusionHeight: ['get', 'height'],
              fillExtrusionBase: ['get', 'base'],
              fillExtrusionOpacity: 0.92,
              fillExtrusionEmissiveStrength: 0.9,
            }}
          />
        </ShapeSource>

        <ShapeSource id="pn-waypoints" shape={waypointShape}>
          <CircleLayer
            id="pn-wp"
            slot="top"
            style={{
              circleRadius: ['match', ['get', 'role'], 'mid', 7, 10],
              circleColor: ['match', ['get', 'role'], 'start', colors.go, 'end', colors.stop, '#FFFFFF'],
              circleStrokeColor: '#0A1430',
              circleStrokeWidth: 3,
              circlePitchAlignment: 'map',
              circleEmissiveStrength: 1,
            }}
          />
        </ShapeSource>

        <ShapeSource
          id="pn-hazards"
          shape={hazardShape}
          onPress={(e) => {
            const id = e.features[0]?.properties?.id;
            if (id) onHazardPress?.(String(id));
          }}>
          <CircleLayer
            id="pn-hazard-halo"
            slot="top"
            style={{ circleRadius: 16, circleColor: colors.warn, circleOpacity: 0.22, circleEmissiveStrength: 1, circlePitchAlignment: 'map' }}
          />
          <CircleLayer
            id="pn-hazard-dot"
            slot="top"
            style={{
              circleRadius: 8,
              circleColor: colors.warn,
              circleStrokeColor: '#2A1700',
              circleStrokeWidth: 2.5,
              circleEmissiveStrength: 1,
              circlePitchAlignment: 'map',
            }}
          />
          <SymbolLayer
            id="pn-hazard-mark"
            slot="top"
            style={{ textField: '!', textSize: 12, textColor: '#2A1700', textAllowOverlap: true, textEmissiveStrength: 1 }}
          />
        </ShapeSource>

        <ShapeSource id="pn-ghost" shape={ghostShape}>
          <FillExtrusionLayer
            minZoomLevel={0}
            maxZoomLevel={24}
            id="pn-ghost-body"
            style={{ fillExtrusionColor: colors.violet, fillExtrusionHeight: 1.4, fillExtrusionOpacity: 0.55, fillExtrusionEmissiveStrength: 1 }}
          />
        </ShapeSource>
        <ShapeSource id="pn-car" shape={carShape}>
          <FillExtrusionLayer
            minZoomLevel={0}
            maxZoomLevel={24}
            id="pn-car-body"
            style={{ fillExtrusionColor: colors.accent, fillExtrusionHeight: 1.6, fillExtrusionOpacity: 1, fillExtrusionEmissiveStrength: 1 }}
          />
        </ShapeSource>

        {showUser && !car ? <LocationPuck puckBearingEnabled puckBearing="course" pulsing={{ isEnabled: true, color: colors.accent }} /> : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: colors.bg } });
