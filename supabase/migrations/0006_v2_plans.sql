-- v2: same plan and money tables as 0002, recreated after the reset
-- Meals, ideas, events, votes, comments, drafts, groceries, expenses

-- Meals: a row exists only once a slot is claimed or changed for a day.
-- Unchanged slots come from trips.meal_defaults.
create table public.meals (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day date not null,
  meal_type text not null check (meal_type in ('breakfast','brunch','lunch','dinner')),
  enabled boolean,            -- null = follow default on/off
  time time,                  -- null = default time
  label text,                 -- e.g. "Late lunch"
  title text,                 -- e.g. "Taco night"
  mode text check (mode in ('cook','order','eat_out')),
  owner_person_id uuid references public.people(id) on delete set null,
  owner_household_id uuid references public.households(id) on delete set null,
  cleanup_person_id uuid references public.people(id) on delete set null,
  eater_ids uuid[],           -- null = everyone present
  recipe_url text,
  notes text,
  est_cost_cents integer,
  restaurant_name text,
  restaurant_address text,
  restaurant_url text,
  menu_url text,
  restaurant_hours text,
  order_how text,
  order_fulfillment text check (order_fulfillment in ('pickup','delivery')),
  order_deadline timestamp,
  pay_mode text not null default 'each_household' check (pay_mode in ('each_household','one_payer')),
  idea_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, day, meal_type)
);

create table public.meal_ingredients (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  amount numeric,
  unit text,
  form text,                  -- "shredded", "block"
  created_at timestamptz not null default now()
);
create index on public.meal_ingredients (trip_id);

-- Ideas (wishlist) -------------------------------------------------------
create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  kind text not null default 'activity' check (kind in ('activity','meal')),
  title text not null,
  notes text,
  link text,
  location text,
  cost_per_person_cents integer,
  needs_tickets boolean not null default false,
  duration_minutes integer,
  meal_types text[] not null default '{}',
  restaurant_address text,
  restaurant_hours text,
  menu_url text,
  status text not null default 'wishlist' check (status in ('wishlist','scheduled','dropped')),
  suggested_by uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.meals add constraint meals_idea_fk foreign key (idea_id) references public.ideas(id) on delete set null;

-- Events (calendar) -------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  idea_id uuid references public.ideas(id) on delete set null,
  title text not null,
  status text not null default 'proposed' check (status in ('proposed','confirmed','dropped')),
  owner_person_id uuid references public.people(id) on delete set null,
  suggested_by uuid references public.people(id) on delete set null,
  day date,
  start_time time,
  duration_minutes integer,
  location text,
  link text,
  notes text,
  attendee_ids uuid[],        -- null = everyone
  cost_per_person_cents integer,
  needs_tickets boolean not null default false,
  ticket_status text check (ticket_status in ('to_buy','bought')),
  ticket_holder_id uuid references public.people(id) on delete set null,
  purchase_deadline date,
  created_at timestamptz not null default now()
);
create index on public.events (trip_id, day);

