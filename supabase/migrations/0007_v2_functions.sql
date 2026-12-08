-- Server-side actions -------------------------------------------------------

-- Fold one person into another (used when an invited placeholder turns out to be someone with an account)
create or replace function public.merge_person(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_from = p_into then return; end if;
  update public.people i set
    household_id = coalesce(i.household_id, f.household_id),
    birth_date = coalesce(i.birth_date, f.birth_date),
    email = coalesce(i.email, f.email)
  from public.people f where i.id = p_into and f.id = p_from;

  for r in select * from public.trip_people where person_id = p_from loop
    if exists (select 1 from public.trip_people where trip_id = r.trip_id and person_id = p_into) then
      update public.trip_people set
        status = case when r.status = 'joined' or status = 'joined' then 'joined' else status end,
        arrive_at = coalesce(arrive_at, r.arrive_at), leave_at = coalesce(leave_at, r.leave_at)
      where trip_id = r.trip_id and person_id = p_into;
      delete from public.trip_people where trip_id = r.trip_id and person_id = p_from;
    else
      update public.trip_people set person_id = p_into where trip_id = r.trip_id and person_id = p_from;
    end if;
  end loop;

  update public.food_notes set person_id = p_into where person_id = p_from;
  update public.household_requests set person_id = p_into where person_id = p_from and status <> 'pending';
  delete from public.household_requests where person_id = p_from;
  update public.meals set owner_person_id = p_into where owner_person_id = p_from;
  update public.meals set cleanup_person_id = p_into where cleanup_person_id = p_from;
  update public.meals set eater_ids = array_replace(eater_ids, p_from, p_into) where p_from = any(eater_ids);
  update public.events set owner_person_id = p_into where owner_person_id = p_from;
  update public.events set suggested_by = p_into where suggested_by = p_from;
  update public.events set ticket_holder_id = p_into where ticket_holder_id = p_from;
  update public.events set attendee_ids = array_replace(attendee_ids, p_from, p_into) where p_from = any(attendee_ids);
  update public.ideas set suggested_by = p_into where suggested_by = p_from;
  delete from public.votes v where v.voter_id = p_from and exists (select 1 from public.votes x where x.voter_id = p_into and x.target_type = v.target_type and x.target_id = v.target_id);
  update public.votes set voter_id = p_into where voter_id = p_from;
  update public.comments set author_id = p_into where author_id = p_from;
  update public.expenses set paid_by = p_into where paid_by = p_from;
  update public.expenses set created_by = p_into where created_by = p_from;
  delete from public.expense_shares s where s.person_id = p_from and exists (select 1 from public.expense_shares x where x.expense_id = s.expense_id and x.person_id = p_into);
  update public.expense_shares set person_id = p_into where person_id = p_from;
  update public.recurring_blocks set person_ids = array_replace(person_ids, p_from, p_into) where p_from = any(person_ids);
  update public.trip_people set invited_by = p_into where invited_by = p_from;
  delete from public.people where id = p_from;
end $$;

-- Give someone a household of their own if they don't have one
create or replace function public.ensure_household_for(p_person uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid; nm text; pr uuid;
begin
  select household_id, name, profile_id into h, nm, pr from public.people where id = p_person;
  if h is not null then return h; end if;
  insert into public.households (name, created_by) values (nm, pr) returning id into h;
  update public.people set household_id = h where id = p_person;
  return h;
end $$;

create or replace function public.ensure_my_household() returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id();
begin
  if me is null then raise exception 'not signed in'; end if;
  return public.ensure_household_for(me);
end $$;

-- New account: attach to any invite waiting under this email, else start fresh
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1));
        pid uuid; other uuid;
begin
  insert into public.profiles (id, display_name, email) values (new.id, nm, new.email);
  select id into pid from public.people where email = new.email::citext and profile_id is null order by created_at limit 1;
  if pid is not null then
    update public.people set profile_id = new.id where id = pid;
    for other in select id from public.people where email = new.email::citext and profile_id is null and id <> pid loop
      perform public.merge_person(other, pid);
    end loop;
    update public.profiles pr set color = p.color from public.people p where p.id = pid and pr.id = new.id;
  else
    insert into public.people (profile_id, name, email, created_by, color)
      select new.id, nm, new.email, new.id, pr.color from public.profiles pr where pr.id = new.id
      returning id into pid;
  end if;
  perform public.ensure_household_for(pid);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Create a trip. Creator is the organizer; their household comes along.
