import { useEffect, useMemo, useState } from 'react';
import { PanResponder, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useDerivedValue,
  useSharedValue,
  withDecay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { localFrame, resample, lineLength } from '@/core/geo';
import type { LngLat } from '@/core/types';
import { colors, hsl } from '@/theme';

const APath = Animated.createAnimatedComponent(Path);
const ACircle = Animated.createAnimatedComponent(Circle);

/** Route reduced to ~N points in a unit square centred on the origin. */
export function unitShape(route: LngLat[], maxPoints = 140): { xs: number[]; ys: number[] } {
  if (route.length < 2) return { xs: [0, 0], ys: [0, 0] };
  const spacing = Math.max(2, lineLength(route) / maxPoints);
  const pts = resample(route, spacing);
  const frame = localFrame(pts[0]);
  const xy = pts.map((p) => frame.toXY(p));
  // Normalise by the furthest point from the centre so the shape stays
  // inside the unit circle at every rotation angle.
  let cx = 0;
  let cy = 0;
  for (const [x, y] of xy) {
    cx += x;
    cy += y;
  }
  cx /= xy.length;
  cy /= xy.length;
  let half = 1;
  for (const [x, y] of xy) half = Math.max(half, Math.hypot(x - cx, y - cy));
  return { xs: xy.map(([x]) => (x - cx) / half), ys: xy.map(([, y]) => (y - cy) / half) };
}

export type Track3DProps = {
  route: LngLat[];
  size?: number;
  height?: number;
  hue?: number;
  /** Seconds per full revolution. 0 disables auto-rotation. */
  spinSeconds?: number;
  /** Camera tilt from top-down, degrees. */
  pitch?: number;
  interactive?: boolean;
  /** Draws the route progressively on mount. */
  drawIn?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * The track as a floating 3D ribbon over a perspective grid, drawn with SVG
 * and projected on the UI thread every frame. Drag sideways to spin it.
 */
export function Track3D({
  route,
  size = 300,
  height,
  hue = 215,
  spinSeconds = 28,
  pitch = 58,
  interactive = true,
  drawIn = true,
  style,
}: Track3DProps) {
  const h = height ?? size * 0.78;
  const { xs, ys } = useMemo(() => unitShape(route), [route]);
  const yaw = useSharedValue(0);
  const drag = useSharedValue(0);
  const reveal = useSharedValue(drawIn ? 0 : 1);
  const lift = useSharedValue(drawIn ? 0 : 1);

  useEffect(() => {
    if (spinSeconds > 0) {
      yaw.value = withRepeat(withTiming(Math.PI * 2, { duration: spinSeconds * 1000, easing: Easing.linear }), -1, false);
    }
    if (drawIn) {
      reveal.value = withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.cubic) });
      lift.value = withTiming(1, { duration: 1400, easing: Easing.out(Easing.back(1.4)) });
    }
    return () => cancelAnimation(yaw);
  }, [spinSeconds, drawIn, yaw, reveal, lift]);

  const dragBase = useSharedValue(0);
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => interactive && Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        cancelAnimation(drag);
        dragBase.value = drag.value;
      },
      onPanResponderMove: (_, g) => {
        drag.value = dragBase.value + g.dx * 0.012;
      },
      onPanResponderRelease: (_, g) => {
        drag.value = withDecay({ velocity: g.vx * 2.2, deceleration: 0.996 });
      },
    }),
  );

  const scale = size * 0.4;
  const cx = size / 2;
  const cy = h * 0.52;
  const pitchRad = (pitch * Math.PI) / 180;
  const elev = 0.16; // ribbon height above the ground plane, unit space
  const n = xs.length;

  // Projects a unit-space point to screen space for the current rotation.
  const frame = useDerivedValue(() => {
    const a = yaw.value + drag.value;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const sinP = Math.sin(pitchRad);
    const cosP = Math.cos(pitchRad);
    const lifted = elev * lift.value;
    const ground: number[] = new Array(n * 2);
    const top: number[] = new Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = xs[i] * cosA - ys[i] * sinA;
      const y = xs[i] * sinA + ys[i] * cosA;
      // y > 0 is "away" from the camera.
      const depth = y * cosP;
      const persp = 3.2 / (3.2 + depth);
      ground[i * 2] = cx + x * scale * persp;
      ground[i * 2 + 1] = cy - y * sinP * scale * persp;
      top[i * 2] = ground[i * 2];
      top[i * 2 + 1] = cy - (y * sinP + lifted * cosP) * scale * persp;
    }
    return { ground, top, cosA, sinA, sinP, cosP };
  });

  const toPath = (pts: number[], count: number) => {
    'worklet';
    if (count < 2) return 'M0 0';
    let d = `M${pts[0].toFixed(1)} ${pts[1].toFixed(1)}`;
    for (let i = 1; i < count; i++) d += `L${pts[i * 2].toFixed(1)} ${pts[i * 2 + 1].toFixed(1)}`;
    return d;
  };

  const ribbonProps = useAnimatedProps(() => ({ d: toPath(frame.value.top, Math.max(2, Math.round(n * reveal.value))) }));
  const shadowProps = useAnimatedProps(() => ({
    d: toPath(frame.value.ground, Math.max(2, Math.round(n * reveal.value))),
  }));
  const curtainProps = useAnimatedProps(() => {
    const { ground, top } = frame.value;
    const count = Math.round(n * reveal.value);
    let d = '';
    for (let i = 0; i < count; i += 2) {
      d += `M${ground[i * 2].toFixed(1)} ${ground[i * 2 + 1].toFixed(1)}L${top[i * 2].toFixed(1)} ${top[i * 2 + 1].toFixed(1)}`;
    }
    return { d: d || 'M0 0' };
  });
  const gridProps = useAnimatedProps(() => {
    const { cosA, sinA, sinP, cosP } = frame.value;
    const project = (ux: number, uy: number) => {
      const x = ux * cosA - uy * sinA;
      const y = ux * sinA + uy * cosA;
      const persp = 3.2 / (3.2 + y * cosP);
      return `${(cx + x * scale * persp).toFixed(1)} ${(cy - y * sinP * scale * persp).toFixed(1)}`;
    };
    let d = '';
    const ext = 1.3;
    for (let k = -4; k <= 4; k++) {
      const t = (k / 4) * ext;
      d += `M${project(t, -ext)}L${project(t, ext)}M${project(-ext, t)}L${project(ext, t)}`;
    }
    return { d };
  });
  const startProps = useAnimatedProps(() => ({ cx: frame.value.top[0], cy: frame.value.top[1] }));
  const endProps = useAnimatedProps(() => {
    const i = Math.max(1, Math.round((n - 1) * reveal.value));
    return { cx: frame.value.top[i * 2], cy: frame.value.top[i * 2 + 1] };
  });

  const c1 = hsl(hue, 95, 64);
  const c2 = hsl((hue + 50) % 360, 90, 66);

  return (
    <View style={[{ width: size, height: h }, style]} {...(interactive ? pan.panHandlers : {})}>
      <Svg width={size} height={h}>
        <Defs>
          <LinearGradient id="ribbon" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c1} />
            <Stop offset="1" stopColor={c2} />
          </LinearGradient>
          <RadialGradient id="floor" cx="50%" cy="55%" r="50%">
            <Stop offset="0" stopColor={c1} stopOpacity={0.22} />
            <Stop offset="1" stopColor={c1} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={cx} cy={cy} r={size * 0.48} fill="url(#floor)" />
        <APath animatedProps={gridProps} stroke="rgba(255,255,255,0.07)" strokeWidth={1} fill="none" />
        <APath animatedProps={shadowProps} stroke="rgba(0,0,0,0.55)" strokeWidth={7} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <APath animatedProps={curtainProps} stroke={c1} strokeOpacity={0.16} strokeWidth={1.2} fill="none" />
        <APath animatedProps={ribbonProps} stroke={c1} strokeOpacity={0.28} strokeWidth={11} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <APath animatedProps={ribbonProps} stroke="url(#ribbon)" strokeWidth={4} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <APath animatedProps={ribbonProps} stroke="rgba(255,255,255,0.65)" strokeWidth={1} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <ACircle animatedProps={startProps} r={6} fill={colors.go} stroke="#03140D" strokeWidth={2} />
        <ACircle animatedProps={endProps} r={6} fill={colors.stop} stroke="#1A0408" strokeWidth={2} />
      </Svg>
    </View>
  );
}
