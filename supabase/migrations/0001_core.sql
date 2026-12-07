-- Pitch In core schema: accounts, people, households, trips, invites

create extension if not exists pgcrypto;

-- Accounts --------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  color text not null default 'sage',
  venmo_handle text,
  cashapp_handle text,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

-- A person is anyone who travels: with an account (profile_id set) or without (a toddler, a grandparent)
create table public.people (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  name text not null,
  birth_date date,
  color text not null default 'sage',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.food_notes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  kind text not null check (kind in ('allergy','aversion','diet')),
  note text not null,
  created_at timestamptz not null default now()
);

-- Households persist across trips
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  primary key (household_id, person_id)
);

-- Trips -----------------------------------------------------------------
create table public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text,
  location_url text,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  ideas_close date,
  voting_ends date,
  draft_due date,
  approval_due date,
  meal_defaults jsonb not null default '{
    "breakfast": {"on": true,  "time": "08:30"},
    "brunch":    {"on": false, "time": "10:30"},
    "lunch":     {"on": true,  "time": "12:30"},
    "dinner":    {"on": true,  "time": "18:30"}
  }'::jsonb,
  meal_change_mode text not null default 'immediate' check (meal_change_mode in ('immediate','unless_flagged','organizer')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.trip_households (
  trip_id uuid not null references public.trips(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  arrive_at timestamp,
  leave_at timestamp,
  confirmed boolean not null default false,
  primary key (trip_id, household_id)
);

create table public.trip_people (
  trip_id uuid not null references public.trips(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  is_organizer boolean not null default false,
  weight_override numeric(4,2),
  arrive_at timestamp,
  leave_at timestamp,
  primary key (trip_id, person_id)
);
create index on public.trip_people (person_id);
create index on public.trip_people (trip_id, household_id);

create table public.invites (
  token text primary key default encode(gen_random_bytes(12), 'hex'),
  trip_id uuid not null references public.trips(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.invites (trip_id);

create table public.recurring_blocks (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null,
  start_time time not null,
  end_time time not null,
  days date[],               -- null = every day of the trip
  person_ids uuid[] not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Helper functions (security definer so policies don't recurse) ----------
create or replace function public.my_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.people where profile_id = auth.uid()
$$;

create or replace function public.is_trip_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_people tp
    join public.people p on p.id = tp.person_id
    where tp.trip_id = t and p.profile_id = auth.uid()
  )
$$;

create or replace function public.is_trip_organizer(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_people tp
    join public.people p on p.id = tp.person_id
    where tp.trip_id = t and p.profile_id = auth.uid() and tp.is_organizer
  )
$$;

create or replace function public.is_household_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.household_members hm
    join public.people p on p.id = hm.person_id
    where hm.household_id = h and p.profile_id = auth.uid()
  )
$$;

-- People I can see: me, my household members, anyone on a trip with me, anyone I created
create or replace function public.can_see_person(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.people where id = pid and (profile_id = auth.uid() or created_by = auth.uid()))
  or exists (
    select 1 from public.household_members a
    join public.household_members b on a.household_id = b.household_id
    join public.people me on me.id = b.person_id and me.profile_id = auth.uid()
    where a.person_id = pid
  )
  or exists (
    select 1 from public.trip_people a
    join public.trip_people b on a.trip_id = b.trip_id
    join public.people me on me.id = b.person_id and me.profile_id = auth.uid()
    where a.person_id = pid
  )
$$;

create or replace function public.can_edit_person(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.people where id = pid and (profile_id = auth.uid() or (profile_id is null and created_by = auth.uid())))
  or exists (
    -- household members can edit people without accounts in their household
    select 1 from public.household_members a
    join public.people target on target.id = a.person_id and target.profile_id is null
    join public.household_members b on a.household_id = b.household_id
    join public.people me on me.id = b.person_id and me.profile_id = auth.uid()
    where a.person_id = pid
  )
  or exists (
    -- organizers can edit people without accounts on their trips
    select 1 from public.trip_people tp
    join public.people target on target.id = tp.person_id and target.profile_id is null
    where tp.person_id = pid and public.is_trip_organizer(tp.trip_id)
  )
$$;

-- New account => profile + matching person
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1));
begin
  insert into public.profiles (id, display_name) values (new.id, nm);
  insert into public.people (profile_id, name, created_by) values (new.id, nm, new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- RLS -------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.people enable row level security;
alter table public.food_notes enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.trips enable row level security;
alter table public.trip_households enable row level security;
alter table public.trip_people enable row level security;
alter table public.invites enable row level security;
alter table public.recurring_blocks enable row level security;

create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or exists (select 1 from public.people p where p.profile_id = profiles.id and public.can_see_person(p.id)));
create policy "profiles update self" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "people read" on public.people for select to authenticated using (public.can_see_person(id));
create policy "people insert" on public.people for insert to authenticated with check (created_by = auth.uid() and profile_id is null);
create policy "people update" on public.people for update to authenticated using (public.can_edit_person(id)) with check (public.can_edit_person(id));
create policy "people delete" on public.people for delete to authenticated using (profile_id is null and public.can_edit_person(id));

create policy "food notes read" on public.food_notes for select to authenticated using (public.can_see_person(person_id));
create policy "food notes write" on public.food_notes for all to authenticated using (public.can_edit_person(person_id)) with check (public.can_edit_person(person_id));

create policy "households read" on public.households for select to authenticated
  using (created_by = auth.uid() or public.is_household_member(id)
    or exists (select 1 from public.trip_households th where th.household_id = households.id and public.is_trip_member(th.trip_id)));
create policy "households insert" on public.households for insert to authenticated with check (created_by = auth.uid());
create policy "households update" on public.households for update to authenticated
  using (created_by = auth.uid() or public.is_household_member(id)
    or exists (select 1 from public.trip_households th where th.household_id = households.id and public.is_trip_organizer(th.trip_id)));

create policy "household members read" on public.household_members for select to authenticated
  using (public.can_see_person(person_id) or public.is_household_member(household_id));
create policy "household members write" on public.household_members for all to authenticated
  using (public.is_household_member(household_id) or exists (select 1 from public.households h where h.id = household_id and h.created_by = auth.uid())
    or exists (select 1 from public.trip_households th where th.household_id = household_members.household_id and public.is_trip_organizer(th.trip_id)))
  with check (public.is_household_member(household_id) or exists (select 1 from public.households h where h.id = household_id and h.created_by = auth.uid())
    or exists (select 1 from public.trip_households th where th.household_id = household_members.household_id and public.is_trip_organizer(th.trip_id)));

create policy "trips read" on public.trips for select to authenticated using (public.is_trip_member(id));
create policy "trips update" on public.trips for update to authenticated using (public.is_trip_organizer(id)) with check (public.is_trip_organizer(id));
create policy "trips delete" on public.trips for delete to authenticated using (public.is_trip_organizer(id));

create policy "trip households read" on public.trip_households for select to authenticated using (public.is_trip_member(trip_id));
create policy "trip households organizer" on public.trip_households for all to authenticated using (public.is_trip_organizer(trip_id)) with check (public.is_trip_organizer(trip_id));
create policy "trip households own times" on public.trip_households for update to authenticated
  using (public.is_trip_member(trip_id) and public.is_household_member(household_id))
  with check (public.is_trip_member(trip_id) and public.is_household_member(household_id));

create policy "trip people read" on public.trip_people for select to authenticated using (public.is_trip_member(trip_id));
create policy "trip people organizer" on public.trip_people for all to authenticated using (public.is_trip_organizer(trip_id)) with check (public.is_trip_organizer(trip_id));
create policy "trip people own household" on public.trip_people for update to authenticated
  using (public.is_trip_member(trip_id) and public.is_household_member(household_id))
  with check (public.is_trip_member(trip_id) and public.is_household_member(household_id) and is_organizer = (select tp.is_organizer from public.trip_people tp where tp.trip_id = trip_people.trip_id and tp.person_id = trip_people.person_id));
create policy "trip people add own household" on public.trip_people for insert to authenticated
  with check (public.is_trip_member(trip_id) and public.is_household_member(household_id) and not is_organizer
    and exists (select 1 from public.trip_households th where th.trip_id = trip_people.trip_id and th.household_id = trip_people.household_id));

create policy "invites organizer" on public.invites for all to authenticated using (public.is_trip_organizer(trip_id)) with check (public.is_trip_organizer(trip_id));

create policy "blocks read" on public.recurring_blocks for select to authenticated using (public.is_trip_member(trip_id));
create policy "blocks write" on public.recurring_blocks for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
