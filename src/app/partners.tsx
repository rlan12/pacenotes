import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check, ChevronLeft, Link2, LogIn, Percent, Send, Share2, ShieldCheck, UserPlus, Users } from 'lucide-react-native';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop } from '@/components/Graphics';
import { Button, Chip, IconButton } from '@/components/Pressables';
import { Txt } from '@/components/Txt';
import { exampleEarnings, formatCents, normalizeCode, PARTNER_PROGRAM, summarizeLedger } from '@/core/affiliate';
import { useSession } from '@/hooks/useSession';
import { hasBackend } from '@/services/config';
import { haptics } from '@/services/haptics';
import {
  applyToProgram,
  fetchLedger,
  fetchMyPartner,
  fetchStats,
  partnerLinks,
  type LedgerRow,
  type Partner,
  type PartnerStats,
} from '@/services/partners';
import { colors, gradients, radius, space } from '@/theme';

const P = PARTNER_PROGRAM;
const pct = (r: number) => `${Math.round(r * 100)}%`;
/** Illustration only: the subscription price is not final. */
const EXAMPLE_PRICE_CENTS = 799;

const TERMS = [
  'Show Pacenote only on closed courses, at events or in Simulate mode. Never show racing or speeding on open public roads, or a phone being handled while driving.',
  'Say it is a paid link every time: in the video or post, and next to the link.',
  'No promises about earnings, and no search ads bidding on the Pacenote name.',
  'Your own subscription earns nothing.',
  `Commissions are ${pct(P.directRate)} of what Pacenote receives after store fees, for each customer's first ${P.commissionMonths} months. Refunded payments are reversed.`,
  `Payouts are monthly after a ${P.holdDays}-day hold, once your balance reaches ${formatCents(P.minPayoutCents)}. A W-9 (US) or W-8BEN (outside the US) is required first.`,
  'Breaking these rules can end your partnership, and unpaid commissions are forfeited.',
];

