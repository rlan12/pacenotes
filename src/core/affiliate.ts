/**
 * Pacenote Partners: the affiliate program's rules, as pure functions.
 *
 * Modelled on the Meridian Fleet design. Partners earn a share of every
 * payment from customers they bring in, for each customer's first 12
 * months, and a small override on the sales of partners they recruit (two
 * levels only, so it stays a sales program, not a recruiting scheme).
 *
 * This file is shared word for word with the server (see
 * `supabase/functions/_shared/affiliate.ts`, kept in sync by
 * `npm run sync:shared`), so the app's explanations and the payouts can
 * never disagree. It must not import anything.
 */

export const PARTNER_PROGRAM = {
  name: 'Pacenote Partners',
  /** Share of each payment from a partner's own customers. */
  directRate: 0.1,
  /** Share of each payment from a recruited partner's customers. */
  overrideRate: 0.01,
  /** Commissions run for this many months from a customer's first payment. */
  commissionMonths: 12,
  /** A referral link or code stays attached to a new user for this long. */
  attributionDays: 60,
  /** Commissions wait this long before they can be paid, to cover refunds. */
  holdDays: 30,
  /** Smallest balance paid out, in cents. */
  minPayoutCents: 5000,
  /** A recruiter earns overrides only with a direct sale this recently. */
  overrideActivityDays: 90,
  /** Store fee assumed when a payment event does not report one. */
  defaultStoreFee: 0.15,
  /** Bump when the partner terms change; partners must accept again. */
  termsVersion: 1,
} as const;

const DAY_MS = 86_400_000;

export type PartnerStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type AttributionSource = 'link' | 'code';

/* ------------------------------- codes ---------------------------------- */

/** Uppercases and validates a partner code: 3–16 letters or digits. */
export function normalizeCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  return /^[A-Z0-9]{3,16}$/.test(code) ? code : null;
}

/* ---------------------------- attribution ------------------------------- */

export interface Attribution {
  code: string;
  source: AttributionSource;
  /** When the link was opened or the code entered (epoch ms). */
  capturedAt: number;
  /** Set once the customer has paid: the attribution can no longer change. */
  lockedAt?: number | null;
}

export function attributionExpired(a: Attribution, now: number): boolean {
  return !a.lockedAt && now - a.capturedAt > PARTNER_PROGRAM.attributionDays * DAY_MS;
}

/**
 * Decides which referral a user keeps when a new one arrives.
 * - Once the customer has paid, the attribution is locked.
 * - An expired referral is always replaced.
 * - A typed code beats a link (codes are deliberate; links are often stray clicks).
 * - Otherwise the most recent wins ("last click").
 */
export function chooseAttribution(existing: Attribution | null, incoming: Attribution, now: number): Attribution {
  if (!existing) return incoming;
  if (existing.lockedAt) return existing;
  if (attributionExpired(existing, now)) return incoming;
  if (existing.source === 'code' && incoming.source === 'link') return existing;
  return incoming.capturedAt >= existing.capturedAt ? incoming : existing;
}

/* ---------------------------- commissions ------------------------------- */

export interface PaymentFacts {
  /** What the customer paid, in cents. */
  grossCents: number;
  /** What Pacenote receives after the store's fee and taxes, in cents. */
  netCents: number;
  paidAt: number;
}

export interface CommissionContext {
  customerId: string;
  /** The customer's first ever payment (this one, if it is the first). */
  customerFirstPaidAt: number;
  partner: { id: string; userId: string; status: PartnerStatus } | null;
  recruiter: { id: string; status: PartnerStatus; lastDirectSaleAt: number | null } | null;
}

export interface CommissionLine {
  partnerId: string;
  kind: 'direct' | 'override';
  rate: number;
  amountCents: number;
  /** When the hold ends and the amount can be paid out. */
  availableAt: number;
}

export interface CommissionDecision {
  lines: CommissionLine[];
  /** Why nothing (or only part) was paid, for the audit log. */
  notes: string[];
}

