"use client";
import { useCallback, useEffect, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import { COLOR_NAMES, pc } from "@/lib/colors.ts";
import { defaultWeight, fmtShares } from "@/lib/weights.ts";
import { ageOn, localToday } from "@/lib/dates.ts";
import type { FoodNote, Person } from "@/lib/trip.ts";
import { Avatar, Field, FoodNoteChip, IconPlus, IconRepeat, IconTrash, IconUsers, Seg, Sheet, useToast } from "./ui.tsx";
import { AgeOrBirthday, ClearableInput } from "./fields.tsx";
import { fmtTime } from "@/lib/dates.ts";

export type HMember = Person & { notes: FoodNote[] };
type Pending = { id: string; person: Person };

export function useHousehold(householdId: string | null) {
  const [members, setMembers] = useState<HMember[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!householdId) return;
    const s = sb();
    const [h, ppl, req] = await Promise.all([
      s.from("households").select("name").eq("id", householdId).maybeSingle(),
      s.from("people").select("*").eq("household_id", householdId),
      s.from("household_requests").select("id, people!household_requests_person_id_fkey(*)").eq("household_id", householdId).eq("status", "pending"),
    ]);
    const people = (ppl.data ?? []) as Person[];
    const notes = people.length ? ((await s.from("food_notes").select("*").in("person_id", people.map((p) => p.id))).data ?? []) as FoodNote[] : [];
    people.sort((a, b) => (a.profile_id ? 0 : 1) - (b.profile_id ? 0 : 1) || a.name.localeCompare(b.name));
    setName(h.data?.name ?? "");
    setMembers(people.map((p) => ({ ...p, notes: notes.filter((n) => n.person_id === p.id) })));
    setPending(((req.data ?? []) as unknown as { id: string; people: Person }[]).map((r) => ({ id: r.id, person: r.people })));
    setLoading(false);
  }, [householdId]);
  useEffect(() => { load(); }, [load]);
  return { members, pending, name, setName, loading, reload: load };
}

function describe(p: HMember, myPersonId: string | null, refDate: string) {
  if (p.id === myPersonId) return "You";
  const bits: string[] = [];
  if (p.birth_date) { const a = ageOn(p.birth_date, refDate); bits.push(a < 1 ? "Under 1" : `Age ${a}`); }
  if (p.profile_id) bits.push("Has an account");
  else if (p.email) bits.push(`Invited as ${p.email}`);
  else bits.push("No account");
  return bits.join(" · ");
}

// A household: everyone with an account in it can manage it. It carries over to every trip.
export function HouseholdCard({ householdId, refDate, onChanged, weightOverrides }: {
  householdId: string; refDate?: string; onChanged?: () => void; weightOverrides?: Map<string, number | null>;
}) {
  const { personId } = useAuth();
  const { members, pending, name, setName, reload } = useHousehold(householdId);
  const [editing, setEditing] = useState<HMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { toast, toastNode } = useToast();
  const ref = refDate ?? localToday();
  const weightOf = (p: HMember) => {
    const o = weightOverrides?.get(p.id);
    return o !== null && o !== undefined ? Number(o) : defaultWeight(p.birth_date, ref);
  };
  const total = members.reduce((s, p) => s + weightOf(p), 0);
  const changed = async (msg?: string) => { await reload(); onChanged?.(); if (msg) toast(msg); };

  async function saveName() {
    setRenaming(false);
    if (name.trim()) await sb().from("households").update({ name: name.trim() }).eq("id", householdId);
    onChanged?.();
  }

  return (
    <div className="card">
      <div className="between">
        {renaming ? (
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && saveName()} aria-label="Household name" />
        ) : (
          <button className="h-card" style={{ border: 0, background: "none", padding: 0, textAlign: "left" }} onClick={() => setRenaming(true)} aria-label="Rename household">{name}</button>
        )}
        <span className="sub" style={{ whiteSpace: "nowrap" }}>{fmtShares(total)}</span>
      </div>
      {members.map((p) => {
        const w = weightOf(p);
        return (
          <button key={p.id} className="row" style={{ minHeight: 48, border: 0, background: "none", padding: 0, textAlign: "left", width: "100%" }} onClick={() => setEditing(p)}>
            <Avatar name={p.name} color={p.color} size={32} />
            <div className="grow">
              <div className="strong">{p.name}</div>
              <div className="sub">{describe(p, personId, ref)}</div>
            </div>
            <span className={`chip ${w < 1 ? "butter" : ""}`}>{fmtShares(w)}</span>
          </button>
        );
      })}
      {pending.map((r) => (
        <div key={r.id} className="row" style={{ minHeight: 44, opacity: 0.75 }}>
          <Avatar name={r.person.name} color={r.person.color} size={32} />
          <div className="grow"><div className="strong">{r.person.name}</div><div className="sub">Asked to join · waiting for them</div></div>
        </div>
      ))}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm dashed" onClick={() => setAdding(true)}><IconPlus size={18} />Add someone</button>
        <button className="btn sm dashed" onClick={() => setClaiming(true)}><IconUsers size={18} />From your trips</button>
      </div>
      <div className="sub">Everyone with an account in your household can manage it. Add an email to invite someone to the app. Kids under 1 count as 0 shares, ages 1 to 5 as half.</div>

      <PersonSheet open={!!editing} person={editing} isMe={editing?.id === personId} onClose={() => setEditing(null)} onSaved={async (msg) => { setEditing(null); await changed(msg); }} />
      <AddPersonSheet open={adding} onClose={() => setAdding(false)} onDone={async (msg) => { setAdding(false); await changed(msg); }} />
      <ClaimSheet open={claiming} householdId={householdId} onClose={() => setClaiming(false)} onDone={async (msg) => { setClaiming(false); await changed(msg); }} />
      {toastNode}
    </div>
  );
}

function AddPersonSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [kid, setKid] = useState(false);
  const [birth, setBirth] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setName(""); setEmail(""); setKid(false); setBirth(""); setError(null); } }, [open]);

  async function save() {
    if (!name.trim()) { setError("Add a name."); return; }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) { setError("That email doesn't look right."); return; }
    setBusy(true); setError(null);
    const { data, error } = await sb().rpc("add_to_household", { p_name: name.trim(), p_email: kid ? null : email.trim() || null, p_birth: birth || null });
    setBusy(false);
    if (error) { setError(friendly(error)); return; }
    onDone(data === "requested" ? `${name.trim()} already has an account, so we asked them to join` : data === "already" ? "Already in your household" : `${name.trim()} added`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add to your household">
      <div className="card">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Seg value={kid ? "kid" : "adult"} onChange={(v) => setKid(v === "kid")} options={[{ value: "adult", label: "Adult" }, { value: "kid", label: "Child" }]} />
        {kid ? (
          <AgeOrBirthday value={birth} onChange={setBirth} />
        ) : (
          <Field label="Email (optional)"><ClearableInput type="email" inputMode="email" label="Email" placeholder="Invites them to the app" value={email} onChange={setEmail} /></Field>
        )}
        <div className="sub">{kid ? "Kids don't need an account. They come along on your trips." : "With an email, they'll land in your household when they sign up. If they already have an account, we'll ask them first."}</div>
        {error && <div className="err">{error}</div>}
        <button className="btn" onClick={save} disabled={busy}>{busy ? "Adding…" : "Add to household"}</button>
      </div>
    </Sheet>
  );
}

