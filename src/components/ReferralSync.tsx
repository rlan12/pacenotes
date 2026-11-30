import { useEffect } from 'react';

import { useSession } from '@/hooks/useSession';
import { claimReferral } from '@/services/partners';
import { useApp } from '@/state/store';

/**
 * Sends a captured partner referral to the server once the user is signed
 * in, so it can be matched to their subscription later. Renders nothing.
 */
export function ReferralSync() {
  const { user } = useSession();
  const referral = useApp((s) => s.referral);
  const claim = useApp((s) => s.referralClaim);
  const setClaim = useApp((s) => s.setReferralClaim);

  useEffect(() => {
    if (!user || !referral) return;
    if (claim && claim.userId === user.id && claim.code === referral.code) return;
    let cancelled = false;
    claimReferral(referral)
      .then((result) => {
        if (!cancelled) setClaim({ code: referral.code, userId: user.id, result, at: Date.now() });
      })
      .catch(() => {
        // Offline or server error: try again on the next launch or sign-in.
      });
    return () => {
      cancelled = true;
    };
  }, [user, referral, claim, setClaim]);

  return null;
}
