import { fmtTime, minutes } from "./dates.ts";
import { groupBlocks } from "./agenda.ts";
import { MEAL_NAMES, slotsForDay, type MealDefaults, type MealRow, type MealType } from "./meals.ts";
import type { Block, EventRow, Idea } from "./trip.ts";

export type Draft = {
  id: string; trip_id: string; author_id: string | null; status: "private" | "sent" | "published" | "withdrawn";
  sent_at: string | null; deadline: string | null; published_at: string | null; created_at: string;
};
export type MealChange = { enabled?: boolean; time?: string; label?: string; combine?: boolean };
export type DraftItem = {
  id: string; draft_id: string; kind: "event" | "meal_change" | "meal_out"; idea_id: string | null; event_id: string | null;
  day: string; start_time: string | null; duration_minutes: number | null; meal_type: MealType | null;
  meal_change: MealChange | null; locked: boolean; created_at: string;
};

type Presence = { id: string; name: string; arrive_at: string | null; leave_at: string | null };

export type PreviewEntry = {
  key: string;
  kind: "meal" | "event" | "hold" | "arrive" | "leave" | "draft_event" | "draft_meal_out" | "draft_meal_change";
  start: number;            // minutes after midnight
  end: number;
  title: string;
  sub: string;
  ownerId: string | null;
  item?: DraftItem;
  mealType?: MealType;
  personIds?: string[];
  inDraft: boolean;
  conflicts: string[];
};

const MEAL_LENGTH = 60;
const EVENT_LENGTH = 60;
const toMin = (t: string | null | undefined) => (t ? minutes(t.slice(0, 5)) : null);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// Meals as they'd be if this draft's meal changes and meals out applied
export function draftMealRows(meals: MealRow[], items: DraftItem[], tripId: string): MealRow[] {
  const rows = meals.map((m) => ({ ...m }));
  const get = (day: string, type: MealType) => {
    let r = rows.find((m) => m.day === day && m.meal_type === type);
    if (!r) {
      r = { id: `draft-${day}-${type}`, trip_id: tripId, day, meal_type: type, enabled: null, time: null, label: null, title: null, mode: null,
        owner_person_id: null, owner_household_id: null, cleanup_person_id: null, eater_ids: null, recipe_url: null, notes: null,
        est_cost_cents: null, restaurant_name: null, restaurant_address: null, restaurant_url: null, menu_url: null, restaurant_hours: null,
        order_how: null, order_fulfillment: null, pay_mode: "each_household" };
      rows.push(r);
    }
    return r;
  };
  for (const it of items) {
    if (it.kind !== "meal_change" || !it.meal_type) continue;
    const c = it.meal_change ?? {};
    if (c.combine) {
      const b = get(it.day, "brunch"); b.enabled = true; if (c.time) b.time = c.time;
      get(it.day, "breakfast").enabled = null; get(it.day, "lunch").enabled = null;
    } else {
      const r = get(it.day, it.meal_type);
      if ("enabled" in c) r.enabled = c.enabled ?? null;
      if (c.time) r.time = c.time;
      if ("label" in c) r.label = c.label || null;
    }
  }
  return rows;
}

function overlap(aS: number, aE: number, bS: number, bE: number) { return aS < bE && bS < aE; }

