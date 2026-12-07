"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { fmtTs } from "@/lib/dates.ts";
import { defaultWeight, fmtShares } from "@/lib/weights.ts";
import type { Member } from "@/lib/trip.ts";
import { Avatar, Field, IconLink, IconPlus, IconTrash, Sheet, Switch, TopBar, useToast } from "@/components/ui.tsx";

type Suggestion = { id: string; name: string; people: string[] };

export default function PeoplePage() {
  const { data, reload } = useTripCtx();
  const { trip } = data;
  const { toast, toastNode } = useToast();
  const [adding, setAdding] = useState(false);
  const [person, setPerson] = useState<Member | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [linkFor, setLinkFor] = useState<{ name: string; url: string } | null>(null);

  // Pull forward: households you've traveled with before
  useEffect(() => {
    if (!data.isOrganizer || !data.myPersonId) return;
    (async () => {
      const s = sb();
      const { data: myTrips } = await s.from("trip_people").select("trip_id").eq("person_id", data.myPersonId!).neq("trip_id", trip.id);
      const ids = (myTrips ?? []).map((t) => t.trip_id);
      if (!ids.length) return;
      const { data: th } = await s.from("trip_households").select("household_id, households(name)").in("trip_id", ids);
      const here = new Set(data.households.map((h) => h.household_id));
      const uniq = new Map<string, string>();
      for (const r of th ?? []) if (!here.has(r.household_id)) uniq.set(r.household_id, (r.households as unknown as { name: string }).name);
      if (!uniq.size) return;
      const { data: hm } = await s.from("household_members").select("household_id, people(name)").in("household_id", [...uniq.keys()]);
      setSuggestions([...uniq].map(([id, name]) => ({ id, name, people: (hm ?? []).filter((r) => r.household_id === id).map((r) => (r.people as unknown as { name: string }).name) })));
    })();
  }, [data.isOrganizer, data.myPersonId, data.households, trip.id]);

  async function inviteLink(householdId: string, name: string, fresh = false) {
    const s = sb();
    let token: string | null = null;
    if (!fresh) {
      const { data: inv } = await s.from("invites").select("token").eq("trip_id", trip.id).eq("household_id", householdId).eq("revoked", false).order("created_at", { ascending: false }).limit(1).maybeSingle();
      token = inv?.token ?? null;
    }
    if (!token) {
      const { data: tok, error } = await s.rpc("new_invite", { p_trip: trip.id, p_household: householdId });
      if (error) { toast(friendly(error)); return; }
      token = tok as string;
    }
    setLinkFor({ name, url: `${window.location.origin}/i/${token}` });
    if (fresh) toast("New link made. The old one no longer works.");
  }

  async function addExisting(s: Suggestion) {
    const { data: tok, error } = await sb().rpc("add_household_to_trip", { p_trip: trip.id, p_household_name: s.name, p_people: [], p_existing_household: s.id });
    if (error) { toast(friendly(error)); return; }
    await reload();
    setSuggestions((x) => x.filter((y) => y.id !== s.id));
    setLinkFor({ name: s.name, url: `${window.location.origin}/i/${tok}` });
  }

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}`} title="People" sub={`${data.members.length} people · ${data.households.length} households`} />
      <div className="stack">
        {data.households.map((h) => {
          const joined = h.members.filter((m) => m.profile_id).length;
          const mine = h.household_id === data.me?.household_id;
          return (
            <div key={h.household_id} className="card">
              <div className="between">
                <div className="h-card">{h.name}{mine && <span className="sub" style={{ fontFamily: "var(--body)", fontWeight: 600 }}> · yours</span>}</div>
                <span className="sub" style={{ whiteSpace: "nowrap" }}>{fmtShares(h.shares)}</span>
              </div>
              <div className="sub">
                {h.arrive_at ? `Arrive ${fmtTs(h.arrive_at)}` : "Arrival not set"}{h.leave_at ? ` · leave ${fmtTs(h.leave_at)}` : ""}
                {" · "}{joined === 0 ? "nobody has joined yet" : `${joined} joined`}
              </div>
              {h.members.map((m) => (
                <button key={m.id} className="row" style={{ minHeight: 44, border: 0, background: "none", padding: 0, textAlign: "left", width: "100%" }}
                  onClick={() => data.isOrganizer ? setPerson(m) : undefined}>
                  <Avatar name={m.name} color={m.color} size={30} />
                  <div className="grow">
                    <span className="strong">{m.name}</span>
                    <span className="sub"> {m.id === data.myPersonId ? "· you" : m.profile_id ? "" : "· no account"}{m.is_organizer ? " · organizer" : ""}</span>
                    {m.own_leave_at && <div className="sub" style={{ color: "var(--apricot-ink)" }}>Leaves {fmtTs(m.own_leave_at)}</div>}
                    {m.own_arrive_at && <div className="sub" style={{ color: "var(--apricot-ink)" }}>Arrives {fmtTs(m.own_arrive_at)}</div>}
                  </div>
                  <span className={`chip ${m.weight < 1 ? "butter" : ""}`}>{fmtShares(m.weight)}</span>
                </button>
              ))}
              <div className="row" style={{ gap: 8 }}>
                {mine && <Link className="btn sm soft" href={`/t/${trip.id}/household`}>Edit your household</Link>}
                {data.isOrganizer && !mine && <button className="btn sm soft" onClick={() => inviteLink(h.household_id, h.name)}><IconLink size={17} />Invite link</button>}
              </div>
            </div>
          );
        })}

        {data.isOrganizer && suggestions.length > 0 && (
          <div className="card">
            <div className="h-card">You've traveled with</div>
            {suggestions.map((s) => (
              <div key={s.id} className="row" style={{ minHeight: 48 }}>
                <div className="grow"><div className="strong">{s.name}</div><div className="sub">{s.people.join(", ")}</div></div>
                <button className="btn xs soft" onClick={() => addExisting(s)}>Add</button>
              </div>
            ))}
          </div>
        )}
        {!data.isOrganizer && <div className="sub center">Only organizers can invite people or change shares.</div>}
      </div>

      {data.isOrganizer && (
        <div className="dock"><button className="btn" onClick={() => setAdding(true)}><IconPlus size={18} color="#fff" width={2.2} />Add a household</button></div>
      )}

      <AddHouseholdSheet open={adding} onClose={() => setAdding(false)} tripStart={trip.start_date} onAdded={async (name, url) => { setAdding(false); await reload(); setLinkFor({ name, url }); }} />
      <InviteLinkSheet link={linkFor} onClose={() => setLinkFor(null)} tripName={trip.name}
        onReset={() => { const h = data.households.find((x) => x.name === linkFor?.name); if (h) inviteLink(h.household_id, h.name, true); }} />
      <PersonAdminSheet person={person} onClose={() => setPerson(null)} onChanged={async (msg) => { setPerson(null); await reload(); toast(msg); }} />
      {toastNode}
    </main>
  );
}

function AddHouseholdSheet({ open, onClose, onAdded, tripStart }: { open: boolean; onClose: () => void; onAdded: (name: string, url: string) => void; tripStart: string }) {
  const { data } = useTripCtx();
  const [name, setName] = useState("");
  const [people, setPeople] = useState<{ name: string; birth_date: string }[]>([{ name: "", birth_date: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setName(""); setPeople([{ name: "", birth_date: "" }]); setError(null); } }, [open]);

  async function save() {
    const list = people.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), birth_date: p.birth_date }));
    if (!list.length) { setError("Add at least one person."); return; }
    const hname = name.trim() || (list.length === 1 ? list[0].name : `${list[0].name}'s household`);
    setBusy(true); setError(null);
    const { data: tok, error } = await sb().rpc("add_household_to_trip", { p_trip: data.trip.id, p_household_name: hname, p_people: list });
    setBusy(false);
    if (error) { setError(friendly(error)); return; }
    onAdded(hname, `${window.location.origin}/i/${tok}`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add a household">
      <div className="card">
        <Field label="Household name"><input className="input" placeholder="The Okafors" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="sub">A solo traveler is a household of one. Add kids with birth dates so their shares come out right.</div>
      </div>
      <div className="card">
        <div className="h-item">Who's in it</div>
        {people.map((p, i) => {
          const w = defaultWeight(p.birth_date || null, tripStart);
          return (
            <div key={i} className="row" style={{ alignItems: "flex-end", gap: 6 }}>
              <Field label={i === 0 ? "Name" : ""}><input className="input" value={p.name} onChange={(e) => setPeople(people.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
              <Field label={i === 0 ? "Birth date (kids)" : ""}><input className="input" type="date" value={p.birth_date} onChange={(e) => setPeople(people.map((x, j) => j === i ? { ...x, birth_date: e.target.value } : x))} /></Field>
              <span className={`chip ${w < 1 ? "butter" : ""}`} style={{ marginBottom: 12 }}>{w}</span>
              {people.length > 1 && <button className="back" style={{ width: 32, height: 46, border: 0, background: "none" }} aria-label="Remove" onClick={() => setPeople(people.filter((_, j) => j !== i))}><IconTrash size={17} color="#5C675E" /></button>}
            </div>
          );
        })}
        <button className="btn dashed" onClick={() => setPeople([...people, { name: "", birth_date: "" }])}><IconPlus size={18} />Add another person</button>
        <div className="sub">When one of them opens the invite, they pick which person they are. Everyone else stays on the trip without an account.</div>
      </div>
      {error && <div className="err">{error}</div>}
      <button className="btn" onClick={save} disabled={busy}>{busy ? "Adding…" : "Add and get invite link"}</button>
    </Sheet>
  );
}

function InviteLinkSheet({ link, onClose, tripName, onReset }: { link: { name: string; url: string } | null; onClose: () => void; tripName: string; onReset: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [link]);
  if (!link) return null;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  const text = `You're invited to ${tripName}. Open this to see the plan and join:`;
  return (
    <Sheet open onClose={onClose} title={`Invite ${link.name}`}>
      <div className="card">
        <div className="sub">Send this link by text or email. It shows the trip before they sign up, and puts them straight into their household.</div>
        <input className="input" readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Invite link" />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(link.url); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
          {canShare && <button className="btn sm soft" onClick={() => navigator.share({ title: tripName, text, url: link.url }).catch(() => {})}>Share</button>}
        </div>
        <a className="btn xs ghost" style={{ alignSelf: "flex-start" }} href={`sms:?&body=${encodeURIComponent(`${text} ${link.url}`)}`}>Open in Messages</a>
      </div>
      <button className="btn ghost" onClick={onReset}>Make a new link (turns this one off)</button>
    </Sheet>
  );
}

function PersonAdminSheet({ person, onClose, onChanged }: { person: Member | null; onClose: () => void; onChanged: (msg: string) => void }) {
  const { data } = useTripCtx();
  const [weight, setWeight] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWeight(person?.weight_override != null ? String(person.weight_override) : ""); }, [person]);
  if (!person) return null;
  const def = defaultWeight(person.birth_date, data.trip.start_date);

  async function saveWeight() {
    setBusy(true);
    const { error } = await sb().from("trip_people").update({ weight_override: weight === "" ? null : Number(weight) }).eq("trip_id", data.trip.id).eq("person_id", person!.id);
    setBusy(false);
    if (error) alert(friendly(error)); else onChanged("Share updated");
  }
  async function setOrg(on: boolean) {
    setBusy(true);
    const { error } = await sb().rpc("set_organizer", { p_trip: data.trip.id, p_person: person!.id, p_on: on });
    setBusy(false);
    if (error) alert(friendly(error)); else onChanged(on ? `${person!.name} is now an organizer` : `${person!.name} is no longer an organizer`);
  }
  async function removeFromTrip() {
    if (!confirm(`Take ${person!.name} off this trip?`)) return;
    const { error } = await sb().from("trip_people").delete().eq("trip_id", data.trip.id).eq("person_id", person!.id);
    if (error) alert(friendly(error)); else onChanged(`${person!.name} removed from the trip`);
  }

  return (
    <Sheet open onClose={onClose} title={person.name}>
      <div className="card">
        <div className="h-item">Cost share on this trip</div>
        <div className="row">
          <input className="input" inputMode="decimal" placeholder={`${def} (default)`} value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Share" />
          <button className="btn xs" style={{ height: 46 }} onClick={saveWeight} disabled={busy}>Save</button>
        </div>
        <div className="sub">Default comes from age: 0 under 1, 0.5 from 1 to 5, 1 from 6 up. Leave blank to use it.</div>
      </div>
      {person.profile_id && (
        <div className="card">
          <div className="between">
            <div><div className="h-item">Organizer</div><div className="sub">Can invite people, set shares and change trip settings.</div></div>
            <Switch on={person.is_organizer} onChange={setOrg} label="Organizer" />
          </div>
        </div>
      )}
      {person.id !== data.myPersonId && <button className="btn danger" onClick={removeFromTrip}><IconTrash size={18} />Remove from trip</button>}
    </Sheet>
  );
}
