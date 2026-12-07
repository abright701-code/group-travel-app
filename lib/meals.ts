import { minutes } from "./dates.ts";

export const MEAL_TYPES = ["breakfast", "brunch", "lunch", "dinner"] as const;
export type MealType = (typeof MEAL_TYPES)[number];
export type MealDefaults = Record<MealType, { on: boolean; time: string }>;

export const MEAL_NAMES: Record<MealType, string> = {
  breakfast: "Breakfast", brunch: "Brunch", lunch: "Lunch", dinner: "Dinner",
};

export type MealRow = {
  id: string; trip_id: string; day: string; meal_type: MealType;
  enabled: boolean | null; time: string | null; label: string | null; title: string | null;
  mode: "cook" | "order" | "eat_out" | null;
  owner_person_id: string | null; owner_household_id: string | null; cleanup_person_id: string | null;
  eater_ids: string[] | null; recipe_url: string | null; notes: string | null; est_cost_cents: number | null;
  restaurant_name: string | null; restaurant_address: string | null; restaurant_url: string | null;
  menu_url: string | null; restaurant_hours: string | null; order_how: string | null;
  order_fulfillment: "pickup" | "delivery" | null; pay_mode: "each_household" | "one_payer";
};

export type MealSlot = {
  day: string;
  type: MealType;
  name: string;        // "Dinner" or a renamed label like "Late lunch"
  time: string;        // "18:30"
  enabled: boolean;
  changed: boolean;    // differs from the trip default on this day
  row: MealRow | null;
};

// Work out a day's meal slots from the trip defaults plus any per-day rows.
// Brunch on a day skips that day's breakfast and lunch unless either is turned back on.
export function slotsForDay(day: string, defaults: MealDefaults, rows: MealRow[]): MealSlot[] {
  const byType = new Map(rows.filter((r) => r.day === day).map((r) => [r.meal_type, r]));
  const brunchRow = byType.get("brunch");
  const brunchOn = brunchRow?.enabled ?? defaults.brunch.on;

  const slots = MEAL_TYPES.map((type): MealSlot => {
    const row = byType.get(type) ?? null;
    const def = defaults[type];
    let enabled = row?.enabled ?? def.on;
    if (brunchOn && (type === "breakfast" || type === "lunch") && row?.enabled !== true) enabled = false;
    const time = (row?.time ?? def.time).slice(0, 5);
    const name = row?.label || MEAL_NAMES[type];
    const changed = !!row && ((row.enabled !== null && row.enabled !== def.on) || (!!row.time && row.time.slice(0, 5) !== def.time) || !!row.label);
    return { day, type, name, time, enabled, changed, row };
  });
  return slots.sort((a, b) => minutes(a.time) - minutes(b.time));
}

export function isClaimed(slot: MealSlot): boolean {
  return !!slot.row?.owner_person_id;
}

export function modeVerb(mode: MealRow["mode"]): string {
  if (mode === "order") return "orders";
  if (mode === "eat_out") return "is taking everyone out";
  return "cooks";
}
