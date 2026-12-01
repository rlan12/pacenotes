-- Hazard verification and anti-spam (Waze-style).
--
-- Public reports now go through report_hazard(), which checks the reporter
-- is near the spot, rate-limits them (stricter for people whose reports keep
-- getting voted away) and folds a repeat report of the same hazard into a
-- confirmation. New reports start "unconfirmed"; drivers passing the spot
-- answer "Still there?" through vote_hazard(): one confirmation from another
-- driver confirms a report, two "gone" answers remove it.
--
-- The limits mirror src/core/hazardRules.ts (HAZARD_RULES) and the lifetimes
-- mirror HAZARD_TTL_HOURS in src/core/track.ts. Personal hazards never reach
-- the server.

alter table public.hazards
  add column status text not null default 'unconfirmed'
    check (status in ('unconfirmed', 'confirmed', 'removed', 'withdrawn')),
  add column denials int not null default 0,
  add column reported_from geography(Point, 4326),
  add column removed_at timestamptz;

-- Reports made before verification existed stay live.
update public.hazards set status = 'confirmed';

create index hazards_reporter_idx on public.hazards (reporter_id, created_at desc);

-- How long a report stays live without a fresh confirmation.
create or replace function public.hazard_ttl(p_type text) returns interval
language sql immutable as $$
  select case p_type
    when 'bump' then interval '90 days'
    when 'pothole' then interval '30 days'
    when 'crest' then interval '365 days'
    when 'narrow' then interval '365 days'
    when 'gravel' then interval '3 days'
    when 'debris' then interval '12 hours'
    when 'water' then interval '12 hours'
    when 'spotter' then interval '6 hours'
    else interval '24 hours'
  end
$$;

-- ---------------------------------------------------------------------------
-- Voting
-- ---------------------------------------------------------------------------

