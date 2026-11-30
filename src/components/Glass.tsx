import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, gradients, radius as radii } from '@/theme';

const liquidGlass = Platform.OS === 'ios' && safeLiquidGlass();

function safeLiquidGlass() {
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

export type GlassProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** Stronger, more opaque material for panels with dense content. */
  strong?: boolean;
  /** Tints the glass, e.g. for a destructive or "live" state. */
  tint?: string;
  /** Draws the bright top-edge highlight that sells the 3D bevel. */
  bevel?: boolean;
};

/**
 * Frosted glass panel. Uses Apple's Liquid Glass on iOS 26+, a system blur on
 * older iOS and the web, and a near-opaque surface on Android, where blurring
 * a live map view is expensive and inconsistent across devices.
 */
export function Glass({ children, style, radius = radii.lg, strong, tint, bevel = true }: GlassProps) {
  const shape = { borderRadius: radius, overflow: 'hidden' as const };
  let material: ReactNode;
  if (liquidGlass) {
    material = (
      <GlassView
        style={StyleSheet.absoluteFill}
        glassEffectStyle="regular"
        colorScheme="dark"
        tintColor={tint ?? (strong ? 'rgba(10,14,21,0.55)' : 'rgba(10,14,21,0.25)')}
      />
    );
  } else if (Platform.OS === 'android') {
    material = <View style={[StyleSheet.absoluteFill, { backgroundColor: strong ? '#111622F2' : '#111622E6' }]} />;
  } else {
    material = (
      <>
        <BlurView style={StyleSheet.absoluteFill} intensity={strong ? 60 : 40} tint="dark" />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: strong ? 'rgba(12,16,23,0.72)' : 'rgba(12,16,23,0.5)' }]} />
      </>
    );
  }
  return (
    <View style={[shape, styles.border, style]}>
      {material}
      {tint && !liquidGlass ? <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null}
      {bevel ? (
        <LinearGradient
          pointerEvents="none"
          colors={gradients.surface}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.6 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  border: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
  },
});
