import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultWeight, weightFor } from "../lib/weights.ts";
import { slotsForDay, type MealDefaults, type MealRow } from "../lib/meals.ts";
import { ageOn, birthFromAge, dateRange, fmtTime, tripDays } from "../lib/dates.ts";
import { groupBlocks } from "../lib/agenda.ts";

const D: MealDefaults = {
  breakfast: { on: true, time: "08:30" }, brunch: { on: false, time: "10:30" },
  lunch: { on: true, time: "12:30" }, dinner: { on: true, time: "18:30" },
};
const row = (p: Partial<MealRow>): MealRow => ({ id: "x", trip_id: "t", day: "2026-07-18", meal_type: "dinner", enabled: null, time: null, label: null, title: null, mode: null, owner_person_id: null, owner_household_id: null, cleanup_person_id: null, eater_ids: null, recipe_url: null, notes: null, est_cost_cents: null, restaurant_name: null, restaurant_address: null, restaurant_url: null, menu_url: null, restaurant_hours: null, order_how: null, order_fulfillment: null, pay_mode: "each_household", ...p });

test("weights by age on trip start", () => {
  assert.equal(defaultWeight(null, "2026-07-16"), 1);
  assert.equal(defaultWeight("2026-01-01", "2026-07-16"), 0);      // under 1
  assert.equal(defaultWeight("2025-07-16", "2026-07-16"), 0.5);    // turns 1 that day
  assert.equal(defaultWeight("2020-07-17", "2026-07-16"), 0.5);    // still 5
  assert.equal(defaultWeight("2020-07-16", "2026-07-16"), 1);      // turns 6
  assert.equal(weightFor({ birth_date: "2024-01-01" }, "2026-07-16", 1), 1); // override wins
  assert.equal(weightFor({ birth_date: "2024-01-01" }, "2026-07-16", null), 0.5);
});

test("default meal slots", () => {
  const s = slotsForDay("2026-07-18", D, []);
  assert.deepEqual(s.filter((x) => x.enabled).map((x) => x.type), ["breakfast", "lunch", "dinner"]);
});

test("brunch skips breakfast and lunch, either can come back", () => {
  let s = slotsForDay("2026-07-18", D, [row({ meal_type: "brunch", enabled: true })]);
  assert.deepEqual(s.filter((x) => x.enabled).map((x) => x.type), ["brunch", "dinner"]);
  s = slotsForDay("2026-07-18", D, [row({ meal_type: "brunch", enabled: true }), row({ id: "y", meal_type: "lunch", enabled: true })]);
  assert.deepEqual(s.filter((x) => x.enabled).map((x) => x.type), ["brunch", "lunch", "dinner"]);
});

test("per-day move and rename only affect that day", () => {
  const rows = [row({ meal_type: "lunch", time: "14:30", label: "Late lunch" })];
  const sat = slotsForDay("2026-07-18", D, rows).find((x) => x.type === "lunch")!;
  assert.equal(sat.time, "14:30"); assert.equal(sat.name, "Late lunch"); assert.equal(sat.changed, true);
  const sun = slotsForDay("2026-07-19", D, rows).find((x) => x.type === "lunch")!;
  assert.equal(sun.time, "12:30"); assert.equal(sun.changed, false);
});

test("claiming without changes isn't marked changed", () => {
  const s = slotsForDay("2026-07-18", D, [row({ owner_person_id: "p1", title: "Tacos" })]).find((x) => x.type === "dinner")!;
  assert.equal(s.changed, false);
});

test("dates", () => {
  assert.deepEqual(tripDays("2026-07-30", "2026-08-02"), ["2026-07-30", "2026-07-31", "2026-08-01", "2026-08-02"]);
  assert.equal(dateRange("2026-07-16", "2026-07-19"), "Jul 16 to 19");
  assert.equal(dateRange("2026-07-30", "2026-08-02"), "Jul 30 to Aug 2");
  assert.equal(fmtTime("18:30:00"), "6:30 PM"); assert.equal(fmtTime("12:00"), "12 PM"); assert.equal(fmtTime("00:15"), "12:15 AM");
});

test("age entry becomes a birthday that keeps counting", () => {
  assert.equal(birthFromAge(3, "2026-12-11"), "2023-12-11");
  assert.equal(ageOn(birthFromAge(3, "2026-12-11"), "2026-12-11"), 3);
  assert.equal(ageOn(birthFromAge(3, "2026-12-11"), "2027-12-11"), 4);
  assert.equal(birthFromAge(1, "2028-02-29"), "2027-02-28");
});

