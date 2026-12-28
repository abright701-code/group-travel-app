"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dayLong, fmtTime, localToday, tripDays } from "@/lib/dates.ts";
import { voteCount } from "@/lib/ideas.ts";
import { MEAL_NAMES, slotsForDay, type MealType } from "@/lib/meals.ts";
import { draftMealRows, firstOpenTime, previewDay, type Draft, type DraftItem, type MealChange, type PreviewEntry } from "@/lib/draft.ts";
import type { Idea } from "@/lib/trip.ts";
import { DayStrip } from "@/components/daystrip.tsx";
import { PreviewList, useDraftItems } from "@/components/draftview.tsx";
import { DURATIONS } from "@/components/ideaform.tsx";
import { ClearableInput } from "@/components/fields.tsx";
import { Avatar, Field, IconTrash, Sheet, Spinner, Switch, TopBar, useToast } from "@/components/ui.tsx";

export default function ExplorePage() {
  const { data, reload: reloadTrip } = useTripCtx();
  const { trip } = data;
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const days = useMemo(() => tripDays(trip.start_date, trip.end_date), [trip.start_date, trip.end_date]);
  const [day, setDay] = useState(days.includes(localToday()) ? localToday() : days[0]);
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const { items, reload } = useDraftItems(draft?.id ?? null);
  const [placing, setPlacing] = useState<Idea | null>(null);
  const [editing, setEditing] = useState<DraftItem | null>(null);
  const [mealSheet, setMealSheet] = useState<MealType | null>(null);
  const [sending, setSending] = useState(false);

  const active = data.activeDraft;
  const othersDraftOut = !!active && active.author_id !== data.myPersonId;

  // My private draft, if I've started one
  useEffect(() => {
    if (!data.myPersonId) return;
    if (active && active.author_id === data.myPersonId) { router.replace(`/t/${trip.id}/draft/${active.id}`); return; }
    sb().from("drafts").select("*").eq("trip_id", trip.id).eq("author_id", data.myPersonId).eq("status", "private")
      .order("created_at", { ascending: false }).limit(1).maybeSingle()
      .then(({ data: d }) => setDraft((d as Draft) ?? null));
  }, [trip.id, data.myPersonId, active, router]);

  async function ensureDraft(): Promise<string> {
    if (draft) return draft.id;
    const { data: d, error } = await sb().from("drafts").insert({ trip_id: trip.id, author_id: data.myPersonId }).select("*").single();
    if (error) throw error;
    setDraft(d as Draft);
    return d.id;
  }

  const entries = useMemo(() => previewDay({
    day, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks,
    people: data.members, items, ideas: data.ideas,
  }), [day, trip.id, trip.meal_defaults, data.meals, data.events, data.blocks, data.members, items, data.ideas]);

  const placed = new Set(items.map((i) => i.idea_id).filter(Boolean));
  const tray = data.ideas.filter((i) => i.status === "wishlist" && !placed.has(i.id))
    .sort((a, b) => voteCount(data.votes, "idea", b.id) - voteCount(data.votes, "idea", a.id));
  const conflicts = items.length ? tripDays(trip.start_date, trip.end_date).reduce((n, d) => n + previewDay({
    day: d, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks, people: data.members, items, ideas: data.ideas,
  }).filter((e) => e.conflicts.length).length, 0) : 0;

  function tap(e: PreviewEntry) {
    if (e.kind === "draft_event" || e.kind === "draft_meal_out") setEditing(e.item!);
    else if ((e.kind === "meal" || e.kind === "draft_meal_change") && e.mealType) setMealSheet(e.mealType);
  }

  if (draft === undefined) return <main className="page"><Spinner /></main>;

  if (othersDraftOut) {
    const author = active!.author_id ? data.byId.get(active!.author_id) : null;
    return (
      <main className="page">
        <TopBar back={`/t/${trip.id}/ideas`} title="Explore" sub={trip.name} />
        <div className="stack">
          <div className="card hero">
            <div className="row">
              {author && <Avatar name={author.name} color={author.color} size={36} ring="var(--leaf)" />}
              <div className="h-card grow">{author ? `${author.name}'s` : "A"} draft is out for votes</div>
            </div>
            <div style={{ color: "var(--sage-ink)" }}>A trip has one draft out at a time. Review it, vote on items and comment on anything you'd change. An organizer can withdraw it if a new plan should go out instead.</div>
            <Link className="btn" href={`/t/${trip.id}/draft/${active!.id}`}>Review the draft</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page" style={{ paddingBottom: 260 }}>
      <TopBar back={`/t/${trip.id}/ideas`} title="Explore" sub="Your draft · only you can see it" right={<span className="chip leaf">{dayLong(day)}</span>} />
      <div className="stack s9">
        <DayStrip days={days} value={day} onChange={setDay} />
        {items.length === 0 && <div className="banner" style={{ background: "var(--leaf)", color: "var(--sage-ink)" }}>Tap an idea below to place it. Tap a meal to skip, move or rename it in your draft.</div>}
        <PreviewList data={data} entries={entries} onTap={tap} />
      </div>

      <div className="dock" style={{ paddingTop: 10, background: "var(--card)", borderRadius: "24px 24px 0 0", boxShadow: "0 -4px 18px rgba(70,80,60,0.08)" }}>
        <div className="between"><div className="h-item">Ideas to place</div><span className="sub">{tray.length ? "Sorted by votes" : "All placed"}</span></div>
        <div style={{ display: "flex", gap: 8, overflowX: "auto", scrollbarWidth: "none", paddingBottom: 2 }}>
          {tray.length === 0 && <Link href={`/t/${trip.id}/ideas/new`} className="chip" style={{ minHeight: 40 }}>Add an idea</Link>}
          {tray.map((i) => {
            const by = i.suggested_by ? data.byId.get(i.suggested_by) : null;
            return (
              <button key={i.id} type="button" onClick={() => setPlacing(i)} className="row"
                style={{ flex: "none", height: 44, border: 0, borderRadius: 22, padding: "0 12px 0 6px", gap: 6, background: "var(--oat)", boxShadow: "inset 0 0 0 1.5px var(--line)", fontWeight: 700, fontSize: 14 }}>
                {by ? <Avatar name={by.name} color={by.color} size={30} ring="var(--oat)" /> : <span style={{ width: 6 }} />}
                {i.title}{i.kind === "meal" && <span className="small" style={{ color: "var(--muted)" }}>· meal</span>}
                <span className="chip leaf" style={{ padding: "2px 8px" }}>{voteCount(data.votes, "idea", i.id)}</span>
              </button>
            );
          })}
        </div>
        <button className="btn" disabled={!items.length} onClick={() => setSending(true)}>
          {items.length ? `Send draft to the group (${items.length} item${items.length === 1 ? "" : "s"})` : "Send draft to the group"}
        </button>
      </div>

      {placing && <PlaceSheet idea={placing} day={day} items={items} onClose={() => setPlacing(null)}
        onPlace={async (row) => {
          try {
            const draftId = await ensureDraft();
            const { error } = await sb().from("draft_items").insert({ ...row, draft_id: draftId, day });
            if (error) throw error;
            setPlacing(null); await reload(); toast(`${placing.title} placed on ${dayLong(day)}`);
          } catch (err) { toast(friendly(err)); }
        }} />}
      {editing && <ItemSheet item={editing} onClose={() => setEditing(null)} onDone={async (msg) => { setEditing(null); await reload(); toast(msg); }} />}
      {mealSheet && <MealChangeSheet day={day} type={mealSheet} items={items} onClose={() => setMealSheet(null)} ensureDraft={ensureDraft}
        onDone={async (msg) => { setMealSheet(null); await reload(); toast(msg); }} />}
      {sending && draft && <SendSheet draft={draft} items={items} conflicts={conflicts} onClose={() => setSending(false)}
        onSent={async () => { setSending(false); await reloadTrip(); router.replace(`/t/${trip.id}/draft/${draft.id}`); }} />}
      {toastNode}
    </main>
  );
}

// Place an idea: an activity at a time, or a restaurant into a meal slot
function PlaceSheet({ idea, day, items, onClose, onPlace }: { idea: Idea; day: string; items: DraftItem[]; onClose: () => void; onPlace: (row: Partial<DraftItem>) => void }) {
  const { data } = useTripCtx();
  const { trip } = data;
  const base = useMemo(() => previewDay({ day, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks, people: data.members, items, ideas: data.ideas }),
    [day, trip.id, trip.meal_defaults, data.meals, data.events, data.blocks, data.members, items, data.ideas]);
  const [duration, setDuration] = useState(String(idea.duration_minutes ?? 60));
  const [time, setTime] = useState(() => firstOpenTime(base, idea.duration_minutes ?? 60));
  const rows = draftMealRows(data.meals, items, trip.id);
  const slots = slotsForDay(day, trip.meal_defaults, rows).filter((s) => s.enabled);
  const fits = slots.filter((s) => !idea.meal_types.length || idea.meal_types.includes(s.type));
  const [meal, setMeal] = useState<MealType | null>((fits[0] ?? slots[0])?.type ?? null);

  // Preview conflicts for where it would go
  const temp: DraftItem = { id: "temp", draft_id: "temp", kind: idea.kind === "meal" ? "meal_out" : "event", idea_id: idea.id, event_id: null, day,
    start_time: idea.kind === "meal" ? slots.find((s) => s.type === meal)?.time ?? null : time, duration_minutes: idea.kind === "meal" ? null : Number(duration) || null,
    meal_type: idea.kind === "meal" ? meal : null, meal_change: null, locked: false, created_at: "" };
  const preview = previewDay({ day, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks, people: data.members, items: [...items, temp], ideas: data.ideas })
    .find((e) => e.key === "temp");
  const claimed = idea.kind === "meal" && meal ? slots.find((s) => s.type === meal)?.row?.owner_person_id : null;
  const claimer = claimed ? data.byId.get(claimed) : null;

  return (
    <Sheet open onClose={onClose} title={`Place ${idea.title}`}>
      <div className="card">
        <div className="sub">{dayLong(day)}{idea.suggested_by ? ` · ${data.byId.get(idea.suggested_by)?.name ?? "Whoever had the idea"} would own it` : ""}</div>
        {idea.kind === "meal" ? (
          <>
            <div className="label">Which meal?</div>
            <div className="wrap">
              {slots.map((s) => (
                <button key={s.type} type="button" className={`chip ${meal === s.type ? "leaf" : ""}`} aria-pressed={meal === s.type} style={{ minHeight: 38 }} onClick={() => setMeal(s.type)}>
                  {s.name} {fmtTime(s.time)}
                </button>
              ))}
            </div>
            {claimer && <div className="note">{claimer.name} already claimed this meal. It'll be skipped at publish unless they give it up.</div>}
          </>
        ) : (
          <div className="grid2">
            <Field label="Start"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
            <Field label="How long">
              <select className="input" value={duration} onChange={(e) => setDuration(e.target.value)}>
                {DURATIONS.filter((d) => d.value).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </Field>
          </div>
        )}
        {preview && preview.conflicts.length > 0
          ? <div className="row small" style={{ gap: 6, color: "var(--danger)", fontWeight: 600, alignItems: "flex-start" }}><span>⚠</span><span>{preview.conflicts.join(". ")}.</span></div>
          : <div className="small" style={{ color: "var(--sage-ink)", fontWeight: 600 }}>No conflicts.</div>}
        <button className="btn" disabled={idea.kind === "meal" && !meal}
          onClick={() => onPlace(idea.kind === "meal"
            ? { kind: "meal_out", idea_id: idea.id, meal_type: meal, start_time: slots.find((s) => s.type === meal)?.time ?? null }
            : { kind: "event", idea_id: idea.id, start_time: time, duration_minutes: Number(duration) || null })}>
          Place in draft
        </button>
      </div>
    </Sheet>
  );
}

function ItemSheet({ item, onClose, onDone }: { item: DraftItem; onClose: () => void; onDone: (msg: string) => void }) {
  const { data } = useTripCtx();
  const idea = data.ideas.find((i) => i.id === item.idea_id);
  const [time, setTime] = useState(item.start_time?.slice(0, 5) ?? "");
  const [duration, setDuration] = useState(String(item.duration_minutes ?? idea?.duration_minutes ?? 60));
  async function save() {
    const { error } = await sb().from("draft_items").update({ start_time: time || null, duration_minutes: Number(duration) || null }).eq("id", item.id);
    if (error) alert(friendly(error)); else onDone("Updated");
  }
  async function remove() {
    const { error } = await sb().from("draft_items").delete().eq("id", item.id);
    if (error) alert(friendly(error)); else onDone(`${idea?.title ?? "Item"} taken out`);
  }
  return (
    <Sheet open onClose={onClose} title={idea?.title ?? "Draft item"}>
      {item.kind === "event" && (
        <div className="card">
          <div className="grid2">
            <Field label="Start"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
            <Field label="How long">
              <select className="input" value={duration} onChange={(e) => setDuration(e.target.value)}>
                {DURATIONS.filter((d) => d.value).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </Field>
          </div>
          <button className="btn" onClick={save}>Save</button>
        </div>
      )}
      {item.kind === "meal_out" && <div className="card"><div className="sub">{MEAL_NAMES[item.meal_type!]} on {dayLong(item.day)}. To use a different meal, take it out and place it again.</div></div>}
      <button className="btn danger" onClick={remove}><IconTrash size={18} />Take it out of the draft</button>
    </Sheet>
  );
}

// Skip, move or rename a meal for one day, or fold breakfast and lunch into brunch, as part of the draft
function MealChangeSheet({ day, type, items, onClose, onDone, ensureDraft }: {
  day: string; type: MealType; items: DraftItem[]; onClose: () => void; onDone: (msg: string) => void; ensureDraft: () => Promise<string>;
}) {
  const { data } = useTripCtx();
  const { trip } = data;
  const combineItem = items.find((i) => i.day === day && i.kind === "meal_change" && i.meal_change?.combine);
  const existing = type === "brunch" && combineItem ? combineItem : items.find((i) => i.day === day && i.kind === "meal_change" && i.meal_type === type);
  const real = slotsForDay(day, trip.meal_defaults, data.meals).find((s) => s.type === type)!;
  const c: MealChange = existing?.meal_change ?? {};
  const [on, setOn] = useState(c.enabled ?? true);
  const [time, setTime] = useState(c.time ?? real.time);
  const [label, setLabel] = useState(c.label ?? "");
  const [busy, setBusy] = useState(false);

  async function write(change: MealChange | null, mealType: MealType, msg: string) {
    setBusy(true);
    try {
      const draftId = await ensureDraft();
      const s = sb();
      // One change per meal per day: replace whatever was there
      const old = items.filter((i) => i.day === day && i.kind === "meal_change" && (i.meal_type === mealType || (mealType === "brunch" && i.meal_change?.combine)));
      for (const o of old) await s.from("draft_items").delete().eq("id", o.id);
      if (change) {
        const { error } = await s.from("draft_items").insert({ draft_id: draftId, kind: "meal_change", day, meal_type: mealType, meal_change: change, start_time: change.time ?? null });
        if (error) throw error;
      }
      onDone(msg);
    } catch (e) { alert(friendly(e)); } finally { setBusy(false); }
  }

  function save() {
    const change: MealChange = {};
    if (!on) change.enabled = false;
    else {
      if (!real.enabled) change.enabled = true;
      if (time && time !== real.time) change.time = time;
      if (label.trim()) change.label = label.trim();
    }
    if (!Object.keys(change).length) return write(null, type, "No change");
    write(change, type, on ? `${real.name} changed in your draft` : `${real.name} skipped in your draft`);
  }

  return (
    <Sheet open onClose={onClose} title={`${dayLong(day)} ${real.name.toLowerCase()}`}>
      <div className="card">
        <div className="sub">Changes here are part of your draft. They apply only if the draft is published.</div>
        {combineItem && (type === "brunch" || type === "breakfast" || type === "lunch") ? (
          <>
            <div>Your draft folds breakfast and lunch into brunch on {dayLong(day)}.</div>
            <button className="btn soft" disabled={busy} onClick={() => write(null, "brunch", "Brunch change removed")}>Keep breakfast and lunch</button>
          </>
        ) : (
          <>
            <div className="between"><div className="strong">Have {real.name.toLowerCase()} this day</div><Switch on={on} onChange={setOn} label="Meal on" /></div>
            {on && (
              <div className="grid2">
                <Field label="Time"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
                <Field label="Rename (optional)"><ClearableInput label="Name" placeholder={`Late ${real.name.toLowerCase()}`} value={label} onChange={setLabel} /></Field>
              </div>
            )}
            <button className="btn" disabled={busy} onClick={save}>Save in draft</button>
            {(type === "breakfast" || type === "lunch") && (
              <button className="btn soft" disabled={busy} onClick={() => write({ combine: true, time: trip.meal_defaults.brunch.time }, "brunch", `Brunch on ${dayLong(day)} in your draft`)}>
                Combine breakfast and lunch into brunch
              </button>
            )}
            {existing && <button className="btn ghost" disabled={busy} onClick={() => write(null, type, "Change removed")}>Undo this change</button>}
          </>
        )}
        {real.row?.owner_person_id && <div className="sub">{data.byId.get(real.row.owner_person_id)?.name} has claimed this meal. They'll see the change when the draft goes out.</div>}
      </div>
    </Sheet>
  );
}

function SendSheet({ draft, items, conflicts, onClose, onSent }: { draft: Draft; items: DraftItem[]; conflicts: number; onClose: () => void; onSent: () => void }) {
  const { data } = useTripCtx();
  const [deadline, setDeadline] = useState(data.trip.approval_due ?? "");
  const [busy, setBusy] = useState(false);
  const dayCount = new Set(items.map((i) => i.day)).size;
  async function send() {
    setBusy(true);
    const { error } = await sb().rpc("send_draft", { p_draft: draft.id, p_deadline: deadline ? `${deadline}T20:00:00` : null });
    setBusy(false);
    if (error) alert(friendly(error)); else onSent();
  }
  return (
    <Sheet open onClose={onClose} title="Send your draft">
      <div className="card">
        <div>{items.length} item{items.length === 1 ? "" : "s"} over {dayCount} day{dayCount === 1 ? "" : "s"}. Everyone on the trip can see it, vote on each item and comment. An organizer publishes it.</div>
        {conflicts > 0 && <div className="note">{conflicts} item{conflicts === 1 ? " has" : "s have"} a conflict. You can still send it; people will see the warnings.</div>}
        <Field label="Vote by (optional)"><ClearableInput type="date" label="Vote by" value={deadline} onChange={setDeadline} min={localToday()} /></Field>
        <div className="sub">Publishing on its own at the deadline comes later. For now it's a target for the group.</div>
        <button className="btn" onClick={send} disabled={busy}>{busy ? "Sending…" : "Send to the group"}</button>
      </div>
    </Sheet>
  );
}

