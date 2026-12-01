import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useFrameCallback, useSharedValue, withTiming } from 'react-native-reanimated';

import { HAZARD_LABELS, type Callout } from '@/core/callouts';
import { formatDelta, formatDistance, formatSpeed, formatTime, type Units } from '@/core/format';
import { noteSpeech, type CalloutStyle } from '@/core/paceNotes';
import { colors, glow, gradients, radius, space, type as typeScale } from '@/theme';
import { motion } from '@/theme/motion';

import { Glass } from '../Glass';
import { gradeColor, TurnGlyph } from '../Graphics';
import { Txt } from '../Txt';

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

/** formatTime(ms, 2), runnable on the UI thread. */
function clock(ms: number): string {
  'worklet';
  if (!(ms >= 0)) return '--:--';
  const minutes = Math.floor(ms / 60000);
  const seconds = (Math.floor((ms - minutes * 60000) / 10) / 100).toFixed(2);
  return minutes === 0 ? seconds : `${minutes}:${seconds.padStart(5, '0')}`;
}

/**
 * Running stopwatch. On phones the digits are updated on the UI thread
 * (about 20 times a second), so the timer costs no JavaScript or React work
 * while you drive. The web build falls back to a small interval.
 */
export function Stopwatch(props: { startT: number; endT?: number; running: boolean }) {
  return Platform.OS === 'web' ? <IntervalStopwatch {...props} /> : <NativeStopwatch {...props} />;
}

function NativeStopwatch({ startT, endT, running }: { startT: number; endT?: number; running: boolean }) {
  const text = useSharedValue(clock(0));
  const lastDraw = useSharedValue(0);
  const ticking = running && !!startT && !endT;
  const frame = useFrameCallback((f) => {
    'worklet';
    if (f.timestamp - lastDraw.value < 50) return;
    lastDraw.value = f.timestamp;
    text.value = clock(Math.max(0, Date.now() - startT));
  }, false);
  useEffect(() => {
    frame.setActive(ticking);
    if (!ticking) text.set(clock(!startT ? 0 : endT ? endT - startT : Math.max(0, Date.now() - startT)));
  }, [ticking, startT, endT, frame, text]);
  const animatedProps = useAnimatedProps(() => ({ text: text.value, defaultValue: text.value }) as object);
  return (
    <AnimatedTextInput
      editable={false}
      pointerEvents="none"
      underlineColorAndroid="transparent"
      defaultValue={clock(0)}
      animatedProps={animatedProps}
      accessibilityLabel="Run time"
      style={[typeScale.timer, styles.clock]}
    />
  );
}

function IntervalStopwatch({ startT, endT, running }: { startT: number; endT?: number; running: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 50);
    return () => clearInterval(id);
  }, [running]);
  const ms = !startT ? 0 : endT ? endT - startT : Math.max(0, now - startT);
  return (
    <Txt variant="timer" style={{ fontSize: 52, lineHeight: 56 }}>
      {formatTime(ms)}
    </Txt>
  );
}

/** Next corner or hazard, with a bar that drains as you approach it. */
export function CalloutBanner({
  callout,
  distanceTo,
  units,
  leadMeters,
  style = 'standard',
}: {
  callout: Callout | null;
  distanceTo: number;
  units: Units;
  leadMeters: number;
  style?: CalloutStyle;
}) {
  const fraction = Math.max(0, Math.min(1, distanceTo / Math.max(leadMeters * 2.5, 1)));
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: withTiming(fraction, { duration: 400 }) }] }));
  if (!callout) return null;
  const note = callout.notes[0];
  const color = callout.kind === 'hazard' ? colors.warn : callout.kind === 'finish' ? colors.stop : note ? gradeColor(note) : colors.text;
  const title =
    callout.kind === 'hazard'
      ? `${callout.tentative ? 'Possible' : 'Caution'} · ${HAZARD_LABELS[callout.hazard!.type]}`
      : callout.kind === 'finish'
        ? 'Finish'
        : callout.notes.map((n) => noteSpeech(n, style)).join(' › ');
  const imminent = distanceTo < leadMeters;
  return (
    <Animated.View key={callout.id} entering={motion.calloutIn} exiting={motion.calloutOut}>
      <Glass strong radius={radius.xl} tint={imminent ? `${color}2A` : undefined} style={[styles.banner, imminent && { borderColor: color }]}>
        <View style={[styles.glyph, { backgroundColor: `${color}22`, borderColor: imminent ? color : 'transparent' }]}>
          {note && callout.kind === 'note' ? (
            <TurnGlyph note={note} size={52} color={color} />
          ) : (
            <Txt variant="title" color={color}>
              {callout.kind === 'hazard' ? (callout.tentative ? '?' : '!') : '⚑'}
            </Txt>
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="title" style={{ fontSize: 24, lineHeight: 28 }} numberOfLines={2}>
            {title}
          </Txt>
          <Txt variant="mono" color={colors.textDim}>
            in {formatDistance(Math.max(0, distanceTo), units)}
          </Txt>
          <View style={styles.track}>
            <Animated.View style={[styles.fill, { backgroundColor: color }, bar]} />
          </View>
        </View>
      </Glass>
    </Animated.View>
  );
}

export function DeltaChip({ deltaMs }: { deltaMs: number | null }) {
  if (deltaMs === null) return null;
  const ahead = deltaMs < 0;
  return (
    <LinearGradient colors={ahead ? gradients.go : gradients.stop} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.delta}>
      <Txt variant="stat" color={ahead ? '#03140D' : '#fff'} style={{ fontSize: 20 }}>
        {formatDelta(deltaMs)}
      </Txt>
    </LinearGradient>
  );
}

export function SpeedReadout({ mps, units }: { mps: number; units: Units }) {
  const s = formatSpeed(mps, units);
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Txt variant="stat" style={{ fontSize: 30, lineHeight: 32 }}>
        {s.value}
      </Txt>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {s.unit}
      </Txt>
    </View>
  );
}

/** Sector times for the current lap; green = faster than your best, red = slower. */
export function SectorChips({ count, times, deltas }: { count: number; times: number[]; deltas: (number | null)[] }) {
  return (
    <View style={styles.sectors}>
      {Array.from({ length: count }, (_, i) => {
        const done = i < times.length;
        const d = deltas[i];
        const color = !done ? 'rgba(255,255,255,0.08)' : d === null || d === undefined ? colors.accent : d <= 0 ? colors.go : colors.stop;
        return (
          <View key={i} style={[styles.sector, { backgroundColor: done ? `${color}33` : color, borderColor: done ? color : colors.stroke }]}>
            <Txt variant="caption" color={done ? colors.text : colors.textFaint} style={{ fontSize: 11 }}>
              S{i + 1}
              {done ? ` ${formatTime(times[i], 1)}` : ''}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

export function ProgressRail({ fraction, color = colors.accent }: { fraction: number; color?: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: withTiming(Math.max(0, Math.min(1, fraction)), { duration: 600 }) }] }));
  return (
    <View style={styles.rail}>
      <Animated.View style={[styles.railFill, { backgroundColor: color }, glow(color, 10), style]} />
    </View>
  );
}

const styles = StyleSheet.create({
  clock: { fontSize: 52, lineHeight: 56, padding: 0, margin: 0 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  glyph: { width: 76, height: 76, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 6 },
  fill: { height: 4, borderRadius: 2, width: '100%', transformOrigin: 'left' },
  delta: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  sectors: { flexDirection: 'row', gap: 6, flex: 1 },
  sector: {
    flex: 1,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  rail: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  railFill: { height: 3, borderRadius: 2, width: '100%', transformOrigin: 'left' },
});
