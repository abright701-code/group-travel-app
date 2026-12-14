"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dollars, toCents } from "@/lib/ideas.ts";
import { dayShort, monthDay, tripDays } from "@/lib/dates.ts";
import { MEAL_NAMES, MEAL_TYPES, slotsForDay, type MealType } from "@/lib/meals.ts";
import type { Idea } from "@/lib/trip.ts";
import { ClearableInput } from "./fields.tsx";
import { Field, IconCheck, IconLink, Seg, Switch } from "./ui.tsx";

export const DURATIONS = [
  { value: "", label: "Not sure" }, { value: "30", label: "30 min" }, { value: "60", label: "1 hour" }, { value: "90", label: "1.5 hours" },
  { value: "120", label: "2 hours" }, { value: "180", label: "3 hours" }, { value: "240", label: "Half a day" }, { value: "480", label: "All day" },
];

function Choice({ on, title, sub, onPick, children }: { on: boolean; title: string; sub: string; onPick: () => void; children?: React.ReactNode }) {
  return (
    <div className="card flat" style={{ boxShadow: on ? "inset 0 0 0 2px var(--sage)" : "inset 0 0 0 1.5px var(--line)", borderRadius: 18 }}>
      <button type="button" className="row" style={{ border: 0, background: "none", padding: 0, textAlign: "left", gap: 10 }} onClick={onPick} aria-pressed={on}>
        <span style={{ width: 22, height: 22, flex: "none", borderRadius: 11, boxShadow: `inset 0 0 0 2px ${on ? "var(--sage)" : "#BFC4BA"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {on && <span style={{ width: 12, height: 12, borderRadius: 6, background: "var(--sage)" }} />}
        </span>
        <span className="strong" style={{ fontSize: 15 }}>{title}</span>
      </button>
      {on ? children : null}
      <div className="sub">{sub}</div>
    </div>
  );
}

export function DayPicker({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  const { data } = useTripCtx();
  const days = tripDays(data.trip.start_date, data.trip.end_date);
  return (
    <div className="wrap">
      {days.map((d) => (
        <button key={d} type="button" className={`chip ${value === d ? "leaf" : ""}`} aria-pressed={value === d} style={{ minHeight: 38, fontSize: 13 }} onClick={() => onChange(d)}>
          {dayShort(d)} {monthDay(d).split(" ")[1]}
        </button>
      ))}
    </div>
  );
}

// New idea or edit an existing one. New ideas can go on the wishlist or be proposed for a day.
export function IdeaForm({ idea, preset }: { idea?: Idea; preset?: { kind?: "activity" | "meal"; when?: "time" | "meal"; day?: string; time?: string; meal?: string } }) {
  const { data, reload } = useTripCtx();
  const router = useRouter();
  const editing = !!idea;
  const [kind, setKind] = useState<"activity" | "meal">(idea?.kind ?? preset?.kind ?? (preset?.when === "meal" ? "meal" : "activity"));
  const [title, setTitle] = useState(idea?.title ?? "");
  const [notes, setNotes] = useState(idea?.notes ?? "");
  const [link, setLink] = useState(idea?.link ?? "");
  const [location, setLocation] = useState(idea?.location ?? idea?.restaurant_address ?? "");
  const [cost, setCost] = useState(idea?.cost_per_person_cents != null ? dollars(idea.cost_per_person_cents).slice(1) : "");
  const [duration, setDuration] = useState(idea?.duration_minutes ? String(idea.duration_minutes) : "");
  const [tickets, setTickets] = useState(idea?.needs_tickets ?? false);
  const [hours, setHours] = useState(idea?.restaurant_hours ?? "");
  const [menu, setMenu] = useState(idea?.menu_url ?? "");
  const [mealTypes, setMealTypes] = useState<string[]>(idea?.meal_types ?? (preset?.meal ? [preset.meal] : ["dinner"]));
  const [when, setWhen] = useState<"any" | "specific">(preset?.when ? "specific" : "any");
  const [day, setDay] = useState(preset?.day ?? "");
  const [time, setTime] = useState(preset?.time ?? "");
  const [mealSlot, setMealSlot] = useState<string>(preset?.meal ?? "dinner");
  const [lockNow, setLockNow] = useState(false);
  const locking = lockNow && data.isOrganizer && when === "specific" && !editing;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slotsThatDay = day ? slotsForDay(day, data.trip.meal_defaults, data.meals).filter((s) => s.enabled) : [];

  async function save() {
    if (!title.trim()) { setError(kind === "meal" ? "Add the restaurant's name." : "Give the idea a name."); return; }
    if (!editing && when === "specific" && !day) { setError("Pick a day."); return; }
    if (kind === "meal" && when === "any" && mealTypes.length === 0) { setError("Pick at least one meal it could cover."); return; }
    setBusy(true); setError(null);
    const s = sb();
    const fields = {
      kind, title: title.trim(), notes: notes.trim() || null, link: link.trim() || null,
      location: kind === "activity" ? location.trim() || null : null,
      restaurant_address: kind === "meal" ? location.trim() || null : null,
      restaurant_hours: kind === "meal" ? hours.trim() || null : null,
      menu_url: kind === "meal" ? menu.trim() || null : null,
      cost_per_person_cents: cost ? toCents(cost) : null,
      duration_minutes: kind === "activity" && duration ? Number(duration) : null,
      needs_tickets: kind === "activity" ? tickets : false,
      meal_types: kind === "meal" ? (when === "specific" && !editing ? [mealSlot] : mealTypes) : [],
    };
    try {
      if (editing) {
        const { error } = await s.from("ideas").update(fields).eq("id", idea!.id);
        if (error) throw error;
        await reload();
        router.replace(`/t/${data.trip.id}/ideas/${idea!.id}`);
        return;
      }
      if (kind === "activity" && when === "specific") {
        // A proposed event goes straight on the calendar, separate from the wishlist
        const { data: ev, error } = await s.from("events").insert({
          trip_id: data.trip.id, title: fields.title, status: locking ? "confirmed" : "proposed", owner_person_id: data.myPersonId, suggested_by: data.myPersonId,
          day, start_time: time || null, duration_minutes: fields.duration_minutes, location: fields.location, link: fields.link,
          notes: fields.notes, cost_per_person_cents: fields.cost_per_person_cents, needs_tickets: fields.needs_tickets,
          ticket_status: fields.needs_tickets ? "to_buy" : null,
        }).select("id").single();
        if (error) throw error;
        await reload();
        router.replace(`/t/${data.trip.id}/event/${ev.id}`);
        return;
      }
      const { data: created, error } = await s.from("ideas").insert({
        ...fields, trip_id: data.trip.id, suggested_by: data.myPersonId, status: kind === "meal" && when === "specific" ? "scheduled" : "wishlist",
      }).select("id").single();
      if (error) throw error;
      if (kind === "meal" && when === "specific") {
        const { data: prop, error: e2 } = await s.from("meal_proposals").insert({ trip_id: data.trip.id, idea_id: created.id, day, meal_type: mealSlot, suggested_by: data.myPersonId }).select("id").single();
        if (e2) throw e2;
        if (locking) {
          const { error: e3 } = await s.rpc("lock_meal_proposal", { p_proposal: prop.id });
          if (e3) { await reload(); router.replace(`/t/${data.trip.id}/ideas/${created.id}`); alert(`Saved as a proposal instead: ${friendly(e3)}`); return; }
          await reload();
          router.replace(`/t/${data.trip.id}?day=${day}`);
          return;
        }
      }
      await reload();
      router.replace(when === "specific" ? `/t/${data.trip.id}/ideas/${created.id}` : `/t/${data.trip.id}/ideas`);
    } catch (e) {
      setError(friendly(e)); setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 11 }}>
      {!editing && <Seg value={kind} onChange={setKind} options={[{ value: "activity", label: "Activity" }, { value: "meal", label: "Meal out" }]} />}
      <div className="card">
        <Field label={kind === "meal" ? "Restaurant" : "What is it?"}>
          <ClearableInput label="Name" value={title} onChange={setTitle} placeholder={kind === "meal" ? "Smokehouse BBQ" : "Sunset boat ride"} />
        </Field>
        <Field label={kind === "meal" ? "Link (website or map)" : "Link (optional)"}>
          <label className="input-row">
            <IconLink size={18} color="#5C675E" />
            <input type="url" inputMode="url" aria-label="Link" placeholder="Paste a link" value={link} onChange={(e) => setLink(e.target.value)} />
          </label>
        </Field>
        <Field label={kind === "meal" ? "Address" : "Where (optional)"}><ClearableInput label="Where" value={location} onChange={setLocation} /></Field>
        {kind === "meal" ? (
          <div className="grid2">
            <Field label="Hours"><ClearableInput label="Hours" placeholder="11 AM to 9 PM" value={hours} onChange={setHours} /></Field>
            <Field label="Menu link"><ClearableInput label="Menu link" value={menu} onChange={setMenu} /></Field>
          </div>
        ) : (
          <>
            <div className="grid2">
              <Field label="Cost per person ($)"><ClearableInput label="Cost per person" inputMode="decimal" placeholder="0" value={cost} onChange={setCost} /></Field>
              <Field label="How long">
                <select className="input" value={duration} onChange={(e) => setDuration(e.target.value)}>
                  {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </Field>
            </div>
            <div className="between"><div><div className="strong">Needs tickets</div><div className="sub">Whoever owns it gets a reminder to buy them</div></div><Switch on={tickets} onChange={setTickets} label="Needs tickets" /></div>
          </>
        )}
        <Field label="Notes (optional)"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={kind === "meal" ? "Kid-friendly, outdoor seating" : "Saturday mornings only"} /></Field>
      </div>

      {kind === "meal" && editing && (
        <div className="card">
          <div className="label">Meals it could cover</div>
          <div className="wrap">
            {MEAL_TYPES.map((t) => {
              const on = mealTypes.includes(t);
              return (
                <button key={t} type="button" aria-pressed={on} onClick={() => setMealTypes(on ? mealTypes.filter((x) => x !== t) : [...mealTypes, t])}
                  className="row" style={{ height: 40, padding: "0 14px", border: 0, borderRadius: 20, gap: 5, fontWeight: 600, fontSize: 14,
                    background: on ? "var(--leaf)" : "var(--card)", color: on ? "var(--sage-ink)" : "var(--ink)", boxShadow: on ? "inset 0 0 0 2px var(--sage)" : "inset 0 0 0 1.5px var(--line)" }}>
                  {on && <IconCheck size={15} color="#2F5A2A" width={2.6} />}{MEAL_NAMES[t]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!editing && (
        <>
          <div className="label" style={{ marginTop: 2 }}>When would this work?</div>
          <Choice on={when === "any"} onPick={() => setWhen("any")}
            title="Anytime this trip" sub="Goes on the wishlist for the group to vote on.">
            {kind === "meal" && (
              <>
                <div className="label">Which meals could it cover?</div>
                <div className="wrap">
                {MEAL_TYPES.map((t) => {
                  const on = mealTypes.includes(t);
                  return (
                    <button key={t} type="button" aria-pressed={on} onClick={() => setMealTypes(on ? mealTypes.filter((x) => x !== t) : [...mealTypes, t])}
                      className="row" style={{ height: 40, padding: "0 14px", border: 0, borderRadius: 20, gap: 5, fontWeight: 600, fontSize: 14,
                        background: on ? "var(--leaf)" : "var(--card)", color: on ? "var(--sage-ink)" : "var(--ink)", boxShadow: on ? "inset 0 0 0 2px var(--sage)" : "inset 0 0 0 1.5px var(--line)" }}>
                      {on && <IconCheck size={15} color="#2F5A2A" width={2.6} />}{MEAL_NAMES[t]}
                    </button>
                  );
                })}
                </div>
              </>
            )}
          </Choice>
          <Choice on={when === "specific"} onPick={() => setWhen("specific")}
            title={kind === "meal" ? "A specific meal" : "A specific time"}
            sub={locking ? "Goes straight on the calendar, locked in." : kind === "meal" ? "Shows in that meal slot as a proposal for people to vote on." : "Shows on the calendar as a proposal for people to vote on."}>
            <DayPicker value={day} onChange={setDay} />
            {day && kind === "activity" && <Field label="Start time (optional)"><ClearableInput type="time" label="Start time" value={time} onChange={setTime} /></Field>}
            {day && kind === "meal" && (
              <div className="wrap">
                {slotsThatDay.map((sl) => (
                  <button key={sl.type} type="button" className={`chip ${mealSlot === sl.type ? "leaf" : ""}`} aria-pressed={mealSlot === sl.type} style={{ minHeight: 38 }} onClick={() => setMealSlot(sl.type)}>
                    {sl.name}{sl.row?.owner_person_id ? " (claimed)" : ""}
                  </button>
                ))}
              </div>
            )}
          </Choice>
        </>
      )}

      {!editing && when === "specific" && data.isOrganizer && (
        <div className="card flat" style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18 }}>
          <div className="grow">
            <div className="strong">Lock it in now</div>
            <div className="sub">You're an organizer, so you can skip the vote for things that are already set, like a concert.</div>
          </div>
          <Switch on={lockNow} onChange={setLockNow} label="Lock it in now" />
        </div>
      )}
      {error && <div className="err">{error}</div>}
      <div className="dock">
        <button className="btn" onClick={save} disabled={busy}>
          {busy ? "Saving…" : editing ? "Save changes" : when === "any" ? "Add to wishlist" : locking ? "Lock it in" : "Propose it"}
        </button>
      </div>
    </div>
  );
}

