"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dateRange, dayLong, dayShort, fmtTime, monthDay, tripDays } from "@/lib/dates.ts";
import { MEAL_NAMES, MEAL_TYPES, slotsForDay, type MealDefaults, type MealType } from "@/lib/meals.ts";
import { pc } from "@/lib/colors.ts";
import { DateRange } from "@/components/daterange.tsx";
import { ClearableInput } from "@/components/fields.tsx";
import { InvitePeople } from "@/components/invite.tsx";
import { Avatar, AvatarStack, Field, IconChevron, IconPlus, IconTrash, Sheet, Switch, TopBar, useToast } from "@/components/ui.tsx";

type TripPatch = Partial<{ name: string; location: string | null; start_date: string; end_date: string; ideas_close: string | null;
  voting_ends: string | null; draft_due: string | null; approval_due: string | null; meal_defaults: MealDefaults }>;

export default function SettingsPage() {
  const { data, reload } = useTripCtx();
  const { trip } = data;
  const org = data.isOrganizer;
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [name, setName] = useState(trip.name);
  const [location, setLocation] = useState(trip.location ?? "");
  const [range, setRange] = useState({ start: trip.start_date, end: trip.end_date });
  const [keys, setKeys] = useState({ ideas_close: trip.ideas_close ?? "", voting_ends: trip.voting_ends ?? "", draft_due: trip.draft_due ?? "", approval_due: trip.approval_due ?? "" });
  const [defaults, setDefaults] = useState<MealDefaults>(trip.meal_defaults);
  const [editDates, setEditDates] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [mealSheet, setMealSheet] = useState<{ day: string; type: MealType } | null>(null);
  const onTrip = useMemo(() => new Set(data.members.map((m) => m.id)), [data.members]);
  useEffect(() => { setDefaults(trip.meal_defaults); }, [trip.meal_defaults]);

  // Everything saves as it changes
  async function save(patch: TripPatch, msg = "Saved") {
    const { error } = await sb().from("trips").update(patch).eq("id", trip.id);
    if (error) toast(friendly(error)); else { await reload(); toast(msg); }
  }

  async function saveDefaults(next: MealDefaults) {
    setDefaults(next);
    await save({ meal_defaults: next });
  }

  async function leaveTrip() {
    if (!confirm("Leave this trip? Your household stays on it.")) return;
    const { error } = await sb().rpc("remove_from_trip", { p_trip: trip.id, p_person: data.myPersonId });
    if (error) toast(friendly(error)); else router.replace("/");
  }
  async function deleteTrip() {
    if (!confirm(`Delete ${trip.name} for everyone? This can't be undone.`)) return;
    const { error } = await sb().from("trips").delete().eq("id", trip.id);
    if (error) toast(friendly(error)); else router.replace("/");
  }

  const days = tripDays(trip.start_date, trip.end_date);
  const keyField = (k: keyof typeof keys, label: string) => (
    <Field label={label}>
      <ClearableInput type="date" label={label} value={keys[k]} disabled={!org}
        onChange={(v) => setKeys({ ...keys, [k]: v })} onCommit={(v) => save({ [k]: v || null } as TripPatch, v ? "Saved" : "Cleared")} />
    </Field>
  );

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}`} title="Trip settings" sub={org ? "Changes save as you go" : "Only organizers can change most of these"} />
      <div className="stack">
        <div className="card">
          <div className="between">
            <div className="h-card">People</div>
            <Link href={`/t/${trip.id}/people`} className="row sub" style={{ gap: 2, textDecoration: "none", fontWeight: 600 }}>Manage<IconChevron size={16} color="#5C675E" /></Link>
          </div>
          <div className="row">
            <AvatarStack people={data.members} max={8} />
            <span className="sub">{data.members.length} people · {data.groups.length} households</span>
          </div>
          {org ? <button className="btn" onClick={() => setInviting(true)}><IconPlus size={18} color="#fff" width={2.2} />Invite people</button>
            : <Link className="btn soft" href={`/t/${trip.id}/household`}>Your household</Link>}
        </div>

        <div className="card">
          <div className="h-card">Dates and place</div>
          <Field label="Trip name">
            <ClearableInput label="Trip name" value={name} disabled={!org} onChange={setName}
              onCommit={(v) => { if (!v.trim()) { toast("A trip needs a name"); return; } if (v.trim() !== trip.name) save({ name: v.trim() }); }} />
          </Field>
          <Field label="Where">
            <ClearableInput label="Where" placeholder="Address or place name" value={location} disabled={!org} onChange={setLocation}
              onCommit={(v) => { if (v.trim() !== (trip.location ?? "")) save({ location: v.trim() || null }, v.trim() ? "Saved" : "Cleared"); }} />
          </Field>
          {org && editDates ? (
            <>
              <DateRange start={range.start} end={range.end} onChange={(s0, e0) => {
                setRange({ start: s0, end: e0 });
                if (s0 && e0) { save({ start_date: s0, end_date: e0 }); setEditDates(false); }
              }} />
              <button className="btn xs ghost" style={{ alignSelf: "flex-start" }} onClick={() => { setRange({ start: trip.start_date, end: trip.end_date }); setEditDates(false); }}>Cancel</button>
            </>
          ) : (
            <div className="field">
              <span className="label">Dates</span>
              <button type="button" className="input" style={{ textAlign: "left" }} disabled={!org} onClick={() => { setRange({ start: "", end: "" }); setEditDates(true); }}>
                {dateRange(trip.start_date, trip.end_date)}
              </button>
            </div>
          )}
        </div>

        <div className="card" id="key-dates">
          <div className="h-card">Key dates</div>
          <div className="sub">Deadlines for planning, so everyone knows when to weigh in. Clear any you don't need.</div>
          <div className="grid2">
            {keyField("ideas_close", "Ideas close")}
            {keyField("voting_ends", "Voting ends")}
            {keyField("draft_due", "Draft due")}
            {keyField("approval_due", "Approve by")}
          </div>
        </div>

        <div className="card" id="meal-times" style={{ gap: 6, paddingBottom: 6 }}>
          <div className="h-card">Meal times</div>
          <div className="sub">Every day, unless changed</div>
          <div className="list">
            {MEAL_TYPES.map((t) => (
              <div key={t} className="li">
                <span className="grow" style={{ color: defaults[t].on ? "var(--ink)" : "var(--muted)" }}>{MEAL_NAMES[t]}</span>
                <input className="input" type="time" style={{ width: 120, height: 40 }} value={defaults[t].time} disabled={!org} aria-label={`${MEAL_NAMES[t]} time`}
                  onChange={(e) => e.target.value && saveDefaults({ ...defaults, [t]: { ...defaults[t], time: e.target.value } })} />
                {org ? <Switch on={defaults[t].on} label={MEAL_NAMES[t]} onChange={(v) => saveDefaults({ ...defaults, [t]: { ...defaults[t], on: v } })} />
                  : <span className="chip">{defaults[t].on ? "On" : "Off"}</span>}
              </div>
            ))}
          </div>
          {defaults.brunch.on && <div className="sub">Brunch on means breakfast and lunch are skipped unless turned back on for a day.</div>}
        </div>

        <div className="card" style={{ gap: 6, paddingBottom: 6 }}>
          <div className="h-card">By day</div>
          <div className="sub">Tap a meal to move, skip or combine it for that day</div>
          <div className="list">
            {days.map((day) => (
              <div key={day} className="li" style={{ alignItems: "flex-start", paddingTop: 10, paddingBottom: 10 }}>
                <span className="strong" style={{ width: 56 }}>{dayShort(day)}<div className="sub" style={{ fontWeight: 500 }}>{monthDay(day)}</div></span>
                <div className="wrap grow">
                  {slotsForDay(day, trip.meal_defaults, data.meals)
                    .filter((s) => s.enabled || s.type !== "brunch" || s.row?.enabled === false)
                    .map((s) => (
                      <button key={s.type} type="button" onClick={() => setMealSheet({ day, type: s.type })}
                        className={`chip ${!s.enabled ? "" : s.changed ? "butter" : "leaf"}`}
                        style={{ textDecoration: s.enabled ? "none" : "line-through", color: s.enabled ? undefined : "var(--muted)" }}>
                        {s.name}{s.enabled ? ` ${fmtTime(s.time)}` : ""}
                        {s.row?.owner_person_id && <span className="dot" style={{ width: 7, height: 7, background: pc(data.byId.get(s.row.owner_person_id)?.color).ring }} />}
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <div className="row sub" style={{ gap: 12, padding: "6px 0 8px", flexWrap: "wrap" }}>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#74B356" }} />Default</span>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#E8B92E" }} />Changed that day</span>
            <span className="row" style={{ gap: 4 }}><span className="dot" style={{ background: "#CFCBBF" }} />Skipped</span>
          </div>
        </div>

        <div className="card">
          <button className="btn ghost" onClick={leaveTrip}>Leave this trip</button>
          {org && <button className="btn danger" onClick={deleteTrip}><IconTrash size={18} />Delete trip</button>}
        </div>
      </div>
      <Sheet open={inviting} onClose={() => setInviting(false)} title="Invite people">
        <InvitePeople tripId={trip.id} excludeIds={onTrip} onInvited={async (n) => { setInviting(false); await reload(); toast(`${n} invited`); }} />
      </Sheet>
      {mealSheet && <MealQuickSheet day={mealSheet.day} type={mealSheet.type} onClose={() => setMealSheet(null)} onSaved={async (msg) => { await reload(); toast(msg); }} />}
      {toastNode}
    </main>
  );
}

type Ingredient = { name: string; amount: number | null; unit: string | null };

// Quick edit for one meal on one day: time, skip, brunch, and who has it
function MealQuickSheet({ day, type, onClose, onSaved }: { day: string; type: MealType; onClose: () => void; onSaved: (msg: string) => void }) {
  const { data } = useTripCtx();
  const { trip } = data;
  const slots = slotsForDay(day, trip.meal_defaults, data.meals);
  const slot = slots.find((s) => s.type === type)!;
  const row = slot.row;
  const def = trip.meal_defaults[type];
  const brunch = slots.find((s) => s.type === "brunch")!;
  const combined = brunch.enabled && (type === "breakfast" || type === "lunch") && !slot.enabled;
  const owner = row?.owner_person_id ? data.byId.get(row.owner_person_id) : null;
  const cleanup = row?.cleanup_person_id ? data.byId.get(row.cleanup_person_id) : null;
  const [time, setTime] = useState(slot.time);
  const [open, setOpen] = useState(false);
  const [ings, setIngs] = useState<Ingredient[] | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = data.isOrganizer || (!!owner && owner.id === data.myPersonId);

  useEffect(() => {
    if (!open || !row || ings) return;
    sb().from("meal_ingredients").select("name, amount, unit").eq("meal_id", row.id).then(({ data: d }) => setIngs((d ?? []) as Ingredient[]));
  }, [open, row, ings]);

  async function upsert(rows: Record<string, unknown>[], msg: string) {
    setBusy(true);
    const { error } = await sb().from("meals").upsert(rows.map((r) => ({ trip_id: trip.id, day, updated_at: new Date().toISOString(), ...r })), { onConflict: "trip_id,day,meal_type" });
    setBusy(false);
    if (error) alert(friendly(error)); else onSaved(msg);
  }

  const claimedNote = (t: MealType) => {
    const r = slots.find((s) => s.type === t)?.row;
    const o = r?.owner_person_id ? data.byId.get(r.owner_person_id) : null;
    return o ? `${MEAL_NAMES[t]} is claimed by ${o.name}.` : "";
  };

  async function combine() {
    const warn = [claimedNote("breakfast"), claimedNote("lunch")].filter(Boolean).join(" ");
    if (warn && !confirm(`${warn} Combine anyway? They'll stay attached to it, but it won't show that day.`)) return;
    // Brunch on for the day; breakfast and lunch follow the brunch rule unless they were forced on
    await upsert([
      { meal_type: "brunch", enabled: true },
      { meal_type: "breakfast", enabled: null },
      { meal_type: "lunch", enabled: null },
    ], `Breakfast and lunch combined into brunch on ${dayLong(day)}`);
  }
  async function split() {
    await upsert([{ meal_type: "brunch", enabled: false }], `Breakfast and lunch are back on ${dayLong(day)}`);
  }

  const verb = row?.mode === "order" ? "is ordering" : row?.mode === "eat_out" ? "is taking everyone out" : "is cooking";

  return (
    <Sheet open onClose={onClose} title={`${dayLong(day)} ${slot.name.toLowerCase()}`}>
      <div className="card">
        {combined ? (
          <>
            <div className="sub">Combined into brunch at {fmtTime(brunch.time)} on this day.</div>
            {canEdit && <button className="btn soft" onClick={split} disabled={busy}>Split back into breakfast and lunch</button>}
          </>
        ) : (
          <>
            <div className="between">
              <div><div className="h-item">On {dayLong(day)}</div><div className="sub">{slot.enabled ? "Turn off to skip it this day" : "Skipped this day. Turn on to add it back."}</div></div>
              <Switch on={slot.enabled} label="Meal on this day" onChange={(v) => canEdit && upsert([{ meal_type: type, enabled: v === def.on && type !== "breakfast" && type !== "lunch" ? null : v }], v ? "Added back" : "Skipped")} />
            </div>
            {slot.enabled && (
              <Field label="Time">
                <input className="input" type="time" value={time} disabled={!canEdit} onChange={(e) => {
                  setTime(e.target.value);
                  if (e.target.value) upsert([{ meal_type: type, time: e.target.value === def.time ? null : e.target.value }], "Time saved");
                }} />
              </Field>
            )}
            {slot.enabled && time !== def.time && <div className="sub">Default is {fmtTime(def.time)}.</div>}
            {canEdit && (type === "breakfast" || type === "lunch") && slot.enabled && (
              <button className="btn soft" onClick={combine} disabled={busy}>Combine breakfast and lunch into brunch</button>
            )}
            {canEdit && type === "brunch" && slot.enabled && (
              <button className="btn soft" onClick={split} disabled={busy}>Split back into breakfast and lunch</button>
            )}
          </>
        )}
        {!canEdit && <div className="sub">Only organizers or whoever claimed it can change this meal.</div>}
      </div>

      {owner ? (
        <div className="card" style={{ background: pc(owner.color).bg }}>
          <div className="row">
            <Avatar name={owner.name} color={owner.color} size={34} ring={pc(owner.color).bg} />
            <div className="grow">
              <div className="h-item">{row?.title || row?.restaurant_name || slot.name}</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: pc(owner.color).ink }}>{owner.id === data.myPersonId ? "You" : owner.name} {verb}{cleanup ? ` · ${cleanup.name} cleans up` : " · cleanup open"}</div>
            </div>
          </div>
          <button className="btn xs ghost" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(!open)}>{open ? "Hide details" : "Show details"}</button>
          {open && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
              {row?.recipe_url && <div><b>Recipe:</b> <a href={row.recipe_url} target="_blank" rel="noreferrer">{row.recipe_url.replace(/^https?:\/\//, "").slice(0, 40)}</a></div>}
              {row?.mode === "cook" && (
                <div><b>Ingredients:</b> {ings === null ? "Loading…" : ings.length ? ings.map((i) => [i.amount, i.unit, i.name].filter(Boolean).join(" ")).join(", ") : "None added"}</div>
              )}
              {row?.restaurant_address && <div><b>Where:</b> {row.restaurant_address}</div>}
              {row?.restaurant_hours && <div><b>Hours:</b> {row.restaurant_hours}</div>}
              {row?.order_how && <div><b>Order:</b> {row.order_how}{row.order_fulfillment ? ` · ${row.order_fulfillment}` : ""}</div>}
              {row?.mode === "eat_out" && <div><b>Paying:</b> {row.pay_mode === "one_payer" ? "One person pays, split by household" : "Each household pays its own"}</div>}
              {row?.est_cost_cents != null && <div><b>Estimated cost:</b> ${(row.est_cost_cents / 100).toFixed(2)}</div>}
              <div><b>Eating:</b> {row?.eater_ids ? `${row.eater_ids.length} people` : "Everyone there"}</div>
              {row?.notes && <div><b>Notes:</b> {row.notes}</div>}
              <Link className="btn xs soft" style={{ alignSelf: "flex-start" }} href={`/t/${trip.id}/meal/${day}/${type}`}>Open the full meal</Link>
            </div>
          )}
        </div>
      ) : slot.enabled && (
        <div className="card flat" style={{ border: "2px dashed var(--dash)" }}>
          <div className="sub">Nobody has claimed this yet.</div>
          <Link className="btn xs soft" style={{ alignSelf: "flex-start" }} href={`/t/${trip.id}/meal/${day}/${type}`}>Claim it</Link>
        </div>
      )}
    </Sheet>
  );
}
