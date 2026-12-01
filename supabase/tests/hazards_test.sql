-- Hazard verification tests. Runs against a scratch Postgres 15+ database
-- with PostGIS available (not Supabase): it stubs Supabase's auth schema and
-- roles, applies migrations 0001–0003, then checks the rules. Any failed check
-- stops the script with an error. From the repo root:
--
--   createdb pacenote_hazards_test
--   psql -v ON_ERROR_STOP=1 -d pacenote_hazards_test -f supabase/tests/hazards_test.sql

do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

\i supabase/migrations/0001_init.sql
\i supabase/migrations/0002_accounts_partners.sql
-- Supabase grants table access to these roles by default; RLS and 0003's revokes narrow it.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
\i supabase/migrations/0003_hazard_verification.sql

create function pg_temp.ok(name text, cond boolean) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAILED: %', name; end if;
  raise notice 'ok  %', name;
end $$;
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.result(r jsonb) returns text language sql as $$ select r->>'result' $$;

-- Ana and Ben report, Cal and Dee answer "Still there?", Eve and Fay test the limits.
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
 ('00000000-0000-0000-0000-00000000000b', 'ben@example.com'),
 ('00000000-0000-0000-0000-00000000000c', 'cal@example.com'),
 ('00000000-0000-0000-0000-00000000000d', 'dee@example.com'),
 ('00000000-0000-0000-0000-00000000000e', 'eve@example.com'),
 ('00000000-0000-0000-0000-00000000000f', 'fay@example.com');

-- A spot on a road, and points roughly 30 m, 100 m and 300 m east of it.
-- (At 37°N one degree of longitude is about 88.9 km.)
create temp table spot as select -122.0::float8 as lng, 37.0::float8 as lat,
  -122.0 + 30 / 88900.0 as lng30, -122.0 + 100 / 88900.0 as lng100, -122.0 + 300 / 88900.0 as lng300;
grant select on spot to authenticated;

set role authenticated;

-- Reporting -----------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok('report from far away is refused',
  pg_temp.result(report_hazard('pothole', s.lng, s.lat, s.lng300, s.lat)) = 'too_far') from spot s;
select pg_temp.ok('report with no location is refused',
  pg_temp.result(report_hazard('pothole', s.lng, s.lat, null, null)) = 'no_location') from spot s;
select pg_temp.ok('unknown type is refused',
  pg_temp.result(report_hazard('ufo', s.lng, s.lat, s.lng, s.lat)) = 'bad_type') from spot s;
select pg_temp.ok('ana reports a pothole from 100 m away',
  pg_temp.result(report_hazard('pothole', s.lng, s.lat, s.lng100, s.lat)) = 'reported') from spot s;
select pg_temp.ok('new reports start unconfirmed',
  (select status from hazards where type = 'pothole') = 'unconfirmed');
select pg_temp.ok('reporting the same pothole again is a duplicate, not a new report',
  pg_temp.result(report_hazard('pothole', s.lng30, s.lat, s.lng30, s.lat)) = 'duplicate') from spot s;
select pg_temp.ok('a second report right away hits the cooldown',
  pg_temp.result(report_hazard('gravel', s.lng300, s.lat, s.lng300, s.lat)) = 'cooldown') from spot s;
select pg_temp.ok('only one pothole row exists', (select count(*) from hazards) = 1);

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok('ben reporting the same pothole confirms it instead',
  pg_temp.result(report_hazard('pothole', s.lng30, s.lat, s.lng30, s.lat)) = 'merged') from spot s;
select pg_temp.ok('the pothole is now confirmed by two people',
  (select status = 'confirmed' and confirmations = 2 from hazards where type = 'pothole'));
select pg_temp.ok('ben sees his confirmation; the report is not his',
  (select my_vote = 'confirm' and not mine from hazards_near(s.lng, s.lat, 1000) where type = 'pothole')) from spot s;

-- Direct writes are blocked: everything goes through the functions.
do $$ begin
  insert into hazards (reporter_id, type, location, expires_at)
  values (auth.uid(), 'bump', st_setsrid(st_makepoint(-122, 37), 4326)::geography, now() + interval '1 day');
  raise exception 'FAILED: direct insert allowed';
exception when insufficient_privilege then raise notice 'ok  direct inserts are blocked';
end $$;
do $$ begin
  update hazards set status = 'confirmed';
  raise exception 'FAILED: direct update allowed';