create or replace function public.create_trip(p_name text, p_start date, p_end date, p_location text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); h uuid; t uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  h := public.ensure_my_household();
  insert into public.trips (name, start_date, end_date, location, created_by)
    values (p_name, p_start, p_end, p_location, auth.uid()) returning id into t;
  insert into public.trip_people (trip_id, person_id, status, is_organizer, invited_by)
    select t, p.id,
      case when p.id = me or p.profile_id is null then 'joined' else 'invited' end,
      p.id = me, me
    from public.people p where p.household_id = h;
  return t;
end $$;

-- Find or make the person an invite is for
create or replace function public.person_for_invite(p_name text, p_email text, p_birth date) returns uuid
language plpgsql security definer set search_path = public as $$
declare em citext := nullif(lower(trim(coalesce(p_email, ''))), '')::citext; pid uuid;
begin
  if em is not null then
    select p.id into pid from public.people p join public.profiles pr on pr.id = p.profile_id where pr.email = em;
    if pid is null then
      select id into pid from public.people where email = em and profile_id is null order by created_at limit 1;
    end if;
  end if;
  if pid is null then
    insert into public.people (name, email, birth_date, created_by)
      values (trim(p_name), em, p_birth, auth.uid()) returning id into pid;
  end if;
  return pid;
end $$;

-- Organizer invites people: existing ones by id, new ones by name and optional email
-- p_new: [{"name": "Sam", "email": "sam@x.com", "birth_date": "2022-04-01"}]
create or replace function public.invite_to_trip(p_trip uuid, p_person_ids uuid[] default '{}', p_new jsonb default '[]'::jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); pid uuid; x jsonb; n integer := 0; joined_households uuid[];
begin
  -- Organizers invite anyone. Others can bring along people from their own household.
  if not public.is_trip_organizer(p_trip) then
    if not exists (select 1 from public.trip_people where trip_id = p_trip and person_id = me and status = 'joined')
       or jsonb_array_length(coalesce(p_new, '[]'::jsonb)) > 0
       or exists (select 1 from public.people where id = any(p_person_ids) and household_id is distinct from public.my_household_id()) then
      raise exception 'Only organizers can invite people';
    end if;
  end if;
  for pid in select unnest(coalesce(p_person_ids, '{}')) loop
    if not public.can_see_person(pid) then raise exception 'You can only invite people you know or by email'; end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_new, '[]'::jsonb)) loop
    if coalesce(trim(x->>'name'), '') = '' and coalesce(trim(x->>'email'), '') = '' then continue; end if;
    pid := public.person_for_invite(coalesce(nullif(trim(x->>'name'), ''), split_part(x->>'email', '@', 1)), x->>'email', nullif(x->>'birth_date', '')::date);
    p_person_ids := array_append(p_person_ids, pid);
  end loop;

  -- People without accounts in a household that's already joined are in, no acceptance needed
  select array_agg(distinct p.household_id) into joined_households
    from public.trip_people tp join public.people p on p.id = tp.person_id
    where tp.trip_id = p_trip and tp.status = 'joined' and p.profile_id is not null and p.household_id is not null;

  for pid in select distinct unnest(p_person_ids) loop
    insert into public.trip_people (trip_id, person_id, status, invited_by)
      select p_trip, pid,
        case when p.profile_id is null and p.household_id = any(coalesce(joined_households, '{}')) then 'joined' else 'invited' end,
        me
      from public.people p where p.id = pid
    on conflict (trip_id, person_id) do update set status = 'invited' where trip_people.status = 'declined';
    n := n + 1;
  end loop;
  return n;
end $$;

-- Accept or decline a trip invite. Accepting brings along your household's people without accounts.
create or replace function public.respond_to_trip(p_trip uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); h uuid := public.my_household_id();
begin
  if not exists (select 1 from public.trip_people where trip_id = p_trip and person_id = me) then
    raise exception 'You are not invited to this trip';
  end if;
  update public.trip_people set status = case when p_accept then 'joined' else 'declined' end
    where trip_id = p_trip and person_id = me;
  if p_accept and h is not null then
    update public.trip_people tp set status = 'joined'
      from public.people p
      where p.id = tp.person_id and tp.trip_id = p_trip and tp.status = 'invited' and p.household_id = h and p.profile_id is null;
  end if;
end $$;

