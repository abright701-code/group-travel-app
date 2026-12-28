-- Explore drafts: who can edit them, and turning a draft into calendar items.
-- Draft item kinds:
--   event       an activity idea placed at a day and time
--   meal_out    a restaurant idea placed into a meal slot
--   meal_change a change to one meal on one day: meal_change = {"enabled": bool, "time": "HH:MM", "label": text, "combine": true}
--               combine = true on a brunch item means breakfast and lunch fold into brunch that day

create or replace function public.draft_editable(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.drafts where id = d and author_id = public.my_person_id() and status = 'private')
$$;

-- Only the author changes a draft's items, and only before it's sent
create policy "draft items author adds" on public.draft_items as restrictive for insert to authenticated
  with check (public.draft_editable(draft_id));
create policy "draft items author edits" on public.draft_items as restrictive for update to authenticated
  using (public.draft_editable(draft_id) or public.is_trip_organizer(public.draft_trip(draft_id)));
create policy "draft items author removes" on public.draft_items as restrictive for delete to authenticated
  using (public.draft_editable(draft_id));

-- Apply one draft item to the calendar. Returns null when applied, or a reason it was skipped.
create or replace function public.apply_draft_item(p_item uuid) returns text
language plpgsql security definer set search_path = public as $$
declare it record; d record; i record; existing uuid; owner_name text; ev uuid; mc jsonb;
begin
  select * into it from public.draft_items where id = p_item;
  if it.id is null or it.locked then return null; end if;
  select * into d from public.drafts where id = it.draft_id;
  if it.idea_id is not null then select * into i from public.ideas where id = it.idea_id; end if;

  if it.kind = 'event' then
    insert into public.events (trip_id, idea_id, title, status, owner_person_id, suggested_by, day, start_time, duration_minutes,
                               location, link, notes, cost_per_person_cents, needs_tickets, ticket_status)
    values (d.trip_id, i.id, i.title, 'confirmed', coalesce(i.suggested_by, d.author_id), i.suggested_by, it.day, it.start_time,
            coalesce(it.duration_minutes, i.duration_minutes), i.location, i.link, i.notes, i.cost_per_person_cents, i.needs_tickets,
            case when i.needs_tickets then 'to_buy' end)
    returning id into ev;
    update public.ideas set status = 'scheduled' where id = i.id;
    update public.draft_items set locked = true, event_id = ev where id = it.id;

  elsif it.kind = 'meal_out' then
    select owner_person_id into existing from public.meals where trip_id = d.trip_id and day = it.day and meal_type = it.meal_type;
    if existing is not null and existing is distinct from i.suggested_by then
      select name into owner_name from public.people where id = existing;
      return format('%s on %s: %s already claimed that meal', i.title, to_char(it.day, 'Dy Mon DD'), owner_name);
    end if;
    insert into public.meals (trip_id, day, meal_type, enabled, mode, title, restaurant_name, restaurant_address, restaurant_url,
                              menu_url, restaurant_hours, owner_person_id, owner_household_id, idea_id, time, updated_at)
    values (d.trip_id, it.day, it.meal_type, true, 'eat_out', i.title, i.title, i.restaurant_address, i.link, i.menu_url,
            i.restaurant_hours, coalesce(i.suggested_by, d.author_id),
            (select household_id from public.people where id = coalesce(i.suggested_by, d.author_id)), i.id, it.start_time, now())
    on conflict (trip_id, day, meal_type) do update set
      enabled = true, mode = 'eat_out', title = excluded.title, restaurant_name = excluded.restaurant_name,
      restaurant_address = excluded.restaurant_address, restaurant_url = excluded.restaurant_url, menu_url = excluded.menu_url,
      restaurant_hours = excluded.restaurant_hours, owner_person_id = excluded.owner_person_id,
      owner_household_id = excluded.owner_household_id, idea_id = excluded.idea_id,
      time = coalesce(excluded.time, public.meals.time), updated_at = now();
    update public.ideas set status = 'scheduled' where id = i.id;
    update public.draft_items set locked = true where id = it.id;

  elsif it.kind = 'meal_change' then
    mc := coalesce(it.meal_change, '{}'::jsonb);
    if coalesce((mc->>'combine')::boolean, false) then
      insert into public.meals (trip_id, day, meal_type, enabled, time, updated_at)
        values (d.trip_id, it.day, 'brunch', true, nullif(mc->>'time', '')::time, now())
        on conflict (trip_id, day, meal_type) do update set enabled = true, time = coalesce(excluded.time, public.meals.time), updated_at = now();
      update public.meals set enabled = null, updated_at = now() where trip_id = d.trip_id and day = it.day and meal_type in ('breakfast','lunch');
    else
      insert into public.meals (trip_id, day, meal_type, enabled, time, label, updated_at)
        values (d.trip_id, it.day, it.meal_type,
                case when mc ? 'enabled' then (mc->>'enabled')::boolean end,
                nullif(mc->>'time', '')::time, nullif(mc->>'label', ''), now())
        on conflict (trip_id, day, meal_type) do update set
          enabled = case when mc ? 'enabled' then excluded.enabled else public.meals.enabled end,
          time = case when mc ? 'time' then excluded.time else public.meals.time end,
          label = case when mc ? 'label' then excluded.label else public.meals.label end,
          updated_at = now();
    end if;
    update public.draft_items set locked = true where id = it.id;
  end if;
  return null;
