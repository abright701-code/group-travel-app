"use client";
import { useEffect, useMemo, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import type { Person } from "@/lib/trip.ts";
import { Avatar, IconCheck, IconPlus, IconTrash } from "./ui.tsx";

type Row = { name: string; email: string; birth: string; kid: boolean };
type KnownGroup = { key: string; name: string; people: Person[] };
const blank = (): Row => ({ name: "", email: "", birth: "", kid: false });

// Load people you've traveled with or have in your household, grouped by household
export function useKnownPeople(excludeIds: Set<string>) {
  const { personId } = useAuth();
  const [groups, setGroups] = useState<KnownGroup[] | null>(null);
  useEffect(() => {
    if (!personId) return;
    (async () => {
      const s = sb();
      const { data: me } = await s.from("people").select("household_id").eq("id", personId).single();
      const { data: myTrips } = await s.from("trip_people").select("trip_id").eq("person_id", personId);
      const tripIds = (myTrips ?? []).map((t) => t.trip_id);
      const [mates, household, mine] = await Promise.all([
        tripIds.length ? s.from("trip_people").select("people!trip_people_person_id_fkey(*)").in("trip_id", tripIds).neq("status", "declined") : Promise.resolve({ data: [] }),
        me?.household_id ? s.from("people").select("*").eq("household_id", me.household_id) : Promise.resolve({ data: [] }),
        s.from("people").select("*").is("profile_id", null).eq("created_by", (await s.auth.getUser()).data.user!.id),
      ]);
      const all = new Map<string, Person>();
      for (const r of (mates.data ?? []) as unknown as { people: Person }[]) all.set(r.people.id, r.people);
      for (const p of (household.data ?? []) as Person[]) all.set(p.id, p);
      for (const p of (mine.data ?? []) as Person[]) all.set(p.id, p);
      all.delete(personId);
      const people = [...all.values()].filter((p) => !excludeIds.has(p.id));
      const hIds = [...new Set(people.map((p) => p.household_id).filter(Boolean))] as string[];
      const names = new Map<string, string>();
      if (hIds.length) for (const h of (await s.from("households").select("id, name").in("id", hIds)).data ?? []) names.set(h.id, h.name);
      const byKey = new Map<string, KnownGroup>();
      for (const p of people) {
        const key = p.household_id ?? `solo:${p.id}`;
        const g = byKey.get(key) ?? { key, name: p.household_id === me?.household_id ? "Your household" : p.household_id ? names.get(p.household_id) ?? p.name : p.name, people: [] };
        g.people.push(p); byKey.set(key, g);
      }
      setGroups([...byKey.values()].sort((a, b) => (a.name === "Your household" ? -1 : b.name === "Your household" ? 1 : a.name.localeCompare(b.name))));
    })();
  }, [personId, excludeIds]);
  return groups;
}

export function InvitePeople({ tripId, excludeIds, onInvited, submitLabel }: {
  tripId: string; excludeIds: Set<string>; onInvited: (count: number) => void; submitLabel?: string;
}) {
  const known = useKnownPeople(excludeIds);
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const newRows = rows.filter((r) => r.name.trim() || r.email.trim());
  const count = newRows.length + picked.size;
  const toggle = (ids: string[], on: boolean) => {
    const n = new Set(picked); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); setPicked(n);
  };
  const emailOk = (e: string) => !e.trim() || /^\S+@\S+\.\S+$/.test(e.trim());

  async function send() {
    if (newRows.some((r) => !r.name.trim())) { setError("Add a name for everyone. Email is optional."); return; }
    if (newRows.some((r) => !emailOk(r.email))) { setError("One of those emails doesn't look right."); return; }
    setBusy(true); setError(null);
    const { error } = await sb().rpc("invite_to_trip", {
      p_trip: tripId, p_person_ids: [...picked],
      p_new: newRows.map((r) => ({ name: r.name.trim(), email: r.email.trim(), birth_date: r.kid ? r.birth : "" })),
    });
    setBusy(false);
    if (error) { setError(friendly(error)); return; }
    setRows([blank()]); setPicked(new Set());
    onInvited(count);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {known && known.length > 0 && (
        <div className="card">
          <div className="h-card">People you know</div>
          <div className="sub">From your household and past trips.</div>
          {known.map((g) => {
            const ids = g.people.map((p) => p.id);
            const all = ids.every((id) => picked.has(id));
            return (
              <div key={g.key} style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <div className="between">
                  <span className="strong">{g.name}</span>
                  {g.people.length > 1 && <button type="button" className={`chip ${all ? "leaf" : ""}`} onClick={() => toggle(ids, !all)}>{all ? "All added" : "Add everyone"}</button>}
                </div>
                <div className="wrap">
                  {g.people.map((p) => {
                    const on = picked.has(p.id);
                    return (
                      <button key={p.id} type="button" aria-pressed={on} onClick={() => toggle([p.id], !on)}
                        className="row" style={{ gap: 6, border: 0, borderRadius: 999, padding: "4px 12px 4px 4px", background: on ? "var(--leaf)" : "var(--chip)", fontWeight: 600, fontSize: 14 }}>
                        <Avatar name={p.name} color={p.color} size={26} ring={on ? "var(--leaf)" : "var(--chip)"} />
                        {p.name}
                        {on && <IconCheck size={15} color="#2F5A2A" width={2.6} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <div className="h-card">{known && known.length ? "Someone new" : "Who's coming?"}</div>
        <div className="sub">Add an email and they'll find this trip waiting when they sign in. Leave it blank for kids, or for anyone you'll share the link with.</div>
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: i ? "1px solid var(--line)" : 0, paddingTop: i ? 10 : 0 }}>
            <div className="row" style={{ gap: 6 }}>
              <input className="input" placeholder="Name" aria-label="Name" value={r.name} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              {rows.length > 1 && <button type="button" className="cal-nav" style={{ flex: "none" }} aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><IconTrash size={17} color="#5C675E" /></button>}
            </div>
            {!r.kid && <input className="input" type="email" inputMode="email" autoComplete="off" placeholder="Email (optional)" aria-label="Email" value={r.email} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} />}
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className={`chip ${r.kid ? "butter" : ""}`} aria-pressed={r.kid} onClick={() => setRows(rows.map((x, j) => j === i ? { ...x, kid: !x.kid, email: "" } : x))}>Child</button>
              {r.kid && <input className="input" type="date" aria-label="Birth date" style={{ flex: 1, height: 40 }} value={r.birth} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, birth: e.target.value } : x))} />}
              {r.kid && <span className="sub small">for shares</span>}
            </div>
          </div>
        ))}
        <button type="button" className="btn dashed" onClick={() => setRows([...rows, blank()])}><IconPlus size={18} />Add another person</button>
      </div>

      {error && <div className="err">{error}</div>}
      <button type="button" className="btn" onClick={send} disabled={busy || count === 0}>
        {busy ? "Inviting…" : count === 0 ? (submitLabel ?? "Invite people") : `Invite ${count} ${count === 1 ? "person" : "people"}`}
      </button>
    </div>
  );
}

// The shared trip link, for texting people without an email on file
export function TripLinkCard({ tripName, token, onReset }: { tripName: string; token: string; onReset?: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = useMemo(() => (typeof window !== "undefined" ? `${window.location.origin}/j/${token}` : ""), [token]);
  const text = `Join ${tripName}. Open this to see the plan:`;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <div className="card">
      <div className="h-card">Trip link</div>
      <div className="sub">Anyone with this link can see the trip and pick their name to join. Text it to people without an email on file.</div>
      <input className="input" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Trip link" />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn sm" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Copied" : "Copy link"}</button>
        {canShare ? <button type="button" className="btn sm soft" onClick={() => navigator.share({ title: tripName, text, url }).catch(() => {})}>Share</button>
          : <a className="btn sm soft" href={`sms:?&body=${encodeURIComponent(`${text} ${url}`)}`}>Text it</a>}
      </div>
      {onReset && <button type="button" className="btn xs ghost" style={{ alignSelf: "flex-start" }} onClick={onReset}>Make a new link (turns this one off)</button>}
    </div>
  );
}
