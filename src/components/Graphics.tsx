import { LinearGradient as ExpoGradient } from 'expo-linear-gradient';
import { useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import { formatTime } from '@/core/format';
import type { PaceNote, LngLat } from '@/core/types';
import { colors, gradients, hsl, radius, space, spring } from '@/theme';

import { unitShape } from './Track3D';
import { Txt } from './Txt';

const APath = Animated.createAnimatedComponent(Path);

/* -------------------------------------------------------------------------- */
/* RouteThumb: the route drawn on a tilted plane with a light running along.  */
/* -------------------------------------------------------------------------- */

export function RouteThumb({
  route,
  hue = 215,
  width = 120,
  height = 90,
  animate = true,
}: {
  route: LngLat[];
  hue?: number;
  width?: number;
  height?: number;
  animate?: boolean;
}) {
  const { d, length } = useMemo(() => {
    const { xs, ys } = unitShape(route, 80);
    const s = Math.min(width, height * 1.4) * 0.42;
    let len = 0;
    let path = '';
    for (let i = 0; i < xs.length; i++) {
      // Squash vertically and skew slightly: a cheap oblique 3D plane.
      const px = width / 2 + xs[i] * s + ys[i] * s * 0.18;
      const py = height / 2 - ys[i] * s * 0.62;
      if (i > 0) {
        const qx = width / 2 + xs[i - 1] * s + ys[i - 1] * s * 0.18;
        const qy = height / 2 - ys[i - 1] * s * 0.62;
        len += Math.hypot(px - qx, py - qy);
      }
      path += `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return { d: path, length: Math.max(1, len) };
  }, [route, width, height]);

  const dash = useSharedValue(0);
  useEffect(() => {
    if (animate) dash.value = withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.quad) }), -1, false);
  }, [animate, dash]);
  const runner = useAnimatedProps(() => ({ strokeDashoffset: -dash.value * length }));

  const c1 = hsl(hue, 95, 64);
  const c2 = hsl((hue + 50) % 360, 90, 66);
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={`thumb-${hue}`} x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={c1} />
          <Stop offset="1" stopColor={c2} />
        </LinearGradient>
      </Defs>
      <Path d={d} stroke="rgba(0,0,0,0.6)" strokeWidth={6} fill="none" strokeLinejoin="round" strokeLinecap="round" transform="translate(0 5)" />
      <Path d={d} stroke={`url(#thumb-${hue})`} strokeWidth={3} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {animate ? (
        <APath
          d={d}
          animatedProps={runner}
          stroke="#FFFFFF"
          strokeWidth={3}
          strokeDasharray={`14 ${length.toFixed(0)}`}
          fill="none"
          strokeLinecap="round"
        />
      ) : null}
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Podium: top three as 3D blocks that rise into place.                       */
/* -------------------------------------------------------------------------- */

export type PodiumEntry = { name: string; timeMs: number; isYou?: boolean };

export function Podium({ entries }: { entries: PodiumEntry[] }) {
  const order = [1, 0, 2]; // silver, gold, bronze
  const heights = [118, 150, 96];
  return (
    <View style={styles.podium}>
      {order.map((rank, column) => {
        const e = entries[rank];
        return (
          <PodiumBlock key={rank} rank={rank} entry={e} height={heights[column]} delay={[150, 0, 300][column]} />
        );
      })}
    </View>
  );
}

function PodiumBlock({ rank, entry, height, delay }: { rank: number; entry?: PodiumEntry; height: number; delay: number }) {
  const rise = useSharedValue(0);
  useEffect(() => {
    rise.value = withDelay(delay + 200, withSpring(1, spring.soft));
  }, [delay, rise]);
  const style = useAnimatedStyle(() => ({ height: height * rise.value, opacity: rise.value }));
  const label = useAnimatedStyle(() => ({ opacity: rise.value, transform: [{ translateY: (1 - rise.value) * 20 }] }));
  const fill = rank === 0 ? gradients.gold : rank === 1 ? gradients.silver : gradients.bronze;
  const tone = rank === 0 ? colors.gold : rank === 1 ? colors.silver : colors.bronze;
  return (
    <View style={styles.podiumCol}>
      <Animated.View style={[styles.podiumLabel, label]}>
        <Txt variant="caption" color={entry?.isYou ? colors.accent : colors.text} numberOfLines={1}>
          {entry ? entry.name : '—'}
        </Txt>
        <Txt variant="mono" color={tone} style={{ fontSize: 14 }}>
          {entry ? formatTime(entry.timeMs) : '--'}
        </Txt>
      </Animated.View>
      <Animated.View style={[styles.podiumBlock, style]}>
        {/* Top face, drawn in perspective to read as a 3D block. */}
        <View style={[styles.podiumTop, { backgroundColor: tone }]} />
        <ExpoGradient colors={fill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.podiumFront}>
          <ExpoGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)']} style={StyleSheet.absoluteFill} />
          <Txt variant="title" color="rgba(10,12,18,0.85)" style={{ fontSize: 30 }}>
            {rank + 1}
          </Txt>
        </ExpoGradient>
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* TurnGlyph: arrow bent to match the corner's direction and severity.        */
/* -------------------------------------------------------------------------- */

export function severity(note: PaceNote): number {
  switch (note.grade) {
    case 'hairpin':
      return 1;
    case 'square':
      return 0.85;
    case 'kink':
      return 0.12;
    default:
      return (7 - note.grade) / 7;
  }
}

export function TurnGlyph({ note, size = 64, color = colors.text }: { note: PaceNote; size?: number; color?: string }) {
  const s = severity(note);
  const dir = note.direction === 'left' ? -1 : 1;
  // Sweep from 20° (kink) to 200° (hairpin).
  const sweep = (20 + s * 180) * (Math.PI / 180);
  const r = size * (0.42 - s * 0.16);
  const startX = size / 2 + dir * -r * 0.15;
  const startY = size * 0.92;
  const steps = 24;
  const pts: [number, number][] = [];
  const straight = size * 0.28;
  for (let i = 0; i <= 4; i++) pts.push([startX, startY - (straight * i) / 4]);
  const cx = startX + dir * r;
  const cy = startY - straight;
  for (let i = 1; i <= steps; i++) {
    // Right turns run clockwise from the left of the centre, left turns the reverse.
    const ang = dir > 0 ? Math.PI - (sweep * i) / steps : (sweep * i) / steps;
    pts.push([cx + Math.cos(ang) * r, cy - Math.sin(ang) * r]);
  }
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const [ex, ey] = pts[pts.length - 1];
  const [px, py] = pts[pts.length - 3];
  const ang = Math.atan2(ey - py, ex - px);
  const head = size * 0.14;
  const arrow = `M${(ex - head * Math.cos(ang - 0.6)).toFixed(1)} ${(ey - head * Math.sin(ang - 0.6)).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${(ex - head * Math.cos(ang + 0.6)).toFixed(1)} ${(ey - head * Math.sin(ang + 0.6)).toFixed(1)}`;
  return (
    <Svg width={size} height={size}>
      <Path d={d} stroke={color} strokeWidth={size * 0.09} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d={arrow} stroke={color} strokeWidth={size * 0.09} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Colour for a corner grade: tight corners are hot, fast ones cool. */
export function gradeColor(note: PaceNote): string {
  const s = severity(note);
  if (s > 0.8) return colors.stop;
  if (s > 0.55) return colors.warn;
  if (s > 0.3) return colors.accent;
  return colors.go;
}

/* -------------------------------------------------------------------------- */
/* Ambient backdrop: slow drifting light orbs behind non-map screens.         */
/* -------------------------------------------------------------------------- */

export function Backdrop({ hue = 215, style }: { hue?: number; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(
      withSequence(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 9000, easing: Easing.inOut(Easing.sin) })),
      -1,
    );
  }, [t]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: -40 + t.value * 80 }, { translateY: t.value * 30 }] }));
  const b = useAnimatedStyle(() => ({ transform: [{ translateX: 30 - t.value * 60 }, { translateY: -t.value * 40 }] }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, overflow: 'hidden' }, style]}>
      <Animated.View style={[styles.orb, { top: -260, left: -220 }, a]}>
        <Orb color={hsl(hue, 90, 55)} opacity={0.32} />
      </Animated.View>
      <Animated.View style={[styles.orb, { top: 160, right: -300 }, b]}>
        <Orb color={hsl((hue + 60) % 360, 85, 60)} opacity={0.2} />
      </Animated.View>
      <ExpoGradient colors={['rgba(5,7,11,0)', colors.bg]} start={{ x: 0.5, y: 0.25 }} end={{ x: 0.5, y: 0.95 }} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Soft light source: a radial gradient that fades to nothing. */
function Orb({ color, opacity }: { color: string; opacity: number }) {
  return (
    <Svg width={ORB} height={ORB}>
      <Defs>
        <RadialGradient id={`orb-${color}`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={ORB / 2} cy={ORB / 2} r={ORB / 2} fill={`url(#orb-${color})`} />
    </Svg>
  );
}

const ORB = 620;

const styles = StyleSheet.create({
  podium: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: space.xs, paddingTop: space.md },
  podiumCol: { flex: 1, alignItems: 'stretch', maxWidth: 120 },
  podiumLabel: { alignItems: 'center', marginBottom: space.xs, gap: 2 },
  podiumBlock: { justifyContent: 'flex-end', overflow: 'visible' },
  podiumTop: {
    height: 14,
    marginHorizontal: 6,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    opacity: 0.9,
    transform: [{ perspective: 200 }, { rotateX: '55deg' }, { translateY: 5 }],
  },
  podiumFront: {
    flex: 1,
    borderTopLeftRadius: radius.xs,
    borderTopRightRadius: radius.xs,
    alignItems: 'center',
    paddingTop: space.sm,
    overflow: 'hidden',
  },
  orb: { position: 'absolute', width: ORB, height: ORB },
});
