import { minutes } from "./dates.ts";
import { isClaimed, slotsForDay, type MealDefaults, type MealRow, type MealSlot } from "./meals.ts";
import type { Block, EventRow } from "./trip.ts";

// Naps with the same name and time are shown together ("Rosie and Max nap, 1 to 3 PM")
export type BlockGroup = { title: string; start_time: string; end_time: string; person_ids: string[] };

export type AgendaItem =
  | { kind: "meal"; time: string; slot: MealSlot }
  | { kind: "event"; time: string; event: EventRow }
  | { kind: "block"; time: string; block: BlockGroup };

type Presence = { id: string; arrive_at: string | null; leave_at: string | null };

function presentAt(p: Presence | undefined, at: string) {
  if (!p) return false;
  if (p.arrive_at && at < p.arrive_at) return false;
  if (p.leave_at && at > p.leave_at) return false;
  return true;
}

export function groupBlocks(day: string, blocks: Block[], people: Presence[]): BlockGroup[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const groups = new Map<string, BlockGroup>();
  for (const b of blocks) {
    const start = b.start_time.slice(0, 5), end = b.end_time.slice(0, 5);
    if (!presentAt(byId.get(b.person_id), `${day}T${start}:00`)) continue;
    const key = `${b.title.trim().toLowerCase()}|${start}|${end}`;
    const g = groups.get(key) ?? { title: b.title, start_time: start, end_time: end, person_ids: [] };
    g.person_ids.push(b.person_id);
    groups.set(key, g);
  }
  return [...groups.values()];
}

// Everything happening on one day, in time order. Untimed events go last.
export function agendaForDay(day: string, defaults: MealDefaults, meals: MealRow[], events: EventRow[], blocks: Block[], people: Presence[]): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const slot of slotsForDay(day, defaults, meals)) if (slot.enabled) items.push({ kind: "meal", time: slot.time, slot });
  for (const e of events) if (e.day === day) items.push({ kind: "event", time: e.start_time?.slice(0, 5) ?? "99:99", event: e });
  for (const g of groupBlocks(day, blocks, people)) items.push({ kind: "block", time: g.start_time, block: g });
  return items.sort((a, b) => sortKey(a.time) - sortKey(b.time));
}

function sortKey(t: string) { return t === "99:99" ? 24 * 60 + 1 : minutes(t); }

export function openMealCount(days: string[], defaults: MealDefaults, meals: MealRow[]): number {
  let n = 0;
  for (const d of days) for (const s of slotsForDay(d, defaults, meals)) if (s.enabled && !isClaimed(s)) n++;
  return n;
}