// One day of the calendar with the draft laid over it, in time order, with conflicts marked on draft items
export function previewDay(p: {
  day: string; tripId: string; defaults: MealDefaults; meals: MealRow[]; events: EventRow[]; blocks: Block[];
  people: Presence[]; items: DraftItem[]; ideas: Idea[];
}): PreviewEntry[] {
  const { day } = p;
  const dayItems = p.items.filter((i) => i.day === day);
  const rows = draftMealRows(p.meals, p.items, p.tripId);
  const out: PreviewEntry[] = [];
  const ideaById = new Map(p.ideas.map((i) => [i.id, i]));
  const changed = new Set(dayItems.filter((i) => i.kind === "meal_change").map((i) => i.meal_type));
  const combine = dayItems.find((i) => i.kind === "meal_change" && i.meal_change?.combine);

  for (const s of slotsForDay(day, p.defaults, rows)) {
    const out_ = dayItems.find((i) => i.kind === "meal_out" && i.meal_type === s.type);
    const start = minutes(s.time);
    if (!s.enabled) {
      const ch = dayItems.find((i) => i.kind === "meal_change" && i.meal_type === s.type && i.meal_change?.enabled === false);
      if (ch) out.push({ key: `skip-${s.type}`, kind: "draft_meal_change", start, end: start, title: `Skip ${s.name.toLowerCase()}`, sub: "Meal change in this draft", ownerId: null, item: ch, mealType: s.type, inDraft: true, conflicts: [] });
      continue;
    }
    if (out_) {
      const idea = out_.idea_id ? ideaById.get(out_.idea_id) : null;
      out.push({ key: out_.id, kind: "draft_meal_out", start, end: start + MEAL_LENGTH, title: `${s.name} out · ${idea?.title ?? "Restaurant"}`,
        sub: `${idea?.suggested_by ? "" : ""}Meal out in this draft`, ownerId: idea?.suggested_by ?? null, item: out_, mealType: s.type, inDraft: true, conflicts: [] });
      continue;
    }
    const isChange = changed.has(s.type) || (combine && s.type === "brunch");
    const ch = isChange ? dayItems.find((i) => i.kind === "meal_change" && (i.meal_type === s.type || (s.type === "brunch" && i.meal_change?.combine))) : undefined;
    out.push({
      key: `meal-${s.type}`, kind: ch ? "draft_meal_change" : "meal", start, end: start + MEAL_LENGTH,
      title: s.row?.title ? `${s.name} · ${s.row.title}` : s.name,
      sub: ch ? (ch.meal_change?.combine ? "Meal change · replaces breakfast and lunch" : "Meal change in this draft")
        : s.row?.owner_person_id ? (s.row.mode === "eat_out" ? "Eating out" : s.row.mode === "order" ? "Ordering in" : "Cooking") : "Nobody has claimed it",
      ownerId: s.row?.owner_person_id ?? null, item: ch, mealType: s.type, inDraft: !!ch, conflicts: [],
    });
  }
  for (const e of p.events) {
    if (e.day !== day || e.status !== "confirmed") continue;
    const s = toMin(e.start_time);
    if (s === null) continue;
    out.push({ key: e.id, kind: "event", start: s, end: s + (e.duration_minutes ?? EVENT_LENGTH), title: e.title, sub: "On the calendar", ownerId: e.owner_person_id, inDraft: false, conflicts: [] });
  }
  for (const g of groupBlocks(day, p.blocks, p.people)) {
    out.push({ key: `hold-${g.title}-${g.start_time}`, kind: "hold", start: minutes(g.start_time), end: minutes(g.end_time), title: g.title,
      sub: `${fmtTime(g.start_time)} to ${fmtTime(g.end_time)}`, ownerId: g.person_ids[0] ?? null, personIds: g.person_ids, inDraft: false, conflicts: [] });
  }
  // Arrivals and departures, grouped by time
  for (const [k, field] of [["arrive", "arrive_at"], ["leave", "leave_at"]] as const) {
    const byTime = new Map<string, Presence[]>();
    for (const m of p.people) { const v = m[field]; if (v && v.startsWith(day)) byTime.set(v.slice(11, 16), [...(byTime.get(v.slice(11, 16)) ?? []), m]); }
    for (const [t, ms] of byTime) {
      const names = ms.length > 2 ? `${ms[0].name} and ${ms.length - 1} others` : ms.map((m) => m.name).join(" and ");
      out.push({ key: `${k}-${t}`, kind: k, start: minutes(t), end: minutes(t), title: `${names} ${k === "arrive" ? (ms.length === 1 ? "arrives" : "arrive") : (ms.length === 1 ? "leaves" : "leave")}`,
        sub: fmtTime(t), ownerId: null, personIds: ms.map((m) => m.id), inDraft: false, conflicts: [] });
    }
  }
  for (const it of dayItems.filter((i) => i.kind === "event")) {
    const idea = it.idea_id ? ideaById.get(it.idea_id) : null;
    const s = toMin(it.start_time) ?? 9 * 60;
    const dur = it.duration_minutes ?? idea?.duration_minutes ?? EVENT_LENGTH;
    out.push({ key: it.id, kind: "draft_event", start: s, end: s + dur, title: idea?.title ?? "Idea", sub: "", ownerId: idea?.suggested_by ?? null, item: it, inDraft: true, conflicts: [] });
  }

  // Conflicts for draft events and meals out
  for (const e of out) {
    if (e.kind !== "draft_event" && e.kind !== "draft_meal_out") continue;
    for (const o of out) {
      if (o === e || o.end === o.start || o.kind === "draft_meal_change" && o.end === o.start) continue;
      if (!overlap(e.start, e.end, o.start, o.end)) continue;
      if (o.kind === "hold") e.conflicts.push(`Overlaps ${o.title.toLowerCase().includes("nap") && o.personIds?.length ? `${namesOf(o.personIds, p.people)}'s ${o.title.toLowerCase()}` : o.title}`);
      else if (o.kind === "meal" || o.kind === "draft_meal_change") e.conflicts.push(`Overlaps ${o.title.split(" · ")[0].toLowerCase()}`);
      else e.conflicts.push(`Overlaps ${o.title}`);
    }
    const at = `${day}T${hhmm(e.start)}:00`, endAt = `${day}T${hhmm(Math.min(e.end, 24 * 60 - 1))}:00`;
    const away = p.people.filter((m) => (m.arrive_at && endAt <= m.arrive_at) || (m.leave_at && at >= m.leave_at));
    const notYet = p.people.filter((m) => !away.includes(m) && m.arrive_at && at < m.arrive_at);
    const gone = p.people.filter((m) => !away.includes(m) && m.leave_at && endAt > m.leave_at);
    if (away.length) e.conflicts.push(`${namesOf(away.map((m) => m.id), p.people)} ${away.length === 1 ? "isn't" : "aren't"} here`);
    if (notYet.length) e.conflicts.push(`${namesOf(notYet.map((m) => m.id), p.people)} ${notYet.length === 1 ? "arrives" : "arrive"} partway through`);
    if (gone.length) e.conflicts.push(`${namesOf(gone.map((m) => m.id), p.people)} ${gone.length === 1 ? "leaves" : "leave"} partway through`);
    if (e.kind === "draft_event") e.sub = [fmtTime(hhmm(e.start)), e.end - e.start !== EVENT_LENGTH || e.item?.duration_minutes ? durationLabel(e.end - e.start) : ""].filter(Boolean).join(" · ");
  }
  return out.sort((a, b) => a.start - b.start || (a.kind === "arrive" || a.kind === "leave" ? -1 : 1));
}

function namesOf(ids: string[], people: Presence[]) {
  const ns = ids.map((id) => people.find((m) => m.id === id)?.name).filter(Boolean) as string[];
  if (ns.length > 2) return `${ns[0]} and ${ns.length - 1} others`;
  return ns.join(" and ");
}

export function durationLabel(min: number) {
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} hour${h === 1 ? "" : "s"}`;
}

// First open start time on a day for something this long, between 9 AM and 8 PM
export function firstOpenTime(entries: PreviewEntry[], length: number, from = 9 * 60): string {
  const busy = entries.filter((e) => e.end > e.start && (e.kind !== "draft_meal_change" || e.end > e.start));
  for (let t = from; t + length <= 20 * 60; t += 30) {
    if (!busy.some((b) => overlap(t, t + length, b.start, b.end))) return hhmm(t);
  }
  return hhmm(from);
}

export function describeItem(it: DraftItem, ideas: Idea[]): { title: string; sub: string } {
  const idea = it.idea_id ? ideas.find((i) => i.id === it.idea_id) : null;
  if (it.kind === "event") {
    const dur = it.duration_minutes ?? idea?.duration_minutes;
    return { title: idea?.title ?? "Idea", sub: [it.start_time ? fmtTime(it.start_time) : "Any time", dur ? durationLabel(dur) : "", idea?.needs_tickets ? "tickets needed" : ""].filter(Boolean).join(" · ") };
  }
  if (it.kind === "meal_out") return { title: `${MEAL_NAMES[it.meal_type!]} out · ${idea?.title ?? "Restaurant"}`, sub: "Meal out" };
  const c = it.meal_change ?? {};
  if (c.combine) return { title: `Brunch${c.time ? ` at ${fmtTime(c.time)}` : ""}`, sub: "Meal change · replaces breakfast and lunch" };
  if (c.enabled === false) return { title: `Skip ${MEAL_NAMES[it.meal_type!].toLowerCase()}`, sub: "Meal change" };
  const bits = [c.label ? `Rename to ${c.label}` : "", c.time ? `Move to ${fmtTime(c.time)}` : "", c.enabled === true ? "Add it back" : ""].filter(Boolean);
  return { title: `${MEAL_NAMES[it.meal_type!]}: ${bits.join(", ").toLowerCase() || "change"}`, sub: "Meal change" };
}
