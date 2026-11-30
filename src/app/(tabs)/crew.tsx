import { LinearGradient } from 'expo-linear-gradient';
import { MapPinned, Mic, Radio, UserPlus } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop } from '@/components/Graphics';
import { Chip } from '@/components/Pressables';
import { TAB_BAR_HEIGHT } from '@/components/TabBar';
import { Toggle } from '@/components/Toggle';
import { Txt } from '@/components/Txt';
import { hasBackend } from '@/services/config';
import { haptics } from '@/services/haptics';
import { useApp } from '@/state/store';
import { colors, elevation, space, spring } from '@/theme';

/**
 * Crew: the push-to-talk channel and opt-in live locations. The UI and the
 * privacy setting are in place; the voice and location transport (LiveKit
 * and Supabase Realtime) connect in the next build phase.
 */
export default function CrewScreen() {
  const insets = useSafeAreaInsets();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);

  return (
    <View style={styles.root}>
      <Backdrop hue={160} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + space.lg,
          paddingBottom: TAB_BAR_HEIGHT + insets.bottom + space.xxl,
          paddingHorizontal: space.md,
          gap: space.md,
        }}>
        <Animated.View entering={FadeInDown.duration(500)}>
          <Txt variant="label">Car to car</Txt>
          <Txt variant="hero" style={{ fontSize: 34, lineHeight: 40 }}>
            Crew
          </Txt>
          <Txt variant="caption">Talk between cars and spotters, and see where everyone is on the stage.</Txt>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(100)}>
          <Glass strong style={styles.radioCard}>
            <View style={styles.radioHeader}>
              <Radio size={18} color={colors.go} />
              <Txt variant="headline" style={{ flex: 1 }}>
                Channel
              </Txt>
              <Chip label="Not connected" color={colors.textFaint} />
            </View>
            <PushToTalk />
            <Txt variant="caption" align="center" color={colors.textFaint}>
              Push-to-talk voice arrives with crew accounts. Map it to a steering-wheel or Bluetooth button so hands stay on the
              wheel.
            </Txt>
          </Glass>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(200)}>
          <Glass strong style={styles.row}>
            <MapPinned size={20} color={colors.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong">Share my live location</Txt>
              <Txt variant="caption" style={{ fontSize: 12 }}>
                Only with your crew, only during a session. Off by default.
              </Txt>
            </View>
            <Toggle
              value={settings.shareLiveLocation}
              onChange={(v) => updateSettings({ shareLiveLocation: v })}
              accessibilityLabel="Share my live location with my crew"
            />
          </Glass>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(300)}>
          <Glass strong style={styles.row}>
            <UserPlus size={20} color={colors.violet} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong">Invite friends</Txt>
              <Txt variant="caption" style={{ fontSize: 12 }}>
                {hasBackend ? 'Share your crew code with drivers and spotters.' : 'Needs the backend connected (see README).'}
              </Txt>
            </View>
          </Glass>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function PushToTalk() {
  const press = useSharedValue(0);
  const ring = useSharedValue(0);
  useEffect(() => {
    ring.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1, false));
  }, [ring]);
  const button = useAnimatedStyle(() => ({
    transform: [{ perspective: 600 }, { rotateX: `${press.value * 14}deg` }, { translateY: press.value * 6 }, { scale: 1 - press.value * 0.04 }],
  }));
  const pulse = useAnimatedStyle(() => ({ opacity: 0.35 * (1 - ring.value), transform: [{ scale: 1 + ring.value * 0.35 }] }));
  return (
    <View style={styles.pttWrap}>
      <Animated.View style={[styles.pulse, pulse]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Push to talk (not connected)"
        onPressIn={() => {
          press.set(withSpring(1, spring.snappy));
          haptics.press();
        }}
        onPressOut={() => press.set(withSpring(0, spring.bouncy))}>
        <Animated.View style={[styles.ptt, { backgroundColor: '#141A26' }, elevation(3), button]}>
          <LinearGradient colors={['#2B3446', '#141A26']} start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }} style={styles.pttFace}>
            <View style={styles.pttBevel} />
            <Mic size={40} color={colors.textDim} strokeWidth={2} />
            <Txt variant="label" color={colors.textDim}>
              Hold to talk
            </Txt>
          </LinearGradient>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  radioCard: { padding: space.md, gap: space.md },
  radioHeader: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  pttWrap: { alignItems: 'center', justifyContent: 'center', height: 220 },
  pulse: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 2, borderColor: colors.go },
  ptt: { width: 168, height: 168, borderRadius: 84 },
  pttFace: { flex: 1, borderRadius: 84, alignItems: 'center', justifyContent: 'center', gap: 6, overflow: 'hidden' },
  pttBevel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 84,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.16)',
    borderBottomColor: 'rgba(0,0,0,0.5)',
  },
});
