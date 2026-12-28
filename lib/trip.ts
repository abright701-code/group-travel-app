"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "./supabase.ts";
import type { MealDefaults, MealRow } from "./meals.ts";
import { weightFor } from "./weights.ts";

export type Trip = {
  id: string; name: string; location: string | null; location_url: string | null;
  start_date: string; end_date: string;
  ideas_close: string | null; voting_ends: string | null; draft_due: string | null; approval_due: string | null;
  meal_defaults: MealDefaults; meal_change_mode: string; created_by: string | null; join_token: string; setup_done: string[];
};
export type Person = {
  id: string; profile_id: string | null; household_id: string | null; name: string; email: string | null;
  birth_date: string | null; color: string; created_by: string | null;
};
export type FoodNote = { id: string; person_id: string; kind: "allergy" | "aversion" | "diet"; note: string };
export type EventRow = {
  id: string; trip_id: string; idea_id: string | null; title: string; status: "proposed" | "confirmed" | "dropped";
  owner_person_id: string | null; suggested_by: string | null; day: string | null; start_time: string | null;
  duration_minutes: number | null; location: string | null; link: string | null; notes: string | null;
  attendee_ids: string[] | null; cost_per_person_cents: number | null; needs_tickets: boolean;
  ticket_status: "to_buy" | "bought" | null; ticket_holder_id: string | null; purchase_deadline: string | null;
};
// A nap or quiet time that belongs to a person and repeats every day of every trip
export type Block = { id: string; person_id: string; title: string; start_time: string; end_time: string };
export type TripStatus = "invited" | "joined" | "declined";
export type Idea = {
  id: string; trip_id: string; kind: "activity" | "meal"; title: string; notes: string | null; link: string | null;
  location: string | null; cost_per_person_cents: number | null; needs_tickets: boolean; duration_minutes: number | null;
  meal_types: string[]; restaurant_address: string | null; restaurant_hours: string | null; menu_url: string | null;
  status: "wishlist" | "scheduled" | "dropped"; suggested_by: string | null; created_at: string;
};
export type Vote = { target_type: "idea" | "event" | "meal" | "draft_item"; target_id: string; voter_id: string; value: number };
export type MealProposal = { id: string; trip_id: string; idea_id: string; day: string; meal_type: string; suggested_by: string | null; status: "proposed" | "locked" | "dropped"; created_at: string };

export type Member = Person & {
  status: TripStatus; is_organizer: boolean; weight: number; weight_override: number | null;
  arrive_at: string | null; leave_at: string | null; notes: FoodNote[];
};

// People grouped the way costs are split: by household, or on their own if they have none yet
export type Group = {
  key: string; household_id: string | null; name: string; members: Member[]; shares: number;
  arrive_at: string | null; leave_at: string | null;  // the most common times in the group
};

export type TripData = {
  trip: Trip;
  me: Member | null;
  myPersonId: string | null;
  isOrganizer: boolean;
  groups: Group[];
  members: Member[];      // everyone except people who declined
  declined: Member[];
  byId: Map<string, Member>;
  meals: MealRow[];
  events: EventRow[];
  blocks: Block[];
  ideas: Idea[];
  votes: Vote[];
  mealProposals: MealProposal[];
  commentCounts: Map<string, number>;   // by target id
  activeDraft: { id: string; author_id: string | null; sent_at: string | null; deadline: string | null } | null;  // the one draft out for votes
};

function mostCommon(values: (string | null)[]): string | null {
  const counts = new Map<string | null, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null, n = -1;
  for (const [v, c] of counts) if (c > n) { best = v; n = c; }
  return best;
}

export function groupKey(m: { household_id: string | null; id: string }) { return m.household_id ?? `solo:${m.id}`; }