test("naps group by name and time, only for people present", () => {
  const blocks = [
    { id: "1", person_id: "a", title: "Nap", start_time: "13:00:00", end_time: "15:00:00" },
    { id: "2", person_id: "b", title: "nap", start_time: "13:00", end_time: "15:00" },
    { id: "3", person_id: "c", title: "Nap", start_time: "13:00", end_time: "15:00" },
  ];
  const people = [
    { id: "a", arrive_at: null, leave_at: null },
    { id: "b", arrive_at: null, leave_at: null },
    { id: "c", arrive_at: null, leave_at: "2026-07-17T11:00:00" },
  ];
  const g = groupBlocks("2026-07-17", blocks, people);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].person_ids, ["a", "b"]);
});

test("a step ticked off by hand counts as done", async () => {
  const { setupSteps } = await import("../lib/setup.ts");
  const me = { id: "me", arrive_at: null };
  const data = {
    trip: { id: "t", start_date: "2026-07-16", end_date: "2026-07-19", location: null, ideas_close: null, voting_ends: null, draft_due: null, setup_done: ["invite"] },
    groups: [{ members: [me], arrive_at: null }], members: [me], blocks: [],
  } as unknown as Parameters<typeof setupSteps>[0];
  const steps = setupSteps(data);
  assert.equal(steps.find((s) => s.key === "invite")!.done, true);
  assert.equal(steps.find((s) => s.key === "invite")!.auto, false);
  assert.equal(steps.find((s) => s.key === "household")!.done, false);
});

test("votes count and who voted", async () => {
  const { voteCount, iVoted, dollars, toCents } = await import("../lib/ideas.ts");
  const votes = [
    { target_type: "idea", target_id: "i1", voter_id: "a", value: 1 },
    { target_type: "idea", target_id: "i1", voter_id: "b", value: 1 },
    { target_type: "event", target_id: "i1", voter_id: "c", value: 1 },
  ] as const;
  assert.equal(voteCount([...votes], "idea", "i1"), 2);
  assert.equal(iVoted([...votes], "idea", "i1", "b"), true);
  assert.equal(iVoted([...votes], "idea", "i1", "c"), false);
  assert.equal(dollars(4500), "$45"); assert.equal(dollars(1250), "$12.50");
  assert.equal(toCents("$32.5"), 3250); assert.equal(toCents(""), null);
});

test("owners see ticket reminders; organizers see unowned events", async () => {
  const { todosFor } = await import("../lib/ideas.ts");
  const ev = (p: object) => ({ id: "e", trip_id: "t", title: "Aquarium", status: "confirmed", owner_person_id: "me", day: "2026-07-17",
    needs_tickets: true, ticket_status: "to_buy", purchase_deadline: "2026-07-15", attendee_ids: null, ...p });
  const base = { trip: { id: "t" }, myPersonId: "me", isOrganizer: false };
  let t = todosFor({ ...base, events: [ev({})] } as never, "2026-07-13");
  assert.equal(t.length, 1); assert.equal(t[0].urgent, true); assert.match(t[0].sub, /2 days/);
  t = todosFor({ ...base, events: [ev({ ticket_status: "bought" })] } as never, "2026-07-13");
  assert.equal(t.length, 0);
  t = todosFor({ ...base, isOrganizer: true, events: [ev({ owner_person_id: null, needs_tickets: false })] } as never, "2026-07-15");
  assert.equal(t.length, 1); assert.match(t[0].text, /no owner/);
  t = todosFor({ ...base, isOrganizer: true, events: [ev({ owner_person_id: null, needs_tickets: false })] } as never, "2026-07-01");
  assert.equal(t.length, 0);
});