-- Answer "Still there?" for someone else's report. Returns the hazard's
-- status afterwards: 'unconfirmed', 'confirmed' or 'removed'; or 'own' (you
-- reported it), 'gone' (already removed or expired) or 'bad_vote'.
create or replace function public.vote_hazard(p_hazard uuid, p_vote text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  h public.hazards;
  confirms int;
  clears int;
  result text;
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if p_vote is null or p_vote not in ('confirm', 'clear') then return 'bad_vote'; end if;

  select * into h from public.hazards where id = p_hazard for update;
  if not found or h.status not in ('unconfirmed', 'confirmed') or h.expires_at <= now() then return 'gone'; end if;
  if h.reporter_id = me then return 'own'; end if;

  insert into public.hazard_votes (hazard_id, user_id, vote) values (p_hazard, me, p_vote)
  on conflict (hazard_id, user_id) do update set vote = excluded.vote, created_at = now();

  select count(*) filter (where vote = 'confirm'), count(*) filter (where vote = 'clear')
  into confirms, clears
  from public.hazard_votes where hazard_id = p_hazard;

  if clears >= 2 then
    update public.hazards
    set status = 'removed', removed_at = now(), confirmations = 1 + confirms, denials = clears
    where id = p_hazard;
    return 'removed';
  end if;

  update public.hazards
  set confirmations = 1 + confirms,  -- the reporter counts as the first
      denials = clears,
      status = case when confirms >= 1 then 'confirmed' else status end,
      expires_at = case when p_vote = 'confirm' then greatest(expires_at, now() + public.hazard_ttl(type)) else expires_at end
  where id = p_hazard
  returning status into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------

-- Report a hazard for everyone. p_from_* is where the reporter is now.
-- Returns {"result": ...}:
--   reported   new report (id), unconfirmed until someone else confirms it
--   merged     the same hazard was already reported; your report confirmed it (id)
--   duplicate  you already reported this hazard (id)
--   too_far    you are more than 150 m from the spot
--   cooldown   too soon after your last report (retry_in seconds)
--   hour_limit too many reports in the last hour
--   bad_type / no_location
create or replace function public.report_hazard(
  p_type text,
  p_lng double precision,
  p_lat double precision,
  p_from_lng double precision,
  p_from_lat double precision,
  p_track uuid default null,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  here geography;
  from_pt geography;
  strikes int;
  cooldown interval := interval '30 seconds';
  hour_limit int := 10;
  last_at timestamptz;
  hour_count int;
  dup public.hazards;
  new_id uuid;
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if p_type is null or p_type not in ('bump', 'pothole', 'gravel', 'debris', 'water', 'crest', 'narrow', 'spotter', 'other') then
    return jsonb_build_object('result', 'bad_type');
  end if;
  if p_lng is null or p_lat is null or p_from_lng is null or p_from_lat is null then
    return jsonb_build_object('result', 'no_location');
  end if;

  here := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  from_pt := st_setsrid(st_makepoint(p_from_lng, p_from_lat), 4326)::geography;
  if not st_dwithin(here, from_pt, 150) then return jsonb_build_object('result', 'too_far'); end if;

  -- One report at a time per person, so the limits can't be raced.
  perform pg_advisory_xact_lock(hashtext('report_hazard:' || me::text));

  -- The same hazard already reported nearby: count this as a confirmation.
  select * into dup
  from public.hazards h
  where h.type = p_type and h.status in ('unconfirmed', 'confirmed') and h.expires_at > now()
    and st_dwithin(h.location, here, 50)
  order by st_distance(h.location, here)
  limit 1;
  if found then
    if dup.reporter_id = me then return jsonb_build_object('result', 'duplicate', 'id', dup.id); end if;
    perform public.vote_hazard(dup.id, 'confirm');
    return jsonb_build_object('result', 'merged', 'id', dup.id);
  end if;

  -- People whose reports keep getting voted away get much stricter limits.
  select count(*) into strikes
  from public.hazards
  where reporter_id = me and status = 'removed' and removed_at > now() - interval '30 days';
  if strikes >= 3 then
    cooldown := interval '10 minutes';
    hour_limit := 2;
  end if;

  select max(created_at), count(*) into last_at, hour_count
  from public.hazards
  where reporter_id = me and created_at > now() - interval '1 hour';
  if last_at is not null and last_at > now() - cooldown then
    return jsonb_build_object('result', 'cooldown', 'retry_in', ceil(extract(epoch from (last_at + cooldown - now()))));
  end if;
  if hour_count >= hour_limit then return jsonb_build_object('result', 'hour_limit'); end if;

  insert into public.hazards (track_id, reporter_id, type, location, note, status, reported_from, expires_at)
  values (p_track, me, p_type, here, left(p_note, 280), 'unconfirmed', from_pt, now() + public.hazard_ttl(p_type))
  returning id into new_id;
  return jsonb_build_object('result', 'reported', 'id', new_id);
end $$;

-- Take back one of your own reports.
create or replace function public.withdraw_hazard(p_hazard uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  update public.hazards set status = 'withdrawn', removed_at = now()
  where id = p_hazard and reporter_id = auth.uid() and status in ('unconfirmed', 'confirmed');
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- Live hazards within p_radius_m of a point (max 50 km), with whether you
-- reported each one and how you answered "Still there?".
create or replace function public.hazards_near(p_lng double precision, p_lat double precision, p_radius_m double precision default 5000)
returns table (
  id uuid,
  type text,
  lng double precision,
  lat double precision,
  note text,
  track_id uuid,
  reporter_name text,
  status text,
  confirmations int,
  denials int,
  created_at timestamptz,
  expires_at timestamptz,
  mine boolean,
  my_vote text
)
language sql stable set search_path = public, extensions as $$
  select h.id, h.type, st_x(h.location::geometry), st_y(h.location::geometry), h.note, h.track_id, p.display_name,
         h.status, h.confirmations, h.denials, h.created_at, h.expires_at, h.reporter_id = auth.uid(), v.vote
  from public.hazards h
  join public.profiles p on p.id = h.reporter_id
  left join public.hazard_votes v on v.hazard_id = h.id and v.user_id = auth.uid()
  where auth.uid() is not null
    and h.status in ('unconfirmed', 'confirmed')
    and h.expires_at > now()
    and st_dwithin(h.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, least(greatest(p_radius_m, 0), 50000))
  order by h.created_at desc
  limit 500
$$;

-- ---------------------------------------------------------------------------
-- Access: reports and votes only through the functions above
-- ---------------------------------------------------------------------------

drop policy "hazards readable" on public.hazards;
drop policy "report hazards" on public.hazards;
drop policy "own hazards" on public.hazards;
drop policy "vote on hazards" on public.hazard_votes;

create policy "live hazards readable" on public.hazards for select to authenticated using (status in ('unconfirmed', 'confirmed'));
create policy "see own votes" on public.hazard_votes for select to authenticated using (user_id = auth.uid());

revoke insert, update, delete on public.hazards from anon, authenticated;
revoke insert, update, delete on public.hazard_votes from anon, authenticated;

revoke execute on function public.report_hazard(text, double precision, double precision, double precision, double precision, uuid, text) from public, anon;
revoke execute on function public.vote_hazard(uuid, text) from public, anon;
revoke execute on function public.withdraw_hazard(uuid) from public, anon;
revoke execute on function public.hazards_near(double precision, double precision, double precision) from public, anon;

grant execute on function public.report_hazard(text, double precision, double precision, double precision, double precision, uuid, text) to authenticated;
grant execute on function public.vote_hazard(uuid, text) to authenticated;
grant execute on function public.withdraw_hazard(uuid) to authenticated;
grant execute on function public.hazards_near(double precision, double precision, double precision) to authenticated;
