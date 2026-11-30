import { router } from 'expo-router';
import { Check, ChevronRight, Globe, Lock, Minus, Plus, Trash2, Undo2, Users, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { MapCanvas } from '@/components/map/MapCanvas';
import type { MapHandle } from '@/components/map/types';
import { Button, Chip, IconButton, Segmented } from '@/components/Pressables';
import { Txt } from '@/components/Txt';
import { formatDistance } from '@/core/format';
import { buildGates } from '@/core/gates';
import { lineLength } from '@/core/geo';
import { generatePaceNotes, trackStats } from '@/core/paceNotes';
import { createTrack, normaliseRoute } from '@/core/track';
import type { LngLat, TrackKind, Visibility } from '@/core/types';
import { hasMapbox } from '@/services/config';
import { haptics } from '@/services/haptics';
import { newId } from '@/services/ids';
import { currentPosition } from '@/services/location';
import { snapToRoads } from '@/services/routing';
import { useApp } from '@/state/store';
import { colors, radius, space } from '@/theme';

export default function BuilderScreen() {
  const insets = useSafeAreaInsets();
  const map = useRef<MapHandle>(null);
  const settings = useApp((s) => s.settings);
  const saveTrack = useApp((s) => s.saveTrack);
  const [kind, setKind] = useState<TrackKind>('sprint');
  const [waypoints, setWaypoints] = useState<LngLat[]>([]);
  const [snapped, setSnapped] = useState<LngLat[]>([]);
  const [snapping, setSnapping] = useState(false);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [roadNames, setRoadNames] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('friends');
  const [laps, setLaps] = useState(3);
  const [center, setCenter] = useState<LngLat | undefined>(undefined);

  useEffect(() => {
    currentPosition().then((p) => {
      if (p) {
        setCenter(p);
        map.current?.flyTo(p, 15, { pitch: 45 });
      }
    });
  }, []);

  const points = useMemo(() => (kind === 'circuit' && waypoints.length > 2 ? [...waypoints, waypoints[0]] : waypoints), [kind, waypoints]);
  const route = points.length < 2 ? points : snapped;

  // Re-snap whenever the points change. Debounced so quick taps batch up.
  useEffect(() => {
    if (points.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSnapping(true);
      try {
        const res = await snapToRoads(points, ctrl.signal);
        setSnapped(res.route);
        setRoadNames(res.roadNames);
        setSnapError(res.snapped ? null : (res.error ?? null));
      } catch {
        // Aborted by a newer edit.
      } finally {
        if (!ctrl.signal.aborted) setSnapping(false);
      }
    }, 350);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [points]);

  const preview = useMemo(() => {
    if (route.length < 2) return null;
    const normalised = normaliseRoute(route);
    const length = lineLength(normalised);
    if (length < 50) return null;
    const notes = generatePaceNotes(normalised);
    return {
      length,
      gates: buildGates(normalised, kind, length > 1500 ? 3 : length > 600 ? 2 : 1),
      stats: trackStats(notes, length),
    };
  }, [route, kind]);

  const canSave = !!preview && !snapping;

  const save = () => {
    if (!preview) return;
    const id = newId();
    const track = createTrack({
      id,
      name: name || roadNames[0] || 'New stage',
      kind,
      laps,
      visibility,
      waypoints,
      route,
      authorName: settings.driverName,
    });
    saveTrack(track);
    haptics.success();
    router.replace(`/track/${id}`);
  };

  return (
    <View style={styles.root}>
      <MapCanvas
        ref={map}
        initialCenter={center}
        initialZoom={15}
        initialPitch={45}
        light={settings.mapLight}
        show3dBuildings={settings.show3dBuildings}
        terrain={settings.terrain}
        routes={route.length >= 2 ? [{ id: 'draft', coords: route, hue: 215, active: true }] : []}
        gates={preview?.gates ?? []}
        waypoints={waypoints}
        bottomInset={230}
        fixedView
        onPress={(c) => {
          if (saving) return;
          haptics.tap();
          setWaypoints((w) => [...w, c]);
        }}
      />

      {/* Top bar */}
      <Animated.View entering={FadeInDown.duration(400)} style={[styles.top, { top: insets.top + space.xs }]}>
        <IconButton icon={X} accessibilityLabel="Close builder" onPress={() => router.back()} />
        <Glass strong radius={24} style={styles.title}>
          <Txt variant="headline" style={{ fontSize: 16 }}>
            New track
          </Txt>
          <Txt variant="caption" style={{ fontSize: 12, lineHeight: 15 }}>
            {waypoints.length === 0
              ? 'Tap the road where the stage starts'
              : waypoints.length === 1
                ? 'Now tap further along the road'
                : 'Keep tapping to extend the route'}
          </Txt>
        </Glass>
      </Animated.View>

      <View style={[styles.status, { top: insets.top + 80 }]} pointerEvents="none">
        {snapping ? (
          <Animated.View entering={FadeIn} exiting={FadeOut}>
            <Chip label="Snapping to roads…" color={colors.accent} />
          </Animated.View>
        ) : snapError && waypoints.length > 1 ? (
          <Animated.View entering={FadeIn} exiting={FadeOut}>
            <Chip label={hasMapbox ? `Straight lines · ${snapError}` : 'Straight lines · add a Mapbox token to snap to roads'} color={colors.warn} />
          </Animated.View>
        ) : null}
      </View>

      {/* Bottom panel */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.bottomWrap} pointerEvents="box-none">
        <Animated.View entering={FadeInUp.duration(500)} layout={LinearTransition.springify().damping(18)} style={{ paddingBottom: insets.bottom + space.sm, paddingHorizontal: space.sm }}>
          <Glass strong radius={radius.xl} style={styles.panel}>
            {!saving ? (
              <>
                <Segmented
                  options={[
                    { value: 'sprint', label: 'Point to point' },
                    { value: 'circuit', label: 'Circuit' },
                  ]}
                  value={kind}
                  onChange={setKind}
                />
                <View style={styles.stats}>
                  <Stat label="Length" value={preview ? formatDistance(preview.length, settings.units) : '—'} />
                  <Stat label="Corners" value={preview ? String(preview.stats.corners) : '—'} />
                  <Stat label="Hairpins" value={preview ? String(preview.stats.hairpins) : '—'} />
                  <Stat label="Points" value={String(waypoints.length)} />
                </View>
                <View style={styles.actions}>
                  <IconButton icon={Undo2} accessibilityLabel="Undo last point" onPress={() => setWaypoints((w) => w.slice(0, -1))} />
                  <IconButton icon={Trash2} accessibilityLabel="Clear all points" color={colors.stop} onPress={() => setWaypoints([])} />
                  <Button label="Continue" icon={ChevronRight} disabled={!canSave} onPress={() => setSaving(true)} style={{ flex: 1 }} />
                </View>
              </>
            ) : (
              <Animated.View entering={FadeIn.duration(250)} style={{ gap: space.sm }}>
                <Txt variant="label">Name</Txt>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder={roadNames[0] ?? 'e.g. Ridge Pass hill climb'}
                  placeholderTextColor={colors.textFaint}
                  style={styles.input}
                  autoFocus
                  returnKeyType="done"
                />
                <Txt variant="label">Who can see it</Txt>
                <Segmented
                  options={[
                    { value: 'private', label: 'Only me' },
                    { value: 'friends', label: 'Friends' },
                    { value: 'public', label: 'Public' },
                  ]}
                  value={visibility}
                  onChange={setVisibility}
                />
                <View style={styles.visHint}>
                  {visibility === 'private' ? <Lock size={13} color={colors.textFaint} /> : visibility === 'friends' ? <Users size={13} color={colors.textFaint} /> : <Globe size={13} color={colors.textFaint} />}
                  <Txt variant="caption" color={colors.textFaint} style={{ fontSize: 12 }}>
                    {visibility === 'public' ? 'Anyone can find it and post times. Times only count during closed-road events.' : visibility === 'friends' ? 'Your crew can run it and see the leaderboard.' : 'Stays on this device.'}
                  </Txt>
                </View>
                {kind === 'circuit' ? (
                  <View style={styles.lapsRow}>
                    <Txt variant="bodyStrong">Laps</Txt>
                    <View style={styles.stepper}>
                      <IconButton icon={Minus} size={38} accessibilityLabel="Fewer laps" onPress={() => setLaps((l) => Math.max(1, l - 1))} />
                      <Txt variant="stat" style={{ minWidth: 32, textAlign: 'center' }}>
                        {laps}
                      </Txt>
                      <IconButton icon={Plus} size={38} accessibilityLabel="More laps" onPress={() => setLaps((l) => Math.min(20, l + 1))} />
                    </View>
                  </View>
                ) : null}
                <View style={styles.actions}>
                  <Pressable onPress={() => setSaving(false)} style={styles.back} accessibilityRole="button">
                    <Txt variant="bodyStrong" color={colors.textDim}>
                      Back
                    </Txt>
                  </Pressable>
                  <Button label="Save track" icon={Check} variant="go" onPress={save} style={{ flex: 1 }} />
                </View>
              </Animated.View>
            )}
          </Glass>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {label}
      </Txt>
      <Txt variant="stat" style={{ fontSize: 19 }}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  title: { flex: 1, height: 52, justifyContent: 'center', paddingHorizontal: space.md },
  status: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  panel: { padding: space.md, gap: space.md },
  stats: { flexDirection: 'row', gap: space.sm },
  actions: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  input: {
    height: 50,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
    color: colors.text,
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
  },
  visHint: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: -4 },
  lapsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  back: { height: 50, paddingHorizontal: space.md, justifyContent: 'center' },
});
