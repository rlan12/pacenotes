import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { formatDistance, type Units } from '@/core/format';
import { formatCallDistance, noteLabel, type CalloutStyle } from '@/core/paceNotes';
import type { PaceNote } from '@/core/types';
import { haptics } from '@/services/haptics';
import { colors, space } from '@/theme';
import { motion } from '@/theme/motion';

import { Glass } from './Glass';
import { gradeColor, TurnGlyph } from './Graphics';
import { Txt } from './Txt';

/** How many calls show before "Show all". */
export const PACE_NOTE_PREVIEW = 15;

export function PaceNoteList({ notes, units, style = 'standard' }: { notes: PaceNote[]; units: Units; style?: CalloutStyle }) {
  const [expanded, setExpanded] = useState(false);
  const collapsible = notes.length > PACE_NOTE_PREVIEW;
  const shown = expanded || !collapsible ? notes : notes.slice(0, PACE_NOTE_PREVIEW);

  return (
    <Animated.View layout={motion.layout}>
      <Glass strong style={{ paddingVertical: space.xs }}>
        {notes.length === 0 ? (
          <Txt variant="caption" style={{ padding: space.md }}>
            This route is straight enough that there is nothing to call.
          </Txt>
        ) : (
          shown.map((n, i) => (
            <Animated.View
              key={n.id}
              entering={i >= PACE_NOTE_PREVIEW ? FadeIn.duration(220).delay(Math.min(i - PACE_NOTE_PREVIEW, 12) * 18) : undefined}
              exiting={i >= PACE_NOTE_PREVIEW ? FadeOut.duration(120) : undefined}
              style={[styles.row, i > 0 && styles.divider]}>
              <View style={[styles.glyph, { backgroundColor: `${gradeColor(n)}22` }]}>
                <TurnGlyph note={n} size={30} color={gradeColor(n)} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">
                  {noteLabel(n, style)}
                  {n.modifiers.length ? ` ${n.modifiers.join(' ')}` : ''}
                  {n.into ? ' into' : ''}
                </Txt>
                <Txt variant="caption" style={{ fontSize: 12 }}>
                  {formatDistance(n.distance, units)} · {n.angle}° · r {n.minRadius} m
                </Txt>
              </View>
              {n.distanceToNext ? (
                <Txt variant="mono" color={colors.textFaint}>
                  {formatCallDistance(n.distanceToNext, units)}
                </Txt>
              ) : null}
            </Animated.View>
          ))
        )}
        {collapsible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => {
              haptics.select();
              setExpanded((e) => !e);
            }}
            style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.7 }]}>
            <Txt variant="bodyStrong" color={colors.accent}>
              {expanded ? 'Show less' : `Show all ${notes.length} calls`}
            </Txt>
            {expanded ? <ChevronUp size={18} color={colors.accent} /> : <ChevronDown size={18} color={colors.accent} />}
          </Pressable>
        ) : null}
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.stroke },
  glyph: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.stroke,
  },
});
