import { router } from 'expo-router';
import { ArrowRight, Mail, X } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Backdrop } from '@/components/Graphics';
import { Button, IconButton } from '@/components/Pressables';
import { Txt } from '@/components/Txt';
import { hasBackend } from '@/services/config';
import { haptics } from '@/services/haptics';
import { sendSignInCode, verifySignInCode } from '@/services/partners';
import { colors, radius, space } from '@/theme';
import { motion } from '@/theme/motion';

/** Passwordless sign-in: we email a 6-digit code. */
export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendSignInCode(email);
      setStep('code');
      haptics.success();
    } catch (e) {
      setError((e as Error).message);
      haptics.error();
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await verifySignInCode(email, code);
      haptics.success();
      router.back();
    } catch (e) {
      setError((e as Error).message);
      haptics.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Backdrop hue={205} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={[styles.top, { paddingTop: insets.top + space.xs }]}>
          <IconButton icon={X} accessibilityLabel="Close" onPress={() => router.back()} />
        </View>
        <View style={styles.body}>
          <Txt variant="label">Your account</Txt>
          <Txt variant="hero" style={{ fontSize: 34, lineHeight: 40 }}>
            Sign in
          </Txt>
          <Txt variant="body" style={{ marginBottom: space.md }}>
            We&apos;ll email you a 6-digit code. No password needed; a new account is created the first time.
          </Txt>

          {!hasBackend ? (
            <Glass strong style={styles.card}>
              <Txt variant="bodyStrong">Accounts aren&apos;t switched on yet</Txt>
              <Txt variant="caption">This build has no backend configured. Everything else works on this device.</Txt>
            </Glass>
          ) : step === 'email' ? (
            <Animated.View key="email" entering={motion.cardIn} style={{ gap: space.sm }}>
              <View style={styles.inputRow}>
                <Mail size={18} color={colors.textFaint} />
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={colors.textFaint}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType="emailAddress"
                  autoFocus
                  returnKeyType="next"
                  onSubmitEditing={() => validEmail && send()}
                  style={styles.input}
                  accessibilityLabel="Email address"
                />
              </View>
              <Button label={busy ? 'Sending…' : 'Email me a code'} icon={ArrowRight} disabled={!validEmail || busy} onPress={send} />
            </Animated.View>
          ) : (
            <Animated.View key="code" entering={motion.cardIn} style={{ gap: space.sm }}>
              <Txt variant="caption">Enter the code sent to {email.trim()}.</Txt>
              <TextInput
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={colors.textFaint}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                autoFocus
                style={[styles.input, styles.codeInput]}
                accessibilityLabel="Six-digit code"
              />
              <Button label={busy ? 'Checking…' : 'Sign in'} variant="go" disabled={code.length !== 6 || busy} onPress={verify} />
              <Button label="Use a different email" variant="glass" onPress={() => setStep('email')} />
            </Animated.View>
          )}
          {error ? (
            <Animated.View entering={FadeIn}>
              <Txt variant="caption" color={colors.stop} style={{ marginTop: space.sm }}>
                {error}
              </Txt>
            </Animated.View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: space.md, flexDirection: 'row' },
  body: { flex: 1, paddingHorizontal: space.md, paddingTop: space.xl, gap: space.xs },
  card: { padding: space.md, gap: 4 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
  },
  input: { flex: 1, height: 52, color: colors.text, fontFamily: 'Inter_500Medium', fontSize: 16 },
  codeInput: {
    flex: 0,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.strokeStrong,
    textAlign: 'center',
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 28,
    letterSpacing: 10,
    height: 64,
  },
});
