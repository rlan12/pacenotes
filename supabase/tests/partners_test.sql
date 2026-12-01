-- Partner program tests. Runs against a scratch Postgres 15+ database (not
-- Supabase): it stubs Supabase's auth schema and roles, creates the profiles
-- table from 0001 (the rest of 0001 needs PostGIS), applies 0002, then checks
-- the rules. Any failed check stops the script with an error. From the repo root:
--
--   createdb pacenote_test
--   psql -v ON_ERROR_STOP=1 -d pacenote_test -f supabase/tests/partners_test.sql

do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (char_length(username) between 2 and 32),
  display_name text not null,
  avatar_url text,
  units text not null default 'imperial' check (units in ('imperial', 'metric')),
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profiles to authenticated, service_role;

\i supabase/migrations/0002_accounts_partners.sql
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;

create function pg_temp.ok(name text, cond boolean) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAILED: %', name; end if;
  raise notice 'ok  %', name;
end $$;
-- Users: Ryan (recruiter partner), Adam (partner recruited by Ryan), Cara (customer), Sam (Ryan's customer)
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','ryan@example.com'),
 ('00000000-0000-0000-0000-0000000000a2','adam@example.com'),
 ('00000000-0000-0000-0000-0000000000c1','cara@example.com'),
 ('00000000-0000-0000-0000-0000000000c2','sam@example.com');
select pg_temp.ok('profiles created by trigger', count(*) = 4) from profiles;

create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok('ryan applies', apply_partner('ryan', 'Ryan', 'https://youtube.com/@ryan', 'track days', 'ryan@pay.example', null, 1) = 'applied');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok('duplicate code rejected', apply_partner('RYAN', 'x', null, null, null, null, 1) = 'code_taken');
select pg_temp.ok('bad code rejected', apply_partner('a!', 'x', null, null, null, null, 1) = 'bad_code');
reset role;
update partners set status = 'approved', approved_at = now(), tax_form = 'w9' where code = 'RYAN';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok('adam applies via ryan recruit link', apply_partner('ADAM', 'Adam', null, null, 'adam@pay.example', 'ryan', 1) = 'applied');
reset role;
update partners set status = 'approved', approved_at = now(), tax_form = 'w9' where code = 'ADAM';
select pg_temp.ok('adam recruited_by ryan', (select recruited_by from partners where code='ADAM') = (select id from partners where code='RYAN'));

-- Attribution rules for customer Cara
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.ok('link applies', claim_referral('adam', 'link', now() - interval '2 days') = 'applied');
select pg_temp.ok('later link wins', claim_referral('ryan', 'link', now() - interval '1 day') = 'applied');
select pg_temp.ok('typed code beats link', claim_referral('ADAM', 'code', now()) = 'applied');
select pg_temp.ok('link cannot replace code', claim_referral('RYAN', 'link', now()) = 'kept');
select pg_temp.ok('unknown code', claim_referral('NOPE', 'code', now()) = 'unknown_code');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok('own code refused', claim_referral('ADAM', 'code', now()) = 'own_code');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.ok('sam via ryan', claim_referral('RYAN', 'code', now()) = 'applied');

-- Clients may not call server functions
select pg_temp.ok('client cannot record payments', not has_function_privilege('authenticated', 'record_payment(jsonb, jsonb)', 'execute'));
reset role;

-- Sam pays (Ryan direct sale) 40 days ago, then Cara pays now
set role service_role;
select pg_temp.ok('sam payment recorded', record_payment(
  jsonb_build_object('transaction_id','tx-sam-1','event_id','ev-1','customer_id','00000000-0000-0000-0000-0000000000c2','gross_cents',4900,'net_cents',4165,'paid_at',(now() - interval '40 days')::text,'store','APP_STORE','environment','PRODUCTION'),
  jsonb_build_array(jsonb_build_object('partnerId',(select id from partners where code='RYAN'),'kind','direct','rate',0.1,'amountCents',417,'availableAt', extract(epoch from now() - interval '10 days') * 1000))
));
select pg_temp.ok('context for cara', (c->'partner'->>'id')::uuid = (select id from partners where code='ADAM')
  and (c->'recruiter'->>'id')::uuid = (select id from partners where code='RYAN')
  and c->'recruiter'->>'last_direct_sale_at' is not null
  and c->>'customer_first_paid_at' is null)
from (select affiliate_context('00000000-0000-0000-0000-0000000000c1') c) x;
select pg_temp.ok('cara payment recorded', record_payment(
  jsonb_build_object('transaction_id','tx-cara-1','event_id','ev-2','customer_id','00000000-0000-0000-0000-0000000000c1','gross_cents',4900,'net_cents',4165,'paid_at',now()::text,'notes',jsonb_build_array('test')),
  jsonb_build_array(
    jsonb_build_object('partnerId',(select id from partners where code='ADAM'),'kind','direct','rate',0.1,'amountCents',417,'availableAt', extract(epoch from now() + interval '30 days') * 1000),
    jsonb_build_object('partnerId',(select id from partners where code='RYAN'),'kind','override','rate',0.01,'amountCents',42,'availableAt', extract(epoch from now() + interval '30 days') * 1000))
));
select pg_temp.ok('duplicate webhook ignored', record_payment(jsonb_build_object('transaction_id','tx-cara-1','event_id','ev-2b','customer_id','00000000-0000-0000-0000-0000000000c1','gross_cents',4900,'net_cents',4165,'paid_at',now()::text), '[]'::jsonb) = false);
select pg_temp.ok('referral locked at first payment', (select locked_at is not null from referrals where customer_id='00000000-0000-0000-0000-0000000000c1'));
reset role;

-- Row-level security: Adam sees only his own rows
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok('adam sees only his commission', (select count(*) from commissions) = 1 and (select sum(amount_cents) from commissions) = 417);
select pg_temp.ok('adam cannot read payments', (select count(*) from payments) = 0);
select pg_temp.ok('adam sees only his partner row', (select count(*) from partners) = 1);
select pg_temp.ok('adam stats', (s->>'signups')::int = 1 and (s->>'paying_customers')::int = 1) from (select partner_stats() s) x;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok('ryan sees direct + override', (select count(*) from commissions) = 2);
select pg_temp.ok('ryan stats', (s->>'recruits')::int = 1) from (select partner_stats() s) x;
reset role;

-- Payouts: Ryan's released balance (417) is below the $50 minimum; lower the bar to test the batch
set role service_role;
select pg_temp.ok('no payout under minimum', create_payouts() = 0);
select pg_temp.ok('payout batch created', create_payouts(100) = 1);
reset role;
update payouts set status = 'sent', sent_at = now();
-- Refunds: Sam's paid-out commission is clawed back; Cara's unpaid ones are reversed
set role service_role;
select pg_temp.ok('refund sam (paid -> clawback)', record_refund('tx-sam-1', now()) = 1);
select pg_temp.ok('clawback row', (select amount_cents from commissions where transaction_id='tx-sam-1' and kind='clawback') = -417);
select pg_temp.ok('refund cara (unpaid -> reversed)', record_refund('tx-cara-1', now()) = 2);
select pg_temp.ok('cara commissions reversed', (select bool_and(reversed_at is not null) from commissions where transaction_id='tx-cara-1'));
reset role;