exception when insufficient_privilege then raise notice 'ok  direct updates are blocked';
end $$;
do $$ begin
  insert into hazard_votes (hazard_id, user_id, vote) select id, auth.uid(), 'clear' from hazards limit 1;
  raise exception 'FAILED: direct vote allowed';
exception when insufficient_privilege then raise notice 'ok  direct votes are blocked';
end $$;

-- Voting --------------------------------------------------------------------
reset role;
update hazards set created_at = now() - interval '5 minutes';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok('after the cooldown ana can report debris',
  pg_temp.result(report_hazard('debris', s.lng300, s.lat, s.lng300, s.lat)) = 'reported') from spot s;
select pg_temp.ok('ana cannot vote on her own report',
  vote_hazard((select id from hazards where type = 'debris'), 'confirm') = 'own');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok('one "gone" answer leaves it unconfirmed',
  vote_hazard((select id from hazards where type = 'debris'), 'clear') = 'unconfirmed');
select pg_temp.ok('answering again just changes the vote',
  vote_hazard((select id from hazards where type = 'debris'), 'clear') = 'unconfirmed');
select pg_temp.ok('bad vote values are refused', vote_hazard((select id from hazards where type = 'debris'), 'maybe') = 'bad_vote');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
create temp table debris_id as select id from hazards where type = 'debris';
select pg_temp.ok('a second "gone" answer removes it',
  vote_hazard((select id from debris_id), 'clear') = 'removed');
select pg_temp.ok('removed hazards are hidden from the table', (select count(*) from hazards where type = 'debris') = 0);
select pg_temp.ok('removed hazards are not returned nearby',
  (select count(*) from hazards_near(s.lng, s.lat, 5000) where type = 'debris') = 0) from spot s;
select pg_temp.ok('voting on a removed hazard reports it gone', vote_hazard((select id from debris_id), 'confirm') = 'gone');
select pg_temp.ok('voters only see their own votes', (select count(*) from hazard_votes) = 1);

-- Withdrawing ---------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok('ben cannot withdraw ana''s report', not withdraw_hazard((select id from hazards where type = 'pothole')));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok('ana sees her pothole as hers',
  (select mine from hazards_near(s.lng, s.lat, 1000) where type = 'pothole')) from spot s;
select pg_temp.ok('ana withdraws her pothole', withdraw_hazard((select id from hazards where type = 'pothole')));
select pg_temp.ok('withdrawn hazards disappear',
  (select count(*) from hazards_near(s.lng, s.lat, 1000)) = 0) from spot s;

-- Limits --------------------------------------------------------------------
reset role;
-- Eve made ten reports in the last hour, all more than 30 s ago.
insert into hazards (reporter_id, type, location, status, expires_at, created_at)
select '00000000-0000-0000-0000-00000000000e', 'bump', st_setsrid(st_makepoint(-121.0 - g / 100.0, 37), 4326)::geography,
       'unconfirmed', now() + interval '1 day', now() - (g * interval '4 minutes')
from generate_series(1, 10) g;
-- Fay had three reports voted away this month.
insert into hazards (reporter_id, type, location, status, removed_at, expires_at, created_at)
select '00000000-0000-0000-0000-00000000000f', 'other', st_setsrid(st_makepoint(-120.0 - g / 100.0, 37), 4326)::geography,
       'removed', now() - interval '2 days', now() + interval '1 day', now() - interval '3 days'
from generate_series(1, 3) g;
set role authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok('eleventh report in an hour is refused',
  pg_temp.result(report_hazard('water', s.lng, s.lat, s.lng, s.lat)) = 'hour_limit') from spot s;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok('fay can still report', pg_temp.result(report_hazard('water', s.lng, s.lat, s.lng, s.lat)) = 'reported') from spot s;
reset role;
update hazards set created_at = now() - interval '2 minutes' where type = 'water';
set role authenticated;
select pg_temp.ok('but waits 10 minutes between reports, not 30 seconds',
  pg_temp.result(report_hazard('narrow', s.lng300, s.lat, s.lng300, s.lat)) = 'cooldown') from spot s;

-- Lifetimes -----------------------------------------------------------------
select pg_temp.ok('lifetimes match the app', hazard_ttl('debris') = interval '12 hours' and hazard_ttl('crest') = interval '365 days');

-- Signed-out users get nothing ------------------------------------------------
reset role;
set role anon;
do $$ begin
  perform report_hazard('bump', -122, 37, -122, 37);
  raise exception 'FAILED: anon can report';
exception when insufficient_privilege then raise notice 'ok  signed-out users cannot report';
end $$;
reset role;

select 'all hazard checks passed' as result;