/**
 * Commission lines for one payment. Commissions are calculated on what
 * Pacenote actually receives, never on the store price.
 */
export function computeCommissions(payment: PaymentFacts, ctx: CommissionContext): CommissionDecision {
  const p = PARTNER_PROGRAM;
  const notes: string[] = [];
  if (!ctx.partner) return { lines: [], notes: ['no referral'] };
  if (ctx.partner.status !== 'approved') return { lines: [], notes: [`partner ${ctx.partner.status}`] };
  if (ctx.partner.userId === ctx.customerId) return { lines: [], notes: ['self-referral'] };
  if (payment.netCents <= 0) return { lines: [], notes: ['no revenue'] };
  if (payment.paidAt > addMonths(ctx.customerFirstPaidAt, p.commissionMonths)) {
    return { lines: [], notes: ['outside the commission window'] };
  }

  const availableAt = payment.paidAt + p.holdDays * DAY_MS;
  const lines: CommissionLine[] = [
    {
      partnerId: ctx.partner.id,
      kind: 'direct',
      rate: p.directRate,
      amountCents: Math.round(payment.netCents * p.directRate),
      availableAt,
    },
  ];

  const r = ctx.recruiter;
  if (r) {
    const active = r.lastDirectSaleAt !== null && payment.paidAt - r.lastDirectSaleAt <= p.overrideActivityDays * DAY_MS;
    if (r.status !== 'approved') notes.push(`recruiter ${r.status}`);
    else if (!active) notes.push('recruiter has no recent direct sale');
    else {
      lines.push({
        partnerId: r.id,
        kind: 'override',
        rate: p.overrideRate,
        amountCents: Math.round(payment.netCents * p.overrideRate),
        availableAt,
      });
    }
  }
  return { lines: lines.filter((l) => l.amountCents > 0), notes };
}

/** Net proceeds from a payment, given the store's fee and tax shares (0–1). */
export function netProceedsCents(grossCents: number, storeFee?: number | null, taxShare?: number | null): number {
  const fee = storeFee ?? PARTNER_PROGRAM.defaultStoreFee;
  const tax = taxShare ?? 0;
  return Math.max(0, Math.round(grossCents * (1 - fee - tax)));
}

export function addMonths(ts: number, months: number): number {
  const d = new Date(ts);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.getTime();
}

/* ------------------------------ balances -------------------------------- */

export interface LedgerEntry {
  amountCents: number;
  availableAt: number;
  /** Set when a refund cancelled this commission. */
  reversedAt?: number | null;
  /** Set once the entry is included in a payout that has been sent. */
  paidAt?: number | null;
}

export interface Balances {
  /** Still inside the refund hold. */
  pendingCents: number;
  /** Past the hold, not yet paid. */
  availableCents: number;
  paidCents: number;
  reversedCents: number;
  /** Whether the available balance reaches the payout minimum. */
  payoutDue: boolean;
}

export function summarizeLedger(entries: LedgerEntry[], now: number): Balances {
  const b = { pendingCents: 0, availableCents: 0, paidCents: 0, reversedCents: 0 };
  for (const e of entries) {
    if (e.reversedAt) b.reversedCents += e.amountCents;
    else if (e.paidAt) b.paidCents += e.amountCents;
    else if (e.availableAt > now) b.pendingCents += e.amountCents;
    else b.availableCents += e.amountCents;
  }
  return { ...b, payoutDue: b.availableCents >= PARTNER_PROGRAM.minPayoutCents };
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

/** Monthly earnings for an illustration: `customers` paying `priceCents` each. */
export function exampleEarnings(customers: number, priceCents: number, recruitCustomers = 0): { directCents: number; overrideCents: number } {
  const net = netProceedsCents(priceCents);
  return {
    directCents: Math.round(customers * net * PARTNER_PROGRAM.directRate),
    overrideCents: Math.round(recruitCustomers * net * PARTNER_PROGRAM.overrideRate),
  };
}
