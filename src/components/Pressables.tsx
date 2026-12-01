import { LinearGradient } from 'expo-linear-gradient';
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from '@/services/haptics';
import { colors, glow, gradients, radius, space, spring } from '@/theme';

import { Glass } from './Glass';
import { Txt } from './Txt';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/* -------------------------------------------------------------------------- */
/* TiltCard: tilts toward your finger in 3D and springs back on release.      */
/* -------------------------------------------------------------------------- */

export type TiltCardProps = {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Maximum tilt in degrees. */
  maxTilt?: number;
  disabled?: boolean;
};

export function TiltCard({ children, onPress, style, maxTilt = 9, disabled }: TiltCardProps) {
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const pressed = useSharedValue(0);
  // Layout is only needed in the JS press handler, so a ref is enough.
  const size = useRef({ w: 1, h: 1 });

  const onLayout = (e: LayoutChangeEvent) => {
    size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
  };

  const onPressIn = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    const nx = Math.max(-1, Math.min(1, (locationX / size.current.w) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, (locationY / size.current.h) * 2 - 1));
    ry.set(withSpring(nx * maxTilt, spring.snappy));
    rx.set(withSpring(-ny * maxTilt, spring.snappy));
    pressed.set(withSpring(1, spring.snappy));
    haptics.tap();
  };

  const onPressOut = () => {
    rx.set(withSpring(0, spring.bouncy));
    ry.set(withSpring(0, spring.bouncy));
    pressed.set(withSpring(0, spring.bouncy));
  };

  const animated = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateX: `${rx.value}deg` },
      { rotateY: `${ry.value}deg` },
      { scale: interpolate(pressed.value, [0, 1], [1, 0.975]) },
    ],
  }));

  const sheen = useAnimatedStyle(() => ({
    opacity: interpolate(pressed.value, [0, 1], [0, 0.18]),
    transform: [{ translateX: ry.value * 6 }, { translateY: -rx.value * 6 }],
  }));

  return (
    <AnimatedPressable
      disabled={disabled}
      onLayout={onLayout}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={onPress}
      style={[animated, style]}>
      {children}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.sheenWrap, sheen]}>
        <LinearGradient
          colors={['rgba(255,255,255,0.9)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 0.8 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </AnimatedPressable>
  );
}

/* -------------------------------------------------------------------------- */
/* Primary button: gradient body, light sweep, and a physical press depth.    */
/* -------------------------------------------------------------------------- */

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  icon?: LucideIcon;
  variant?: 'primary' | 'go' | 'stop' | 'glass';
  size?: 'md' | 'lg';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Plays a slow light sweep across the button to draw attention. */
  shimmer?: boolean;
};

export function Button({
  label,
  onPress,
  icon: Icon,
  variant = 'primary',
  size = 'md',
  disabled,
  style,
  shimmer,
}: ButtonProps) {
  const press = useSharedValue(0);
  const sweep = useSharedValue(-1);
  const [width, setWidth] = useState(240);

  useEffect(() => {
    if (!shimmer || disabled) return;
    sweep.set(
      withRepeat(
        withSequence(withTiming(-1, { duration: 0 }), withTiming(1.4, { duration: 1600, easing: Easing.inOut(Easing.cubic) }), withTiming(1.4, { duration: 1400 })),
        -1,
      ),
    );
    return () => cancelAnimation(sweep);
  }, [shimmer, disabled, sweep]);

  const body = useAnimatedStyle(() => ({
    transform: [{ translateY: press.value * 3 }, { scale: 1 - press.value * 0.02 }],
  }));
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweep.value * width }, { skewX: '-20deg' }],
  }));

  const fill =
    variant === 'go' ? gradients.go : variant === 'stop' ? gradients.stop : variant === 'glass' ? null : gradients.accent;
  const height = size === 'lg' ? 60 : 50;
  const textColor = variant === 'go' ? '#03140D' : colors.text;
  const glowColor = variant === 'go' ? 'rgba(46,230,166,0.45)' : variant === 'stop' ? 'rgba(255,77,94,0.45)' : colors.accentGlow;

  return (
    <AnimatedPressable
      disabled={disabled}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPressIn={() => {
        press.set(withSpring(1, spring.snappy));
        haptics.press();
      }}
      onPressOut={() => {
        press.set(withSpring(0, spring.bouncy));
      }}
      onPress={onPress}
      style={[{ opacity: disabled ? 0.45 : 1 }, body, style]}>
      <View style={[{ borderRadius: height / 2 }, fill ? { backgroundColor: fill[Math.floor(fill.length / 2)] } : null, fill && !disabled ? glow(glowColor, 22) : null]}>
        {fill ? (
          <LinearGradient
            colors={fill}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.btn, { height, borderRadius: height / 2 }]}>
            <View style={[styles.btnBevel, { borderRadius: height / 2 }]} />
            <Animated.View pointerEvents="none" style={[styles.sweep, sweepStyle]} />
            <ButtonContent label={label} Icon={Icon} color={textColor} size={size} />
          </LinearGradient>
        ) : (
          <Glass radius={height / 2} style={[styles.btn, { height }]}>
            <ButtonContent label={label} Icon={Icon} color={colors.text} size={size} />
          </Glass>
        )}
      </View>
    </AnimatedPressable>
  );
}

