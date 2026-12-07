"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "./supabase.ts";
import type { MealDefaults, MealRow } from "./meals.ts";
import { weightFor } from "./weights.ts";

export type Trip = {
  id: string; name: string; location: string | null; location_url: string | null;
  start_date: string; end_date: string;
  ideas_close: string | null; voting_ends: string | null; draft_due: string | null; approval_due: string | null;
  meal_defaults: MealDefaults; meal_change_mode: string; created_by: string | null;
};
export type Person = { id: string; profile_id: string | null; name: string; birth_date: string | null; color: string; created_by: string | null };
export type Household = { id: string; name: string; created_by: string | null };
export type TripHousehold = { trip_id: string; household_id: string; arrive_at: string | null; leave_at: string | null; confirmed: boolean };
export type TripPerson = { trip_id: string; person_id: string; household_id: string; is_organizer: boolean; weight_override: number | null; arrive_at: string | null; leave_at: string | null };
export type FoodNote = { id: string; person_id: string; kind: "allergy" | "aversion" | "diet"; note: string };
export type EventRow = {
  id: string; trip_id: string; title: string; status: "proposed" | "confirmed" | "dropped";
  owner_person_id: string | null; suggested_by: string | null; day: string | null; start_time: string | null;
  duration_minutes: number | null; location: string | null; link: string | null; notes: string | null;
  attendee_ids: string[] | null; cost_per_person_cents: number | null; needs_tickets: boolean;
  ticket_status: "to_buy" | "bought" | null; ticket_holder_id: string | null; purchase_deadline: string | null;
};
export type Block = { id: string; trip_id: string; title: string; start_time: string; end_time: string; days: string[] | null; person_ids: string[] };

export type Member = Person & {
  household_id: string; is_organizer: boolean; weight: number; weight_override: number | null;
  arrive_at: string | null; leave_at: string | null;          // effective (person override or household)
  own_arrive_at: string | null; own_leave_at: string | null;  // person-level override only
  notes: FoodNote[];
};

export type TripData = {
  trip: Trip;
  me: Member | null;
  myPersonId: string | null;
  isOrganizer: boolean;
  households: (Household & TripHousehold & { members: Member[]; shares: number })[];
  members: Member[];
  byId: Map<string, Member>;
  meals: MealRow[];
  events: EventRow[];
  blocks: Block[];
};

export function useTrip(tripId: string | undefined) {
  const [data, setData] = useState<TripData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!tripId) return;
    const s = sb();
    const [{ data: auth }, trip, th, tp, meals, events, blocks] = await Promise.all([
      s.auth.getUser(),
      s.from("trips").select("*").eq("id", tripId).maybeSingle(),
      s.from("trip_households").select("*, households(*)").eq("trip_id", tripId),
      s.from("trip_people").select("*, people(*)").eq("trip_id", tripId),
      s.from("meals").select("*").eq("trip_id", tripId),
      s.from("events").select("*").eq("trip_id", tripId).neq("status", "dropped"),
      s.from("recurring_blocks").select("*").eq("trip_id", tripId),
    ]);
    const err = trip.error || th.error || tp.error || meals.error || events.error || blocks.error;
    if (err) { setError(err.message); setLoading(false); return; }
    if (!trip.data) { setError("not_found"); setLoading(false); return; }

    const personIds = (tp.data ?? []).map((r) => r.person_id);
    const notes = personIds.length
      ? (await s.from("food_notes").select("*").in("person_id", personIds)).data ?? []
      : [];

    const t = trip.data as Trip;
    const thById = new Map((th.data ?? []).map((r) => [r.household_id, r]));
    const members: Member[] = (tp.data ?? []).map((r) => {
      const p = r.people as Person;
      const h = thById.get(r.household_id);
      return {
        ...p,
        household_id: r.household_id,
        is_organizer: r.is_organizer,
        weight_override: r.weight_override,
        weight: weightFor(p, t.start_date, r.weight_override),
        own_arrive_at: r.arrive_at,
        own_leave_at: r.leave_at,
        arrive_at: r.arrive_at ?? h?.arrive_at ?? null,
        leave_at: r.leave_at ?? h?.leave_at ?? null,
        notes: (notes as FoodNote[]).filter((n) => n.person_id === p.id),
      };
    });
    members.sort((a, b) => (a.profile_id ? 0 : 1) - (b.profile_id ? 0 : 1) || a.name.localeCompare(b.name));
    const byId = new Map(members.map((m) => [m.id, m]));
    const myId = auth.user ? members.find((m) => m.profile_id === auth.user!.id)?.id ?? null : null;
    const me = myId ? byId.get(myId) ?? null : null;

    const households = (th.data ?? []).map((r) => {
      const hm = members.filter((m) => m.household_id === r.household_id);
      return {
        ...(r.households as Household),
        ...(r as TripHousehold),
        members: hm,
        shares: hm.reduce((sum, m) => sum + m.weight, 0),
      };
    });
    // My household first, then by name
    households.sort((a, b) => (a.household_id === me?.household_id ? -1 : b.household_id === me?.household_id ? 1 : a.name.localeCompare(b.name)));

    setData({
      trip: t, me, myPersonId: myId, isOrganizer: !!me?.is_organizer,
      households, members, byId,
      meals: (meals.data ?? []) as MealRow[],
      events: (events.data ?? []) as EventRow[],
      blocks: (blocks.data ?? []) as Block[],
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
    for (const table of ["meals", "events", "trip_people", "trip_households"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter: `trip_id=eq.${tripId}` }, bump);
    }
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

