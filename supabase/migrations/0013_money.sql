-- Money round: who can change a split, settle-up marks, payment handles

create or replace function public.can_edit_expense(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.expenses x
    where x.id = e and public.is_trip_member(x.trip_id)
      and (x.created_by = public.my_person_id() or x.paid_by = public.my_person_id() or public.is_trip_organizer(x.trip_id))
  )
$$;

-- Exact amounts on an expense follow the same rule as the expense itself
create policy "expense shares insert editor" on public.expense_shares as restrictive for insert to authenticated
  with check (public.can_edit_expense(expense_id));
create policy "expense shares update editor" on public.expense_shares as restrictive for update to authenticated
  using (public.can_edit_expense(expense_id));
create policy "expense shares delete editor" on public.expense_shares as restrictive for delete to authenticated
  using (public.can_edit_expense(expense_id));

-- Either household in a payment can mark it paid or take the mark back; organizers can too
create policy "settlements insert party" on public.settlements as restrictive for insert to authenticated
  with check (marked_by = public.my_person_id()
    and (public.my_household_id() in (from_household, to_household) or public.is_trip_organizer(trip_id)));
create policy "settlements update none" on public.settlements as restrictive for update to authenticated
  using (false);
create policy "settlements delete party" on public.settlements as restrictive for delete to authenticated
  using (public.my_household_id() in (from_household, to_household) or public.is_trip_organizer(trip_id));

-- Venmo and Cash App handles for the people on a trip, for settle-up links
create or replace function public.trip_pay_handles(p_trip uuid)
returns table (person_id uuid, venmo text, cashapp text)
language sql stable security definer set search_path = public as $$
  select p.id, pr.venmo_handle, pr.cashapp_handle
  from public.trip_people tp
  join public.people p on p.id = tp.person_id
  join public.profiles pr on pr.id = p.profile_id
  where tp.trip_id = p_trip and tp.status <> 'declined' and public.is_trip_member(p_trip)
$$;
grant execute on function public.trip_pay_handles(uuid) to authenticated;
grant execute on function public.can_edit_expense(uuid) to authenticated;

alter table public.settlements replica identity full;
alter table public.expense_shares replica identity full;
alter publication supabase_realtime add table public.expense_shares;
