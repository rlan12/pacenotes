import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Flag, Gauge, Play, Repeat, Share2, Trash2 } from 'lucide-react-native';
import { useMemo, useRef } from 'react';
import { Alert, Platform, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop, gradeColor, Podium, TurnGlyph } from '@/components/Graphics';
import { MapCanvas } from '@/components/map/MapCanvas';
import type { MapHandle } from '@/components/map/types';
import { Button, Chip, IconButton } from '@/components/Pressables';
import { Track3D } from '@/components/Track3D';
import { Txt } from '@/components/Txt';
import { formatDistance, formatRelative, formatSpeed, formatTime } from '@/core/format';
import { formatCallDistance, noteLabel, trackStats } from '@/core/paceNotes';
import { activeHazards, leaderboard, useApp } from '@/state/store';
import { colors, hsl, radius, space } from '@/theme';

export default function TrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const track = useApp((s) => s.tracks[id]);
  const runs = useApp((s) => s.runs);
  const hazards = useApp((s) => s.hazards);
  const settings = useApp((s) => s.settings);
  const deleteTrack = useApp((s) => s.deleteTrack);
  const map = useRef<MapHandle>(null);

  const board = useMemo(() => (track ? leaderboard(runs, track.id, settings.driverName) : []), [runs, track, settings.driverName]);
  const mine = useMemo(() => runs.filter((r) => r.trackId === id).slice(0, 8), [runs, id]);
  const stats = useMemo(() => (track ? trackStats(track.notes, track.lengthMeters) : null), [track]);
  const live = useMemo(() => activeHazards(hazards), [hazards]);

  if (!track || !stats) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <Txt variant="headline">Track not found</Txt>
        <Button label="Back" variant="glass" onPress={() => router.back()} style={{ marginTop: space.md }} />
      </View>
    );
  }

  const heroSize = Math.min(width, 440);
  const confirmDelete = () => {
    const run = () => {
      deleteTrack(track.id);
      router.back();
    };
    if (Platform.OS === 'web') {
      run();
      return;
    }
    Alert.alert('Delete track?', `${track.name} and its times will be removed from this device.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: run },
    ]);
  };

  return (
    <View style={styles.root}>
      <Backdrop hue={track.hue} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 64, paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center' }}>
          <Track3D route={track.route} size={heroSize} height={heroSize * 0.7} hue={track.hue} />
        </View>

        <Animated.View entering={FadeInDown.duration(600).delay(150)} style={styles.section}>
          <View style={styles.chips}>
            <Chip label={track.kind === 'circuit' ? `Circuit · ${track.laps} laps` : 'Point to point'} icon={track.kind === 'circuit' ? Repeat : Flag} color={hsl(track.hue, 90, 72)} />
            <Chip label={track.visibility === 'public' ? 'Public' : track.visibility === 'friends' ? 'Friends' : 'Private'} />
          </View>
          <Txt variant="title">{track.name}</Txt>
          <Txt variant="caption">
            By {track.authorName} · created {formatRelative(track.createdAt)}
          </Txt>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(250)} style={styles.section}>
          <Glass strong style={styles.statsCard}>
            <Stat label="Length" value={formatDistance(track.lengthMeters, settings.units)} />
            <Divider />
            <Stat label="Corners" value={String(stats.corners)} />
            <Divider />
            <Stat label="Hairpins" value={String(stats.hairpins)} />
            <Divider />
            <Stat label="Twisty" value={`${Math.round(stats.twistiness * 100)}%`} />
          </Glass>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(350)} style={styles.section}>
          <SectionTitle title="Leaderboard" detail={board.length ? `${board.length} driver${board.length === 1 ? '' : 's'}` : undefined} />
          <Glass strong style={styles.board}>
            {board.length ? (
              <>
                <Podium entries={board.slice(0, 3).map((r) => ({ name: r.driverName, timeMs: r.run.totalMs, isYou: r.isYou }))} />
                {board.slice(3, 10).map((r) => (
                  <View key={r.run.id} style={styles.boardRow}>
                    <Txt variant="mono" color={colors.textFaint} style={{ width: 28 }}>
                      {r.rank}
                    </Txt>
                    <Txt variant="bodyStrong" color={r.isYou ? colors.accent : colors.text} style={{ flex: 1 }}>
                      {r.driverName}
                    </Txt>
                    <Txt variant="mono">{formatTime(r.run.totalMs)}</Txt>
                  </View>
                ))}
              </>
            ) : (
              <View style={styles.boardEmpty}>
                <Txt variant="bodyStrong">No times yet</Txt>
                <Txt variant="caption" align="center">
                  Valid runs on the closed course appear here. Simulated runs never count.
                </Txt>
              </View>
            )}
          </Glass>
        </Animated.View>

        {mine.length ? (
          <Animated.View entering={FadeInDown.duration(600).delay(400)} style={styles.section}>
            <SectionTitle title="Recent runs" />
            <Glass strong style={{ paddingVertical: space.xs }}>
              {mine.map((r) => {
                const top = formatSpeed(r.maxSpeedMps, settings.units);
                return (
                  <View key={r.id} style={styles.runRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <Txt variant="mono" color={r.valid ? colors.text : colors.textFaint}>
                          {formatTime(r.totalMs)}
                        </Txt>
                        {r.simulated ? <Chip label="Sim" color={colors.violet} /> : null}
                        {!r.valid ? <Chip label="Invalid" color={colors.stop} /> : null}
                      </View>
                      <Txt variant="caption" style={{ fontSize: 12 }} numberOfLines={1}>
                        {r.driverName} · {formatRelative(r.startedAt)} · top {top.value} {top.unit}
                        {!r.valid && r.invalidReasons[0] ? ` · ${r.invalidReasons[0]}` : ''}
                      </Txt>
                    </View>
                    <Gauge size={16} color={colors.textFaint} />
                  </View>
                );
              })}
            </Glass>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.duration(600).delay(450)} style={styles.section}>
          <SectionTitle title="On the map" detail={live.length ? `${live.length} hazards nearby` : undefined} />
          <View style={styles.mapCard}>
            <MapCanvas
              ref={map}
              initialBounds={track.route}
              initialPitch={50}
              light={settings.mapLight}
              show3dBuildings={settings.show3dBuildings}
              terrain={settings.terrain}
              routes={[{ id: track.id, coords: track.route, hue: track.hue, active: true }]}
              gates={track.gates}
              hazards={live}
              showUser={false}
            />
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(600).delay(500)} style={styles.section}>
          <SectionTitle title="Pace notes" detail={`${track.notes.length} calls`} />
          <Glass strong style={{ paddingVertical: space.xs }}>
            {track.notes.length === 0 ? (
              <Txt variant="caption" style={{ padding: space.md }}>
                This route is straight enough that there is nothing to call.
              </Txt>
            ) : (
              track.notes.map((n, i) => (
                <View key={n.id} style={[styles.noteRow, i > 0 && styles.noteDivider]}>
                  <View style={[styles.noteGlyph, { backgroundColor: `${gradeColor(n)}22` }]}>
                    <TurnGlyph note={n} size={30} color={gradeColor(n)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">
                      {noteLabel(n)}
                      {n.modifiers.length ? ` ${n.modifiers.join(' ')}` : ''}
                      {n.into ? ' into' : ''}
                    </Txt>
                    <Txt variant="caption" style={{ fontSize: 12 }}>
                      {formatDistance(n.distance, settings.units)} · {n.angle}° · r {n.minRadius} m
                    </Txt>
                  </View>
                  {n.distanceToNext ? (
                    <Txt variant="mono" color={colors.textFaint}>
                      {formatCallDistance(n.distanceToNext, settings.units === 'metric' ? 'metric' : 'imperial')}
                    </Txt>
                  ) : null}
                </View>
              ))
            )}
          </Glass>
        </Animated.View>
      </ScrollView>

      {/* Header, over a fade so scrolled content doesn't collide with the buttons */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(5,7,11,0.95)', 'rgba(5,7,11,0.7)', 'rgba(5,7,11,0)']}
        style={[styles.headerFade, { height: insets.top + 84 }]}
      />
      <View style={[styles.header, { top: insets.top + space.xs }]}>
        <IconButton icon={ChevronLeft} accessibilityLabel="Back" onPress={() => router.back()} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <IconButton
            icon={Share2}
            accessibilityLabel="Share track"
            onPress={() => Share.share({ message: `Run "${track.name}" on Pacenote: pacenote://track/${track.id}` }).catch(() => {})}
          />
          <IconButton icon={Trash2} accessibilityLabel="Delete track" color={colors.stop} onPress={confirmDelete} />
        </View>
      </View>

      {/* Start */}
      <Animated.View entering={FadeInUp.duration(600).delay(300)} style={[styles.cta, { paddingBottom: insets.bottom + space.sm }]}>
        <Button label="Start session" icon={Play} size="lg" variant="go" shimmer onPress={() => router.push(`/drive/${track.id}`)} />
      </Animated.View>
    </View>
  );
}

function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.sectionTitle}>
      <Txt variant="label">{title}</Txt>
      {detail ? (
        <Txt variant="caption" color={colors.textFaint} style={{ fontSize: 12 }}>
          {detail}
        </Txt>
      ) : null}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Txt variant="stat" style={{ fontSize: 19 }}>
        {value}
      </Txt>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {label}
      </Txt>
    </View>
  );
}

function Divider() {
  return <View style={{ width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.stroke }} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerFade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row', justifyContent: 'space-between' },
  section: { paddingHorizontal: space.md, marginTop: space.lg, gap: space.xs },
  chips: { flexDirection: 'row', gap: space.xs, marginBottom: space.xxs },
  statsCard: { flexDirection: 'row', paddingVertical: space.md, paddingHorizontal: space.xs },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  board: { padding: space.md, gap: space.xs },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.stroke,
  },
  boardEmpty: { alignItems: 'center', gap: 4, paddingVertical: space.lg },
  runRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.sm },
  mapCard: { height: 220, borderRadius: radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.strokeStrong },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: 10 },
  noteDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.stroke },
  noteGlyph: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cta: { position: 'absolute', left: space.md, right: space.md, bottom: 0 },
});
