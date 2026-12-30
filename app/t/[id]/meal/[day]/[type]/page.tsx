"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { presentAt } from "@/lib/trip.ts";
import { MEAL_TYPES, slotsForDay, type MealRow, type MealType } from "@/lib/meals.ts";
import { dayLong, fmtTime, monthDay, tsTime } from "@/lib/dates.ts";
import { pc } from "@/lib/colors.ts";
import { Avatar, Field, FoodNoteChip, IconLink, IconX, IconPlus, IconTrash, Seg, Sheet, Spinner, TopBar, useToast } from "@/components/ui.tsx";
import { VoteButton } from "@/components/social.tsx";

type Mode = "cook" | "order" | "eat_out";
type Ing = { id?: string; name: string; amount: string; unit: string };

export default function MealPage() {
  const { data, reload } = useTripCtx();
  const { day, type } = useParams<{ day: string; type: MealType }>();
  const router = useRouter();
  const params = useSearchParams();
  const { toast, toastNode } = useToast();
  const { trip } = data;

  const slot = useMemo(() => slotsForDay(day, trip.meal_defaults, data.meals).find((s) => s.type === type), [day, type, trip.meal_defaults, data.meals]);
  const row = slot?.row ?? null;
  const owner = row?.owner_person_id ? data.byId.get(row.owner_person_id) ?? null : null;
  const isOwner = !!owner && owner.id === data.myPersonId;
  const claimed = !!owner;
  const canEdit = !claimed || isOwner || data.isOrganizer || (owner && owner.household_id === data.me?.household_id);

  const [mode, setMode] = useState<Mode>((params.get("mode") as Mode) || row?.mode || "cook");
  const [title, setTitle] = useState("");
  const [ownerId, setOwnerId] = useState<string>(data.myPersonId ?? "");
  const [eaters, setEaters] = useState<string[] | null>(null);
  const [recipeUrl, setRecipeUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [cost, setCost] = useState("");
  const [rest, setRest] = useState({ name: "", address: "", url: "", menu: "", hours: "", how: "", fulfillment: "pickup" as "pickup" | "delivery" });
  const [payMode, setPayMode] = useState<"each_household" | "one_payer">("each_household");
  const [ings, setIngs] = useState<Ing[]>([]);
  const [otherIngs, setOtherIngs] = useState<{ name: string; meal: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Load the meal's details and the trip's other ingredients (to show what combines)
  useEffect(() => {
    (async () => {
      setMode((params.get("mode") as Mode) || row?.mode || "cook");
      setTitle(row?.title ?? "");
      setOwnerId(row?.owner_person_id ?? data.myPersonId ?? "");
      setEaters(row?.eater_ids ?? null);
      setRecipeUrl(row?.recipe_url ?? "");
      setNotes(row?.notes ?? "");
      setCost(row?.est_cost_cents ? String(row.est_cost_cents / 100) : "");
      setRest({
        name: row?.restaurant_name ?? "", address: row?.restaurant_address ?? "", url: row?.restaurant_url ?? "",
        menu: row?.menu_url ?? "", hours: row?.restaurant_hours ?? "", how: row?.order_how ?? "", fulfillment: row?.order_fulfillment ?? "pickup",
      });
      setPayMode(row?.pay_mode ?? "each_household");
      const all = (await sb().from("meal_ingredients").select("id, name, amount, unit, meal_id").eq("trip_id", trip.id)).data ?? [];
      const mine = row ? all.filter((i) => i.meal_id === row.id) : [];
      setIngs(mine.map((i) => ({ id: i.id, name: i.name, amount: i.amount != null ? String(i.amount) : "", unit: i.unit ?? "" })));
      const mealNames = new Map(data.meals.map((m) => [m.id, m.title || `${dayLong(m.day)} ${m.meal_type}`]));
      setOtherIngs(all.filter((i) => !row || i.meal_id !== row.id).map((i) => ({ name: i.name.trim().toLowerCase(), meal: mealNames.get(i.meal_id) ?? "another meal" })));
      setLoaded(true);
    })();
  }, [row?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!slot || !MEAL_TYPES.includes(type)) {
    return <main className="page"><TopBar back={`/t/${trip.id}`} title="Meal not found" /></main>;
  }
  if (!loaded) return <main className="page"><Spinner /></main>;

  const mealAt = `${day}T${slot.time}:00`;
  const present = data.members.filter((m) => presentAt(m, mealAt));
  const eaterIds = eaters ?? present.map((m) => m.id);
  const eating = data.members.filter((m) => eaterIds.includes(m.id));
  const leavingSoon = data.members.filter((m) => m.leave_at?.startsWith(day) && eaterIds.includes(m.id));
  const notEating = data.members.filter((m) => !eaterIds.includes(m.id));
  const foodNotes = eating.flatMap((m) => m.notes.map((n) => ({ m, n })));
  const title0 = `${dayLong(day)} ${slot.name.toLowerCase()}`;
  const owners = data.isOrganizer ? data.members.filter((m) => m.weight > 0 || m.profile_id) : data.members.filter((m) => m.household_id === data.me?.household_id);

  function toggleEater(id: string) {
    const base = eaters ?? present.map((m) => m.id);
    setEaters(base.includes(id) ? base.filter((x) => x !== id) : [...base, id]);
  }

  async function save(claim: boolean) {
    setBusy(true);
    try {
      const s = sb();
      // Don't overwrite someone who claimed it a moment ago
      const { data: fresh } = await s.from("meals").select("owner_person_id").eq("trip_id", trip.id).eq("day", day).eq("meal_type", type).maybeSingle();
      if (claim && fresh?.owner_person_id && fresh.owner_person_id !== ownerId && !data.isOrganizer) {
        const who = data.byId.get(fresh.owner_person_id)?.name ?? "Someone";
        throw new Error(`${who} just claimed this meal.`);
      }
      const owner = data.byId.get(ownerId);
      const payload: Partial<MealRow> & { trip_id: string; day: string; meal_type: MealType; updated_at: string } = {
        trip_id: trip.id, day, meal_type: type, updated_at: new Date().toISOString(),
        mode, title: title.trim() || null,
        owner_person_id: ownerId || null, owner_household_id: owner?.household_id ?? null,
        eater_ids: eaters, recipe_url: recipeUrl.trim() || null, notes: notes.trim() || null,
        est_cost_cents: cost ? Math.round(parseFloat(cost) * 100) : null,
        restaurant_name: rest.name.trim() || null, restaurant_address: rest.address.trim() || null,
        restaurant_url: rest.url.trim() || null, menu_url: rest.menu.trim() || null, restaurant_hours: rest.hours.trim() || null,
        order_how: rest.how.trim() || null, order_fulfillment: mode === "order" ? rest.fulfillment : null,
        pay_mode: payMode,
      };
      const { data: saved, error } = await s.from("meals").upsert(payload, { onConflict: "trip_id,day,meal_type" }).select("id").single();
      if (error) throw error;
      // Replace this meal's ingredients
      await s.from("meal_ingredients").delete().eq("meal_id", saved.id);
      const clean = mode === "cook" ? ings.filter((i) => i.name.trim()) : [];
      if (clean.length) {
        const { error: e2 } = await s.from("meal_ingredients").insert(clean.map((i) => ({
          meal_id: saved.id, trip_id: trip.id, name: i.name.trim(),
          amount: i.amount ? parseFloat(i.amount) : null, unit: i.unit.trim() || null,
        })));
        if (e2) throw e2;
      }
      await reload();
      toast(claim && !row?.owner_person_id ? "Claimed. Thanks for pitching in." : "Saved");
      if (claim && !row?.owner_person_id) setTimeout(() => router.push(`/t/${trip.id}?day=${day}`), 700);
    } catch (e) {
      toast(friendly(e));
    } finally { setBusy(false); }
  }

  async function unclaim() {
    if (!row || !confirm("Give up this meal? It goes back to open, and its ingredients come off the list.")) return;
    setBusy(true);
    await sb().from("meal_ingredients").delete().eq("meal_id", row.id);
    await sb().from("meals").update({ owner_person_id: null, owner_household_id: null, mode: null, title: null, recipe_url: null, est_cost_cents: null }).eq("id", row.id);
    await reload(); setBusy(false); toast("It's open again");
  }

  async function setCleanup(personId: string | null) {
    setBusy(true);
    const { error } = await sb().from("meals").upsert({ trip_id: trip.id, day, meal_type: type, cleanup_person_id: personId, updated_at: new Date().toISOString() }, { onConflict: "trip_id,day,meal_type" });
    await reload(); setBusy(false);
    if (error) toast(friendly(error));
  }

  const cleanup = row?.cleanup_person_id ? data.byId.get(row.cleanup_person_id) : null;
  const subBits = [`${trip.name} · ${monthDay(day)} · ${fmtTime(slot.time)}`];

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}?day=${day}`} title={`${dayLong(day)} ${slot.name.toLowerCase()}`} sub={subBits.join("")}
        right={(isOwner || data.isOrganizer || !claimed) && <button className="btn xs ghost" onClick={() => setChangeOpen(true)}>Change</button>} />
      <div className="stack s9" style={{ gap: 11 }}>
        {claimed && (
          <div className="card soft" style={{ background: pc(owner!.color).bg }}>
            <Avatar name={owner!.name} color={owner!.color} size={32} ring={pc(owner!.color).bg} />
            <div className="grow" style={{ color: pc(owner!.color).ink, fontWeight: 700 }}>
              {isOwner ? "You've got this one" : `${owner!.name} has this one`}
            </div>
            {(isOwner || data.isOrganizer) && <button className="btn xs ghost" onClick={unclaim} disabled={busy}>Give it up</button>}
          </div>
        )}

        {!claimed && data.mealProposals.some((p) => p.status === "proposed" && p.day === day && p.meal_type === type) && (
          <div className="card">
            <div className="h-item">Proposed for this meal</div>
            {data.mealProposals.filter((p) => p.status === "proposed" && p.day === day && p.meal_type === type).map((p) => {
              const idea = data.ideas.find((i) => i.id === p.idea_id);
              const by = p.suggested_by ? data.byId.get(p.suggested_by) : null;
              return (
                <div key={p.id} className="row" style={{ minHeight: 48 }}>
                  {by && <Avatar name={by.name} color={by.color} size={30} />}
                  <Link href={`/t/${trip.id}/ideas/${p.idea_id}`} className="grow" style={{ color: "var(--ink)", textDecoration: "none" }}>
                    <div className="strong">{idea?.title ?? "Restaurant"}</div>
                    <div className="sub">Eat out{by ? ` · ${by.name} would own it` : ""}</div>
                  </Link>
                  <VoteButton type="meal" id={p.id} label={idea?.title ?? "this restaurant"} compact />
                  {data.isOrganizer && <button className="btn xs" onClick={async () => {
                    const { error } = await sb().rpc("lock_meal_proposal", { p_proposal: p.id });
                    if (error) toast(friendly(error)); else { await reload(); toast("Locked in"); }
                  }}>Lock in</button>}
                </div>
              );
            })}
            <div className="sub">Or claim it yourself below.</div>
          </div>
        )}

        {canEdit && (
          <Seg value={mode} onChange={setMode} options={[{ value: "cook", label: "Cook" }, { value: "order", label: "Order in" }, { value: "eat_out", label: "Eat out" }]} />
        )}

        <div className="card">
          <Field label={mode === "eat_out" ? "Where are we going?" : "What's on the menu?"}>
            <input className="input" placeholder={mode === "cook" ? "Taco night" : mode === "order" ? "Pizza" : "Smokehouse BBQ"} value={mode === "eat_out" ? rest.name : title}
              onChange={(e) => mode === "eat_out" ? (setRest({ ...rest, name: e.target.value }), setTitle(e.target.value)) : setTitle(e.target.value)} disabled={!canEdit} />
          </Field>
          {owners.length > 1 && canEdit && (
            <Field label="Who's handling it">
              <select className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                {owners.map((m) => <option key={m.id} value={m.id}>{m.id === data.myPersonId ? `${m.name} (you)` : m.name}</option>)}
              </select>
            </Field>
          )}
        </div>

        <div className="card">
          <div className="between">
            <div className="h-item">Who's eating</div>
            <span className="sub" style={{ fontWeight: 600 }}>
              {eating.length} of {data.members.length}
              {leavingSoon.length > 0 && ` · ${leavingSoon[0].name} leaves at ${fmtTime(tsTime(leavingSoon[0].leave_at))}`}
            </span>
          </div>
          <div className="wrap" style={{ gap: 5 }}>
            {data.members.map((m) => {
              const on = eaterIds.includes(m.id);
              return (
                <button key={m.id} onClick={() => canEdit && toggleEater(m.id)} aria-pressed={on} aria-label={`${m.name}${on ? " eating" : " not eating"}`}
                  style={{ border: 0, background: "none", padding: 2, opacity: on ? 1 : 0.35 }}>
                  <Avatar name={m.name} color={m.color} size={32} />
                </button>
              );
            })}
          </div>
          {notEating.length > 0 && <div className="sub">Not eating: {notEating.map((m) => m.name).join(", ")}{canEdit ? ". Tap someone to change." : ""}</div>}
        </div>

        {foodNotes.length > 0 && (
          <div className="card">
            <div className="h-item">Food notes</div>
            <div className="wrap">{foodNotes.map(({ m, n }) => <FoodNoteChip key={n.id} name={m.name} color={m.color} note={n.note} />)}</div>
          </div>
        )}

        {mode === "cook" && (
          <div className="card">
            <div className="h-item">Recipe</div>
            <label className="input-row">
              <IconLink size={18} color="#5C675E" />
              <input aria-label="Recipe link" type="url" inputMode="url" placeholder="Paste a recipe link (optional)" value={recipeUrl} onChange={(e) => setRecipeUrl(e.target.value)} disabled={!canEdit} />
              {recipeUrl && canEdit && <button type="button" className="clear-x" style={{ position: "static", transform: "none", width: 30, height: 30 }} aria-label="Clear recipe link" onClick={() => setRecipeUrl("")}><IconX size={16} /></button>}
            </label>
            <div className="list">
              {ings.map((ing, i) => {
                const match = otherIngs.find((o) => o.name === ing.name.trim().toLowerCase());
                return (
                  <div key={i} className="li" style={{ gap: 6, alignItems: "flex-start", paddingTop: 6, paddingBottom: 6 }}>
                    <div className="grow" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <input className="input" style={{ height: 40 }} placeholder="Ingredient" value={ing.name} disabled={!canEdit}
                        onChange={(e) => setIngs(ings.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      {match && <span className="small" style={{ color: "var(--sage-ink)", fontWeight: 600 }}>Combines with {match.meal}</span>}
                    </div>
                    <input className="input" style={{ height: 40, width: 64 }} inputMode="decimal" placeholder="2" value={ing.amount} disabled={!canEdit}
                      onChange={(e) => setIngs(ings.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} aria-label="Amount" />
                    <input className="input" style={{ height: 40, width: 72 }} placeholder="cups" value={ing.unit} disabled={!canEdit}
                      onChange={(e) => setIngs(ings.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))} aria-label="Unit" />
                    {canEdit && <button className="back" style={{ width: 36, height: 40, border: 0, background: "none" }} aria-label="Remove ingredient" onClick={() => setIngs(ings.filter((_, j) => j !== i))}><IconTrash size={17} color="#5C675E" /></button>}
                  </div>
                );
              })}
            </div>
            {canEdit && <button className="btn dashed" onClick={() => setIngs([...ings, { name: "", amount: "", unit: "" }])}><IconPlus size={18} />Add ingredient</button>}
            <div className="sub">Ingredients go on the trip's shared grocery list.</div>
          </div>
        )}

        {mode === "order" && (
          <div className="card">
            <div className="h-item">Ordering</div>
            <Field label="How to order (link or phone)"><input className="input" value={rest.how} onChange={(e) => setRest({ ...rest, how: e.target.value })} disabled={!canEdit} /></Field>
            <Seg value={rest.fulfillment} onChange={(v) => setRest({ ...rest, fulfillment: v })} options={[{ value: "pickup", label: "Pickup" }, { value: "delivery", label: "Delivery" }]} />
          </div>
        )}

        {mode === "eat_out" && (
          <div className="card">
            <div className="h-item">Restaurant</div>
            <Field label="Address"><input className="input" value={rest.address} onChange={(e) => setRest({ ...rest, address: e.target.value })} disabled={!canEdit} /></Field>
            <div className="grid2">
              <Field label="Website"><input className="input" value={rest.url} onChange={(e) => setRest({ ...rest, url: e.target.value })} disabled={!canEdit} /></Field>
              <Field label="Menu link"><input className="input" value={rest.menu} onChange={(e) => setRest({ ...rest, menu: e.target.value })} disabled={!canEdit} /></Field>
            </div>
            <Field label="Hours"><input className="input" placeholder="11 AM to 9 PM" value={rest.hours} onChange={(e) => setRest({ ...rest, hours: e.target.value })} disabled={!canEdit} /></Field>
            <div className="label">How it's paid</div>
            <Seg value={payMode} onChange={setPayMode} options={[{ value: "each_household", label: "Each household" }, { value: "one_payer", label: "One payer" }]} />
            <div className="sub">{payMode === "each_household" ? "Each household pays its own bill. Nothing goes on the trip balances." : "One person pays and logs it as an expense, split by household."}</div>
            {payMode === "one_payer" && row?.id && (
              <Link className="btn soft" href={`/t/${trip.id}/expense/new?meal=${row.id}&title=${encodeURIComponent(rest.name || row.restaurant_name || row.title || "Dinner out")}&exclude=${data.members.filter((m) => !eaterIds.includes(m.id)).map((m) => m.id).join(",")}`}>
                Log the bill
              </Link>
            )}
          </div>
        )}

        <div className="card">
          <div className="grid2">
            <Field label="Estimated cost ($)"><input className="input" inputMode="decimal" placeholder="38" value={cost} onChange={(e) => setCost(e.target.value)} disabled={!canEdit} /></Field>
          </div>
          <Field label="Notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} placeholder="Anything the group should know" /></Field>
        </div>

        <div className="card">
          <div className="row" style={{ gap: 12 }}>
            {cleanup ? <Avatar name={cleanup.name} color={cleanup.color} size={36} /> : <span style={{ width: 36, height: 36, flex: "none", borderRadius: 18, border: "2px dashed var(--dash)" }} />}
            <div className="grow">
              <div className="h-item">Cleanup</div>
              <div className="sub">{cleanup ? `${cleanup.id === data.myPersonId ? "You've" : cleanup.name + " has"} got cleanup` : "Nobody yet · anyone can claim it"}</div>
            </div>
            {!cleanup && <button className="btn xs soft" style={{ height: 44 }} onClick={() => setCleanup(data.myPersonId)} disabled={busy}>I'll clean up</button>}
            {cleanup?.id === data.myPersonId && <button className="btn xs ghost" style={{ height: 44 }} onClick={() => setCleanup(null)} disabled={busy}>Drop it</button>}
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="dock">
          <button className="btn" onClick={() => save(true)} disabled={busy}>
            {busy ? "Saving…" : claimed ? "Save changes" : `Claim ${title0}`}
          </button>
        </div>
      )}
      <ChangeMealSheet open={changeOpen} onClose={() => setChangeOpen(false)} day={day} type={type} defaultTime={trip.meal_defaults[type].time}
        currentTime={slot.time} currentLabel={row?.label ?? ""} onDone={async (msg) => { setChangeOpen(false); await reload(); toast(msg); }} />
      {toastNode}
    </main>
  );
}

// Move, rename or skip this meal for one day
function ChangeMealSheet({ open, onClose, day, type, defaultTime, currentTime, currentLabel, onDone }: {
  open: boolean; onClose: () => void; day: string; type: MealType; defaultTime: string; currentTime: string; currentLabel: string; onDone: (msg: string) => void;
}) {
  const { data } = useTripCtx();
  const [time, setTime] = useState(currentTime);
  const [label, setLabel] = useState(currentLabel);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setTime(currentTime); setLabel(currentLabel); } }, [open, currentTime, currentLabel]);
  async function apply(patch: Record<string, unknown>, msg: string) {
    setBusy(true);
    const { error } = await sb().from("meals").upsert({ trip_id: data.trip.id, day, meal_type: type, updated_at: new Date().toISOString(), ...patch }, { onConflict: "trip_id,day,meal_type" });
    setBusy(false);
    if (error) alert(friendly(error)); else onDone(msg);
  }
  return (
    <Sheet open={open} onClose={onClose} title={`Change ${dayLong(day)} ${type}`}>
      <div className="card">
        <Field label="Name"><input className="input" placeholder={type.charAt(0).toUpperCase() + type.slice(1)} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Time"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <div className="sub">Default is {fmtTime(defaultTime)}. This only changes {dayLong(day)}.</div>
        <button className="btn" disabled={busy} onClick={() => apply({ time: time === defaultTime ? null : time, label: label.trim() || null, enabled: true }, "Meal updated")}>Save change</button>
      </div>
      <button className="btn danger" disabled={busy} onClick={() => apply({ enabled: false }, `${type.charAt(0).toUpperCase() + type.slice(1)} skipped on ${dayLong(day)}`)}>Skip it this day</button>
      <div className="sub center">Everyone eating will see the change on Today.</div>
    </Sheet>
  );
}

