-- Ideas round: restaurant proposals for a specific meal, and lock-in actions.
-- Votes on a meal proposal use target_type 'meal' with the proposal's id.

create table public.meal_proposals (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  idea_id uuid not null references public.ideas(id) on delete cascade,
  day date not null,
  meal_type text not null check (meal_type in ('breakfast','brunch','lunch','dinner')),
  suggested_by uuid references public.people(id) on delete set null,
  status text not null default 'proposed' check (status in ('proposed','locked','dropped')),
  created_at timestamptz not null default now()
);
create index on public.meal_proposals (trip_id);
alter table public.meal_proposals enable row level security;
create policy "meal proposals read" on public.meal_proposals for select to authenticated using (public.is_trip_member(trip_id));
create policy "meal proposals write" on public.meal_proposals for all to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
alter publication supabase_realtime add table public.meal_proposals;

-- Organizers lock in a proposed event. The person who suggested it owns it unless someone already does.
create or replace function public.lock_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Event not found'; end if;
  if not public.is_trip_organizer(e.trip_id) then raise exception 'Only organizers can lock in events'; end if;
  update public.events set status = 'confirmed', owner_person_id = coalesce(owner_person_id, suggested_by) where id = p_event;
end $$;

-- Organizers, the owner or the person who suggested it can drop an event
create or replace function public.drop_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; me uuid := public.my_person_id();
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Event not found'; end if;
  if not (public.is_trip_organizer(e.trip_id) or e.owner_person_id = me or e.suggested_by = me) then
    raise exception 'Only organizers or the event owner can drop it';
  end if;
  update public.events set status = 'dropped' where id = p_event;
end $$;

-- Organizers lock in a restaurant for a meal slot. The person who suggested it owns the meal.
create or replace function public.lock_meal_proposal(p_proposal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mp record; i record; owner_name text; existing uuid;
begin
  select * into mp from public.meal_proposals where id = p_proposal and status = 'proposed';
  if mp.id is null then raise exception 'Proposal not found'; end if;
  if not public.is_trip_organizer(mp.trip_id) then raise exception 'Only organizers can lock in a meal'; end if;
  select owner_person_id into existing from public.meals where trip_id = mp.trip_id and day = mp.day and meal_type = mp.meal_type;
  if existing is not null and existing is distinct from mp.suggested_by then
    select name into owner_name from public.people where id = existing;
    raise exception '% already claimed this meal. They can give it up first.', owner_name;
  end if;
  select * into i from public.ideas where id = mp.idea_id;
  insert into public.meals (trip_id, day, meal_type, enabled, mode, title, restaurant_name, restaurant_address, restaurant_url,
                            menu_url, restaurant_hours, owner_person_id, owner_household_id, idea_id, updated_at)
  values (mp.trip_id, mp.day, mp.meal_type, true, 'eat_out', i.title, i.title, i.restaurant_address, i.link,
          i.menu_url, i.restaurant_hours, mp.suggested_by, (select household_id from public.people where id = mp.suggested_by), i.id, now())
  on conflict (trip_id, day, meal_type) do update set
    enabled = true, mode = 'eat_out', title = excluded.title, restaurant_name = excluded.restaurant_name,
    restaurant_address = excluded.restaurant_address, restaurant_url = excluded.restaurant_url, menu_url = excluded.menu_url,
    restaurant_hours = excluded.restaurant_hours, owner_person_id = excluded.owner_person_id,
    owner_household_id = excluded.owner_household_id, idea_id = excluded.idea_id, updated_at = now();
  update public.meal_proposals set status = 'locked' where id = p_proposal;
  update public.meal_proposals set status = 'dropped'
    where trip_id = mp.trip_id and day = mp.day and meal_type = mp.meal_type and id <> p_proposal and status = 'proposed';
end $$;

revoke execute on function public.lock_event(uuid), public.drop_event(uuid), public.lock_meal_proposal(uuid) from public, anon;
grant execute on function public.lock_event(uuid), public.drop_event(uuid), public.lock_meal_proposal(uuid) to authenticated;
