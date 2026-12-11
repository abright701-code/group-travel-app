-- Naps and quiet times belong to a person and come along on every trip.
-- Organizers can mark setup checklist steps done by hand.

create table public.person_blocks (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  title text not null,
  start_time time not null,
  end_time time not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.person_blocks (person_id);
alter table public.person_blocks enable row level security;
create policy "person blocks read" on public.person_blocks for select to authenticated using (public.can_see_person(person_id));
create policy "person blocks write" on public.person_blocks for all to authenticated
  using (public.can_edit_person(person_id)) with check (public.can_edit_person(person_id));
alter publication supabase_realtime add table public.person_blocks;

alter table public.trips add column setup_done text[] not null default '{}';
grant update (setup_done) on public.trips to authenticated;

-- The old trip-level blocks are no longer used by the app (left in place, unused)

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
  update public.person_blocks set person_id = p_into where person_id = p_from;
  delete from public.people where id = p_from;
end $$;
revoke execute on function public.merge_person(uuid, uuid) from public, anon, authenticated;