export function useTrip(tripId: string | undefined) {
  const [data, setData] = useState<TripData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!tripId) return;
    const s = sb();
    const [{ data: auth }, trip, tp, meals, events, ideas, votes, proposals, comments, sent] = await Promise.all([
      s.auth.getUser(),
      s.from("trips").select("*").eq("id", tripId).maybeSingle(),
      s.from("trip_people").select("*, people!trip_people_person_id_fkey(*)").eq("trip_id", tripId),
      s.from("meals").select("*").eq("trip_id", tripId),
      s.from("events").select("*").eq("trip_id", tripId).neq("status", "dropped"),
      s.from("ideas").select("*").eq("trip_id", tripId).neq("status", "dropped"),
      s.from("votes").select("target_type, target_id, voter_id, value").eq("trip_id", tripId),
      s.from("meal_proposals").select("*").eq("trip_id", tripId).neq("status", "dropped"),
      s.from("comments").select("target_id").eq("trip_id", tripId),
      s.from("drafts").select("id, author_id, sent_at, deadline").eq("trip_id", tripId).eq("status", "sent").maybeSingle(),
    ]);
    const err = trip.error || tp.error || meals.error || events.error;
    if (err) { setError(err.message); setLoading(false); return; }
    if (!trip.data) { setError("not_found"); setLoading(false); return; }

    const rows = tp.data ?? [];
    const personIds = rows.map((r) => r.person_id);
    const hIds = [...new Set(rows.map((r) => (r.people as Person).household_id).filter(Boolean))] as string[];
    const [notesRes, hRes, blocksRes] = await Promise.all([
      personIds.length ? s.from("food_notes").select("*").in("person_id", personIds) : Promise.resolve({ data: [] }),
      hIds.length ? s.from("households").select("id, name").in("id", hIds) : Promise.resolve({ data: [] }),
      personIds.length ? s.from("person_blocks").select("*").in("person_id", personIds) : Promise.resolve({ data: [] }),
    ]);
    const notes = (notesRes.data ?? []) as FoodNote[];
    const hNames = new Map(((hRes.data ?? []) as { id: string; name: string }[]).map((h) => [h.id, h.name]));

    const t = trip.data as Trip;
    const all: Member[] = rows.map((r) => {
      const p = r.people as Person;
      return {
        ...p,
        status: r.status, is_organizer: r.is_organizer, weight_override: r.weight_override,
        weight: weightFor(p, t.start_date, r.weight_override),
        arrive_at: r.arrive_at, leave_at: r.leave_at,
        notes: notes.filter((n) => n.person_id === p.id),
      };
    });
    all.sort((a, b) => (a.profile_id ? 0 : 1) - (b.profile_id ? 0 : 1) || a.name.localeCompare(b.name));
    const members = all.filter((m) => m.status !== "declined");
    const byId = new Map(all.map((m) => [m.id, m]));
    const myId = auth.user ? all.find((m) => m.profile_id === auth.user!.id)?.id ?? null : null;
    const me = myId ? byId.get(myId) ?? null : null;

    const map = new Map<string, Member[]>();
    for (const m of members) map.set(groupKey(m), [...(map.get(groupKey(m)) ?? []), m]);
    const groups: Group[] = [...map].map(([key, ms]) => ({
      key, household_id: ms[0].household_id,
      name: ms[0].household_id ? hNames.get(ms[0].household_id) ?? ms[0].name : ms[0].name,
      members: ms, shares: ms.reduce((sum, m) => sum + m.weight, 0),
      arrive_at: mostCommon(ms.map((m) => m.arrive_at)), leave_at: mostCommon(ms.map((m) => m.leave_at)),
    }));
    const myKey = me ? groupKey(me) : null;
    groups.sort((a, b) => (a.key === myKey ? -1 : b.key === myKey ? 1 : a.name.localeCompare(b.name)));

    setData({
      trip: t, me, myPersonId: myId, isOrganizer: !!me?.is_organizer && me.status === "joined",
      groups, members, declined: all.filter((m) => m.status === "declined"), byId,
      meals: (meals.data ?? []) as MealRow[],
      events: (events.data ?? []) as EventRow[],
      blocks: ((blocksRes.data ?? []) as Block[]).filter((b) => members.some((m) => m.id === b.person_id)),
      ideas: (ideas.data ?? []) as Idea[],
      votes: (votes.data ?? []) as Vote[],
      mealProposals: (proposals.data ?? []) as MealProposal[],
      activeDraft: sent.data ?? null,
      commentCounts: (comments.data ?? []).reduce((m, c) => m.set(c.target_id, (m.get(c.target_id) ?? 0) + 1), new Map<string, number>()),
    });
    setError(null);
    setLoading(false);
  }, [tripId]);

  useEffect(() => { load(); }, [load]);

  // Live updates: refetch shortly after any change on this trip
  useEffect(() => {
    if (!tripId) return;
    const s = sb();
    const bump = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(load, 250);
    };
    const ch = s.channel(`trip-${tripId}`);
    for (const table of ["meals", "events", "trip_people", "ideas", "votes", "meal_proposals", "comments", "drafts"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter: `trip_id=eq.${tripId}` }, bump);
    }
    ch.on("postgres_changes", { event: "*", schema: "public", table: "person_blocks" }, bump);
    ch.subscribe();
    const onFocus = () => bump();
    window.addEventListener("focus", onFocus);
    return () => { s.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [tripId, load]);

  return { data, error, loading, reload: load };
}

// Who is at the trip at a given wall-clock moment ("2026-07-17T12:30:00")
export function presentAt(m: Member, at: string): boolean {
  if (m.arrive_at && at < m.arrive_at) return false;
  if (m.leave_at && at > m.leave_at) return false;
  return true;
}
