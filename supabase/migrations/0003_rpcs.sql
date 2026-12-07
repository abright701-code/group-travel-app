-- Server-side actions that touch several tables at once

create or replace function public.random_color() returns text
language sql volatile as $$
  select (array['coral','rose','butter','sage','teal','lilac','apricot','blue','plum','caramel'])[1 + floor(random() * 10)::int]
$$;
alter table public.people alter column color set default public.random_color();
alter table public.profiles alter column color set default public.random_color();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1));
        c text := public.random_color();
begin
  insert into public.profiles (id, display_name, color) values (new.id, nm, c);
  insert into public.people (profile_id, name, color, created_by) values (new.id, nm, c, new.id);
  return new;
end $$;

-- Ensure the signed-in person has a household; returns its id
create or replace function public.ensure_my_household(p_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); h uuid; nm text;
begin
  if me is null then raise exception 'not signed in'; end if;
  select household_id into h from public.household_members where person_id = me limit 1;
  if h is not null then return h; end if;
  select coalesce(p_name, name) into nm from public.people where id = me;
  insert into public.households (name, created_by) values (nm, auth.uid()) returning id into h;
  insert into public.household_members values (h, me);
  return h;
end $$;

-- Create a trip with the creator's household; creator becomes organizer
create or replace function public.create_trip(p_name text, p_start date, p_end date, p_location text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_person_id(); h uuid; t uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  h := public.ensure_my_household();
  insert into public.trips (name, start_date, end_date, location, created_by)
    values (p_name, p_start, p_end, p_location, auth.uid()) returning id into t;
  insert into public.trip_households (trip_id, household_id, confirmed) values (t, h, true);
  insert into public.trip_people (trip_id, person_id, household_id, is_organizer)
    select t, hm.person_id, h, hm.person_id = me from public.household_members hm where hm.household_id = h;
  return t;
end $$;

-- Organizer adds a household (with people) to a trip and gets an invite token
-- p_people: [{"name": "Sam", "birth_date": "1990-01-01"}, ...]
create or replace function public.add_household_to_trip(p_trip uuid, p_household_name text, p_people jsonb default '[]'::jsonb, p_existing_household uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare h uuid; pid uuid; x jsonb; tok text;
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'only organizers can invite'; end if;
  if p_existing_household is not null then
    h := p_existing_household;
    -- only households you've shared a trip with
    if not exists (select 1 from public.trip_households th where th.household_id = h and public.is_trip_member(th.trip_id)) then
      raise exception 'household not found';
    end if;
  else
    insert into public.households (name, created_by) values (p_household_name, auth.uid()) returning id into h;
    for x in select * from jsonb_array_elements(p_people) loop
      insert into public.people (name, birth_date, created_by)
        values (x->>'name', nullif(x->>'birth_date','')::date, auth.uid()) returning id into pid;
      insert into public.household_members values (h, pid);
    end loop;
  end if;
  insert into public.trip_households (trip_id, household_id) values (p_trip, h) on conflict do nothing;
  insert into public.trip_people (trip_id, person_id, household_id)
    select p_trip, hm.person_id, h from public.household_members hm where hm.household_id = h
    on conflict do nothing;
  insert into public.invites (trip_id, household_id, created_by) values (p_trip, h, auth.uid()) returning token into tok;
  return tok;
end $$;

create or replace function public.new_invite(p_trip uuid, p_household uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'only organizers can invite'; end if;
  if not exists (select 1 from public.trip_households where trip_id = p_trip and household_id = p_household) then
    raise exception 'That household is not on this trip';
  end if;
  update public.invites set revoked = true where trip_id = p_trip and household_id = p_household;
  insert into public.invites (trip_id, household_id, created_by) values (p_trip, p_household, auth.uid()) returning token into tok;
  return tok;
end $$;

-- What an invite link shows before sign-in
create or replace function public.get_invite_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv record; res jsonb;
begin
  select i.*, t.name as trip_name, t.start_date, t.end_date, t.location, h.name as household_name, pr.display_name as inviter, pr.color as inviter_color
    into inv
    from public.invites i join public.trips t on t.id = i.trip_id join public.households h on h.id = i.household_id
    left join public.profiles pr on pr.id = i.created_by
    where i.token = p_token and not i.revoked;
  if inv is null then return null; end if;
  res := jsonb_build_object(
    'trip_id', inv.trip_id, 'trip_name', inv.trip_name, 'start_date', inv.start_date, 'end_date', inv.end_date,
    'location', inv.location, 'household_id', inv.household_id, 'household_name', inv.household_name,
    'inviter', inv.inviter, 'inviter_color', inv.inviter_color,
    'people_count', (select count(*) from public.trip_people where trip_id = inv.trip_id),
    'household_count', (select count(*) from public.trip_households where trip_id = inv.trip_id),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color, 'has_account', p.profile_id is not null) order by p.created_at)
        from public.household_members hm join public.people p on p.id = hm.person_id where hm.household_id = inv.household_id), '[]'::jsonb),
    'planned', coalesce((select jsonb_agg(jsonb_build_object('day', e.day, 'title', e.title, 'status', e.status, 'owner_color', op.color, 'owner_name', op.name) order by e.day, e.start_time)
        from public.events e left join public.people op on op.id = e.owner_person_id
        where e.trip_id = inv.trip_id and e.status <> 'dropped' and e.day is not null), '[]'::jsonb)
  );
  return res;
