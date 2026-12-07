-- Signed-out visitors may only call the invite preview
alter function public.random_color() set search_path = public;

revoke execute on function
  public.accept_invite(text, uuid), public.add_household_to_trip(uuid, text, jsonb, uuid),
  public.can_edit_person(uuid), public.can_see_person(uuid), public.create_trip(text, date, date, text),
  public.draft_trip(uuid), public.draft_visible(uuid), public.ensure_my_household(text), public.expense_trip(uuid),
  public.is_household_member(uuid), public.is_trip_member(uuid), public.is_trip_organizer(uuid),
  public.my_person_id(), public.new_invite(uuid, uuid), public.set_organizer(uuid, uuid, boolean)
from public, anon;

grant execute on function
  public.accept_invite(text, uuid), public.add_household_to_trip(uuid, text, jsonb, uuid),
  public.can_edit_person(uuid), public.can_see_person(uuid), public.create_trip(text, date, date, text),
  public.draft_trip(uuid), public.draft_visible(uuid), public.ensure_my_household(text), public.expense_trip(uuid),
  public.is_household_member(uuid), public.is_trip_member(uuid), public.is_trip_organizer(uuid),
  public.my_person_id(), public.new_invite(uuid, uuid), public.set_organizer(uuid, uuid, boolean)
to authenticated;

-- New functions default to private too
alter default privileges in schema public revoke execute on functions from public, anon;
