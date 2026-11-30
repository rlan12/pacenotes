import { Globe, Lock, Repeat, Trophy, Users } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { formatDistance, formatTime, type Units } from '@/core/format';
import { trackStats } from '@/core/paceNotes';
import type { Track } from '@/core/types';
import { colors, hsl, radius, space } from '@/theme';

import { Glass } from './Glass';
import { RouteThumb } from './Graphics';
import { Chip, TiltCard } from './Pressables';
import { Txt } from './Txt';

export function TrackCard({
  track,
  units,
  bestMs,
  selected,
  onPress,
  width,
  compact,
}: {
  track: Track;
  units: Units;
  bestMs?: number | null;
  selected?: boolean;
  onPress?: () => void;
  width?: number;
  compact?: boolean;
}) {
  const stats = trackStats(track.notes, track.lengthMeters);
  const VisIcon = track.visibility === 'public' ? Globe : track.visibility === 'friends' ? Users : Lock;
  return (
    <TiltCard onPress={onPress} style={[{ width }, styles.shadow]}>
      <Glass
        strong
        radius={radius.lg}
        tint={selected ? hsl(track.hue, 90, 55, 0.14) : undefined}
        style={[styles.card, selected && { borderColor: hsl(track.hue, 90, 65, 0.6) }]}>
        <View style={styles.row}>
          <View style={[styles.thumb, { backgroundColor: hsl(track.hue, 60, 30, 0.18) }]}>
            <RouteThumb route={track.route} hue={track.hue} width={compact ? 84 : 100} height={compact ? 64 : 76} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt variant="headline" numberOfLines={1}>
              {track.name}
            </Txt>
            <View style={styles.meta}>
              <Txt variant="caption">{formatDistance(track.lengthMeters, units)}</Txt>
              <Dot />
              <Txt variant="caption">{stats.corners} corners</Txt>
              {track.kind === 'circuit' ? (
                <>
                  <Dot />
                  <Repeat size={12} color={colors.textDim} />
                  <Txt variant="caption">{track.laps}</Txt>
                </>
              ) : null}
            </View>
            <View style={styles.meta}>
              {bestMs ? <Chip icon={Trophy} color={colors.gold} label={formatTime(bestMs)} /> : <Chip label="No times yet" />}
              <VisIcon size={13} color={colors.textFaint} />
            </View>
          </View>
        </View>
      </Glass>
    </TiltCard>
  );
}

function Dot() {
  return <View style={styles.dot} />;
}

const styles = StyleSheet.create({
  shadow: { borderRadius: radius.lg },
  card: { padding: space.sm },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  thumb: { borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textFaint },
});
