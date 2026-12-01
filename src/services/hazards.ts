import { haversine } from '@/core/geo';
import type { Hazard, HazardType, HazardVote, LngLat } from '@/core/types';

import { useApp } from '@/state/store';

import { supabase } from './supabase';

/**
 * Shared hazards (supabase/migrations/0003). Public reports and "Still
 * there?" answers go to the server when you're signed in; personal hazards
 * never leave the phone.
 */

export type RemoteReportResult = 'reported' | 'merged' | 'duplicate' | 'too_far' | 'cooldown' | 'hour_limit' | 'bad_type' | 'no_location';

interface NearRow {
  id: string;
  type: HazardType;
  lng: number;
  lat: number;
  note: string | null;
  track_id: string | null;
  reporter_name: string | null;
  status: 'unconfirmed' | 'confirmed';
  confirmations: number;
  denials: number;
  created_at: string;
  expires_at: string;
  mine: boolean;
  my_vote: HazardVote | null;
}

export async function reportRemote(h: Hazard): Promise<{ result: RemoteReportResult; id?: string }> {
  if (!supabase) throw new Error('Accounts are not set up yet');
  const from = h.reportedFrom ?? h.coord;
  const { data, error } = await supabase.rpc('report_hazard', {
    p_type: h.type,
    p_lng: h.coord[0],
    p_lat: h.coord[1],
    p_from_lng: from[0],
    p_from_lat: from[1],
    p_track: null,
    p_note: h.note ?? null,
  });
  if (error) throw error;
  return data as { result: RemoteReportResult; id?: string };
}

export async function voteRemote(remoteId: string, vote: HazardVote): Promise<string> {
  if (!supabase) throw new Error('Accounts are not set up yet');
  const { data, error } = await supabase.rpc('vote_hazard', { p_hazard: remoteId, p_vote: vote });
  if (error) throw error;
  return data as string;
}

export async function withdrawRemote(remoteId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('withdraw_hazard', { p_hazard: remoteId });
  if (error) throw error;
}

export async function fetchNear(center: LngLat, radiusM: number): Promise<Hazard[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('hazards_near', { p_lng: center[0], p_lat: center[1], p_radius_m: radiusM });
  if (error) throw error;
  return ((data ?? []) as NearRow[]).map((r) => ({
    id: `r-${r.id}`,
    remoteId: r.id,
    type: r.type,
    coord: [r.lng, r.lat] as LngLat,
    note: r.note ?? undefined,
    reportedBy: r.reporter_name ?? undefined,
    reportedAt: Date.parse(r.created_at),
    expiresAt: Date.parse(r.expires_at),
    confirmations: r.confirmations,
    denials: r.denials,
    scope: 'public' as const,
    status: r.status,
    mine: r.mine,
    myVote: r.my_vote,
  }));
}

/** True when a point is inside the circle that was fetched. */
export const insideCircle = (center: LngLat, radiusM: number) => (h: Hazard) => haversine(h.coord, center) <= radiusM;

/**
 * Your answer to "Still there?" (or the hazard details card). Applied on the
 * phone straight away and sent to the server when the hazard is shared.
 * Answers given during a simulation are not sent.
 */
export function answerHazard(h: Hazard, vote: HazardVote, opts: { share: boolean }) {
  useApp.getState().voteHazard(h.id, vote);
  if (opts.share && h.remoteId && supabase) voteRemote(h.remoteId, vote).catch(() => {});
}

/** Deletes one of your hazards (and takes back a shared report). */
export function deleteHazard(h: Hazard) {
  useApp.getState().removeHazard(h.id);
  if (h.mine && h.remoteId) withdrawRemote(h.remoteId).catch(() => {});
}
