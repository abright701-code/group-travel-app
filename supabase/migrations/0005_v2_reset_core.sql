-- v2: people-first invites. One household per person. Wipes round 1 test data.

drop table if exists public.settlements, public.expense_shares, public.expenses, public.shopping_runs,
  public.grocery_state, public.grocery_items, public.flags, public.draft_approvals, public.draft_items,
  public.drafts, public.comments, public.votes, public.events, public.meal_ingredients, public.meals,
  public.ideas, public.recurring_blocks, public.invites, public.trip_people, public.trip_households,
  public.trips, public.household_members, public.food_notes, public.people, public.households,
  public.profiles cascade;
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user, public.ensure_my_household, public.create_trip,
  public.add_household_to_trip, public.new_invite, public.get_invite_preview, public.accept_invite,
  public.set_organizer, public.draft_trip, public.draft_visible, public.expense_trip, public.can_edit_person,
  public.can_see_person, public.is_household_member, public.is_trip_organizer, public.is_trip_member,
  public.my_person_id, public.random_color cascade;

create extension if not exists citext;

create or replace function public.random_color() returns text
language sql volatile set search_path = public as $$
  select (array['coral','rose','butter','sage','teal','lilac','apricot','blue','plum','caramel'])[1 + floor(random() * 10)::int]
$$;

-- Accounts, people, households -------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  email citext,
  color text not null default public.random_color(),
  venmo_handle text,
  cashapp_handle text,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.profiles (email);

-- Anyone who travels. profile_id is set once they have an account.
-- email on a person without an account is how an invite finds them when they sign up.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  household_id uuid references public.households(id) on delete set null,
  name text not null,
  email citext,
  birth_date date,
  color text not null default public.random_color(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.people (email);
create index on public.people (household_id);

create table public.food_notes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  kind text not null check (kind in ('allergy','aversion','diet')),
  note text not null,
  created_at timestamptz not null default now()
);

-- Asking someone who already has an account to join your household
create table public.household_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  requested_by uuid references public.people(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now()
);
create unique index one_pending_request on public.household_requests (household_id, person_id) where status = 'pending';

-- Trips ------------------------------------------------------------------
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
  join_token text not null unique default encode(gen_random_bytes(12), 'hex'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Everyone on a trip. 'invited' people count in plans until they decline.
create table public.trip_people (
  trip_id uuid not null references public.trips(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited','joined','declined')),
  invited_by uuid references public.people(id) on delete set null,
  is_organizer boolean not null default false,
  weight_override numeric(4,2),
  arrive_at timestamp,
  leave_at timestamp,
  created_at timestamptz not null default now(),
  primary key (trip_id, person_id)
);
create index on public.trip_people (person_id);

create table public.recurring_blocks (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null,
  start_time time not null,
  end_time time not null,
  days date[],
  person_ids uuid[] not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Helpers used by security rules ------------------------------------------
create or replace function public.my_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.people where profile_id = auth.uid()
$$;

create or replace function public.my_household_id() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.people where profile_id = auth.uid()
$$;

create or replace function public.is_trip_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_people tp join public.people p on p.id = tp.person_id
    where tp.trip_id = t and p.profile_id = auth.uid() and tp.status <> 'declined'
  )
$$;

create or replace function public.is_trip_organizer(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_people tp join public.people p on p.id = tp.person_id
    where tp.trip_id = t and p.profile_id = auth.uid() and tp.is_organizer and tp.status = 'joined'
  )
$$;

create or replace function public.can_see_person(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.people t
    where t.id = pid and (t.profile_id = auth.uid() or t.created_by = auth.uid()
      or (t.household_id is not null and t.household_id = public.my_household_id()))
  ) or exists (
    select 1 from public.trip_people a
    join public.trip_people b on a.trip_id = b.trip_id and b.status <> 'declined'
    join public.people me on me.id = b.person_id and me.profile_id = auth.uid()
    where a.person_id = pid
  )
$$;

-- People without accounts can be edited by whoever added them, their household, and organizers of their trips
create or replace function public.can_edit_person(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.people t
    where t.id = pid and (
      t.profile_id = auth.uid()
      or (t.profile_id is null and (
        t.created_by = auth.uid()
        or (t.household_id is not null and t.household_id = public.my_household_id())
        or exists (select 1 from public.trip_people tp where tp.person_id = t.id and public.is_trip_organizer(tp.trip_id))
      ))
    )
  )
$$;

-- Security rules -----------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.people enable row level security;
alter table public.food_notes enable row level security;
alter table public.households enable row level security;
alter table public.household_requests enable row level security;
alter table public.trips enable row level security;
alter table public.trip_people enable row level security;
alter table public.recurring_blocks enable row level security;

create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or exists (select 1 from public.people p where p.profile_id = profiles.id and public.can_see_person(p.id)));
create policy "profiles update self" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- The direct checks on profile_id and created_by let a row be read back the moment it's inserted
create policy "people read" on public.people for select to authenticated
  using (profile_id = auth.uid() or created_by = auth.uid() or public.can_see_person(id));
create policy "people update" on public.people for update to authenticated
  using (public.can_edit_person(id)) with check (public.can_edit_person(id));
create policy "people remove" on public.people for delete to authenticated
  using (profile_id is null and public.can_edit_person(id));
-- Household and account links only change through the server functions below
revoke insert, update on public.people from authenticated;
grant update (name, birth_date, color, email) on public.people to authenticated;

create policy "food notes read" on public.food_notes for select to authenticated using (public.can_see_person(person_id));
create policy "food notes write" on public.food_notes for all to authenticated
  using (public.can_edit_person(person_id)) with check (public.can_edit_person(person_id));

create policy "households read" on public.households for select to authenticated
  using (id = public.my_household_id() or created_by = auth.uid()
    or exists (select 1 from public.people p where p.household_id = households.id and public.can_see_person(p.id)));
create policy "households rename" on public.households for update to authenticated
  using (id = public.my_household_id()) with check (id = public.my_household_id());
revoke insert, delete on public.households from authenticated;

create policy "household requests read" on public.household_requests for select to authenticated
  using (household_id = public.my_household_id() or person_id = public.my_person_id());
revoke insert, update, delete on public.household_requests from authenticated;

create policy "trips read" on public.trips for select to authenticated using (public.is_trip_member(id));
create policy "trips update" on public.trips for update to authenticated using (public.is_trip_organizer(id)) with check (public.is_trip_organizer(id));
create policy "trips remove" on public.trips for delete to authenticated using (public.is_trip_organizer(id));
revoke insert, update on public.trips from authenticated;
grant update (name, location, location_url, start_date, end_date, ideas_close, voting_ends, draft_due, approval_due,
  meal_defaults, meal_change_mode) on public.trips to authenticated;

create policy "trip people read" on public.trip_people for select to authenticated using (public.is_trip_member(trip_id));
-- Times can be set by organizers, the person, or their household
create policy "trip people times" on public.trip_people for update to authenticated
  using (public.is_trip_organizer(trip_id) or person_id = public.my_person_id()
    or exists (select 1 from public.people p where p.id = person_id and p.household_id is not null and p.household_id = public.my_household_id()))
  with check (public.is_trip_member(trip_id));
revoke insert, update, delete on public.trip_people from authenticated;
grant update (arrive_at, leave_at) on public.trip_people to authenticated;

create policy "blocks read" on public.recurring_blocks for select to authenticated using (public.is_trip_member(trip_id));
create policy "blocks write" on public.recurring_blocks for all to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
