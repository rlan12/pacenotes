import { Check, Lock, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { HAZARD_LABELS } from '@/core/callouts';
import { formatRelative } from '@/core/format';
import { isUnconfirmed } from '@/core/hazardRules';
import type { Hazard, HazardVote } from '@/core/types';
import { colors, radius, space } from '@/theme';
import { motion } from '@/theme/motion';

import { Glass } from './Glass';
import { Button, Chip, IconButton } from './Pressables';
import { Txt } from './Txt';

/** Details for a hazard tapped on the map, with "still there / gone" or delete. */
export function HazardCard({
  hazard,
  onClose,
  onVote,
  onDelete,
}: {
  hazard: Hazard;
  onClose: () => void;
  onVote: (vote: HazardVote) => void;
  onDelete: () => void;
}) {
  const personal = hazard.scope === 'personal';
  const unconfirmed = isUnconfirmed(hazard);
  const status = personal ? 'Just for you' : unconfirmed ? 'Unconfirmed' : 'Confirmed';
  const statusColor = personal ? colors.textDim : unconfirmed ? colors.warn : colors.go;
  const others = Math.max(0, hazard.confirmations - 1);
  const detail = personal
    ? 'Only on this phone · never shared'
    : hazard.mine
      ? unconfirmed
        ? 'Your report · waiting for another driver to confirm it'
        : `Your report · confirmed by ${others} other driver${others === 1 ? '' : 's'}`
      : `Reported ${formatRelative(hazard.reportedAt)}${hazard.reportedBy ? ` by ${hazard.reportedBy}` : ''}`;

  return (
    <Animated.View entering={motion.cardIn} exiting={motion.calloutOut}>
      <Glass strong radius={radius.xl} style={styles.card}>
        <View style={styles.head}>
          <View style={[styles.mark, { opacity: unconfirmed ? 0.6 : 1, borderColor: personal ? '#FFFFFF' : 'transparent' }]}>
            <Txt variant="headline" color="#2A1700">
              {unconfirmed ? '?' : '!'}
            </Txt>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt variant="headline">{HAZARD_LABELS[hazard.type]}</Txt>
            <View style={{ alignSelf: 'flex-start' }}>
              <Chip label={status} color={statusColor} icon={personal ? Lock : unconfirmed ? undefined : Check} />
            </View>
          </View>
          <IconButton icon={X} size={38} onPress={onClose} accessibilityLabel="Close" />
        </View>
        <Txt variant="caption">{detail}</Txt>
        {hazard.note ? <Txt variant="caption">{hazard.note}</Txt> : null}

        {hazard.mine || personal ? (
          <Button label={personal ? 'Delete' : 'Take back my report'} icon={Trash2} variant="glass" onPress={onDelete} />
        ) : (
          <View style={{ gap: space.xs }}>
            <Txt variant="label">Is it still there?</Txt>
            <View style={styles.row}>
              <Button
                label="Still there"
                icon={ThumbsUp}
                variant={hazard.myVote === 'confirm' ? 'go' : 'glass'}
                onPress={() => onVote('confirm')}
                style={{ flex: 1 }}
              />
              <Button
                label="Gone"
                icon={ThumbsDown}
                variant={hazard.myVote === 'clear' ? 'stop' : 'glass'}
                onPress={() => onVote('clear')}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        )}
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.warn,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  row: { flexDirection: 'row', gap: space.sm },
});
