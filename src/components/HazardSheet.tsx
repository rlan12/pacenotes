import { TriangleAlert, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HAZARD_LABELS } from '@/core/callouts';
import type { HazardType } from '@/core/types';
import { haptics } from '@/services/haptics';
import { colors, radius, space } from '@/theme';
import { motion } from '@/theme/motion';

import { Glass } from './Glass';
import { IconButton } from './Pressables';
import { Txt } from './Txt';

const TYPES: HazardType[] = ['bump', 'pothole', 'gravel', 'debris', 'water', 'crest', 'narrow', 'spotter', 'other'];

const HINTS: Record<HazardType, string> = {
  bump: 'Lasts 90 days',
  pothole: 'Lasts 30 days',
  gravel: 'Lasts 3 days',
  debris: 'Lasts 12 hours',
  water: 'Lasts 12 hours',
  crest: 'Permanent',
  narrow: 'Permanent',
  spotter: 'Marshal point · 6 h',
  other: 'Lasts 24 hours',
};

/** Large-target picker for reporting a road hazard at a location. */
export function HazardSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (type: HazardType) => void;
}) {
  const insets = useSafeAreaInsets();
  // Three equal columns, sized from the measured row so gaps never force a wrap.
  const [gridWidth, setGridWidth] = useState(0);
  const cellWidth = gridWidth > 0 ? Math.floor((gridWidth - space.xs * 2) / 3) : undefined;
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      {visible ? (
        <Animated.View entering={motion.scrimIn} style={styles.scrim}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <Animated.View entering={motion.sheetIn} style={{ paddingBottom: insets.bottom + space.sm, paddingHorizontal: space.sm }}>
            <Glass strong radius={radius.xl} style={styles.sheet}>
              <View style={styles.header}>
                <View style={styles.headerTitle}>
                  <TriangleAlert size={20} color={colors.warn} strokeWidth={2.4} />
                  <Txt variant="headline">Report a hazard</Txt>
                </View>
                <IconButton icon={X} size={38} onPress={onClose} accessibilityLabel="Close" />
              </View>
              <Txt variant="caption" style={{ marginBottom: space.sm }}>
                Drivers on this road hear it called out before they reach it.
              </Txt>
              <View style={styles.grid} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
                {TYPES.map((t) => (
                  <Pressable
                    key={t}
                    accessibilityRole="button"
                    onPress={() => {
                      haptics.warning();
                      onPick(t);
                    }}
                    style={({ pressed }) => [styles.cell, { width: cellWidth }, pressed && { backgroundColor: 'rgba(255,181,71,0.18)', transform: [{ scale: 0.97 }] }]}>
                    <Txt variant="bodyStrong">{HAZARD_LABELS[t]}</Txt>
                    <Txt variant="caption" color={colors.textFaint} style={{ fontSize: 11 }}>
                      {HINTS[t]}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            </Glass>
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { padding: space.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xs },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  cell: {
    minHeight: 68,
    borderRadius: radius.md,
    padding: space.sm,
    justifyContent: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.stroke,
  },
});