export default function PartnersScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ recruit?: string }>();
  const { user, ready } = useSession();
  const [partner, setPartner] = useState<Partner | null | undefined>(undefined);
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [ledger, setLedger] = useState<{ rows: LedgerRow[]; loadedAt: number }>({ rows: [], loadedAt: 0 });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setError(null);
      const p = await fetchMyPartner();
      setPartner(p);
      if (p?.status === 'approved') {
        const [s, l] = await Promise.all([fetchStats(), fetchLedger()]);
        setStats(s);
        setLedger({ rows: l, loadedAt: Date.now() });
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const example = exampleEarnings(20, EXAMPLE_PRICE_CENTS, 20);

  let action: ReactNode;
  if (!hasBackend) {
    action = (
      <Notice title="Applications open with accounts" body="This build has no backend yet, so partner sign-ups are switched off." />
    );
  } else if (!ready || (user && partner === undefined && !error)) {
    action = <Notice title="Loading…" body="" />;
  } else if (!user) {
    action = <Button label="Sign in to apply" icon={LogIn} onPress={() => router.push('/sign-in')} shimmer />;
  } else if (!partner) {
    action = <ApplyForm recruitCode={params.recruit ? normalizeCode(params.recruit) : null} onApplied={load} defaultEmail={user.email ?? ''} />;
  } else if (partner.status === 'pending') {
    action = (
      <Notice
        title="Application received"
        body={`Your code ${partner.code} is reserved. This page updates once your application has been reviewed.`}
        icon={<Check size={18} color={colors.go} />}
      />
    );
  } else if (partner.status === 'rejected') {
    action = <Notice title="Application not approved" body="Your application wasn't approved this time." />;
  } else if (partner.status === 'suspended') {
    action = <Notice title="Partnership paused" body="Your partner account is suspended. Contact support to find out more." />;
  } else {
    action = <Dashboard partner={partner} stats={stats} ledger={ledger.rows} now={ledger.loadedAt} />;
  }

  return (
    <View style={styles.root}>
      <Backdrop hue={150} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 68, paddingBottom: insets.bottom + space.xxl, paddingHorizontal: space.md, gap: space.md }}>
        <Animated.View entering={FadeInDown.duration(450)} style={{ gap: space.xs }}>
          <Txt variant="label" color={colors.go}>
            Earn with Pacenote
          </Txt>
          <Txt variant="hero" style={{ fontSize: 34, lineHeight: 40 }}>
            {P.name}
          </Txt>
          <Txt variant="body">
            Share Pacenote with your audience and earn {pct(P.directRate)} of every subscription payment they make for their first
            year.
          </Txt>
        </Animated.View>

        {partner?.status !== 'approved' ? (
          <Animated.View entering={FadeInDown.duration(450).delay(80)} style={{ gap: space.sm }}>
            <Step icon={Link2} title="Share your link or code" body="Viewers can tap your link, or type your code in the app if they watch on another screen." />
            <Step icon={Percent} title={`Earn ${pct(P.directRate)} for ${P.commissionMonths} months`} body="On every payment from each customer you bring in, starting with their first." />
            <Step
              icon={Users}
              title={`Bring in partners, earn ${pct(P.overrideRate)} more`}
              body={`When a partner you recruited makes a sale, you earn ${pct(P.overrideRate)} on top. It comes from Pacenote's share, never theirs. Two levels only.`}
            />
            <Glass strong style={styles.example}>
              <Txt variant="label">Example</Txt>
              <Txt variant="bodyStrong">
                20 subscribers through your code ≈ {formatCents(example.directCents)} a month
              </Txt>
              <Txt variant="caption" style={{ fontSize: 12 }}>
                Plus {formatCents(example.overrideCents)} a month if a partner you recruited also brings in 20. Based on{' '}
                {formatCents(EXAMPLE_PRICE_CENTS)}/month after the app store&apos;s fee; pricing isn&apos;t final.
              </Txt>
            </Glass>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.duration(450).delay(140)}>{action}</Animated.View>
        {error ? (
          <Txt variant="caption" color={colors.stop}>
            {error}
          </Txt>
        ) : null}

        <Animated.View entering={FadeInDown.duration(450).delay(200)} style={{ gap: space.xs }}>
          <Txt variant="label" style={{ paddingHorizontal: 4 }}>
            Partner rules
          </Txt>
          <Glass strong style={{ padding: space.md, gap: space.sm }}>
            {TERMS.map((t) => (
              <View key={t} style={styles.rule}>
                <ShieldCheck size={16} color={colors.go} style={{ marginTop: 2 }} />
                <Txt variant="caption" style={{ flex: 1 }}>
                  {t}
                </Txt>
              </View>
            ))}
          </Glass>
        </Animated.View>
      </ScrollView>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(5,7,11,0.95)', 'rgba(5,7,11,0.7)', 'rgba(5,7,11,0)']}
        style={[styles.headerFade, { height: insets.top + 76 }]}
      />
      <View style={[styles.header, { top: insets.top + space.xs }]}>
        <IconButton icon={ChevronLeft} accessibilityLabel="Back" onPress={() => router.back()} />
      </View>
    </View>
  );
}

/* --------------------------------- pieces -------------------------------- */

function Step({ icon: Icon, title, body }: { icon: typeof Link2; title: string; body: string }) {
  return (
    <Glass strong style={styles.step}>
      <View style={styles.stepIcon}>
        <Icon size={18} color={colors.go} strokeWidth={2.4} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="caption">{body}</Txt>
      </View>
    </Glass>
  );
}

