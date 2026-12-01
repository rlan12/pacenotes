-- Accounts + Pacenote Partners (affiliate program).
--
-- Money flow: a store payment -> RevenueCat -> the `revenuecat-webhook` edge
-- function -> record_payment(), which writes the payment and its commission
-- lines (calculated by supabase/functions/_shared/affiliate.ts, the same
-- rules the app shows partners). Refunds reverse or claw back commissions.
-- Payouts are batched monthly by create_payouts() and sent manually.

-- ---------------------------------------------------------------------------
-- A profile row for every new sign-up
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, display_name)
  values (
    new.id,
    'driver_' || right(replace(new.id::text, '-', ''), 24),
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Driver')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9]{3,16}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  recruited_by uuid references public.partners on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  channel_url text,
  audience text,
  payout_email text,
  terms_version int not null,
  terms_accepted_at timestamptz not null default now(),
  tax_form text not null default 'missing' check (tax_form in ('missing', 'w9', 'w8ben')),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  check (recruited_by is distinct from id)
);

-- One referral per customer; it locks at the customer's first payment.
create table public.referrals (
  customer_id uuid primary key references public.profiles on delete cascade,
  partner_id uuid not null references public.partners on delete cascade,
  code text not null,
  source text not null check (source in ('link', 'code')),
  captured_at timestamptz not null,
  claimed_at timestamptz not null default now(),
  locked_at timestamptz
);

create index referrals_partner_idx on public.referrals (partner_id);

create table public.payments (
  transaction_id text primary key,
  event_id text not null unique,
  customer_id uuid references public.profiles on delete set null,
  store text,
  environment text,
  product_id text,
  gross_cents int not null,
  net_cents int not null,
  currency text not null default 'USD',
  paid_at timestamptz not null,
  refunded_at timestamptz,
  notes text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index payments_customer_idx on public.payments (customer_id, paid_at);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'failed')),
  reference text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table public.commissions (
  id bigint generated always as identity primary key,
  transaction_id text not null references public.payments on delete cascade,
  partner_id uuid not null references public.partners on delete cascade,
  kind text not null check (kind in ('direct', 'override', 'clawback')),
  rate numeric(6, 4) not null,
  amount_cents int not null,
  available_at timestamptz not null,
  reversed_at timestamptz,
  payout_id uuid references public.payouts on delete set null,
  created_at timestamptz not null default now(),
  unique (transaction_id, partner_id, kind)
);

create index commissions_partner_idx on public.commissions (partner_id, available_at);

-- ---------------------------------------------------------------------------
-- Client functions (signed-in users)
-- ---------------------------------------------------------------------------

-- Attach a referral code to the signed-in user. Mirrors chooseAttribution():
-- locked once paid, expired after 60 days, a typed code beats a link,
-- otherwise the latest wins.
create or replace function public.claim_referral(p_code text, p_source text, p_captured_at timestamptz)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_partner partners;
  v_existing referrals;
  v_captured timestamptz := least(coalesce(p_captured_at, now()), now());
begin
  if v_uid is null then raise exception 'sign in required'; end if;
  if p_source not in ('link', 'code') then raise exception 'bad source'; end if;
  select * into v_partner from partners where code = upper(p_code) and status = 'approved';
  if not found then return 'unknown_code'; end if;
  if v_partner.user_id = v_uid then return 'own_code'; end if;

  select * into v_existing from referrals where customer_id = v_uid;
  if found then
    if v_existing.locked_at is not null then return 'locked'; end if;
    if v_existing.captured_at > now() - interval '60 days' then
      if v_existing.source = 'code' and p_source = 'link' then return 'kept'; end if;
      if v_existing.captured_at > v_captured then return 'kept'; end if;
    end if;
  end if;

  insert into referrals (customer_id, partner_id, code, source, captured_at)
  values (v_uid, v_partner.id, v_partner.code, p_source, v_captured)
  on conflict (customer_id) do update
    set partner_id = excluded.partner_id, code = excluded.code, source = excluded.source,
        captured_at = excluded.captured_at, claimed_at = now();
  return 'applied';