end $$;

-- Organizers lock in one item ahead of the rest of the draft
create or replace function public.lock_draft_item(p_item uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select dr.* into d from public.drafts dr join public.draft_items it on it.draft_id = dr.id where it.id = p_item;
  if d.id is null then raise exception 'Item not found'; end if;
  if not public.is_trip_organizer(d.trip_id) then raise exception 'Only organizers can lock in items'; end if;
  if d.status <> 'sent' then raise exception 'Only a draft that has been sent can be locked in'; end if;
  return public.apply_draft_item(p_item);
end $$;

-- Organizers publish the whole draft. Returns the items that couldn't be applied.
create or replace function public.publish_draft(p_draft uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare d record; it record; msg text; skipped text[] := '{}';
begin
  select * into d from public.drafts where id = p_draft;
  if d.id is null then raise exception 'Draft not found'; end if;
  if not public.is_trip_organizer(d.trip_id) then raise exception 'Only organizers can publish a draft'; end if;
  if d.status <> 'sent' then raise exception 'Only a draft that has been sent can be published'; end if;
  for it in select * from public.draft_items where draft_id = p_draft and not locked order by day, start_time loop
    msg := public.apply_draft_item(it.id);
    if msg is not null then skipped := array_append(skipped, msg); end if;
  end loop;
  update public.drafts set status = 'published', published_at = now() where id = p_draft;
  return skipped;
end $$;

-- Send a private draft to the group. Only one draft can be out at a time.
create or replace function public.send_draft(p_draft uuid, p_deadline timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare d record; other text;
begin
  select * into d from public.drafts where id = p_draft and author_id = public.my_person_id() and status = 'private';
  if d.id is null then raise exception 'Draft not found'; end if;
  if not exists (select 1 from public.draft_items where draft_id = p_draft) then raise exception 'Add something to the draft first'; end if;
  select p.name into other from public.drafts x left join public.people p on p.id = x.author_id where x.trip_id = d.trip_id and x.status = 'sent';
  if found then raise exception '%''s draft is already out. An organizer can withdraw it first.', coalesce(other, 'Another'); end if;
  update public.drafts set status = 'sent', sent_at = now(), deadline = p_deadline where id = p_draft;
end $$;

-- The author or an organizer takes a sent draft back. Items already locked in stay on the calendar.
create or replace function public.withdraw_draft(p_draft uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select * into d from public.drafts where id = p_draft and status = 'sent';
  if d.id is null then raise exception 'Draft not found'; end if;
  if not (public.is_trip_organizer(d.trip_id) or d.author_id = public.my_person_id()) then
    raise exception 'Only an organizer or the author can withdraw it';
  end if;
  update public.drafts set status = 'withdrawn' where id = p_draft;
end $$;

revoke execute on function public.apply_draft_item(uuid) from public, anon, authenticated;
revoke execute on function public.draft_editable(uuid), public.lock_draft_item(uuid), public.publish_draft(uuid),
  public.send_draft(uuid, timestamptz), public.withdraw_draft(uuid) from public, anon;
grant execute on function public.draft_editable(uuid), public.lock_draft_item(uuid), public.publish_draft(uuid),
  public.send_draft(uuid, timestamptz), public.withdraw_draft(uuid) to authenticated;

alter table public.drafts replica identity full;
alter table public.draft_items replica identity full;
alter table public.draft_approvals replica identity full;
alter publication supabase_realtime add table public.drafts, public.draft_items, public.draft_approvals;
