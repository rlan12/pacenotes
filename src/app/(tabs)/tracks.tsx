import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop } from '@/components/Graphics';
import { Button, Segmented } from '@/components/Pressables';
import { TAB_BAR_HEIGHT } from '@/components/TabBar';
import { Track3D } from '@/components/Track3D';
import { TrackCard } from '@/components/TrackCard';
import { Txt } from '@/components/Txt';
import { formatDistance } from '@/core/format';
import { samplePass } from '@/core/shapes';
import { hasBackend } from '@/services/config';
import { leaderboard, useApp } from '@/state/store';
import { colors, space } from '@/theme';

type Filter = 'mine' | 'shared';

export default function TracksScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tracksById = useApp((s) => s.tracks);
  const runs = useApp((s) => s.runs);
  const settings = useApp((s) => s.settings);
  const [filter, setFilter] = useState<Filter>('mine');
  const tracks = useMemo(() => Object.values(tracksById).sort((a, b) => b.updatedAt - a.updatedAt), [tracksById]);
  const total = tracks.reduce((sum, t) => sum + t.lengthMeters, 0);
  const sample = useMemo(() => samplePass([0, 0]), []);

  return (
    <View style={styles.root}>
      <Backdrop hue={230} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + space.lg,
          paddingBottom: TAB_BAR_HEIGHT + insets.bottom + space.xxl,
          paddingHorizontal: space.md,
          gap: space.md,
        }}>
        <Animated.View entering={FadeInDown.duration(500)}>
          <Txt variant="label">Your garage</Txt>
          <Txt variant="hero" style={{ fontSize: 34, lineHeight: 40 }}>
            Tracks
          </Txt>
          <Txt variant="caption">
            {tracks.length ? `${tracks.length} stage${tracks.length === 1 ? '' : 's'} · ${formatDistance(total, settings.units)} of road` : 'Stages you build or save appear here'}
          </Txt>
        </Animated.View>

        <Segmented
          options={[
            { value: 'mine', label: 'Built by me' },
            { value: 'shared', label: 'Shared with me' },
          ]}
          value={filter}
          onChange={setFilter}
        />

        {filter === 'shared' ? (
          <Glass strong style={styles.empty}>
            <Txt variant="headline">Nothing shared yet</Txt>
            <Txt variant="caption">
              {hasBackend
                ? 'When a friend shares a stage with you, it shows up here.'
                : 'Sharing turns on once the Pacenote backend is connected (see README → Supabase).'}
            </Txt>
          </Glass>
        ) : tracks.length === 0 ? (
          <Animated.View entering={FadeInDown.duration(600).delay(100)}>
            <Glass strong style={[styles.empty, { alignItems: 'center' }]}>
              <Track3D route={sample} size={Math.min(width - 64, 300)} height={190} spinSeconds={30} interactive={false} hue={200} />
              <Txt variant="headline" align="center">
                No tracks yet
              </Txt>
              <Txt variant="caption" align="center" style={{ maxWidth: 300 }}>
                Build a stage on a road that will be closed for your event, then run it with live timing and callouts.
              </Txt>
              <Button label="Build a track" icon={Plus} onPress={() => router.push('/builder')} shimmer style={{ alignSelf: 'stretch', marginTop: space.xs }} />
            </Glass>
          </Animated.View>
        ) : (
          <View style={{ gap: space.sm }}>
            {tracks.map((t, i) => (
              <Animated.View key={t.id} entering={FadeInDown.duration(500).delay(60 * i)} layout={LinearTransition}>
                <TrackCard
                  track={t}
                  units={settings.units}
                  bestMs={leaderboard(runs, t.id, settings.driverName)[0]?.run.totalMs}
                  onPress={() => router.push(`/track/${t.id}`)}
                />
              </Animated.View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  empty: { padding: space.lg, gap: space.xs },
});
