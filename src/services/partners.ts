import { PARTNER_PROGRAM, type Attribution, type LedgerEntry, type PartnerStatus } from '@/core/affiliate';

import { config } from './config';
import { supabase } from './supabase';

/** Results the server can return when a referral is claimed. */
export type ClaimResult = 'applied' | 'kept' | 'locked' | 'unknown_code' | 'own_code';
export type ApplyResult = 'applied' | 'already_applied' | 'bad_code' | 'code_taken';

export interface Partner {
  id: string;
  code: string;
  status: PartnerStatus;
  display_name: string;
  channel_url: string | null;
  payout_email: string | null;
  tax_form: 'missing' | 'w9' | 'w8ben';
  created_at: string;
  approved_at: string | null;
}

export interface PartnerStats {
  signups: number;
  paying_customers: number;
  recruits: number;
}

export interface LedgerRow extends LedgerEntry {
  id: number;
  kind: 'direct' | 'override' | 'clawback';
  createdAt: number;
}

function client() {
  if (!supabase) throw new Error('Accounts are not set up yet');
  return supabase;
}

/* --------------------------------- auth ---------------------------------- */

/** Emails a 6-digit sign-in code (creates the account on first use). */
export async function sendSignInCode(email: string) {
  const { error } = await client().auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
  if (error) throw error;
}

export async function verifySignInCode(email: string, token: string) {
  const { error } = await client().auth.verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
  if (error) throw error;
}

export async function signOut() {
  await client().auth.signOut();
}

/* ------------------------------- referrals ------------------------------- */

export async function claimReferral(a: Attribution): Promise<ClaimResult> {
  const { data, error } = await client().rpc('claim_referral', {
    p_code: a.code,
    p_source: a.source,
    p_captured_at: new Date(a.capturedAt).toISOString(),
  });
  if (error) throw error;
  return data as ClaimResult;
}

/* -------------------------------- partners ------------------------------- */

export interface Application {
  code: string;
  displayName: string;
  channelUrl: string;
  audience: string;
  payoutEmail: string;
  recruitCode: string | null;
}

export async function applyToProgram(a: Application): Promise<ApplyResult> {
  const { data, error } = await client().rpc('apply_partner', {
    p_code: a.code,
    p_display_name: a.displayName.trim(),
    p_channel_url: a.channelUrl.trim() || null,
    p_audience: a.audience.trim() || null,
    p_payout_email: a.payoutEmail.trim() || null,
    p_recruit_code: a.recruitCode,
    p_terms_version: PARTNER_PROGRAM.termsVersion,
  });
  if (error) throw error;
  return data as ApplyResult;
}

export async function fetchMyPartner(): Promise<Partner | null> {
  const { data, error } = await client()
    .from('partners')
    .select('id, code, status, display_name, channel_url, payout_email, tax_form, created_at, approved_at')
    .maybeSingle();
  if (error) throw error;
  return (data as Partner | null) ?? null;
}

export async function fetchStats(): Promise<PartnerStats> {
  const { data, error } = await client().rpc('partner_stats');
  if (error) throw error;
  return (data as PartnerStats | null) ?? { signups: 0, paying_customers: 0, recruits: 0 };
}

export async function fetchLedger(): Promise<LedgerRow[]> {
  const db = client();
  const [{ data: rows, error }, { data: payouts, error: pErr }] = await Promise.all([
    db
      .from('commissions')
      .select('id, kind, amount_cents, available_at, reversed_at, payout_id, created_at')
      .order('created_at', { ascending: false })
      .limit(200),
    db.from('payouts').select('id, status, sent_at'),
  ]);
  if (error) throw error;
  if (pErr) throw pErr;
  const sent = new Map<string, number>();
  for (const p of payouts ?? []) if (p.status === 'sent' && p.sent_at) sent.set(p.id, Date.parse(p.sent_at));
  return (rows ?? []).map((r) => ({
    id: r.id,
    kind: r.kind,
    amountCents: r.amount_cents,
    availableAt: Date.parse(r.available_at),
    reversedAt: r.reversed_at ? Date.parse(r.reversed_at) : null,
    paidAt: r.payout_id ? (sent.get(r.payout_id) ?? null) : null,
    createdAt: Date.parse(r.created_at),
  }));
}

/* --------------------------------- links --------------------------------- */

/**
 * Shareable links for a partner. With a web domain configured
 * (EXPO_PUBLIC_LINK_BASE) these are https links that can open the app;
 * otherwise app-scheme links, which only work where the app is installed.
 * The code itself always works: new users can type it in the app.
 */
export function partnerLinks(code: string) {
  const base = config.linkBase.replace(/\/$/, '');
  return base
    ? { sales: `${base}/r/${code}`, recruit: `${base}/partners?recruit=${code}` }
    : { sales: `pacenote://r/${code}`, recruit: `pacenote://partners?recruit=${code}` };
}