end $$;
grant execute on function public.get_invite_preview(text) to anon, authenticated;

-- Join via invite. p_claim: an account-less person in that household who is "me"
create or replace function public.accept_invite(p_token text, p_claim uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv record; me uuid := public.my_person_id();
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into inv from public.invites where token = p_token and not revoked;
  if inv is null then raise exception 'This invite link is no longer active'; end if;

  if p_claim is not null and p_claim <> me then
    if not exists (select 1 from public.household_members hm join public.people p on p.id = hm.person_id
                   where hm.household_id = inv.household_id and p.id = p_claim and p.profile_id is null) then
      raise exception 'That person is not available to claim';
    end if;
    -- carry the placeholder's details onto my person, then remove it
    update public.people me_p set birth_date = coalesce(me_p.birth_date, ph.birth_date)
      from public.people ph where me_p.id = me and ph.id = p_claim;
    update public.food_notes set person_id = me where person_id = p_claim;
    update public.household_members set person_id = me
      where person_id = p_claim and not exists (select 1 from public.household_members x where x.household_id = household_members.household_id and x.person_id = me);
    update public.trip_people set person_id = me
      where person_id = p_claim and not exists (select 1 from public.trip_people x where x.trip_id = trip_people.trip_id and x.person_id = me);
    update public.meals set owner_person_id = me where owner_person_id = p_claim;
    update public.meals set cleanup_person_id = me where cleanup_person_id = p_claim;
    update public.events set owner_person_id = me where owner_person_id = p_claim;
    update public.events set suggested_by = me where suggested_by = p_claim;
    update public.ideas set suggested_by = me where suggested_by = p_claim;
    update public.recurring_blocks set person_ids = array_replace(person_ids, p_claim, me) where p_claim = any(person_ids);
    delete from public.people where id = p_claim;
  end if;

  insert into public.household_members values (inv.household_id, me) on conflict do nothing;
  insert into public.trip_people (trip_id, person_id, household_id)
    values (inv.trip_id, me, inv.household_id)
    on conflict (trip_id, person_id) do update set household_id = excluded.household_id;
  return inv.trip_id;
end $$;

-- Organizer toggles another attendee's organizer role
create or replace function public.set_organizer(p_trip uuid, p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trip_organizer(p_trip) then raise exception 'only organizers can do that'; end if;
  if not p_on and (select count(*) from public.trip_people where trip_id = p_trip and is_organizer) <= 1 then
    raise exception 'A trip needs at least one organizer';
  end if;
  update public.trip_people set is_organizer = p_on where trip_id = p_trip and person_id = p_person;
end $$;

-- Lock down: only these functions are callable by clients
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.ensure_my_household(text), public.create_trip(text, date, date, text),
  public.add_household_to_trip(uuid, text, jsonb, uuid), public.new_invite(uuid, uuid),
  public.accept_invite(text, uuid), public.set_organizer(uuid, uuid, boolean) to authenticated;
