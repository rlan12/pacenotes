import { ThumbsDown, ThumbsUp } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { HAZARD_LABELS } from '@/core/callouts';
import { HAZARD_RULES } from '@/core/hazardRules';
import type { Hazard, HazardVote } from '@/core/types';
import { haptics } from '@/services/haptics';
import { colors, radius, space } from '@/theme';
import { motion } from '@/theme/motion';

import { Glass } from '../Glass';
import { Txt } from '../Txt';

/**
 * "Pothole still there?" with two large buttons, shown briefly when you pass
 * another driver's unconfirmed report. Closes itself after a few seconds; no
 * answer counts as no vote.
 */
export function StillTherePrompt({ hazard, onAnswer, onDismiss }: { hazard: Hazard; onAnswer: (vote: HazardVote) => void; onDismiss: () => void }) {
  const left = useSharedValue(1);
  useEffect(() => {
    haptics.tap();
    left.set(withTiming(0, { duration: HAZARD_RULES.promptMs, easing: Easing.linear }));
    const t = setTimeout(onDismiss, HAZARD_RULES.promptMs);
    return () => clearTimeout(t);
    // One prompt per hazard; the parent remounts it with a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: left.value }] }));

  const answer = (vote: HazardVote) => {
    haptics.select();
    onAnswer(vote);
  };

  return (
    <Animated.View entering={motion.calloutIn} exiting={motion.calloutOut}>
      <Glass strong radius={radius.xl} style={styles.card}>
        <Txt variant="headline" align="center">
          {HAZARD_LABELS[hazard.type]} still there?
        </Txt>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Yes, still there"
            onPress={() => answer('confirm')}
            style={({ pressed }) => [styles.btn, styles.yes, pressed && styles.pressed]}>
            <ThumbsUp size={26} color={colors.go} strokeWidth={2.4} />
            <Txt variant="headline" color={colors.go}>
              Yes
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="No, it's gone"
            onPress={() => answer('clear')}
            style={({ pressed }) => [styles.btn, styles.gone, pressed && styles.pressed]}>
            <ThumbsDown size={26} color={colors.stop} strokeWidth={2.4} />
            <Txt variant="headline" color={colors.stop}>
              Gone
            </Txt>
          </Pressable>
        </View>
        <View style={styles.track}>
          <Animated.View style={[styles.fill, bar]} />
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  btn: {
    flex: 1,
    height: 72,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  yes: { backgroundColor: 'rgba(46,230,166,0.12)', borderColor: 'rgba(46,230,166,0.45)' },
  gone: { backgroundColor: 'rgba(255,77,94,0.12)', borderColor: 'rgba(255,77,94,0.45)' },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.85 },
  track: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, width: '100%', backgroundColor: colors.warn, transformOrigin: 'left' },
});