function Notice({ title, body, icon }: { title: string; body: string; icon?: ReactNode }) {
  return (
    <Glass strong style={{ padding: space.md, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {icon}
        <Txt variant="bodyStrong">{title}</Txt>
      </View>
      {body ? <Txt variant="caption">{body}</Txt> : null}
    </Glass>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  autoCapitalize = 'none',
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  hint?: string;
  autoCapitalize?: 'none' | 'words' | 'characters';
  keyboardType?: 'default' | 'email-address' | 'url';
}) {
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="label">{label}</Txt>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType}
        style={styles.input}
        accessibilityLabel={label}
      />
      {hint ? (
        <Txt variant="caption" color={colors.textFaint} style={{ fontSize: 12 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

function ApplyForm({ recruitCode, onApplied, defaultEmail }: { recruitCode: string | null; onApplied: () => void; defaultEmail: string }) {
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [channelUrl, setChannelUrl] = useState('');
  const [audience, setAudience] = useState('');
  const [payoutEmail, setPayoutEmail] = useState(defaultEmail);
  const [recruit, setRecruit] = useState(recruitCode ?? '');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const normalized = normalizeCode(code);
  const canSubmit = !!normalized && displayName.trim().length > 0 && agreed && !busy;

  const submit = async () => {
    if (!normalized) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await applyToProgram({
        code: normalized,
        displayName,
        channelUrl,
        audience,
        payoutEmail,
        recruitCode: normalizeCode(recruit),
      });
      if (result === 'applied' || result === 'already_applied') {
        haptics.success();
        onApplied();
      } else {
        haptics.error();
        setMessage(result === 'code_taken' ? 'That code is already taken. Try another.' : 'Codes are 3–16 letters or numbers.');
      }
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Glass strong style={{ padding: space.md, gap: space.md }}>
      <Txt variant="headline">Apply</Txt>
      <Field label="Name or channel" value={displayName} onChangeText={setDisplayName} placeholder="Ridge Line Racing" autoCapitalize="words" />
      <Field
        label="Your code"
        value={code}
        onChangeText={setCode}
        placeholder="RIDGELINE"
        autoCapitalize="characters"
        hint={normalized ? `Viewers will enter ${normalized}` : '3–16 letters or numbers'}
      />
      <Field label="Where you post" value={channelUrl} onChangeText={setChannelUrl} placeholder="https://youtube.com/@…" keyboardType="url" />
      <Field label="Your audience (optional)" value={audience} onChangeText={setAudience} placeholder="Track-day drivers, hill-climb clubs…" />
      <Field label="Payout email" value={payoutEmail} onChangeText={setPayoutEmail} placeholder="you@example.com" keyboardType="email-address" />
      <Field
        label="Referred by a partner? (optional)"
        value={recruit}
        onChangeText={setRecruit}
        placeholder="Their code"
        autoCapitalize="characters"
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        onPress={() => {
          haptics.select();
          setAgreed((a) => !a);
        }}
        style={styles.agree}>
        <View style={[styles.box, agreed && { backgroundColor: colors.go, borderColor: colors.go }]}>
          {agreed ? <Check size={14} color="#03140D" strokeWidth={3.2} /> : null}
        </View>
        <Txt variant="caption" color={agreed ? colors.text : colors.textDim} style={{ flex: 1 }}>
          I agree to the partner rules below (version {P.termsVersion}).
        </Txt>
      </Pressable>
      <Button label={busy ? 'Sending…' : 'Send application'} icon={Send} variant="go" disabled={!canSubmit} onPress={submit} />
      {message ? (
        <Txt variant="caption" color={colors.stop}>
          {message}
        </Txt>
      ) : null}
    </Glass>
  );
}

function Dashboard({ partner, stats, ledger, now }: { partner: Partner; stats: PartnerStats | null; ledger: LedgerRow[]; now: number }) {
  const balances = useMemo(() => summarizeLedger(ledger, now), [ledger, now]);
  const links = partnerLinks(partner.code);
  const share = (message: string) => {
    haptics.tap();
    Share.share({ message }).catch(() => {});
  };

  return (
    <View style={{ gap: space.md }}>
      <Glass strong style={styles.codeCard}>
        <Txt variant="label">Your code</Txt>
        <Txt variant="hero" style={{ fontSize: 40, lineHeight: 46, letterSpacing: 2 }} color={gradients.go[0]}>
          {partner.code}
        </Txt>
        <View style={styles.row}>
          <Button
            label="Share code"
            icon={Share2}
            variant="go"
            style={{ flex: 1 }}
            onPress={() => share(`Use code ${partner.code} in Pacenote. ${links.sales} (paid link)`)}
          />
          <Button
            label="Invite partners"
            icon={UserPlus}
            variant="glass"
            style={{ flex: 1 }}
            onPress={() => share(`Join ${P.name} and earn ${pct(P.directRate)} sharing Pacenote: ${links.recruit}`)}
          />
        </View>
        <Txt variant="caption" color={colors.textFaint} style={{ fontSize: 12 }}>
          Link: {links.sales}
        </Txt>
      </Glass>

      <View style={styles.row}>
        <Stat label="Sign-ups" value={stats ? String(stats.signups) : '—'} />
        <Stat label="Paying" value={stats ? String(stats.paying_customers) : '—'} />
        <Stat label="Recruits" value={stats ? String(stats.recruits) : '—'} />
      </View>

      <Glass strong style={{ padding: space.md, gap: space.sm }}>
        <Txt variant="headline">Earnings</Txt>
        <View style={styles.row}>
          <Money label="On hold" cents={balances.pendingCents} />
          <Money label="Available" cents={balances.availableCents} highlight />
          <Money label="Paid" cents={balances.paidCents} />
        </View>
        <Txt variant="caption" style={{ fontSize: 12 }}>
          {balances.payoutDue
            ? 'Your available balance will be included in the next monthly payout.'
            : `Payouts go out monthly once your available balance reaches ${formatCents(P.minPayoutCents)}. New earnings are held ${P.holdDays} days in case of refunds.`}
        </Txt>
        {partner.tax_form === 'missing' ? (
          <Chip label="Tax form needed before your first payout" color={colors.warn} />
        ) : null}
      </Glass>

      <Glass strong style={{ paddingVertical: space.xs }}>
        <Txt variant="label" style={{ paddingHorizontal: space.md, paddingVertical: space.xs }}>
          Recent commissions
        </Txt>
        {ledger.length === 0 ? (
          <Txt variant="caption" style={{ paddingHorizontal: space.md, paddingBottom: space.sm }}>
            Nothing yet. Commissions appear here after your customers&apos; payments.
          </Txt>
        ) : (
          ledger.slice(0, 30).map((l) => (
            <View key={l.id} style={styles.ledgerRow}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{l.kind === 'direct' ? 'Your customer' : l.kind === 'override' ? 'Recruit’s customer' : 'Refund'}</Txt>
                <Txt variant="caption" style={{ fontSize: 12 }}>
                  {new Date(l.createdAt).toLocaleDateString()} · {entryStatus(l, now)}
                </Txt>
              </View>
              <Txt variant="mono" color={l.reversedAt ? colors.textFaint : l.amountCents < 0 ? colors.stop : colors.text}>
                {formatCents(l.amountCents)}
              </Txt>
            </View>
          ))
        )}
      </Glass>
    </View>
  );
}

function entryStatus(l: LedgerRow, now: number): string {
  if (l.reversedAt) return 'Reversed';
  if (l.paidAt) return 'Paid';
  if (l.availableAt > now) return `On hold until ${new Date(l.availableAt).toLocaleDateString()}`;
  return 'Available';
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Glass strong style={styles.stat}>
      <Txt variant="stat">{value}</Txt>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {label}
      </Txt>
    </Glass>
  );
}

function Money({ label, cents, highlight }: { label: string; cents: number; highlight?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {label}
      </Txt>
      <Txt variant="stat" style={{ fontSize: 20 }} color={highlight ? colors.go : colors.text}>
        {formatCents(cents)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerFade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', left: space.md },
  step: { flexDirection: 'row', gap: space.sm, padding: space.md, alignItems: 'flex-start' },
  stepIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(46,230,166,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  example: { padding: space.md, gap: 4 },
  rule: { flexDirection: 'row', gap: space.sm },
  input: {
    height: 48,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
    color: colors.text,
    fontFamily: 'Inter_500Medium',
    fontSize: 15,
  },
  agree: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.strokeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeCard: { padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, padding: space.md, alignItems: 'center', gap: 2 },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.stroke,
  },
});
