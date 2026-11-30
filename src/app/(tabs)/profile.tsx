import Constants from 'expo-constants';
import { router } from 'expo-router';
import { BadgeDollarSign, ChevronRight, Minus, Plus, ShieldCheck } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop } from '@/components/Graphics';
import { IconButton, Segmented } from '@/components/Pressables';
import { TAB_BAR_HEIGHT } from '@/components/TabBar';
import { Toggle } from '@/components/Toggle';
import { Txt } from '@/components/Txt';
import { PARTNER_PROGRAM } from '@/core/affiliate';
import { samplePass } from '@/core/shapes';
import { createTrack } from '@/core/track';
import type { LngLat } from '@/core/types';
import { hasBackend, hasMapbox } from '@/services/config';
import { haptics } from '@/services/haptics';
import { newId } from '@/services/ids';
import { currentPosition } from '@/services/location';
import { useSession } from '@/hooks/useSession';
import { signOut } from '@/services/partners';
import { speech } from '@/services/speech';
import { useApp, type MapLight } from '@/state/store';
import { colors, radius, space } from '@/theme';

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const settings = useApp((s) => s.settings);
  const agreement = useApp((s) => s.agreement);
  const update = useApp((s) => s.updateSettings);
  const saveTrack = useApp((s) => s.saveTrack);
  const resetAll = useApp((s) => s.resetAll);
  const useStore = useApp;
  const { user } = useSession();

  const addSample = async () => {
    const origin: LngLat = (await currentPosition()) ?? [-105.0, 39.7];
    const id = newId();
    saveTrack(
      createTrack({
        id,
        name: 'Sample pass (synthetic)',
        description: 'Generated shape for testing; does not follow real roads.',
        kind: 'sprint',
        visibility: 'private',
        waypoints: [],
        route: samplePass(origin),
        authorName: settings.driverName,
      }),
    );
    haptics.success();
    router.push(`/track/${id}`);
  };

  const confirm = (title: string, body: string, action: () => void) => {
    if (Platform.OS === 'web') return action();
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', style: 'destructive', onPress: action },
    ]);
  };

  return (
    <View style={styles.root}>
      <Backdrop hue={265} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + space.lg,
          paddingBottom: TAB_BAR_HEIGHT + insets.bottom + space.xxl,
          paddingHorizontal: space.md,
          gap: space.md,
        }}>
        <Animated.View entering={FadeInDown.duration(500)}>
          <Txt variant="label">Driver</Txt>
          <TextInput
            value={settings.driverName}
            onChangeText={(driverName) => update({ driverName })}
            style={styles.name}
            placeholder="Your name"
            placeholderTextColor={colors.textFaint}
            accessibilityLabel="Driver name"
          />
        </Animated.View>

        <Section title="Callouts" delay={80}>
          <Row label="Voice callouts" detail="Uses the phone's built-in voice">
            <Toggle value={settings.voiceEnabled} onChange={(voiceEnabled) => update({ voiceEnabled })} accessibilityLabel="Voice callouts" />
          </Row>
          <Row label="Call distances" detail='Adds "100", "200" between corners'>
            <Toggle value={settings.callDistances} onChange={(callDistances) => update({ callDistances })} accessibilityLabel="Call distances" />
          </Row>
          <Row label="Warning time" detail="How early each corner is called">
            <View style={styles.stepper}>
              <IconButton icon={Minus} size={34} accessibilityLabel="Call later" onPress={() => update({ leadSeconds: Math.max(2, settings.leadSeconds - 0.5) })} />
              <Txt variant="mono" style={{ minWidth: 40, textAlign: 'center' }}>
                {settings.leadSeconds}s
              </Txt>
              <IconButton icon={Plus} size={34} accessibilityLabel="Call earlier" onPress={() => update({ leadSeconds: Math.min(8, settings.leadSeconds + 0.5) })} />
            </View>
          </Row>
          <Pressable onPress={() => speech.say('Left 4 tightens, 100, into hairpin right', true)} style={styles.link} accessibilityRole="button">
            <Txt variant="bodyStrong" color={colors.accent}>
              Play a sample call
            </Txt>
          </Pressable>
        </Section>

        <Section title="Units" delay={140}>
          <Segmented
            options={[
              { value: 'imperial', label: 'mph · feet' },
              { value: 'metric', label: 'km/h · metres' },
            ]}
            value={settings.units}
            onChange={(units) => update({ units })}
          />
        </Section>

        <Section title="Map" delay={200}>
          <Txt variant="caption" style={{ marginBottom: 2 }}>
            Lighting
          </Txt>
          <Segmented<MapLight>
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'day', label: 'Day' },
              { value: 'dusk', label: 'Dusk' },
              { value: 'night', label: 'Night' },
            ]}
            value={settings.mapLight === 'dawn' ? 'auto' : settings.mapLight}
            onChange={(mapLight) => update({ mapLight })}
          />
          <Row label="3D buildings & landmarks">
            <Toggle value={settings.show3dBuildings} onChange={(show3dBuildings) => update({ show3dBuildings })} accessibilityLabel="3D buildings" />
          </Row>
          <Row label="3D terrain" detail="Hills and mountains in relief">
            <Toggle value={settings.terrain} onChange={(terrain) => update({ terrain })} accessibilityLabel="3D terrain" />
          </Row>
        </Section>

        <Section title="Account & partners" delay={230}>
          <Row label={user ? 'Signed in' : 'Account'} detail={!hasBackend ? 'Accounts are not switched on in this build' : (user?.email ?? 'Sign in to save tracks and join the partner program')}>
            {hasBackend ? (
              <Pressable
                onPress={() => (user ? signOut().catch(() => {}) : router.push('/sign-in'))}
                accessibilityRole="button"
                hitSlop={8}>
                <Txt variant="bodyStrong" color={user ? colors.textDim : colors.accent}>
                  {user ? 'Sign out' : 'Sign in'}
                </Txt>
              </Pressable>
            ) : null}
          </Row>
          <Pressable onPress={() => router.push('/partners')} accessibilityRole="button" style={styles.navRow}>
            <BadgeDollarSign size={20} color={colors.go} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong">{PARTNER_PROGRAM.name}</Txt>
              <Txt variant="caption" style={{ fontSize: 12 }}>
                Earn {Math.round(PARTNER_PROGRAM.directRate * 100)}% sharing Pacenote with your audience
              </Txt>
            </View>
            <ChevronRight size={18} color={colors.textFaint} />
          </Pressable>
          <PartnerCodeRow />
        </Section>

        <Section title="Safety" delay={260}>
          <View style={styles.agree}>
            <ShieldCheck size={20} color={colors.go} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">Closed-road agreement accepted</Txt>
              <Txt variant="caption" style={{ fontSize: 12 }}>
                {agreement ? `Version ${agreement.version} · ${new Date(agreement.acceptedAt).toLocaleString()}` : '—'}
              </Txt>
            </View>
          </View>
          <Pressable onPress={() => useStore.setState({ agreement: null })} style={styles.link} accessibilityRole="button">
            <Txt variant="bodyStrong" color={colors.accent}>
              Review the agreement
            </Txt>
          </Pressable>
        </Section>

        <Section title="Developer" delay={320}>
          <Row label="Mapbox" detail={hasMapbox ? 'Token configured' : 'No token: flat preview map, straight-line builder'}>
            <View style={[styles.dot, { backgroundColor: hasMapbox ? colors.go : colors.warn }]} />
          </Row>
          <Row label="Backend" detail={hasBackend ? 'Supabase configured' : 'Offline mode: data stays on this device'}>
            <View style={[styles.dot, { backgroundColor: hasBackend ? colors.go : colors.textFaint }]} />
          </Row>
          <Pressable onPress={addSample} style={styles.link} accessibilityRole="button">
            <Txt variant="bodyStrong" color={colors.accent}>
              Add a sample track near me
            </Txt>
          </Pressable>
          <Pressable
            onPress={() => confirm('Erase everything?', 'Tracks, runs, hazards and settings on this device will be deleted.', resetAll)}
            style={styles.link}
            accessibilityRole="button">
            <Txt variant="bodyStrong" color={colors.stop}>
              Erase all data
            </Txt>
          </Pressable>
        </Section>

        <Txt variant="caption" align="center" color={colors.textFaint}>
          Pacenote {Constants.expoConfig?.version ?? ''}
        </Txt>
      </ScrollView>
    </View>
  );
}

