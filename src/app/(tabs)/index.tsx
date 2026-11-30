import { router } from 'expo-router';
import { LocateFixed, Moon, Plus, Sun, Sunrise, Sunset, TriangleAlert } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { HazardSheet } from '@/components/HazardSheet';
import { MapCanvas } from '@/components/map/MapCanvas';
import { resolveLight, type MapHandle } from '@/components/map/types';
import { Button, IconButton } from '@/components/Pressables';
import { TAB_BAR_HEIGHT } from '@/components/TabBar';
import { TrackCard } from '@/components/TrackCard';
import { Txt } from '@/components/Txt';
import { newHazard } from '@/core/track';
import type { HazardType, LngLat } from '@/core/types';
import { newId } from '@/services/ids';
import { currentPosition, ensureForegroundPermission } from '@/services/location';
import { activeHazards, leaderboard, useApp, type MapLight } from '@/state/store';
import { colors, space } from '@/theme';

const LIGHT_CYCLE: MapLight[] = ['auto', 'day', 'dusk', 'night', 'dawn'];
const LIGHT_ICON = { dawn: Sunrise, day: Sun, dusk: Sunset, night: Moon } as const;

export default function ExploreScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const map = useRef<MapHandle>(null);
  const tracksById = useApp((s) => s.tracks);
  const runs = useApp((s) => s.runs);
  const hazards = useApp((s) => s.hazards);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const addHazard = useApp((s) => s.addHazard);
  const [selected, setSelected] = useState<string | null>(null);
  const [hazardAt, setHazardAt] = useState<LngLat | null>(null);
  const [userPos, setUserPos] = useState<LngLat | null>(null);

  const tracks = useMemo(() => Object.values(tracksById).sort((a, b) => b.updatedAt - a.updatedAt), [tracksById]);
  const live = useMemo(() => activeHazards(hazards), [hazards]);
  const routes = useMemo(
    () => tracks.map((t) => ({ id: t.id, coords: t.route, hue: t.hue, active: !selected || selected === t.id })),
    [tracks, selected],
  );
  const selectedTrack = selected ? tracksById[selected] : null;
  const cardWidth = Math.min(width - space.md * 2 - 24, 360);
  const bottomInset = TAB_BAR_HEIGHT + Math.max(insets.bottom, space.sm) + (tracks.length ? 148 : 190);

  useEffect(() => {
    (async () => {
      if ((await ensureForegroundPermission()) !== 'granted') return;
      const pos = await currentPosition();
      if (pos) {
        setUserPos(pos);
        if (!tracks.length) map.current?.flyTo(pos, 14.5, { pitch: 55 });
      }
    })();
    // Only on first mount: later camera moves are the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedTrack) map.current?.fitTo(selectedTrack.route, { bottom: bottomInset + 20, top: insets.top + 100 });
  }, [selectedTrack, bottomInset, insets.top]);

  const resolved = resolveLight(settings.mapLight);
  const LightIcon = LIGHT_ICON[resolved];

  const pickHazard = (type: HazardType) => {
    if (hazardAt) addHazard(newHazard(newId(), type, hazardAt, { reportedBy: settings.driverName }));
    setHazardAt(null);
  };

  return (
    <View style={styles.root}>
      <MapCanvas
        ref={map}
        initialCenter={tracks[0]?.route[0] ?? userPos ?? undefined}
        initialZoom={13.5}
        light={settings.mapLight}
        show3dBuildings={settings.show3dBuildings}
        terrain={settings.terrain}
        routes={routes}
        gates={selectedTrack?.gates ?? []}
        hazards={live}
        bottomInset={bottomInset}
        onRoutePress={(id) => setSelected(id)}
        onPress={() => setSelected(null)}
        onLongPress={(c) => setHazardAt(c)}
      />

      {/* Header */}
      <Animated.View entering={FadeInDown.duration(500)} style={[styles.header, { top: insets.top + space.xs }]} pointerEvents="box-none">
        <Glass strong radius={22} style={styles.headerPill}>
          <View style={styles.liveDot} />
          <View style={{ flex: 1 }}>
            <Txt variant="headline" style={{ fontSize: 16 }}>
              Pacenote
            </Txt>
            <Txt variant="caption" style={{ fontSize: 12, lineHeight: 15 }}>
              {tracks.length ? `${tracks.length} track${tracks.length === 1 ? '' : 's'}` : 'No tracks yet'}
              {live.length ? ` · ${live.length} hazard${live.length === 1 ? '' : 's'} reported` : ''}
            </Txt>
          </View>
          <TriangleAlert size={16} color={live.length ? colors.warn : colors.textFaint} />
        </Glass>
      </Animated.View>

      {/* Map controls */}
      <Animated.View entering={FadeInDown.duration(500).delay(100)} style={[styles.controls, { top: insets.top + 84 }]}>
        <IconButton
          icon={LightIcon}
          accessibilityLabel={`Map lighting: ${settings.mapLight}`}
          active={settings.mapLight !== 'auto'}
          onPress={() => {
            const next = LIGHT_CYCLE[(LIGHT_CYCLE.indexOf(settings.mapLight) + 1) % LIGHT_CYCLE.length];
            updateSettings({ mapLight: next });
          }}
        />
        <IconButton
          icon={LocateFixed}
          accessibilityLabel="Center on my location"
          onPress={async () => {
            const pos = await currentPosition();
            if (pos) map.current?.flyTo(pos, 15.5, { pitch: 60 });
          }}
        />
      </Animated.View>

      {/* Bottom content */}
      <View style={[styles.bottom, { bottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, space.sm) + space.sm }]} pointerEvents="box-none">
        {tracks.length ? (
          <FlatList
            horizontal
            data={tracks}
            keyExtractor={(t) => t.id}
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardWidth + space.sm}
            decelerationRate="fast"
            contentContainerStyle={{ paddingHorizontal: space.md, gap: space.sm }}
            renderItem={({ item, index }) => {
              const best = leaderboard(runs, item.id, settings.driverName)[0];
              return (
                <Animated.View entering={FadeInUp.duration(500).delay(80 * index)}>
                  <TrackCard
                    track={item}
                    units={settings.units}
                    width={cardWidth}
                    selected={selected === item.id}
                    bestMs={best?.run.totalMs}
                    onPress={() => (selected === item.id ? router.push(`/track/${item.id}`) : setSelected(item.id))}
                  />
                </Animated.View>
              );
            }}
          />
        ) : (
          <Animated.View entering={FadeInUp.duration(600)} style={{ paddingHorizontal: space.md }}>
            <Glass strong style={styles.empty}>
              <Txt variant="headline">Build your first stage</Txt>
              <Txt variant="caption">
                Tap points along a road that will be closed for your event. Pacenote snaps them to the road, places timing gates
                and writes the pace notes.
              </Txt>
              <Button label="Build a track" icon={Plus} onPress={() => router.push('/builder')} shimmer style={{ marginTop: space.xs }} />
            </Glass>
          </Animated.View>
        )}
        <Txt variant="caption" align="center" color={colors.textFaint} style={styles.hint}>
          Long-press the map to report a hazard
        </Txt>
      </View>

      <HazardSheet visible={!!hazardAt} onClose={() => setHazardAt(null)} onPick={pickHazard} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { position: 'absolute', left: space.md, right: space.md },
  headerPill: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 60 },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.go, shadowColor: colors.go, shadowRadius: 6, shadowOpacity: 1 },
  controls: { position: 'absolute', right: space.md, gap: space.sm },
  bottom: { position: 'absolute', left: 0, right: 0 },
  empty: { padding: space.md, gap: space.xs },
  hint: { marginTop: space.xs, fontSize: 11 },
});