end;
$$;

-- Apply to the program. The application stays 'pending' until approved.
create or replace function public.apply_partner(
  p_code text,
  p_display_name text,
  p_channel_url text,
  p_audience text,
  p_payout_email text,
  p_recruit_code text,
  p_terms_version int
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_recruiter uuid;
begin
  if v_uid is null then raise exception 'sign in required'; end if;
  if exists (select 1 from partners where user_id = v_uid) then return 'already_applied'; end if;
  if upper(coalesce(p_code, '')) !~ '^[A-Z0-9]{3,16}$' then return 'bad_code'; end if;
  if exists (select 1 from partners where code = upper(p_code)) then return 'code_taken'; end if;
  if p_recruit_code is not null and p_recruit_code <> '' then
    select id into v_recruiter from partners
    where code = upper(p_recruit_code) and status = 'approved' and user_id <> v_uid;
  end if;
  insert into partners (user_id, code, display_name, channel_url, audience, payout_email, recruited_by, terms_version)
  values (v_uid, upper(p_code), p_display_name, p_channel_url, p_audience, p_payout_email, v_recruiter, p_terms_version);
  return 'applied';
end;
$$;

-- Headline numbers for the signed-in partner's dashboard.
create or replace function public.partner_stats() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'signups', (select count(*) from referrals r where r.partner_id = p.id),
    'paying_customers', (
      select count(distinct pay.customer_id) from referrals r
      join payments pay on pay.customer_id = r.customer_id and pay.refunded_at is null
      where r.partner_id = p.id
    ),
    'recruits', (select count(*) from partners c where c.recruited_by = p.id and c.status = 'approved')
  )
  from partners p where p.user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Server functions (edge function / admin only)
-- ---------------------------------------------------------------------------

-- Everything computeCommissions() needs to know about a customer.
create or replace function public.affiliate_context(p_customer uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'customer_first_paid_at', (select min(paid_at) from payments where customer_id = p_customer),
    'partner', (
      select json_build_object('id', p.id, 'user_id', p.user_id, 'status', p.status)
      from referrals r join partners p on p.id = r.partner_id where r.customer_id = p_customer
    ),
    'recruiter', (
      select json_build_object(
        'id', rp.id, 'status', rp.status,
        'last_direct_sale_at', (
          select max(pay.paid_at) from commissions c join payments pay on pay.transaction_id = c.transaction_id
          where c.partner_id = rp.id and c.kind = 'direct' and c.reversed_at is null
        )
      )
      from referrals r join partners p on p.id = r.partner_id join partners rp on rp.id = p.recruited_by
      where r.customer_id = p_customer
    )
  );
$$;

