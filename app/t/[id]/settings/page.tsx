"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dayShort, fmtTime, monthDay, tripDays } from "@/lib/dates.ts";
import { MEAL_NAMES, MEAL_TYPES, slotsForDay, type MealDefaults } from "@/lib/meals.ts";
import type { Block } from "@/lib/trip.ts";
import { Avatar, Field, IconPlus, IconTrash, Sheet, Switch, TopBar, useToast } from "@/components/ui.tsx";

export default function SettingsPage() {
  const { data, reload } = useTripCtx();
  const { trip } = data;
  const org = data.isOrganizer;
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [d, setD] = useState({ name: trip.name, location: trip.location ?? "", start: trip.start_date, end: trip.end_date, ideas: trip.ideas_close ?? "", voting: trip.voting_ends ?? "", draft: trip.draft_due ?? "", approval: trip.approval_due ?? "" });
  const [defaults, setDefaults] = useState<MealDefaults>(trip.meal_defaults);
  const [blockSheet, setBlockSheet] = useState<Block | "new" | null>(null);
  useEffect(() => { setDefaults(trip.meal_defaults); }, [trip.meal_defaults]);

  async function saveTrip() {
    if (d.end < d.start) { toast("End date has to be on or after the start."); return; }
    const { error } = await sb().from("trips").update({
      name: d.name.trim() || trip.name, location: d.location.trim() || null, start_date: d.start, end_date: d.end,
      ideas_close: d.ideas || null, voting_ends: d.voting || null, draft_due: d.draft || null, approval_due: d.approval || null,
    }).eq("id", trip.id);
    if (error) toast(friendly(error)); else { await reload(); toast("Saved"); }
  }

  async function saveDefaults(next: MealDefaults) {
    setDefaults(next);
    const { error } = await sb().from("trips").update({ meal_defaults: next }).eq("id", trip.id);
    if (error) toast(friendly(error)); else reload();
  }

  async function leaveTrip() {
    if (!confirm("Leave this trip? Your household stays on it.")) return;
    const { error } = await sb().from("trip_people").delete().eq("trip_id", trip.id).eq("person_id", data.myPersonId!);
    if (error) toast(friendly(error)); else router.replace("/");
  }
  async function deleteTrip() {
    if (!confirm(`Delete ${trip.name} for everyone? This can't be undone.`)) return;
    const { error } = await sb().from("trips").delete().eq("id", trip.id);
    if (error) toast(friendly(error)); else router.replace("/");
  }

  const days = tripDays(trip.start_date, trip.end_date);

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}`} title="Trip settings" sub={org ? "You're an organizer" : "Only organizers can change most of these"} />
      <div className="stack">
        <div className="card">
          <div className="h-card">Dates and place</div>
          <Field label="Trip name"><input className="input" value={d.name} disabled={!org} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
          <Field label="Where"><input className="input" value={d.location} disabled={!org} onChange={(e) => setD({ ...d, location: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Starts"><input className="input" type="date" value={d.start} disabled={!org} onChange={(e) => setD({ ...d, start: e.target.value })} /></Field>
            <Field label="Ends"><input className="input" type="date" value={d.end} disabled={!org} onChange={(e) => setD({ ...d, end: e.target.value })} /></Field>
          </div>
        </div>

        <div className="card" id="key-dates">
          <div className="h-card">Key dates</div>
          <div className="sub">Deadlines for planning, so everyone knows when to weigh in.</div>
          <div className="grid2">
            <Field label="Ideas close"><input className="input" type="date" value={d.ideas} disabled={!org} onChange={(e) => setD({ ...d, ideas: e.target.value })} /></Field>
            <Field label="Voting ends"><input className="input" type="date" value={d.voting} disabled={!org} onChange={(e) => setD({ ...d, voting: e.target.value })} /></Field>
            <Field label="Draft due"><input className="input" type="date" value={d.draft} disabled={!org} onChange={(e) => setD({ ...d, draft: e.target.value })} /></Field>
            <Field label="Approve by"><input className="input" type="date" value={d.approval} disabled={!org} onChange={(e) => setD({ ...d, approval: e.target.value })} /></Field>
          </div>
          {org && <button className="btn" onClick={saveTrip}>Save dates</button>}
        </div>

        <div className="card" id="meal-times" style={{ gap: 6, paddingBottom: 6 }}>
          <div className="h-card">Meal times</div>
          <div className="sub">Every day, unless changed</div>
          <div className="list">
            {MEAL_TYPES.map((t) => (
              <div key={t} className="li">
                <span className="grow" style={{ color: defaults[t].on ? "var(--ink)" : "var(--muted)" }}>{MEAL_NAMES[t]}</span>
                <input className="input" type="time" style={{ width: 120, height: 40 }} value={defaults[t].time} disabled={!org} aria-label={`${MEAL_NAMES[t]} time`}
                  onChange={(e) => setDefaults({ ...defaults, [t]: { ...defaults[t], time: e.target.value } })}
                  onBlur={() => org && saveDefaults(defaults)} />
                {org ? <Switch on={defaults[t].on} label={MEAL_NAMES[t]} onChange={(v) => saveDefaults({ ...defaults, [t]: { ...defaults[t], on: v } })} />
                  : <span className="chip">{defaults[t].on ? "On" : "Off"}</span>}
              </div>
            ))}
          </div>
          {defaults.brunch.on && <div className="sub">Brunch on means breakfast and lunch are skipped unless turned back on for a day.</div>}
        </div>

        <div className="card" style={{ gap: 6, paddingBottom: 6 }}>
          <div className="h-card">By day</div>
          <div className="sub">Tap a meal to skip, rename or move it for that day</div>
          <div className="list">
            {days.map((day) => (
              <div key={day} className="li" style={{ alignItems: "flex-start", paddingTop: 10, paddingBottom: 10 }}>
                <span className="strong" style={{ width: 56 }}>{dayShort(day)}<div className="sub" style={{ fontWeight: 500 }}>{monthDay(day)}</div></span>
                <div className="wrap grow">
                  {slotsForDay(day, trip.meal_defaults, data.meals).filter((s) => s.enabled || s.row?.enabled === false).map((s) => (
                    <Link key={s.type} href={`/t/${trip.id}/meal/${day}/${s.type}`} className={`chip ${!s.enabled ? "" : s.changed ? "butter" : "leaf"}`}
                      style={{ textDecoration: s.enabled ? "none" : "line-through" }}>
                      {s.name}{s.enabled ? ` ${fmtTime(s.time)}` : ""}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="row sub" style={{ gap: 12, padding: "6px 0 8px" }}>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#74B356" }} />Default</span>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#E8B92E" }} />Changed for that day</span>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#CFCBBF" }} />Skipped</span>
          </div>
        </div>

        <div className="card" id="blocks">
          <div className="h-card">Naps and quiet time</div>
          <div className="sub">Recurring blocks show on the calendar so plans work around them. Anyone can add one.</div>
          {data.blocks.map((b) => {
            const people = b.person_ids.map((id) => data.byId.get(id)).filter(Boolean);
            return (
              <button key={b.id} className="row" style={{ minHeight: 48, border: 0, background: "var(--butter)", borderRadius: 16, padding: "8px 12px", textAlign: "left" }} onClick={() => setBlockSheet(b)}>
                <div className="grow">
                  <div className="strong">{b.title}</div>
                  <div className="small" style={{ color: "var(--butter-ink)", fontWeight: 600 }}>{fmtTime(b.start_time)} to {fmtTime(b.end_time)} · {b.days ? `${b.days.length} days` : "every day"}</div>
                </div>
                <span className="av-stack">{people.map((p) => <Avatar key={p!.id} name={p!.name} color={p!.color} size={26} ring="var(--butter)" />)}</span>
              </button>
            );
          })}
          <button className="btn dashed" onClick={() => setBlockSheet("new")}><IconPlus size={18} />Add a nap or quiet time</button>
        </div>

        <div className="card">
          <button className="btn ghost" onClick={leaveTrip}>Leave this trip</button>
          {org && <button className="btn danger" onClick={deleteTrip}><IconTrash size={18} />Delete trip</button>}
        </div>
      </div>
      <BlockSheet block={blockSheet} onClose={() => setBlockSheet(null)} onSaved={async (msg) => { setBlockSheet(null); await reload(); toast(msg); }} />
      {toastNode}
    </main>
  );
}

function BlockSheet({ block, onClose, onSaved }: { block: Block | "new" | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { data } = useTripCtx();
  const days = tripDays(data.trip.start_date, data.trip.end_date);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("13:00");
  const [end, setEnd] = useState("15:00");
  const [people, setPeople] = useState<string[]>([]);
  const [onDays, setOnDays] = useState<string[] | null>(null);
  useEffect(() => {
    if (!block) return;
    if (block === "new") { setTitle("Nap"); setStart("13:00"); setEnd("15:00"); setPeople([]); setOnDays(null); }
    else { setTitle(block.title); setStart(block.start_time.slice(0, 5)); setEnd(block.end_time.slice(0, 5)); setPeople(block.person_ids); setOnDays(block.days); }
  }, [block]);
  if (!block) return null;

  async function save() {
    const { data: u } = await sb().auth.getUser();
    const payload = { trip_id: data.trip.id, title: title.trim() || "Quiet time", start_time: start, end_time: end, person_ids: people, days: onDays && onDays.length < days.length ? onDays : null };
    const { error } = block === "new"
      ? await sb().from("recurring_blocks").insert({ ...payload, created_by: u.user?.id })
      : await sb().from("recurring_blocks").update(payload).eq("id", (block as Block).id);
    if (error) alert(friendly(error)); else onSaved("Saved");
  }
  async function remove() {
    if (block === "new" || !block) return;
    const { error } = await sb().from("recurring_blocks").delete().eq("id", block.id);
    if (error) alert(friendly(error)); else onSaved("Removed");
  }
  const toggle = (list: string[], v: string) => list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  return (
    <Sheet open onClose={onClose} title={block === "new" ? "Add a recurring block" : "Edit block"}>
      <div className="card">
        <Field label="What is it"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Charlie's nap" /></Field>
        <div className="grid2">
          <Field label="From"><input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="To"><input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
      </div>
      <div className="card">
        <div className="h-item">Who</div>
        <div className="wrap">
          {data.members.map((m) => (
            <button key={m.id} className={`chip ${people.includes(m.id) ? "leaf" : ""}`} aria-pressed={people.includes(m.id)} onClick={() => setPeople(toggle(people, m.id))}>{m.name}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="between"><div className="h-item">Every day</div><Switch on={onDays === null} label="Every day" onChange={(v) => setOnDays(v ? null : [...days])} /></div>
        {onDays !== null && (
          <div className="wrap">
            {days.map((dd) => <button key={dd} className={`chip ${onDays.includes(dd) ? "leaf" : ""}`} aria-pressed={onDays.includes(dd)} onClick={() => setOnDays(toggle(onDays, dd))}>{dayShort(dd)} {monthDay(dd)}</button>)}
          </div>
        )}
      </div>
      <button className="btn" onClick={save}>Save</button>
      {block !== "new" && <button className="btn danger" onClick={remove}><IconTrash size={18} />Remove</button>}
    </Sheet>
  );
}

