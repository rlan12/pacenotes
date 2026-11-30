/// <reference types="jest" />
/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import {
  addMonths,
  chooseAttribution,
  computeCommissions,
  netProceedsCents,
  normalizeCode,
  PARTNER_PROGRAM,
  summarizeLedger,
  type Attribution,
  type CommissionContext,
} from '../affiliate';

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 2, 1);

const approved = (id: string, userId = `u-${id}`) => ({ id, userId, status: 'approved' as const });

describe('partner codes', () => {
  it('normalises and validates codes', () => {
    expect(normalizeCode(' reid-20 ')).toBe('REID20');
    expect(normalizeCode('ab')).toBeNull();
    expect(normalizeCode('has space ok')).toBe('HASSPACEOK');
    expect(normalizeCode('emoji🔥')).toBeNull();
    expect(normalizeCode(undefined)).toBeNull();
  });
});

describe('attribution', () => {
  const link = (code: string, at: number): Attribution => ({ code, source: 'link', capturedAt: at });
  const typed = (code: string, at: number): Attribution => ({ code, source: 'code', capturedAt: at });

  it('keeps the last click', () => {
    expect(chooseAttribution(link('A', T0), link('B', T0 + DAY), T0 + DAY).code).toBe('B');
  });

  it('lets a typed code beat a link, but not the other way round', () => {
    expect(chooseAttribution(link('A', T0), typed('B', T0 + DAY), T0 + DAY).code).toBe('B');
    expect(chooseAttribution(typed('A', T0), link('B', T0 + DAY), T0 + DAY).code).toBe('A');
  });

  it('replaces a referral older than the attribution window', () => {
    const later = T0 + (PARTNER_PROGRAM.attributionDays + 1) * DAY;
    expect(chooseAttribution(typed('A', T0), link('B', later), later).code).toBe('B');
  });

  it('never changes once the customer has paid', () => {
    const locked = { ...link('A', T0), lockedAt: T0 + DAY };
    expect(chooseAttribution(locked, typed('B', T0 + 2 * DAY), T0 + 400 * DAY).code).toBe('A');
  });
});

describe('commissions', () => {
  // Meridian Fleet worked example: $49/month; Ryan recruited Adam; each has
  // 10 direct customers. Here on net revenue after a 15% store fee.
  const gross = 4900;
  const net = netProceedsCents(gross);
  const ryan = approved('ryan');
  const adam = approved('adam');

  const ctx = (over: Partial<CommissionContext> = {}): CommissionContext => ({
    customerId: 'cust-1',
    customerFirstPaidAt: T0,
    partner: adam,
    recruiter: { id: ryan.id, status: 'approved', lastDirectSaleAt: T0 - 5 * DAY },
    ...over,
  });

  it('pays 10% direct and a 1% override, on net revenue, after the hold', () => {
    const { lines } = computeCommissions({ grossCents: gross, netCents: net, paidAt: T0 }, ctx());
    expect(net).toBe(4165);
    expect(lines).toEqual([
      { partnerId: 'adam', kind: 'direct', rate: 0.1, amountCents: 417, availableAt: T0 + 30 * DAY },
      { partnerId: 'ryan', kind: 'override', rate: 0.01, amountCents: 42, availableAt: T0 + 30 * DAY },
    ]);
  });

  it('caps total commission at 11% of net', () => {
    const { lines } = computeCommissions({ grossCents: gross, netCents: net, paidAt: T0 }, ctx());
    const total = lines.reduce((s, l) => s + l.amountCents, 0);
    expect(total / net).toBeLessThanOrEqual(0.11 + 0.001);
  });

  it('skips the override when the recruiter has no recent direct sale', () => {
    const { lines, notes } = computeCommissions(
      { grossCents: gross, netCents: net, paidAt: T0 },
      ctx({ recruiter: { id: 'ryan', status: 'approved', lastDirectSaleAt: T0 - 91 * DAY } }),
    );
    expect(lines.map((l) => l.kind)).toEqual(['direct']);
    expect(notes).toContain('recruiter has no recent direct sale');
  });

  it('stops after the customer’s first 12 months', () => {
    const inside = addMonths(T0, 12) - DAY;
    const outside = addMonths(T0, 12) + DAY;
    const recent = (at: number) => ctx({ recruiter: { id: 'ryan', status: 'approved', lastDirectSaleAt: at - DAY } });
    expect(computeCommissions({ grossCents: gross, netCents: net, paidAt: inside }, recent(inside)).lines).toHaveLength(2);
    expect(computeCommissions({ grossCents: gross, netCents: net, paidAt: outside }, recent(outside)).lines).toHaveLength(0);
  });

  it('pays nothing for self-referrals, unapproved partners or no referral', () => {
    const pay = { grossCents: gross, netCents: net, paidAt: T0 };
    expect(computeCommissions(pay, ctx({ customerId: adam.userId })).notes).toEqual(['self-referral']);
    expect(computeCommissions(pay, ctx({ partner: { ...adam, status: 'suspended' } })).lines).toHaveLength(0);
    expect(computeCommissions(pay, ctx({ partner: null })).lines).toHaveLength(0);
  });
});

describe('balances', () => {
  it('splits a ledger into pending, available, paid and reversed', () => {
    const now = T0 + 40 * DAY;
    const b = summarizeLedger(
      [
        { amountCents: 3000, availableAt: T0 + 30 * DAY }, // available
        { amountCents: 2500, availableAt: T0 + 30 * DAY }, // available
        { amountCents: 900, availableAt: T0 + 50 * DAY }, // still on hold
        { amountCents: 700, availableAt: T0, paidAt: T0 + 31 * DAY },
        { amountCents: 400, availableAt: T0, reversedAt: T0 + DAY },
      ],
      now,
    );
    expect(b).toEqual({ pendingCents: 900, availableCents: 5500, paidCents: 700, reversedCents: 400, payoutDue: true });
  });
});

describe('server copy', () => {
  it('is identical to the app copy (run `npm run sync:shared` after editing)', () => {
    const root = path.resolve(__dirname, '../../..');
    const app = fs.readFileSync(path.join(root, 'src/core/affiliate.ts'), 'utf8');
    const server = fs.readFileSync(path.join(root, 'supabase/functions/_shared/affiliate.ts'), 'utf8');
    expect(server).toBe(app);
  });
});