// People from your trips who could be in your household
function ClaimSheet({ open, householdId, onClose, onDone }: { open: boolean; householdId: string; onClose: () => void; onDone: (msg: string) => void }) {
  const { personId } = useAuth();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !personId) return;
    (async () => {
      const s = sb();
      const { data: myTrips } = await s.from("trip_people").select("trip_id").eq("person_id", personId);
      const ids = (myTrips ?? []).map((t) => t.trip_id);
      const { data } = ids.length ? await s.from("trip_people").select("people!trip_people_person_id_fkey(*)").in("trip_id", ids) : { data: [] };
      const map = new Map<string, Person>();
      for (const r of (data ?? []) as unknown as { people: Person }[]) if (r.people.household_id !== householdId && r.people.id !== personId) map.set(r.people.id, r.people);
      setPeople([...map.values()].sort((a, b) => a.name.localeCompare(b.name)));
    })();
  }, [open, personId, householdId]);

  async function claim(p: Person) {
    setBusy(p.id);
    const { error } = p.profile_id ? await sb().rpc("request_household", { p_person: p.id }) : await sb().rpc("claim_person", { p_person: p.id });
    setBusy(null);
    if (error) alert(friendly(error)); else onDone(p.profile_id ? `Asked ${p.name} to join your household` : `${p.name} is in your household`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="From your trips">
      <div className="card">
        <div className="sub">People without an account join right away. People with an account get a request they can accept.</div>
        {people === null && <div className="sub">Loading…</div>}
        {people?.length === 0 && <div className="sub">Nobody else on your trips yet.</div>}
        {people?.map((p) => (
          <div key={p.id} className="row" style={{ minHeight: 48 }}>
            <Avatar name={p.name} color={p.color} size={32} />
            <div className="grow"><div className="strong">{p.name}</div><div className="sub">{p.profile_id ? "Has an account" : p.household_id ? "In another household" : "No household yet"}</div></div>
            <button className="btn xs soft" disabled={busy === p.id} onClick={() => claim(p)}>{p.profile_id ? "Ask" : "Add"}</button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

export function PersonSheet({ open, person, isMe, onClose, onSaved }: {
  open: boolean; person: HMember | null; isMe: boolean; onClose: () => void; onSaved: (msg?: string) => void;
}) {
  const [name, setName] = useState("");
  const [birth, setBirth] = useState("");
  const [email, setEmail] = useState("");
  const [color, setColor] = useState("sage");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = !!person && (isMe || !person.profile_id);

  useEffect(() => {
    if (!open || !person) return;
    setName(person.name); setBirth(person.birth_date ?? ""); setEmail(person.email ?? ""); setColor(person.color); setError(null);
  }, [open, person]);
  if (!person) return null;

  async function save() {
    if (!name.trim()) { setError("Add a name."); return; }
    if (!person!.profile_id && email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) { setError("That email doesn't look right."); return; }
    setBusy(true); setError(null);
    const s = sb();
    const patch: Record<string, unknown> = { name: name.trim(), birth_date: birth || null, color };
    if (!person!.profile_id) patch.email = email.trim().toLowerCase() || null;
    const { error } = await s.from("people").update(patch).eq("id", person!.id);
    if (!error && isMe) await s.from("profiles").update({ display_name: name.trim(), color }).eq("id", person!.profile_id!);
    setBusy(false);
    if (error) setError(friendly(error));
    else onSaved(!person!.profile_id && email.trim() && email.trim().toLowerCase() !== (person!.email ?? "") ? `Saved. ${name.trim()} will land here when they sign up with that email.` : "Saved");
  }

  async function remove() {
    if (!confirm(isMe ? "Leave this household? You'll get a household of your own." : `Take ${person!.name} out of your household?`)) return;
    setBusy(true);
    const { error } = await sb().rpc("remove_from_household", { p_person: person!.id });
    setBusy(false);
    if (error) setError(friendly(error)); else onSaved(isMe ? "You left the household" : `${person!.name} removed`);
  }

  return (
    <Sheet open={open} onClose={onClose} title={person.name}>
      {editable ? (
        <div className="card">
          <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          {!person.profile_id && (
            <Field label="Email (optional)"><ClearableInput type="email" inputMode="email" label="Email" placeholder="Invites them to the app" value={email} onChange={setEmail} /></Field>
          )}
          <AgeOrBirthday value={birth} onChange={setBirth} />
          <div className="field">
            <span className="label">Color</span>
            <div className="wrap">
              {COLOR_NAMES.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={c === color} onClick={() => setColor(c)}
                  style={{ width: 36, height: 36, borderRadius: 18, border: 0, background: pc(c).bg, boxShadow: `inset 0 0 0 ${c === color ? 4 : 2}px ${pc(c).ring}` }} />
              ))}
            </div>
          </div>
          {error && <div className="err">{error}</div>}
          <button className="btn" onClick={save} disabled={busy}>Save</button>
        </div>
      ) : (
        <div className="card"><div className="sub">{person.name} has their own account, so they edit their own details.</div></div>
      )}
      <FoodNotesEditor person={person} canEdit={editable} onChanged={() => onSaved()} />
      <NapsEditor person={person} canEdit={editable} />
      {(isMe || !person.profile_id) && <button className="btn danger" onClick={remove} disabled={busy}><IconTrash size={18} />{isMe ? "Leave household" : "Remove from household"}</button>}
    </Sheet>
  );
}

export function FoodNotesEditor({ person, canEdit, onChanged }: { person: HMember; canEdit: boolean; onChanged: () => void }) {
  const [kind, setKind] = useState<"allergy" | "aversion" | "diet">("allergy");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!note.trim()) return;
    setBusy(true);
    await sb().from("food_notes").insert({ person_id: person.id, kind, note: note.trim() });
    setNote(""); setBusy(false); onChanged();
  }
  async function del(id: string) { await sb().from("food_notes").delete().eq("id", id); onChanged(); }
  return (
    <div className="card">
      <div className="h-card">Food notes</div>
      <div className="wrap">
        {person.notes.length === 0 && <span className="sub">None yet</span>}
        {person.notes.map((n) => (
          <span key={n.id} className="row" style={{ gap: 2 }}>
            <FoodNoteChip name={person.name} color={person.color} note={n.note} />
            {canEdit && <button className="chip" aria-label={`Remove ${n.note}`} onClick={() => del(n.id)}>×</button>}
          </span>
        ))}
      </div>
      {canEdit && (
        <>
          <Seg value={kind} onChange={setKind} options={[{ value: "allergy", label: "Allergy" }, { value: "aversion", label: "Won't eat" }, { value: "diet", label: "Diet" }]} />
          <div className="row">
            <input className="input" placeholder={kind === "allergy" ? "peanut allergy" : kind === "aversion" ? "no mushrooms" : "vegetarian"} value={note}
              onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <button className="btn xs" style={{ height: 46 }} onClick={add} disabled={busy || !note.trim()}>Add</button>
          </div>
          <div className="sub">Shows on every meal they eat. Only people on the same trip can see it.</div>
        </>
      )}
    </div>
  );
}

type PBlock = { id: string; title: string; start_time: string; end_time: string };

// Naps and quiet times belong to the person and show on every trip they're on
export function NapsEditor({ person, canEdit }: { person: HMember; canEdit: boolean }) {
  const [blocks, setBlocks] = useState<PBlock[]>([]);
  const [title, setTitle] = useState("Nap");
  const [start, setStart] = useState("13:00");
  const [end, setEnd] = useState("15:00");
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    const { data } = await sb().from("person_blocks").select("id, title, start_time, end_time").eq("person_id", person.id).order("start_time");
    setBlocks((data ?? []) as PBlock[]);
  }, [person.id]);
  useEffect(() => { load(); }, [load]);

  async function add() {
    const { data: u } = await sb().auth.getUser();
    const { error } = await sb().from("person_blocks").insert({ person_id: person.id, title: title.trim() || "Quiet time", start_time: start, end_time: end, created_by: u.user?.id });
    if (error) { alert(friendly(error)); return; }
    setAdding(false); setTitle("Nap"); load();
  }
  async function remove(id: string) { await sb().from("person_blocks").delete().eq("id", id); load(); }

  if (!canEdit && blocks.length === 0) return null;
  return (
    <div className="card">
      <div className="h-card">Naps and quiet time</div>
      {blocks.length === 0 && !adding && <div className="sub">None yet. These show on the calendar every day of every trip, so plans work around them.</div>}
      {blocks.map((b) => (
        <div key={b.id} className="row" style={{ background: "var(--butter)", borderRadius: 14, padding: "8px 8px 8px 12px", gap: 8 }}>
          <IconRepeat size={17} color="#6A5100" width={2} />
          <div className="grow"><div className="strong">{b.title}</div><div className="small" style={{ color: "var(--butter-ink)", fontWeight: 600 }}>{fmtTime(b.start_time)} to {fmtTime(b.end_time)} · every day</div></div>
          {canEdit && <button className="cal-nav" style={{ background: "transparent" }} aria-label={`Remove ${b.title}`} onClick={() => remove(b.id)}><IconTrash size={17} color="#6A5100" /></button>}
        </div>
      ))}
      {canEdit && (adding ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Field label="What is it"><ClearableInput label="Name" value={title} onChange={setTitle} placeholder="Nap" /></Field>
          <div className="grid2">
            <Field label="From"><input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="To"><input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={add}>Add</button>
            <button className="btn sm ghost" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : <button className="btn dashed" onClick={() => setAdding(true)}><IconPlus size={18} />Add a nap or quiet time</button>)}
    </div>
  );
}
