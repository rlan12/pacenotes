import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';

import type { Gate, Hazard, LngLat } from '@/core/types';
import { colors, hsl } from '@/theme';

import { Txt } from '../Txt';
import { chevronFC, gateColor, hazardLook } from './features';
import type { MapCar, MapRoute } from './types';

type Props = {
  style?: StyleProp<ViewStyle>;
  routes: MapRoute[];
  gates: Gate[];
  hazards: Hazard[];
  waypoints: LngLat[];
  car?: MapCar | null;
  onPress?: (coord: LngLat) => void;
  onLongPress?: (coord: LngLat) => void;
  onHazardPress?: (hazardId: string) => void;
  center?: LngLat;
  zoom?: number;
  bottomInset?: number;
  fixedView?: boolean;
};

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const invMercY = (y: number) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;

/**
 * Flat vector preview used on the web build and when no Mapbox token is
 * configured. It draws the same data as the 3D map so screens stay usable,
 * and maps taps back to coordinates so the builder works.
 */
export function MapUnavailable({
  style,
  routes,
  gates,
  hazards,
  waypoints,
  car,
  onPress,
  onLongPress,
  onHazardPress,
  center = [-105, 39.7],
  zoom = 14,
  bottomInset = 0,
  fixedView = false,
}: Props) {
  const [size, setSize] = useState({ w: 390, h: 800 });

  const view = useMemo(() => {
    const pts: LngLat[] = [...routes.flatMap((r) => r.coords), ...waypoints, ...hazards.map((h) => h.coord)];
    if (car) pts.push(car.coord);
    let minX: number;
    let maxX: number;
    let minY: number;
    let maxY: number;
    if (pts.length >= 2 && !fixedView) {
      minX = Math.min(...pts.map((p) => p[0]));
      maxX = Math.max(...pts.map((p) => p[0]));
      minY = Math.min(...pts.map((p) => mercY(p[1])));
      maxY = Math.max(...pts.map((p) => mercY(p[1])));
    } else {
      const c = fixedView ? center : (pts[0] ?? center);
      const spanDeg = (360 / 2 ** zoom) * (size.w / 256);
      minX = c[0] - spanDeg / 2;
      maxX = c[0] + spanDeg / 2;
      const spanY = ((spanDeg * Math.PI) / 180) * (size.h / size.w);
      minY = mercY(c[1]) - spanY / 2;
      maxY = mercY(c[1]) + spanY / 2;
    }
    const pad = Math.min(70, size.w * 0.14, size.h * 0.14);
    const usableH = Math.max(80, size.h - bottomInset);
    const sx = (size.w - pad * 2) / Math.max(1e-9, ((maxX - minX) * Math.PI) / 180);
    const sy = (usableH - pad * 2) / Math.max(1e-9, maxY - minY);
    const s = Math.min(sx, sy);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const toPx = (p: LngLat): [number, number] => [
      size.w / 2 + ((p[0] - cx) * Math.PI * s) / 180,
      usableH / 2 - (mercY(p[1]) - cy) * s,
    ];
    const toLngLat = (x: number, y: number): LngLat => [cx + ((x - size.w / 2) * 180) / (Math.PI * s), invMercY(cy - (y - usableH / 2) / s)];
    return { toPx, toLngLat };
  }, [routes, waypoints, hazards, car, center, zoom, size, bottomInset, fixedView]);

  const path = (coords: LngLat[]) =>
    coords.map((c, i) => {
      const [x, y] = view.toPx(c);
      return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join('');

  const chevron = chevronFC(car, 40).features[0];

  // Where the current press started. Recorded on press-in because on the web a
  // long-press fires from a timer, after the browser has cleared the event.
  const pressAt = useRef<LngLat | null>(null);
  const locate = (e: GestureResponderEvent): LngLat | null => {
    const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; clientX?: number; clientY?: number };
    let x = ne.locationX;
    let y = ne.locationY;
    // Mouse clicks on the web carry client coordinates instead.
    if ((typeof x !== 'number' || Number.isNaN(x)) && typeof ne.clientX === 'number') {
      const rect = (e.currentTarget as unknown as HTMLElement).getBoundingClientRect();
      x = ne.clientX - rect.left;
      y = (ne.clientY ?? 0) - rect.top;
    }
    return typeof x === 'number' && typeof y === 'number' ? view.toLngLat(x, y) : null;
  };
  const fire = (cb?: (c: LngLat) => void) => {
    if (cb && pressAt.current) cb(pressAt.current);
  };
  // A tap on (or very near) a hazard opens it instead of tapping the map.
  const tap = () => {
    const at = pressAt.current;
    if (at && onHazardPress) {
      const [px, py] = view.toPx(at);
      const hit = hazards.find((h) => {
        const [x, y] = view.toPx(h.coord);
        return Math.hypot(x - px, y - py) < 22;
      });
      if (hit) return onHazardPress(hit.id);
    }
    fire(onPress);
  };

  return (
    <View style={[styles.fill, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <LinearGradient colors={['#0B1220', '#070A11', '#05070B']} style={StyleSheet.absoluteFill} />
      <Pressable
        style={StyleSheet.absoluteFill}
        disabled={!onPress && !onLongPress && !onHazardPress}
        onPressIn={(e) => {
          pressAt.current = locate(e);
        }}
        onPress={tap}
        onLongPress={() => fire(onLongPress)}>
        <Svg width={size.w} height={size.h}>
          <G opacity={0.5}>
            {Array.from({ length: 24 }, (_, i) => (
              <Line key={`v${i}`} x1={i * 40} y1={0} x2={i * 40} y2={size.h} stroke="rgba(120,150,200,0.07)" strokeWidth={1} />
            ))}
            {Array.from({ length: 40 }, (_, i) => (
              <Line key={`h${i}`} x1={0} y1={i * 40} x2={size.w} y2={i * 40} stroke="rgba(120,150,200,0.07)" strokeWidth={1} />
            ))}
          </G>
          {routes.map((r) => (
            <G key={r.id} opacity={r.active === false ? 0.55 : 1}>
              <Path d={path(r.coords)} stroke={hsl(r.hue ?? 215, 95, 62, 0.25)} strokeWidth={16} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <Path d={path(r.coords)} stroke="#0A1430" strokeWidth={9} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <Path d={path(r.coords)} stroke={hsl(r.hue ?? 215, 95, 62)} strokeWidth={4.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </G>
          ))}
          {gates.map((g) => {
            const [ax, ay] = view.toPx(g.a);
            const [bx, by] = view.toPx(g.b);
            return <Line key={g.id} x1={ax} y1={ay} x2={bx} y2={by} stroke={gateColor(g)} strokeWidth={5} strokeLinecap="round" />;
          })}
          {waypoints.map((w, i) => {
            const [x, y] = view.toPx(w);
            const fill = i === 0 ? colors.go : i === waypoints.length - 1 && waypoints.length > 1 ? colors.stop : '#FFFFFF';
            return <Circle key={i} cx={x} cy={y} r={i === 0 || i === waypoints.length - 1 ? 9 : 6} fill={fill} stroke="#0A1430" strokeWidth={3} />;
          })}
          {hazards.map((h) => {
            const [x, y] = view.toPx(h.coord);
            const look = hazardLook(h);
            return (
              <G key={h.id} opacity={look.opacity}>
                <Circle cx={x} cy={y} r={14} fill={colors.warn} opacity={0.22} />
                <Circle cx={x} cy={y} r={8} fill={colors.warn} stroke={look.stroke} strokeWidth={2} />
                <SvgText x={x} y={y + 4} fontSize={11} fontWeight="bold" fill="#2A1700" textAnchor="middle">
                  {look.mark}
                </SvgText>
              </G>
            );
          })}
          {chevron && chevron.geometry.type === 'Polygon' ? (
            <Polygon
              points={chevron.geometry.coordinates[0].map((c) => view.toPx(c as LngLat).join(',')).join(' ')}
              fill={colors.accent}
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          ) : null}
        </Svg>
      </Pressable>
      <View pointerEvents="none" style={[styles.notice, { bottom: bottomInset + 10 }]}>
        <Txt variant="label" color={colors.textFaint} style={{ fontSize: 9, letterSpacing: 1 }}>
          {Platform.OS === 'web' ? 'Map preview · 3D map renders on iOS & Android' : 'Add EXPO_PUBLIC_MAPBOX_TOKEN for the 3D map'}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  notice: { position: 'absolute', left: 12, right: 12, alignItems: 'flex-start' },
});