test("draft preview: meal changes, conflicts with naps and arrivals", async () => {
  const { previewDay, draftMealRows, firstOpenTime } = await import("../lib/draft.ts");
  const D2 = { breakfast: { on: true, time: "08:30" }, brunch: { on: false, time: "10:30" }, lunch: { on: true, time: "12:30" }, dinner: { on: true, time: "18:30" } };
  const item = (p: object) => ({ id: Math.random().toString(), draft_id: "d", kind: "event", idea_id: "i1", event_id: null, day: "2026-07-18", start_time: "14:00", duration_minutes: 120, meal_type: null, meal_change: null, locked: false, created_at: "", ...p });
  const ideas = [{ id: "i1", title: "Mini golf", suggested_by: "lee", duration_minutes: 120 }] as never[];
  const people = [
    { id: "charlie", name: "Charlie", arrive_at: null, leave_at: null },
    { id: "jess", name: "Jess", arrive_at: "2026-07-18T15:00:00", leave_at: null },
    { id: "priya", name: "Priya", arrive_at: "2026-07-18T15:00:00", leave_at: null },
  ];
  const blocks = [{ id: "b", person_id: "charlie", title: "Nap", start_time: "13:00", end_time: "15:00" }];
  const out = previewDay({ day: "2026-07-18", tripId: "t", defaults: D2, meals: [], events: [], blocks, people, items: [item({})] as never[], ideas });
  const golf = out.find((e) => e.kind === "draft_event")!;
  assert.ok(golf.conflicts.some((c) => /Charlie's nap/.test(c)), golf.conflicts.join("|"));
  assert.ok(golf.conflicts.some((c) => /Jess and Priya arrive partway/.test(c)), golf.conflicts.join("|"));
  assert.ok(out.some((e) => e.kind === "arrive" && /Jess and Priya arrive/.test(e.title)));

  // Combine into brunch
  const rows = draftMealRows([], [item({ kind: "meal_change", meal_type: "brunch", meal_change: { combine: true, time: "10:30" } })] as never[], "t");
  const brunchDay = previewDay({ day: "2026-07-18", tripId: "t", defaults: D2, meals: [], events: [], blocks: [], people: [], items: [item({ kind: "meal_change", meal_type: "brunch", meal_change: { combine: true } })] as never[], ideas });
  assert.deepEqual(brunchDay.filter((e) => e.kind.includes("meal")).map((e) => e.mealType), ["brunch", "dinner"]);
  assert.equal(rows.find((r) => r.meal_type === "brunch")!.enabled, true);

  // First open time skips breakfast and lunch
  const plain = previewDay({ day: "2026-07-18", tripId: "t", defaults: D2, meals: [], events: [], blocks: [], people: [], items: [], ideas });
  assert.equal(firstOpenTime(plain, 120), "09:30"); // breakfast ends 9:30, lunch at 12:30
  assert.equal(firstOpenTime(plain, 240), "13:30");
});

test("grocery list: exact-name merge, units, hand merges, skipped meals", async () => {
  const { buildList, fmtAmount, guessCategory } = await import("../lib/groceries.ts");
  const meals = [
    row({ id: "tacos", title: "Taco night", mode: "cook", day: "2026-07-18" }),
    row({ id: "mac", title: "Mac and cheese", mode: "cook", day: "2026-07-19" }),
    row({ id: "gone", title: "Skipped", mode: "cook", enabled: false }),
    row({ id: "out", title: "Pizza place", mode: "eat_out" }),
  ];
  const ing = (meal_id: string, name: string, amount: number | null, unit: string | null) => ({ id: Math.random().toString(), meal_id, name, amount, unit, form: null });
  const ingredients = [
    ing("tacos", "Cheddar", 1, "cup"), ing("mac", "cheddar ", 1, "cups"), ing("mac", "Cheddar", 8, "oz"),
    ing("tacos", "Shredded cheddar", 2, "cup"), ing("tacos", "Limes", 4, null), ing("gone", "Limes", 10, null), ing("out", "Bread", 1, null),
    ing("mac", "Salt", null, null),
  ];
  const extras = [{ id: "e1", trip_id: "t", name: "Coffee", amount: 2, unit: "bags", added_by: "ben", created_at: "" }];
  let list = buildList(meals, ingredients, extras, []);
  const ched = list.find((l) => l.key === "cheddar")!;
  assert.deepEqual(ched.amounts.map(fmtAmount), ["2 cups", "8 oz"]);
  assert.deepEqual(ched.sources.map((s) => s.kind === "meal" && s.label), ["Taco night · Sat", "Mac and cheese · Sun"]);
  assert.equal(list.find((l) => l.key === "limes")!.amounts[0].qty, 4, "skipped meal left out");
  assert.ok(!list.some((l) => l.key === "bread"), "eating-out meal left out");
  assert.equal(fmtAmount(list.find((l) => l.key === "salt")!.amounts[0]), "needed");
  assert.equal(fmtAmount(list.find((l) => l.key === "coffee")!.amounts[0]), "2 bags");
  // Merge "shredded cheddar" into "cheddar" by hand; the checked state follows the line it joined
  list = buildList(meals, ingredients, extras, [
    { trip_id: "t", item_key: "shredded cheddar", checked: false, merged_into: "cheddar", category: null, checked_by: null, checked_at: null },
    { trip_id: "t", item_key: "cheddar", checked: true, merged_into: null, category: "Dairy and eggs", checked_by: "ann", checked_at: null },
  ]);
  const m = list.find((l) => l.key === "cheddar")!;
  assert.ok(!list.some((l) => l.key === "shredded cheddar"));
  assert.deepEqual(m.amounts.map(fmtAmount), ["2 cups", "8 oz", "2 cups shredded cheddar"]);
  assert.deepEqual(m.mergedKeys, ["shredded cheddar"]);
  assert.equal(m.checked, true);
  assert.equal(guessCategory("Avocados"), "Produce");
  assert.equal(guessCategory("Paper towels"), "Household");
});
