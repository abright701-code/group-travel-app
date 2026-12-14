-- Live updates also fire when a vote or comment is removed (filters need the full old row)
alter table public.votes replica identity full;
alter table public.comments replica identity full;
alter table public.meal_proposals replica identity full;
alter table public.ideas replica identity full;
alter table public.events replica identity full;
