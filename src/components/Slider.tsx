import { useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { haptics } from '@/services/haptics';
import { colors } from '@/theme';

/**
 * A simple horizontal slider. Drag or tap anywhere on it. `onChange` fires
 * while dragging; `onCommit` once the finger lifts (use it for saving).
 */
export function Slider({
  value,
  min = 0,
  max = 1,
  step = 0.05,
  onChange,
  onCommit,
  accessibilityLabel,
  format = (v) => `${Math.round(v * 100)}%`,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange?: (v: number) => void;
  onCommit: (v: number) => void;
  accessibilityLabel: string;
  format?: (v: number) => string;
}) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? value;
  const fraction = (shown - min) / (max - min);

  // The thumb's centre travels between its own half-widths, so it never overhangs.
  const usable = Math.max(1, width - THUMB);
  const valueAt = (e: GestureResponderEvent) => {
    const f = width > 0 ? Math.max(0, Math.min(1, (e.nativeEvent.locationX - THUMB / 2) / usable)) : fraction;
    const raw = min + f * (max - min);
    return Math.max(min, Math.min(max, Math.round(raw / step) * step));
  };
  const move = (e: GestureResponderEvent) => {
    const v = valueAt(e);
    if (v !== drag) {
      setDrag(v);
      onChange?.(v);
    }
  };
  const nudge = (dir: 1 | -1) => {
    const v = Math.max(min, Math.min(max, Math.round((value + dir * step) / step) * step));
    onCommit(v);
  };

  return (
    <View
      style={styles.hit}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        haptics.select();
        move(e);
      }}
      onResponderMove={move}
      onResponderRelease={(e) => {
        const v = valueAt(e);
        setDrag(null);
        onCommit(v);
      }}
      onResponderTerminate={() => setDrag(null)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: format(shown) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      {/* Children ignore touches so locationX is always measured on the track. */}
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.fill, { width: THUMB / 2 + fraction * usable }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: fraction * usable }, drag !== null && styles.thumbActive]} />
    </View>
  );
}

const THUMB = 26;

const styles = StyleSheet.create({
  hit: { height: 40, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  thumb: {
    position: 'absolute',
    top: 7,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.2)',
  },
  thumbActive: { transform: [{ scale: 1.12 }] },
});