function ButtonContent({ label, Icon, color, size }: { label: string; Icon?: LucideIcon; color: string; size: 'md' | 'lg' }) {
  return (
    <View style={styles.btnContent}>
      {Icon ? <Icon size={size === 'lg' ? 22 : 18} color={color} strokeWidth={2.4} /> : null}
      <Txt variant="headline" color={color} numberOfLines={1} style={{ fontSize: size === 'lg' ? 18 : 16 }}>
        {label}
      </Txt>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Round glass icon button for map controls.                                  */
/* -------------------------------------------------------------------------- */

export function IconButton({
  icon: Icon,
  onPress,
  size = 48,
  active,
  color,
  style,
  accessibilityLabel,
}: {
  icon: LucideIcon;
  onPress?: () => void;
  size?: number;
  active?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
}) {
  const press = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.08 }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => {
        press.set(withSpring(1, spring.snappy));
        haptics.tap();
      }}
      onPressOut={() => press.set(withSpring(0, spring.bouncy))}
      onPress={onPress}
      style={[animated, style]}>
      <Glass radius={size / 2} tint={active ? 'rgba(61,139,255,0.35)' : undefined} style={{ width: size, height: size }}>
        <View style={styles.center}>
          <Icon size={size * 0.42} color={color ?? (active ? '#CFE2FF' : colors.text)} strokeWidth={2.2} />
        </View>
      </Glass>
    </AnimatedPressable>
  );
}

/* -------------------------------------------------------------------------- */
/* Hold to confirm: for deliberate actions such as accepting the agreement.   */
/* -------------------------------------------------------------------------- */

export function HoldToConfirm({
  label,
  holdingLabel = 'Keep holding…',
  onConfirm,
  durationMs = 1400,
  disabled,
  variant = 'primary',
}: {
  label: string;
  holdingLabel?: string;
  onConfirm: () => void;
  durationMs?: number;
  disabled?: boolean;
  variant?: 'primary' | 'go';
}) {
  const progress = useSharedValue(0);
  const [holding, setHolding] = useState(false);
  const [width, setWidth] = useState(300);

  const done = () => {
    haptics.success();
    setHolding(false);
    onConfirm();
  };

  const start = () => {
    if (disabled) return;
    setHolding(true);
    haptics.press();
    progress.set(
      withTiming(1, { duration: durationMs * (1 - progress.get()), easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(done);
      }),
    );
  };

  const cancel = () => {
    setHolding(false);
    cancelAnimation(progress);
    progress.set(withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) }));
  };

  const fill = useAnimatedStyle(() => ({ width: progress.value * width }));
  const body = useAnimatedStyle(() => ({ transform: [{ scale: 1 - progress.value * 0.03 }] }));

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityHint="Press and hold to confirm"
      disabled={disabled}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPressIn={start}
      onPressOut={cancel}
      style={[body, { opacity: disabled ? 0.4 : 1 }]}>
      <Glass radius={30} strong style={styles.hold}>
        <Animated.View style={[styles.holdFill, fill]}>
          <LinearGradient
            colors={variant === 'go' ? gradients.go : gradients.accent}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[StyleSheet.absoluteFill, { width }]}
          />
        </Animated.View>
        <View style={styles.center}>
          <Txt variant="headline">{holding ? holdingLabel : label}</Txt>
        </View>
      </Glass>
    </AnimatedPressable>
  );
}

/* -------------------------------------------------------------------------- */
/* Segmented control with a sliding glass thumb.                              */
/* -------------------------------------------------------------------------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const x = useSharedValue(index);
  useEffect(() => {
    x.set(withSpring(index, spring.snappy));
  }, [index, x]);
  const seg = width / options.length;
  const thumb = useAnimatedStyle(() => ({ width: seg - 6, transform: [{ translateX: 3 + x.value * seg }] }));
  return (
    <View style={styles.segment} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Animated.View style={[styles.segmentThumb, thumb]}>
          <LinearGradient colors={['#2A3346', '#1C2433']} style={[StyleSheet.absoluteFill, { borderRadius: radius.sm }]} />
        </Animated.View>
      ) : null}
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          style={styles.segmentItem}
          onPress={() => {
            haptics.select();
            onChange(o.value);
          }}>
          <Txt variant="caption" color={o.value === value ? colors.text : colors.textDim}>
            {o.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

export function Chip({ label, color = colors.textDim, icon: Icon }: { label: string; color?: string; icon?: LucideIcon }) {
  return (
    <View style={styles.chip}>
      {Icon ? <Icon size={13} color={color} strokeWidth={2.4} /> : null}
      <Txt variant="caption" color={color} style={{ fontSize: 12 }}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheenWrap: { borderRadius: radius.lg, overflow: 'hidden' },
  btn: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: space.md },
  btnBevel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    borderBottomColor: 'rgba(0,0,0,0.25)',
  },
  btnContent: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  sweep: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    width: 60,
    left: 0,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  hold: { height: 60, justifyContent: 'center' },
  holdFill: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  segment: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: radius.sm + 3,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.stroke,
  },
  segmentThumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
  },
  segmentItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 9 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.stroke,
  },
});