-- Votes and comments on ideas, events, meals, draft items --------------------
create table public.votes (
  trip_id uuid not null references public.trips(id) on delete cascade,
  target_type text not null check (target_type in ('idea','event','meal','draft_item')),
  target_id uuid not null,
  voter_id uuid not null references public.people(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (target_type, target_id, voter_id)
);
create index on public.votes (trip_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  target_type text not null check (target_type in ('trip','idea','event','meal','draft')),
  target_id uuid not null,
  author_id uuid references public.people(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index on public.comments (target_type, target_id);

-- Drafts (Explore) ---------------------------------------------------------
create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  author_id uuid references public.people(id) on delete set null,
  status text not null default 'private' check (status in ('private','sent','published','withdrawn')),
  sent_at timestamptz,
  deadline timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index one_active_draft on public.drafts (trip_id) where status = 'sent';

create table public.draft_items (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.drafts(id) on delete cascade,
  kind text not null check (kind in ('event','meal_change','meal_out')),
  idea_id uuid references public.ideas(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  day date not null,
  start_time time,
  duration_minutes integer,
  meal_type text check (meal_type in ('breakfast','brunch','lunch','dinner')),
  meal_change jsonb,          -- {enabled, time, label}
  locked boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.draft_approvals (
  draft_id uuid not null references public.drafts(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  approved_by uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (draft_id, household_id)
);

create table public.flags (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  draft_id uuid references public.drafts(id) on delete cascade,
  draft_item_id uuid references public.draft_items(id) on delete cascade,
  meal_id uuid references public.meals(id) on delete cascade,
  author_id uuid references public.people(id) on delete set null,
  reason text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- Groceries ------------------------------------------------------------------
create table public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  amount numeric,
  unit text,
  added_by uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Check-off state and manual merges, keyed by normalized item name
create table public.grocery_state (
  trip_id uuid not null references public.trips(id) on delete cascade,
  item_key text not null,
  checked boolean not null default false,
  merged_into text,
  category text,
  primary key (trip_id, item_key)
);

create table public.shopping_runs (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  shopper_id uuid references public.people(id) on delete set null
);

-- Money ----------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_by uuid not null references public.people(id) on delete restrict,
  split_mode text not null default 'shared' check (split_mode in ('shared','people')),
  excluded_ids uuid[] not null default '{}',   -- people left out of a shared split
  meal_id uuid references public.meals(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  is_groceries boolean not null default false,
  receipt_path text,
  created_by uuid references public.people(id) on delete set null,
  spent_on date,
  created_at timestamptz not null default now()
);
create index on public.expenses (trip_id);

-- Exact amounts for specific people. In 'people' mode the remainder (if any) is shared.
create table public.expense_shares (
  expense_id uuid not null references public.expenses(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  primary key (expense_id, person_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_household uuid not null references public.households(id) on delete cascade,
  to_household uuid not null references public.households(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  marked_by uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now()
);

-- RLS: trip members read and write; finer rules enforced in RPCs where needed --
do $$
declare t text;
begin
  foreach t in array array['meals','meal_ingredients','ideas','events','votes','comments','drafts','flags','grocery_items','grocery_state','shopping_runs','expenses','settlements']
  loop
    execute format('alter table public.%I enable row level security', t);
    if t <> 'drafts' then
      execute format('create policy "%s read" on public.%I for select to authenticated using (public.is_trip_member(trip_id))', t, t);
    end if;
    if t not in ('votes','comments','drafts') then
      execute format('create policy "%s write" on public.%I for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id))', t, t);
    end if;
  end loop;
end $$;

-- Votes and comments may only be written as yourself
create policy "votes write" on public.votes for all to authenticated
  using (public.is_trip_member(trip_id) and voter_id = public.my_person_id())
  with check (public.is_trip_member(trip_id) and voter_id = public.my_person_id());
create policy "comments write" on public.comments for all to authenticated
  using (public.is_trip_member(trip_id) and author_id = public.my_person_id())
  with check (public.is_trip_member(trip_id) and author_id = public.my_person_id());
-- Private drafts are visible only to their author
create policy "drafts read" on public.drafts for select to authenticated
  using (public.is_trip_member(trip_id) and (status <> 'private' or author_id = public.my_person_id()));
create policy "drafts insert" on public.drafts for insert to authenticated
  with check (public.is_trip_member(trip_id) and author_id = public.my_person_id());
create policy "drafts update" on public.drafts for update to authenticated
  using (public.is_trip_member(trip_id) and (author_id = public.my_person_id() or public.is_trip_organizer(trip_id)))
  with check (public.is_trip_member(trip_id));
create policy "drafts remove" on public.drafts for delete to authenticated
  using (author_id = public.my_person_id() and status = 'private');

alter table public.draft_items enable row level security;
alter table public.draft_approvals enable row level security;
alter table public.expense_shares enable row level security;

create or replace function public.draft_trip(d uuid) returns uuid
language sql stable security definer set search_path = public as $$ select trip_id from public.drafts where id = d $$;
create or replace function public.draft_visible(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.drafts where id = d and public.is_trip_member(trip_id) and (status <> 'private' or author_id = public.my_person_id()))
$$;
create or replace function public.expense_trip(e uuid) returns uuid
language sql stable security definer set search_path = public as $$ select trip_id from public.expenses where id = e $$;

create policy "draft items read" on public.draft_items for select to authenticated using (public.draft_visible(draft_id));
create policy "draft items write" on public.draft_items for all to authenticated
  using (public.draft_visible(draft_id)) with check (public.draft_visible(draft_id));
create policy "draft approvals read" on public.draft_approvals for select to authenticated using (public.draft_visible(draft_id));
create policy "draft approvals write" on public.draft_approvals for all to authenticated
  using (public.draft_visible(draft_id) and household_id = public.my_household_id())
  with check (public.draft_visible(draft_id) and household_id = public.my_household_id());
create policy "expense shares read" on public.expense_shares for select to authenticated using (public.is_trip_member(public.expense_trip(expense_id)));
create policy "expense shares write" on public.expense_shares for all to authenticated
  using (public.is_trip_member(public.expense_trip(expense_id))) with check (public.is_trip_member(public.expense_trip(expense_id)));

-- Live updates
alter publication supabase_realtime add table public.meals, public.events, public.ideas, public.votes, public.comments, public.grocery_state, public.grocery_items, public.meal_ingredients, public.expenses, public.settlements, public.trip_households, public.trip_people;

-- Receipts bucket (private)
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict do nothing;
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
create policy "receipts write" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
