"use client";
import { useCallback, useEffect, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { COLOR_NAMES, pc } from "@/lib/colors.ts";
import { defaultWeight, fmtShares } from "@/lib/weights.ts";
import { ageOn, localToday } from "@/lib/dates.ts";
import type { FoodNote, Person } from "@/lib/trip.ts";
import { Avatar, Field, FoodNoteChip, IconPlus, IconTrash, Seg, Sheet } from "./ui.tsx";

export type HMember = Person & { notes: FoodNote[] };

export function useHousehold(householdId: string | null) {
  const [members, setMembers] = useState<HMember[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!householdId) return;
    const s = sb();
    const [h, hm] = await Promise.all([
      s.from("households").select("name").eq("id", householdId).maybeSingle(),
      s.from("household_members").select("people(*)").eq("household_id", householdId),
    ]);
    const people = (hm.data ?? []).map((r) => r.people as unknown as Person).filter(Boolean);
    const notes = people.length ? ((await s.from("food_notes").select("*").in("person_id", people.map((p) => p.id))).data ?? []) as FoodNote[] : [];
    people.sort((a, b) => (a.profile_id ? 0 : 1) - (b.profile_id ? 0 : 1) || a.name.localeCompare(b.name));
    setName(h.data?.name ?? "");
    setMembers(people.map((p) => ({ ...p, notes: notes.filter((n) => n.person_id === p.id) })));
    setLoading(false);
  }, [householdId]);
  useEffect(() => { load(); }, [load]);
  return { members, name, setName, loading, reload: load };
}

function describe(p: HMember, myPersonId: string | null, refDate: string) {
  if (p.id === myPersonId) return "You";
  const bits: string[] = [];
  if (p.birth_date) {
    const a = ageOn(p.birth_date, refDate);
    bits.push(a < 1 ? "Under 1" : `Age ${a}`);
  }
  bits.push(p.profile_id ? "Has an account" : "No account");
  return bits.join(" · ");
}

// Household card: members with shares, add/edit people without accounts
export function HouseholdCard({
  householdId, myPersonId, refDate, title, onChanged, weightOverrides,
}: {
  householdId: string; myPersonId: string | null; refDate?: string; title?: string;
  onChanged?: () => void; weightOverrides?: Map<string, number | null>;
}) {
  const { members, name, setName, reload } = useHousehold(householdId);
  const [editing, setEditing] = useState<HMember | "new" | null>(null);
  const [renaming, setRenaming] = useState(false);
  const ref = refDate ?? localToday();
  const weightOf = (p: HMember) => {
    const o = weightOverrides?.get(p.id);
    return o !== null && o !== undefined ? Number(o) : defaultWeight(p.birth_date, ref);
  };
  const total = members.reduce((s, p) => s + weightOf(p), 0);
  const changed = async () => { await reload(); onChanged?.(); };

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
          <button className="h-card" style={{ border: 0, background: "none", padding: 0, textAlign: "left" }} onClick={() => setRenaming(true)} aria-label="Rename household">
            {title ?? name}
          </button>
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
              <div className="sub">{describe(p, myPersonId, ref)}</div>
            </div>
            <span className={`chip ${w < 1 ? "butter" : ""}`}>{fmtShares(w)}</span>
          </button>
        );
      })}
      <button className="btn dashed" onClick={() => setEditing("new")}><IconPlus size={18} />Add someone without an account</button>
      <div className="sub">Kids under 1 count as 0 shares and ages 1 to 5 as half a share. Add birth dates so splits come out right.</div>

      <PersonSheet
        open={editing !== null}
        person={editing === "new" ? null : editing}
        householdId={householdId}
        isMe={editing !== "new" && editing?.id === myPersonId}
        onClose={() => setEditing(null)}
        onSaved={async () => { setEditing(null); await changed(); }}
      />
    </div>
  );
}

export function PersonSheet({
  open, person, householdId, isMe, onClose, onSaved,
}: { open: boolean; person: HMember | null; householdId: string; isMe: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [birth, setBirth] = useState("");
  const [color, setColor] = useState("sage");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = !person || isMe || !person.profile_id;

  useEffect(() => {
    if (!open) return;
    setName(person?.name ?? ""); setBirth(person?.birth_date ?? "");
    setColor(person?.color ?? COLOR_NAMES[Math.floor(Math.random() * COLOR_NAMES.length)]);
    setError(null);
  }, [open, person]);

  async function save() {
    if (!name.trim()) { setError("Add a name."); return; }
    setBusy(true); setError(null);
    try {
      const s = sb();
      if (person) {
        const { error } = await s.from("people").update({ name: name.trim(), birth_date: birth || null, color }).eq("id", person.id);
        if (error) throw error;
        if (isMe) await s.from("profiles").update({ display_name: name.trim(), color }).eq("id", person.profile_id!);
      } else {
        const { data: u } = await s.auth.getUser();
        const { data: p, error } = await s.from("people").insert({ name: name.trim(), birth_date: birth || null, color, created_by: u.user!.id }).select("id").single();
        if (error) throw error;
        const { error: e2 } = await s.from("household_members").insert({ household_id: householdId, person_id: p.id });
        if (e2) throw e2;
        // Add them to any trips this household is already on
        const { data: trips } = await s.from("trip_households").select("trip_id").eq("household_id", householdId);
        for (const t of trips ?? []) {
          await s.from("trip_people").insert({ trip_id: t.trip_id, person_id: p.id, household_id: householdId });
        }
      }
      onSaved();
    } catch (e) { setError(friendly(e)); } finally { setBusy(false); }
  }

  async function remove() {
    if (!person || person.profile_id) return;
    if (!confirm(`Remove ${person.name} from your household?`)) return;
    setBusy(true);
    const { error } = await sb().from("people").delete().eq("id", person.id);
    setBusy(false);
    if (error) setError(friendly(error)); else onSaved();
  }

  return (
    <Sheet open={open} onClose={onClose} title={person ? person.name : "Add someone"}>
      {editable ? (
        <div className="card">
          <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!person} /></Field>
          <Field label="Birth date (for kids' shares)"><input className="input" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} /></Field>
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
          <button className="btn" onClick={save} disabled={busy}>{person ? "Save" : "Add to household"}</button>
          {person && !person.profile_id && <button className="btn danger" onClick={remove} disabled={busy}><IconTrash size={18} />Remove</button>}
        </div>
      ) : (
        <div className="card"><div className="sub">{person?.name} has their own account, so they edit their own details.</div></div>
      )}
      {person && <FoodNotesEditor person={person} canEdit={editable} onChanged={onSaved} />}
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
  async function del(id: string) {
    await sb().from("food_notes").delete().eq("id", id);
    onChanged();
  }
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