-- Store a payment and its commission lines atomically. Idempotent: a repeated
-- webhook for the same transaction changes nothing and returns false.
create or replace function public.record_payment(p_payment jsonb, p_lines jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_tx text := p_payment->>'transaction_id';
  v_paid timestamptz := (p_payment->>'paid_at')::timestamptz;
  v_customer uuid := nullif(p_payment->>'customer_id', '')::uuid;
begin
  insert into payments (transaction_id, event_id, customer_id, store, environment, product_id, gross_cents, net_cents, currency, paid_at, notes)
  values (
    v_tx, p_payment->>'event_id', v_customer, p_payment->>'store', p_payment->>'environment', p_payment->>'product_id',
    (p_payment->>'gross_cents')::int, (p_payment->>'net_cents')::int, coalesce(p_payment->>'currency', 'USD'), v_paid,
    coalesce(array(select jsonb_array_elements_text(p_payment->'notes')), '{}')
  )
  on conflict do nothing;
  if not found then return false; end if;

  insert into commissions (transaction_id, partner_id, kind, rate, amount_cents, available_at)
  select v_tx, (l->>'partnerId')::uuid, l->>'kind', (l->>'rate')::numeric, (l->>'amountCents')::int,
         to_timestamp((l->>'availableAt')::double precision / 1000)
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l;

  if v_customer is not null then
    update referrals set locked_at = coalesce(locked_at, v_paid) where customer_id = v_customer;
  end if;
  return true;
end;
$$;

-- A refund cancels unpaid commissions, and claws back ones already paid out.
create or replace function public.record_refund(p_transaction_id text, p_refunded_at timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int := 0;
  c record;
begin
  update payments set refunded_at = coalesce(refunded_at, p_refunded_at) where transaction_id = p_transaction_id;
  for c in
    select cm.*, po.status as payout_status from commissions cm
    left join payouts po on po.id = cm.payout_id
    where cm.transaction_id = p_transaction_id and cm.kind <> 'clawback' and cm.reversed_at is null
  loop
    if c.payout_status = 'sent' then
      insert into commissions (transaction_id, partner_id, kind, rate, amount_cents, available_at)
      values (p_transaction_id, c.partner_id, 'clawback', c.rate, -c.amount_cents, p_refunded_at)
      on conflict do nothing;
    else
      update commissions set reversed_at = p_refunded_at, payout_id = null where id = c.id;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Monthly payout batch: every approved partner with a tax form on file whose
-- released balance (after the hold, net of clawbacks) reaches the minimum.
create or replace function public.create_payouts(p_min_cents int default 5000) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int := 0;
  r record;
  v_payout uuid;
begin
  for r in
    select c.partner_id, sum(c.amount_cents)::int as total
    from commissions c join partners p on p.id = c.partner_id
    where c.payout_id is null and c.reversed_at is null and c.available_at <= now()
      and p.status = 'approved' and p.tax_form <> 'missing'
    group by c.partner_id
    having sum(c.amount_cents) >= p_min_cents
  loop
    insert into payouts (partner_id, amount_cents) values (r.partner_id, r.total) returning id into v_payout;
    update commissions set payout_id = v_payout
    where partner_id = r.partner_id and payout_id is null and reversed_at is null and available_at <= now();
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.affiliate_context(uuid) from public, anon, authenticated;
revoke execute on function public.record_payment(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.record_refund(text, timestamptz) from public, anon, authenticated;
revoke execute on function public.create_payouts(int) from public, anon, authenticated;
revoke execute on function public.claim_referral(text, text, timestamptz) from public, anon;
revoke execute on function public.apply_partner(text, text, text, text, text, text, int) from public, anon;
revoke execute on function public.partner_stats() from public, anon;

grant execute on function public.claim_referral(text, text, timestamptz) to authenticated;
grant execute on function public.apply_partner(text, text, text, text, text, text, int) to authenticated;
grant execute on function public.partner_stats() to authenticated;
grant execute on function public.affiliate_context(uuid) to service_role;
grant execute on function public.record_payment(jsonb, jsonb) to service_role;
grant execute on function public.record_refund(text, timestamptz) to service_role;
grant execute on function public.create_payouts(int) to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security: partners see only their own rows; payments and
-- referrals are never readable by clients.
-- ---------------------------------------------------------------------------

alter table public.partners enable row level security;
alter table public.referrals enable row level security;
alter table public.payments enable row level security;
alter table public.payouts enable row level security;
alter table public.commissions enable row level security;

create policy "partners see themselves" on public.partners for select to authenticated using (user_id = auth.uid());
create policy "partners update contact details" on public.partners for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Partners may only change their own contact details, never status, code or tax state.
revoke update on public.partners from authenticated;
grant update (display_name, channel_url, audience, payout_email) on public.partners to authenticated;

create policy "partners see their commissions" on public.commissions for select to authenticated
  using (partner_id in (select id from public.partners where user_id = auth.uid()));
create policy "partners see their payouts" on public.payouts for select to authenticated
  using (partner_id in (select id from public.partners where user_id = auth.uid()));
