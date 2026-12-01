import Mapbox, {
  Atmosphere,
  Camera,
  CircleLayer,
  CustomLocationProvider,
  FillExtrusionLayer,
  HillshadeLayer,
  LineLayer,
  LocationPuck,
  MapView,
  RasterDemSource,
  ShapeSource,
  StyleImport,
  SymbolLayer,
  Terrain,
  UserTrackingMode,
  type LineLayerStyle,
} from '@rnmapbox/maps';
import { useLowPowerMode } from 'expo-battery';
import { useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { bbox } from '@/core/geo';
import type { LngLat } from '@/core/types';
import { config, hasMapbox } from '@/services/config';
import { colors } from '@/theme';

import { gateLinesFC, gatesFC, hazardsFC, pointFC, routesFC, waypointsFC } from './features';
import { ATMOSPHERE, CASING, HILLSHADE, PALETTE } from './mapLook';
import { MapUnavailable } from './MapUnavailable';
import { resolveLight, type MapCanvasProps } from './types';

if (hasMapbox) {
  Mapbox.setAccessToken(config.mapboxToken);
  Mapbox.setTelemetryEnabled(false);
}

const DEFAULT_CENTER: LngLat = [-105.0, 39.7];

/**
 * The main map: Mapbox Standard style with 3D buildings, terrain, relief
 * shading, haze and time-of-day lighting, plus Pacenote's own layers (raised
 * route lines, extruded timing gates, hazards, the driver and the ghost).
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

  const routeShape = useMemo(() => routesFC(routes), [routes]);
  const gateShape = useMemo(() => gatesFC(gates), [gates]);
  const gateLineShape = useMemo(() => gateLinesFC(gates), [gates]);
  const hazardShape = useMemo(() => hazardsFC(hazards), [hazards]);
  const waypointShape = useMemo(() => waypointsFC(waypoints), [waypoints]);
  const ghostShape = useMemo(() => pointFC(ghost?.coord), [ghost]);
  const preset = resolveLight(light);
  // Battery saver: with Low Power Mode on, drop the heaviest 3D extras.
  const lowPower = useLowPowerMode();
  const buildings = show3dBuildings && !lowPower;
  // Relief shading needs its own terrain download; skip it while driving
  // (the chase camera is low and close, so it adds little) and in Low Power Mode.
  const hillshade = terrain && !chase && !lowPower;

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
        onLongPress={onLongPress}
        onHazardPress={onHazardPress}
        center={initialCenter}
        zoom={initialZoom}
        bottomInset={bottomInset}
        fixedView={fixedView}
      />
    );
  }

  const routeWidth = (base: number, near: number): LineLayerStyle['lineWidth'] => ['interpolate', ['exponential', 1.6], ['zoom'], 10, base, 18, near];

  return (
    <View style={[styles.fill, style]}>
      <MapView
        style={styles.fill}
        styleURL="mapbox://styles/mapbox/standard"
        // Raised route lines are not supported on the globe projection.
        projection="mercator"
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
            ...PALETTE,
            show3dObjects: buildings,
            show3dBuildings: buildings,
            show3dFacades: buildings,
            show3dLandmarks: buildings,
            // Trees can hide the road from a low chase camera.
            show3dTrees: buildings && !chase,
            showPointOfInterestLabels: !chase,
            showTransitLabels: false,
            showPedestrianRoads: false,
          }}
        />
        <Atmosphere style={ATMOSPHERE[preset]} />
        {chase && car ? (
          // Native follow mode animates between location updates at the display's
          // frame rate, so the camera glides instead of stepping once per GPS fix.
          <Camera
            ref={camera}
            followUserLocation
            followUserMode={UserTrackingMode.FollowWithHeading}
            followZoomLevel={16.6}
            followPitch={58}
            followPadding={{ paddingTop: height * 0.36, paddingBottom: 0, paddingLeft: 0, paddingRight: 0 }}
          />
        ) : (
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
        )}
        {terrain ? (
          <>
            <RasterDemSource id="pn-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={514} maxZoomLevel={14}>
              {/* No exaggeration while driving, so hills don't hide the road ahead. */}
              <Terrain style={{ exaggeration: chase ? 1 : 1.2 }} />
            </RasterDemSource>
            {/* Mapbox recommends a separate DEM source for hillshade. */}
            {hillshade ? (
              <RasterDemSource id="pn-dem-shade" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={514} maxZoomLevel={14}>
                <HillshadeLayer id="pn-hillshade" slot="bottom" style={{ ...HILLSHADE[preset], hillshadeIlluminationAnchor: 'viewport' }} />
              </RasterDemSource>
            ) : null}
          </>
        ) : null}

        <ShapeSource
          id="pn-routes"
          shape={routeShape}
          onPress={(e) => {
            const id = e.features[0]?.properties?.id;
            if (id) onRoutePress?.(String(id));
          }}
          hitbox={{ width: 24, height: 24 }}>
          {/* Thin dark casing on the ground: gives the raised line a contact shadow. */}
          <LineLayer
            id="pn-route-casing"
            slot="middle"
            style={{
              lineColor: CASING[preset],
              lineWidth: routeWidth(3, 13),
              lineOpacity: ['case', ['==', ['get', 'active'], 1], 0.75, 0.4],
              lineEmissiveStrength: 1,
              lineJoin: 'round',
              lineCap: 'round',
            }}
          />
          {/* The route itself, drawn as geometry just above the terrain rather than
              painted into the terrain texture, so it stays crisp at any camera angle.
              Parts hidden behind a hill still show faintly. */}
          <LineLayer
            id="pn-route-line"
            slot="middle"
            style={{
              lineColor: ['get', 'color'],
              lineWidth: routeWidth(2, 8),
              lineOpacity: ['case', ['==', ['get', 'active'], 1], 1, 0.6],
              lineEmissiveStrength: 1,
              lineElevationReference: 'ground',
              lineZOffset: 1.2,
              lineOcclusionOpacity: 0.35,
              lineJoin: 'round',
              lineCap: 'round',
            }}
          />
          <LineLayer
            id="pn-route-highlight"
            slot="middle"
            filter={['==', ['get', 'active'], 1]}
            style={{
              lineColor: '#FFFFFF',
              lineWidth: routeWidth(0.5, 2),
              lineOpacity: 0.55,
              lineEmissiveStrength: 1,
              lineElevationReference: 'ground',
              lineZOffset: 1.3,
              lineOcclusionOpacity: 0.2,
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
          {/* Unconfirmed reports are faded with a "?"; personal hazards have a white ring. */}
          <CircleLayer
            id="pn-hazard-halo"
            slot="top"
            style={{
              circleRadius: 16,
              circleColor: colors.warn,
              circleOpacity: ['*', 0.22, ['get', 'opacity']],
              circleEmissiveStrength: 1,
              circlePitchAlignment: 'map',
            }}
          />
          <CircleLayer
            id="pn-hazard-dot"
            slot="top"
            style={{
              circleRadius: 8,
              circleColor: colors.warn,
              circleOpacity: ['get', 'opacity'],
              circleStrokeColor: ['get', 'stroke'],
              circleStrokeOpacity: ['get', 'opacity'],
              circleStrokeWidth: 2.5,
              circleEmissiveStrength: 1,
              circlePitchAlignment: 'map',
            }}
          />
          <SymbolLayer
            id="pn-hazard-mark"
            slot="top"
            style={{
              textField: ['get', 'mark'],
              textSize: 12,
              textColor: '#2A1700',
              textOpacity: ['get', 'opacity'],
              textAllowOverlap: true,
              textEmissiveStrength: 1,
            }}
          />
        </ShapeSource>

        {/* Reference run ("ghost"): a soft violet marker on the road. */}
        <ShapeSource id="pn-ghost" shape={ghostShape}>
          <CircleLayer
            id="pn-ghost-halo"
            slot="top"
            style={{ circleRadius: 15, circleColor: colors.violet, circleOpacity: 0.25, circlePitchAlignment: 'map', circleEmissiveStrength: 1 }}
          />
          <CircleLayer
            id="pn-ghost-dot"
            slot="top"
            style={{
              circleRadius: 7,
              circleColor: colors.violet,
              circleStrokeColor: '#FFFFFF',
              circleStrokeWidth: 2,
              circlePitchAlignment: 'map',
              circleEmissiveStrength: 1,
            }}
          />
        </ShapeSource>

        {/* The driver: the system location puck, fed by our own position when
            timing or simulating, so it moves smoothly and points down the road. */}
        {car ? <CustomLocationProvider coordinate={car.coord} heading={car.bearing} /> : null}
        {car || showUser ? (
          <LocationPuck
            puckBearingEnabled
            puckBearing={car ? 'heading' : 'course'}
            scale={car ? 1.35 : 1}
            pulsing={car ? { isEnabled: false } : { isEnabled: true, color: colors.accent }}
          />
        ) : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: colors.bg } });
