import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_500Medium, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AudioSync } from '@/components/AudioSync';
import { HazardSync } from '@/components/HazardSync';
import { ReferralSync } from '@/components/ReferralSync';
import { hasValidAgreement, useApp } from '@/state/store';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, primary: colors.accent, text: colors.text, border: colors.stroke },
};

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_700Bold,
  });
  const hydrated = useApp((s) => s.hydrated);
  const agreed = useApp((s) => hasValidAgreement(s.agreement));
  const ready = fontsLoaded && hydrated;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <ReferralSync />
      <AudioSync />
      {agreed ? <HazardSync /> : null}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade_from_bottom' }}>
        {/* Partner links store their code even before the agreement is accepted. */}
        <Stack.Screen name="r/[code]" options={{ animation: 'none' }} />
        {/* Nothing else is reachable until the safety agreement is accepted. */}
        <Stack.Protected guard={!agreed}>
          <Stack.Screen name="agreement" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={agreed}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="builder" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
          <Stack.Screen name="track/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="drive/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="partners" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="sign-in" options={{ animation: 'slide_from_bottom' }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
