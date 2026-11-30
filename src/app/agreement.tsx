import { Check, ShieldCheck } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Backdrop } from '@/components/Graphics';
import { Glass } from '@/components/Glass';
import { HoldToConfirm } from '@/components/Pressables';
import { Track3D } from '@/components/Track3D';
import { Txt } from '@/components/Txt';
import { samplePass } from '@/core/shapes';
import { useDeviceTilt } from '@/hooks/useDeviceTilt';
import { haptics } from '@/services/haptics';
import { AGREEMENT_VERSION, useApp } from '@/state/store';
import { colors, radius, space, spring } from '@/theme';

const TERMS = [
  {
    title: 'Closed roads only',
    body: 'I will only time runs, race or use callouts on roads officially closed to public traffic by a permit, sanctioned event or the road authority.',
  },
  {
    title: 'Spotters in place',
    body: 'Marshals or spotters will be positioned along the course and in contact with drivers before every run.',
  },
  {
    title: 'Eyes on the road',
    body: 'I will not handle my phone while driving. I will use voice callouts and a securely mounted display only.',
  },
  {
    title: 'My responsibility',
    body: 'I am a licensed driver aged 18 or over, responsible for my vehicle, safety equipment and local laws. Pacenote does not verify road closures.',
  },
];

export default function AgreementScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const accept = useApp((s) => s.acceptAgreement);
  const [checked, setChecked] = useState<boolean[]>(TERMS.map(() => false));
  const all = checked.every(Boolean);
  const tilt = useDeviceTilt(7);
  const heroRoute = useMemo(() => samplePass([0, 0]), []);
  const heroSize = Math.min(width - space.md * 2, 380);

  return (
    <View style={styles.root}>
      <Backdrop hue={222} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xxl, paddingHorizontal: space.md }}
        showsVerticalScrollIndicator={false}>
        <Animated.View style={[styles.hero, tilt]}>
          <Track3D route={heroRoute} size={heroSize} height={heroSize * 0.72} hue={218} spinSeconds={36} interactive={false} />
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(700).delay(250)} style={styles.brand}>
          <Txt variant="label" color={colors.accent}>
            Closed-road motorsport
          </Txt>
          <Txt variant="hero">Pacenote</Txt>
          <Txt variant="body" style={{ maxWidth: 340 }}>
            Build stages from real roads, call every corner, and time runs against your crew. Before you start, agree to how
            Pacenote must be used.
          </Txt>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(700).delay(450)}>
          <Glass strong radius={radius.lg} style={styles.card}>
            <View style={styles.cardHeader}>
              <ShieldCheck size={20} color={colors.go} strokeWidth={2.2} />
              <Txt variant="headline">Safety agreement</Txt>
            </View>
            {TERMS.map((t, i) => (
              <Term
                key={t.title}
                title={t.title}
                body={t.body}
                checked={checked[i]}
                onToggle={() => {
                  haptics.select();
                  setChecked((c) => c.map((v, j) => (j === i ? !v : v)));
                }}
              />
            ))}
          </Glass>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(700).delay(650)} style={{ marginTop: space.lg, gap: space.sm }}>
          <HoldToConfirm
            label={all ? 'Hold to agree' : 'Tick every item to continue'}
            holdingLabel="Agreeing…"
            disabled={!all}
            variant="go"
            onConfirm={accept}
          />
          <Txt variant="caption" align="center" color={colors.textFaint}>
            Agreement v{AGREEMENT_VERSION} · your acceptance is stored with a timestamp
          </Txt>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function Term({ title, body, checked, onToggle }: { title: string; body: string; checked: boolean; onToggle: () => void }) {
  const pop = useSharedValue(checked ? 1 : 0);
  useEffect(() => {
    pop.value = withSpring(checked ? 1 : 0, spring.bouncy);
  }, [checked, pop]);
  const boxStyle = useAnimatedStyle(() => ({
    backgroundColor: pop.value > 0.5 ? colors.go : 'rgba(255,255,255,0.04)',
    borderColor: pop.value > 0.5 ? colors.go : colors.strokeStrong,
    transform: [{ scale: 0.9 + pop.value * 0.1 }],
  }));
  const tickStyle = useAnimatedStyle(() => ({ opacity: pop.value, transform: [{ scale: pop.value }] }));
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={({ pressed }) => [styles.term, pressed && { opacity: 0.85 }]}>
      <Animated.View style={[styles.box, boxStyle]}>
        <Animated.View style={tickStyle}>
          <Check size={16} color="#03140D" strokeWidth={3.2} />
        </Animated.View>
      </Animated.View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="caption">{body}</Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hero: { alignItems: 'center', marginTop: -space.xs },
  brand: { gap: space.xs, marginBottom: space.lg, marginTop: -space.md },
  card: { padding: space.md, gap: space.xs },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xs },
  term: { flexDirection: 'row', gap: space.sm, paddingVertical: space.sm, alignItems: 'flex-start' },
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
});
