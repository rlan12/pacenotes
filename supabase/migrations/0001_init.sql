-- Pacenote backend schema (Supabase / Postgres + PostGIS).
-- Phase 2: accounts, shared tracks, server leaderboards, hazards, crews, events.
-- Apply with `supabase db push` or paste into the Supabase SQL editor.

create extension if not exists postgis;
create extension if not exists pgcrypto; -- gen_random_bytes for invite codes

-- ---------------------------------------------------------------------------
-- Profiles & safety agreement
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (char_length(username) between 2 and 32),
  display_name text not null,
  avatar_url text,
  units text not null default 'imperial' check (units in ('imperial', 'metric')),
  created_at timestamptz not null default now()
);

-- Every acceptance of the closed-road agreement, kept as an audit trail.
create table public.agreement_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  version int not null,
  accepted_at timestamptz not null default now(),
  app_version text,
  platform text
);

-- ---------------------------------------------------------------------------
-- Social graph
-- ---------------------------------------------------------------------------

create table public.friendships (
  user_id uuid not null references public.profiles on delete cascade,
  friend_id uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted'
      and ((user_id = a and friend_id = b) or (user_id = b and friend_id = a))
  );
$$;

-- Crews: a group that shares a voice channel and (opt-in) live locations.
create table public.crews (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles on delete cascade,
  invite_code text unique not null default encode(gen_random_bytes(6), 'hex'),
  created_at timestamptz not null default now()
);

create table public.crew_members (
  crew_id uuid not null references public.crews on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role text not null default 'driver' check (role in ('driver', 'spotter', 'organizer')),
  share_location boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (crew_id, user_id)
);

create or replace function public.is_crew_member(c uuid, u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from crew_members where crew_id = c and user_id = u);
$$;

-- ---------------------------------------------------------------------------
-- Tracks
-- ---------------------------------------------------------------------------

create type public.track_kind as enum ('sprint', 'circuit');
create type public.visibility as enum ('private', 'friends', 'public');

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  kind public.track_kind not null,
  laps int not null default 1 check (laps between 1 and 50),
  visibility public.visibility not null default 'friends',
  route geography(LineString, 4326) not null,
  start_point geography(Point, 4326) generated always as (st_startpoint(route::geometry)::geography) stored,
  waypoints jsonb not null default '[]',
  gates jsonb not null,
  notes jsonb not null default '[]',
  length_m double precision not null,
  hue int not null default 215,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tracks_route_gix on public.tracks using gist (route);
create index tracks_start_gix on public.tracks using gist (start_point);
create index tracks_owner_idx on public.tracks (owner_id);

create or replace function public.can_view_track(t public.tracks, u uuid) returns boolean
language sql stable as $$
  select t.visibility = 'public'
      or t.owner_id = u
      or (t.visibility = 'friends' and public.are_friends(t.owner_id, u));
$$;

-- Public and friends' tracks whose start is within `radius_m` of a point.
create or replace function public.nearby_tracks(lng double precision, lat double precision, radius_m double precision default 50000)
returns setof public.tracks
language sql stable as $$
  select t.* from public.tracks t
  where st_dwithin(t.start_point, st_makepoint(lng, lat)::geography, radius_m)
    and public.can_view_track(t, auth.uid())
  order by t.start_point <-> st_makepoint(lng, lat)::geography
  limit 100;
$$;

-- ---------------------------------------------------------------------------
-- Events: sanctioned closed-road sessions. Leaderboard times must come from
-- an event window, so the closure is documented by an organizer.
-- ---------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks on delete cascade,
  organizer_id uuid not null references public.profiles on delete cascade,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  closure_reference text not null, -- permit / authority reference number
  closure_notes text,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'finished', 'cancelled')),
  created_at timestamptz not null default now()
);