-- What a shared trip link shows before sign-in
create or replace function public.get_trip_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t record;
begin
  select tr.*, pr.display_name as organizer, pr.color as organizer_color into t
    from public.trips tr left join public.profiles pr on pr.id = tr.created_by where tr.join_token = p_token;
  if t.id is null then return null; end if;
  return jsonb_build_object(
    'trip_id', t.id, 'trip_name', t.name, 'start_date', t.start_date, 'end_date', t.end_date, 'location', t.location,
    'organizer', t.organizer, 'organizer_color', t.organizer_color,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color,
        'has_account', p.profile_id is not null, 'status', tp.status, 'household_id', p.household_id) order by p.household_id, p.created_at)
      from public.trip_people tp join public.people p on p.id = tp.person_id
      where tp.trip_id = t.id and tp.status <> 'declined'), '[]'::jsonb),
    'planned', coalesce((select jsonb_agg(jsonb_build_object('day', e.day, 'title', e.title, 'status', e.status, 'owner_color', op.color, 'owner_name', op.name) order by e.day, e.start_time)
      from public.events e left join public.people op on op.id = e.owner_person_id
      where e.trip_id = t.id and e.status <> 'dropped' and e.day is not null), '[]'::jsonb)
  );
end $$;

-- Join through the shared link. p_claim: the invited person (without an account) who is me.
create or replace function public.join_trip(p_token text, p_claim uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); t uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  select id into t from public.trips where join_token = p_token;
  if t is null then raise exception 'This trip link is no longer active'; end if;
  if p_claim is not null and p_claim <> me then
    if not exists (select 1 from public.trip_people tp join public.people p on p.id = tp.person_id
                   where tp.trip_id = t and p.id = p_claim and p.profile_id is null) then
      raise exception 'That person is not available to claim';
    end if;
    perform public.merge_person(p_claim, me);
  end if;
  insert into public.trip_people (trip_id, person_id, status) values (t, me, 'joined')
    on conflict (trip_id, person_id) do update set status = 'joined';
  perform public.respond_to_trip(t, true);
  return t;
end $$;

