import { setAudioModeAsync, setIsAudioActiveAsync, type InterruptionMode } from 'expo-audio';
import { Platform } from 'react-native';

import type { MusicMode } from '@/state/store';

/**
 * How callouts share the speaker with music from other apps.
 *
 * On iPhone the app's audio session is switched on only while a callout is
 * speaking: other apps lower their volume (duck), keep playing (mix) or pause
 * for that moment, then return to normal when the session is switched off.
 * The amount music is lowered is set by iOS, not by apps.
 *
 * Android's text-to-speech doesn't take audio focus, so music keeps playing
 * at full volume there whatever the setting.
 */
export const musicControlSupported = Platform.OS === 'ios';

const MODES: Record<MusicMode, InterruptionMode> = {
  duck: 'duckOthers',
  mix: 'mixWithOthers',
  pause: 'doNotMix',
};

let active = false;

export async function applyMusicMode(mode: MusicMode) {
  if (!musicControlSupported) return;
  try {
    // Callouts also play with the ringer switch on silent: they're safety information.
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: MODES[mode], shouldPlayInBackground: false, allowsRecording: false });
  } catch {
    // Leave the system default in place.
  }
}

/** Starts a callout burst: lowers or pauses other audio according to the setting. */
export async function beginCallouts() {
  if (!musicControlSupported || active) return;
  active = true;
  try {
    await setIsAudioActiveAsync(true);
  } catch {
    // Speak anyway.
  }
}

/** Ends a callout burst: other apps return to their normal volume. */
export async function endCallouts() {
  if (!musicControlSupported || !active) return;
  active = false;
  try {
    await setIsAudioActiveAsync(false);
  } catch {
    // Nothing else to do.
  }
}
