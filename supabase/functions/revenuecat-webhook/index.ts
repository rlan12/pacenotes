// RevenueCat -> Pacenote Partners.
//
// Receives RevenueCat webhook events, records each subscription payment and
// pays partner commissions using the same rules the app shows partners
// (../_shared/affiliate.ts). Refunds reverse or claw back commissions.
//
// Secrets (supabase secrets set ...):
//   REVENUECAT_WEBHOOK_AUTH  the exact Authorization header value configured in RevenueCat
//   ALLOW_SANDBOX            "true" to pay commissions on sandbox purchases while testing
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
//
// The app must identify RevenueCat customers by their Supabase user id
// (Purchases.logIn(user.id)) so payments can be matched to referrals.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { computeCommissions, netProceedsCents, type CommissionContext, type PartnerStatus } from '../_shared/affiliate.ts';

interface RevenueCatEvent {
  id: string;
  type: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  transaction_id?: string;
  price?: number | null;
  currency?: string;
  store?: string;
  environment?: 'SANDBOX' | 'PRODUCTION';
  event_timestamp_ms?: number;
  purchased_at_ms?: number;
  takehome_percentage?: number | null;
  commission_percentage?: number | null;
  tax_percentage?: number | null;
  cancel_reason?: string;
}

const PAYMENT_EVENTS = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function customerIdOf(e: RevenueCatEvent): string | null {
  const ids = [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])];
  return ids.find((id): id is string => !!id && UUID.test(id)) ?? null;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_AUTH');
  if (!secret || !safeEqual(req.headers.get('Authorization') ?? '', secret)) return json({ error: 'unauthorized' }, 401);

  let event: RevenueCatEvent;
  try {
    event = (await req.json()).event;
    if (!event?.id || !event?.type) throw new Error('missing event');
  } catch {
    return json({ error: 'bad payload' }, 400);
  }

  if (event.environment === 'SANDBOX' && Deno.env.get('ALLOW_SANDBOX') !== 'true') {
    return json({ ok: true, ignored: 'sandbox' });
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Refunds arrive as cancellations with the CUSTOMER_SUPPORT reason.
  if (event.type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT' && event.transaction_id) {
    const refundedAt = new Date(event.event_timestamp_ms ?? Date.now()).toISOString();
    const { data, error } = await db.rpc('record_refund', { p_transaction_id: event.transaction_id, p_refunded_at: refundedAt });
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, reversed: data });
  }

  if (!PAYMENT_EVENTS.has(event.type) || !event.transaction_id) return json({ ok: true, ignored: event.type });

  const paidAt = event.purchased_at_ms ?? event.event_timestamp_ms ?? Date.now();
  const grossCents = Math.round((event.price ?? 0) * 100);
  const storeFee =
    event.commission_percentage ?? (event.takehome_percentage != null ? 1 - event.takehome_percentage : null);
  const netCents = netProceedsCents(grossCents, storeFee, event.tax_percentage ?? 0);
  const customerId = customerIdOf(event);

  let lines: ReturnType<typeof computeCommissions>['lines'] = [];
  let notes: string[] = [];
  if (!customerId) {
    notes = ['customer not signed in'];
  } else {
    const { data: ctx, error } = await db.rpc('affiliate_context', { p_customer: customerId });
    if (error) return json({ error: error.message }, 500);
    const c = ctx as {
      customer_first_paid_at: string | null;
      partner: { id: string; user_id: string; status: PartnerStatus } | null;
      recruiter: { id: string; status: PartnerStatus; last_direct_sale_at: string | null } | null;
    };
    const context: CommissionContext = {
      customerId,
      customerFirstPaidAt: c.customer_first_paid_at ? Date.parse(c.customer_first_paid_at) : paidAt,
      partner: c.partner ? { id: c.partner.id, userId: c.partner.user_id, status: c.partner.status } : null,
      recruiter: c.recruiter
        ? {
            id: c.recruiter.id,
            status: c.recruiter.status,
            lastDirectSaleAt: c.recruiter.last_direct_sale_at ? Date.parse(c.recruiter.last_direct_sale_at) : null,
          }
        : null,
    };
    ({ lines, notes } = computeCommissions({ grossCents, netCents, paidAt }, context));
  }

  const { data: inserted, error } = await db.rpc('record_payment', {
    p_payment: {
      transaction_id: event.transaction_id,
      event_id: event.id,
      customer_id: customerId,
      store: event.store,
      environment: event.environment,
      product_id: event.product_id,
      gross_cents: grossCents,
      net_cents: netCents,
      currency: 'USD',
      paid_at: new Date(paidAt).toISOString(),
      notes,
    },
    p_lines: lines,
  });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true, duplicate: inserted === false, commissions: inserted ? lines.length : 0, notes });
});