create or replace function public.new_trip_link(p_trip uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text := encode(gen_random_bytes(12), 'hex');
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'Only organizers can do that'; end if;
  update public.trips set join_token = tok where id = p_trip;
  return tok;
end $$;

-- Claim someone without an account into my household (they're on a trip with me, or I added them)
create or replace function public.claim_person(p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h uuid; me uuid := public.my_person_id(); p record;
begin
  select * into p from public.people where id = p_person;
  if p.id is null or not public.can_see_person(p_person) then raise exception 'Person not found'; end if;
  if p.profile_id is not null then raise exception '% has an account. Send a household request instead.', p.name; end if;
  h := public.ensure_my_household();
  update public.people set household_id = h where id = p_person;
  -- On trips I've joined, they're in now too
  update public.trip_people tp set status = 'joined'
    where tp.person_id = p_person and tp.status = 'invited'
      and exists (select 1 from public.trip_people mine where mine.trip_id = tp.trip_id and mine.person_id = me and mine.status = 'joined');
end $$;

-- Add someone to my household by name, optional email and birth date.
-- Returns 'added', or 'requested' when the email belongs to someone with an account.
create or replace function public.add_to_household(p_name text, p_email text default null, p_birth date default null) returns text
language plpgsql security definer set search_path = public as $$
declare h uuid := public.ensure_my_household(); me uuid := public.my_person_id();
        em citext := nullif(lower(trim(coalesce(p_email, ''))), '')::citext; pid uuid; acct uuid;
begin
  if em is not null then
    select p.id into acct from public.people p join public.profiles pr on pr.id = p.profile_id where pr.email = em;
    if acct = me then raise exception 'That''s your own email'; end if;
    if acct is not null then
      if (select household_id from public.people where id = acct) = h then return 'already'; end if;
      insert into public.household_requests (household_id, person_id, requested_by) values (h, acct, me) on conflict do nothing;
      return 'requested';
    end if;
    select id into pid from public.people where email = em and profile_id is null order by created_at limit 1;
  end if;
  if pid is null then
    insert into public.people (name, email, birth_date, created_by, household_id)
      values (trim(p_name), em, p_birth, auth.uid(), h) returning id into pid;
  else
    update public.people set household_id = h, birth_date = coalesce(birth_date, p_birth) where id = pid;
  end if;
  return 'added';
end $$;

-- Ask someone with an account to join my household
create or replace function public.request_household(p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h uuid := public.ensure_my_household();
begin
  if not public.can_see_person(p_person) then raise exception 'Person not found'; end if;
  insert into public.household_requests (household_id, person_id, requested_by) values (h, p_person, public.my_person_id()) on conflict do nothing;
end $$;

create or replace function public.respond_household_request(p_request uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r record; me uuid := public.my_person_id(); old uuid := public.my_household_id();
begin
  select * into r from public.household_requests where id = p_request and person_id = me and status = 'pending';
  if r.id is null then raise exception 'Request not found'; end if;
  update public.household_requests set status = case when p_accept then 'accepted' else 'declined' end where id = r.id;
  if p_accept then
    update public.people set household_id = r.household_id where id = me;
    -- people without accounts from my old household come with me if nobody with an account is left there
    if old is not null and not exists (select 1 from public.people where household_id = old and profile_id is not null) then
      update public.people set household_id = r.household_id where household_id = old;
    end if;
  end if;
end $$;

-- Take someone out of my household. People with accounts can only remove themselves.
create or replace function public.remove_from_household(p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h uuid := public.my_household_id(); me uuid := public.my_person_id(); p record; nh uuid;
begin
  select * into p from public.people where id = p_person;
  if p.household_id is distinct from h then raise exception 'Not in your household'; end if;
  if p.id = me then
    insert into public.households (name, created_by) values (p.name, auth.uid()) returning id into nh;
    update public.people set household_id = nh where id = me;
  elsif p.profile_id is null then
    update public.people set household_id = null where id = p_person;
  else
    raise exception '% has an account, so only they can leave the household', p.name;
  end if;
end $$;

-- Arrival and departure for my whole household on a trip
create or replace function public.set_household_times(p_trip uuid, p_arrive timestamp, p_leave timestamp) returns void
language plpgsql security definer set search_path = public as $$
declare h uuid := public.my_household_id();
begin
  if not public.is_trip_member(p_trip) then raise exception 'Not on this trip'; end if;
  update public.trip_people tp set arrive_at = p_arrive, leave_at = p_leave
    from public.people p where p.id = tp.person_id and tp.trip_id = p_trip
      and (p.id = public.my_person_id() or (h is not null and p.household_id = h));
end $$;

create or replace function public.set_organizer(p_trip uuid, p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'Only organizers can do that'; end if;
  if p_on and not exists (select 1 from public.trip_people tp join public.people p on p.id = tp.person_id
                          where tp.trip_id = p_trip and tp.person_id = p_person and p.profile_id is not null and tp.status = 'joined') then
    raise exception 'Organizers need an account and must have joined the trip';
  end if;
  if not p_on and (select count(*) from public.trip_people where trip_id = p_trip and is_organizer) <= 1 then
    raise exception 'A trip needs at least one organizer';
  end if;
  update public.trip_people set is_organizer = p_on where trip_id = p_trip and person_id = p_person;
end $$;

create or replace function public.set_weight(p_trip uuid, p_person uuid, p_weight numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'Only organizers can change shares'; end if;
  update public.trip_people set weight_override = p_weight where trip_id = p_trip and person_id = p_person;
end $$;

-- Organizers remove anyone; you can remove yourself or someone without an account from your household
create or replace function public.remove_from_trip(p_trip uuid, p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.people where id = p_person;
  if not (public.is_trip_organizer(p_trip) or p_person = public.my_person_id()
          or (p.profile_id is null and p.household_id is not null and p.household_id = public.my_household_id())) then
    raise exception 'You can''t remove that person';
  end if;
  if p.id = public.my_person_id() and (select is_organizer from public.trip_people where trip_id = p_trip and person_id = p_person)
     and (select count(*) from public.trip_people where trip_id = p_trip and is_organizer) <= 1 then
    raise exception 'Make someone else an organizer before you leave';
  end if;
  delete from public.trip_people where trip_id = p_trip and person_id = p_person;
end $$;

-- Only signed-in people can call these; the trip preview is the one public function
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.merge_person(uuid, uuid), public.handle_new_user(), public.ensure_household_for(uuid),
  public.person_for_invite(text, text, date) from authenticated;
grant execute on function public.get_trip_preview(text) to anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- Bring back accounts that existed before the reset
do $$
declare u record; pid uuid;
begin
  for u in select * from auth.users loop
    insert into public.profiles (id, display_name, email)
      values (u.id, coalesce(nullif(trim(u.raw_user_meta_data->>'display_name'), ''), split_part(u.email, '@', 1)), u.email)
      on conflict do nothing;
    insert into public.people (profile_id, name, email, created_by, color)
      select u.id, pr.display_name, u.email, u.id, pr.color from public.profiles pr where pr.id = u.id
      returning id into pid;
    perform public.ensure_household_for(pid);
  end loop;
end $$;
