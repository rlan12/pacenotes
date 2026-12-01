import { useEffect } from 'react';

import { useSession } from '@/hooks/useSession';
import { reportRemote } from '@/services/hazards';
import { useApp } from '@/state/store';

/**
 * Shares your public hazard reports once you're signed in (including ones
 * made while signed out or offline). Renders nothing.
 */
export function HazardSync() {
  const { user } = useSession();
  const hazards = useApp((s) => s.hazards);
  const pending = hazards.filter((h) => h.scope === 'public' && h.mine && !h.remoteId);
  const key = pending.map((h) => h.id).join(',');

  useEffect(() => {
    if (!user || !key) return;
    let cancelled = false;
    (async () => {
      for (const id of key.split(',')) {
        if (cancelled) return;
        const { hazards: all, updateHazard, removeHazard } = useApp.getState();
        const h = all.find((x) => x.id === id);
        if (!h || h.expiresAt <= Date.now()) continue;
        try {
          const { result, id: remoteId } = await reportRemote(h);
          if (result === 'reported' || result === 'duplicate') updateHazard(id, { remoteId });
          // Someone already reported it; yours counted as a confirmation. Theirs
          // arrives with the next refresh.
          else if (result === 'merged') removeHazard(id);
          // Over the limit right now: try again on the next change or launch.
          else if (result === 'cooldown' || result === 'hour_limit') continue;
          // Refused for good (e.g. reported from too far away): keep it just for you.
          else updateHazard(id, { scope: 'personal', status: 'confirmed' });
        } catch {
          return; // Offline or server error: retry later.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, key]);

  return null;
}
