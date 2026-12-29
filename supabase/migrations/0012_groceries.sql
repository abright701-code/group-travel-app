-- Groceries round: who checked items off, receipt rules, live updates

alter table public.grocery_state add column if not exists checked_by uuid references public.people(id) on delete set null;
alter table public.grocery_state add column if not exists checked_at timestamptz;
alter table public.shopping_runs add column if not exists assigned_by uuid references public.people(id) on delete set null;
alter table public.shopping_runs add column if not exists updated_at timestamptz not null default now();

-- Receipts and other expenses: you log them as yourself; the person who logged it,
-- the person who paid, or an organizer can change or remove it.
create policy "expenses insert as me" on public.expenses as restrictive for insert to authenticated
  with check (created_by = public.my_person_id() and public.is_trip_member(trip_id));
create policy "expenses change own" on public.expenses as restrictive for update to authenticated
  using (created_by = public.my_person_id() or paid_by = public.my_person_id() or public.is_trip_organizer(trip_id));
create policy "expenses remove own" on public.expenses as restrictive for delete to authenticated
  using (created_by = public.my_person_id() or paid_by = public.my_person_id() or public.is_trip_organizer(trip_id));

-- Extra grocery items: anyone on the trip adds them as themselves
create policy "grocery items insert as me" on public.grocery_items as restrictive for insert to authenticated
  with check (added_by = public.my_person_id());

-- Receipt photos: whoever uploaded one can replace or remove it
create policy "receipts remove own" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and owner = auth.uid());
create policy "receipts update own" on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and owner = auth.uid());

-- Live updates, including deletes filtered by trip
alter table public.grocery_items replica identity full;
alter table public.grocery_state replica identity full;
alter table public.meal_ingredients replica identity full;
alter table public.expenses replica identity full;
alter table public.shopping_runs replica identity full;
alter publication supabase_realtime add table public.shopping_runs;
