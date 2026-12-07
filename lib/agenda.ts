import { minutes } from "./dates.ts";
import { isClaimed, slotsForDay, type MealDefaults, type MealRow, type MealSlot } from "./meals.ts";
import type { Block, EventRow } from "./trip.ts";

export type AgendaItem =
  | { kind: "meal"; time: string; slot: MealSlot }
  | { kind: "event"; time: string; event: EventRow }
  | { kind: "block"; time: string; block: Block };

// Everything happening on one day, in time order. Untimed events go last.
export function agendaForDay(day: string, defaults: MealDefaults, meals: MealRow[], events: EventRow[], blocks: Block[]): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const slot of slotsForDay(day, defaults, meals)) if (slot.enabled) items.push({ kind: "meal", time: slot.time, slot });
  for (const e of events) if (e.day === day) items.push({ kind: "event", time: e.start_time?.slice(0, 5) ?? "99:99", event: e });
  for (const b of blocks) if (!b.days || b.days.includes(day)) items.push({ kind: "block", time: b.start_time.slice(0, 5), block: b });
  return items.sort((a, b) => sortKey(a.time) - sortKey(b.time));
}

function sortKey(t: string) { return t === "99:99" ? 24 * 60 + 1 : minutes(t); }

export function openMealCount(days: string[], defaults: MealDefaults, meals: MealRow[]): number {
  let n = 0;
  for (const d of days) for (const s of slotsForDay(d, defaults, meals)) if (s.enabled && !isClaimed(s)) n++;
  return n;
}
