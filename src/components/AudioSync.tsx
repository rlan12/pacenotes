import { useEffect } from 'react';

import { applyMusicMode } from '@/services/audioMode';
import { speech } from '@/services/speech';
import { useApp } from '@/state/store';

/** Applies the callout sound settings app-wide whenever they change. Renders nothing. */
export function AudioSync() {
  const musicMode = useApp((s) => s.settings.musicMode);
  const volume = useApp((s) => s.settings.calloutVolume);
  const rate = useApp((s) => s.settings.voiceRate);
  const enabled = useApp((s) => s.settings.voiceEnabled);

  useEffect(() => {
    void applyMusicMode(musicMode);
  }, [musicMode]);

  useEffect(() => {
    speech.configure({ volume, rate, muted: !enabled });
  }, [volume, rate, enabled]);

  return null;
}