create table public.event_participants (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role text not null default 'driver' check (role in ('driver', 'spotter', 'organizer')),
  primary key (event_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Runs
-- ---------------------------------------------------------------------------

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  event_id uuid references public.events on delete set null,
  started_at timestamptz not null,
  total_ms int not null check (total_ms > 0),
  splits_ms int[] not null default '{}',
  laps_ms int[] not null default '{}',
  valid boolean not null,
  invalid_reasons text[] not null default '{}',
  max_speed_mps real,
  avg_speed_mps real,
  gnss_source text not null default 'phone' check (gnss_source in ('phone', 'external')),
  gnss_hz real,
  trace jsonb, -- ~1 Hz fixes for ghosts and review
  created_at timestamptz not null default now()
);

create index runs_track_idx on public.runs (track_id, total_ms) where valid;
create index runs_user_idx on public.runs (user_id);

-- Leaderboard: each driver's best valid run per track, only from event sessions.
create or replace view public.track_leaderboard with (security_invoker = true) as
select distinct on (r.track_id, r.user_id)
  r.track_id, r.user_id, p.display_name, r.id as run_id, r.total_ms, r.started_at, r.event_id
from public.runs r
join public.profiles p on p.id = r.user_id
join public.events e on e.id = r.event_id
where r.valid and r.started_at between e.starts_at and e.ends_at
order by r.track_id, r.user_id, r.total_ms asc;

-- ---------------------------------------------------------------------------
-- Hazards
-- ---------------------------------------------------------------------------

create table public.hazards (
  id uuid primary key default gen_random_uuid(),
  track_id uuid references public.tracks on delete cascade,
  reporter_id uuid not null references public.profiles on delete cascade,
  type text not null check (type in ('bump', 'pothole', 'gravel', 'debris', 'water', 'crest', 'narrow', 'spotter', 'other')),
  location geography(Point, 4326) not null,
  note text,
  confirmations int not null default 1,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index hazards_location_gix on public.hazards using gist (location);

create table public.hazard_votes (
  hazard_id uuid not null references public.hazards on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  vote text not null check (vote in ('confirm', 'clear')),
  created_at timestamptz not null default now(),
  primary key (hazard_id, user_id)
);

-- Live hazards within `radius_m` metres of a route, for building callouts.
create or replace function public.hazards_near_route(track uuid, radius_m double precision default 25)
returns setof public.hazards
language sql stable as $$
  select h.* from public.hazards h, public.tracks t
  where t.id = track and h.expires_at > now()
    and st_dwithin(h.location, t.route, radius_m)
    and public.can_view_track(t, auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.agreement_acceptances enable row level security;
alter table public.friendships enable row level security;
alter table public.crews enable row level security;
alter table public.crew_members enable row level security;
alter table public.tracks enable row level security;
alter table public.events enable row level security;
alter table public.event_participants enable row level security;
alter table public.runs enable row level security;
alter table public.hazards enable row level security;
alter table public.hazard_votes enable row level security;

create policy "profiles readable by signed-in users" on public.profiles for select to authenticated using (true);
create policy "own profile" on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "own agreements" on public.agreement_acceptances for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "see own friendships" on public.friendships for select to authenticated
  using (user_id = auth.uid() or friend_id = auth.uid());
create policy "request friendship" on public.friendships for insert to authenticated with check (user_id = auth.uid());
create policy "answer friendship" on public.friendships for update to authenticated using (friend_id = auth.uid());
create policy "remove friendship" on public.friendships for delete to authenticated
  using (user_id = auth.uid() or friend_id = auth.uid());

create policy "crew visible to members" on public.crews for select to authenticated
  using (owner_id = auth.uid() or public.is_crew_member(id, auth.uid()));
create policy "create crew" on public.crews for insert to authenticated with check (owner_id = auth.uid());
create policy "owner manages crew" on public.crews for update to authenticated using (owner_id = auth.uid());
create policy "members see members" on public.crew_members for select to authenticated
  using (public.is_crew_member(crew_id, auth.uid()));
create policy "manage own membership" on public.crew_members for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "view tracks" on public.tracks for select to authenticated using (public.can_view_track(tracks, auth.uid()));
create policy "own tracks" on public.tracks for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "events visible with track" on public.events for select to authenticated
  using (exists (select 1 from public.tracks t where t.id = track_id and public.can_view_track(t, auth.uid())));
create policy "organizer manages events" on public.events for all to authenticated
  using (organizer_id = auth.uid()) with check (organizer_id = auth.uid());
create policy "participants visible" on public.event_participants for select to authenticated using (true);
create policy "join events" on public.event_participants for insert to authenticated with check (user_id = auth.uid());

create policy "runs visible with track" on public.runs for select to authenticated
  using (exists (select 1 from public.tracks t where t.id = track_id and public.can_view_track(t, auth.uid())));
create policy "insert own runs" on public.runs for insert to authenticated with check (user_id = auth.uid());
create policy "delete own runs" on public.runs for delete to authenticated using (user_id = auth.uid());

create policy "hazards readable" on public.hazards for select to authenticated using (true);
create policy "report hazards" on public.hazards for insert to authenticated with check (reporter_id = auth.uid());
create policy "own hazards" on public.hazards for delete to authenticated using (reporter_id = auth.uid());
create policy "vote on hazards" on public.hazard_votes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