/** Enter a partner's code, or see the one already attached. */
function PartnerCodeRow() {
  const referral = useApp((s) => s.referral);
  const claim = useApp((s) => s.referralClaim);
  const capture = useApp((s) => s.captureReferral);
  const { user } = useSession();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const claimFor = claim && referral && claim.code === referral.code && claim.userId === user?.id ? claim.result : null;
  const status = !referral
    ? null
    : claimFor === 'applied' || claimFor === 'kept' || claimFor === 'locked'
      ? 'Applied to your account'
      : claimFor === 'unknown_code'
        ? 'Code not recognised'
        : claimFor === 'own_code'
          ? "That's your own code"
          : hasBackend
            ? user
              ? 'Applying…'
              : 'Applies when you sign in'
            : 'Saved on this device';

  return (
    <View style={{ gap: space.xs }}>
      <Row label="Partner code" detail={referral ? `${referral.code} · ${status}` : 'Got a code from a creator? Enter it here.'} />
      <View style={styles.codeEntry}>
        <TextInput
          value={draft}
          onChangeText={(t) => {
            setDraft(t);
            setError(null);
          }}
          placeholder="CODE"
          placeholderTextColor={colors.textFaint}
          autoCapitalize="characters"
          autoCorrect={false}
          style={styles.codeInput}
          accessibilityLabel="Partner code"
        />
        <Pressable
          accessibilityRole="button"
          disabled={!draft.trim()}
          onPress={() => {
            const code = capture(draft, 'code');
            if (code) {
              haptics.success();
              setDraft('');
            } else {
              haptics.error();
              setError('Codes are 3–16 letters or numbers');
            }
          }}
          style={({ pressed }) => [styles.codeApply, { opacity: !draft.trim() ? 0.4 : pressed ? 0.7 : 1 }]}>
          <Txt variant="bodyStrong" color={colors.accent}>
            Apply
          </Txt>
        </Pressable>
      </View>
      {error ? (
        <Txt variant="caption" color={colors.stop} style={{ fontSize: 12 }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

function Section({ title, children, delay = 0 }: { title: string; children: ReactNode; delay?: number }) {
  return (
    <Animated.View entering={FadeInDown.duration(500).delay(delay)} style={{ gap: space.xs }}>
      <Txt variant="label" style={{ paddingHorizontal: 4 }}>
        {title}
      </Txt>
      <Glass strong style={styles.section}>
        {children}
      </Glass>
    </Animated.View>
  );
}

function Row({ label, detail, children }: { label: string; detail?: string; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="bodyStrong">{label}</Txt>
        {detail ? (
          <Txt variant="caption" style={{ fontSize: 12 }}>
            {detail}
          </Txt>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  name: {
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 34,
    color: colors.text,
    paddingVertical: 4,
    letterSpacing: -0.8,
  },
  section: { padding: space.md, gap: space.sm, borderRadius: radius.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { paddingVertical: 6 },
  agree: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52 },
  codeEntry: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  codeInput: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
    color: colors.text,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 16,
    letterSpacing: 1.5,
  },
  codeApply: { height: 44, paddingHorizontal: space.md, justifyContent: 'center' },
});
