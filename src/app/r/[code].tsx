import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { useApp } from '@/state/store';

/**
 * Partner links (pacenote://r/CODE, or https://<domain>/r/CODE once a domain
 * is set up) land here: the code is stored, then the app opens as usual.
 * This route sits outside the agreement gate so the code is kept even on a
 * first launch.
 */
export default function ReferralLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const capture = useApp((s) => s.captureReferral);
  useEffect(() => {
    if (code) capture(String(code), 'link');
    router.replace('/');
  }, [code, capture]);
  return null;
}
