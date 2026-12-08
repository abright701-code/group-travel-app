"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { fmtTs } from "@/lib/dates.ts";
import { defaultWeight, fmtShares } from "@/lib/weights.ts";
import { groupKey, type Member } from "@/lib/trip.ts";
import { InvitePeople, TripLinkCard } from "@/components/invite.tsx";
import { Avatar, IconPlus, IconTrash, Sheet, Switch, TopBar, useToast } from "@/components/ui.tsx";

export default function PeoplePage() {
  const { data, reload } = useTripCtx();
  const { trip } = data;
  const { toast, toastNode } = useToast();
  const [inviting, setInviting] = useState(useSearchParams().get("invite") === "1" && data.isOrganizer);
  const [person, setPerson] = useState<Member | null>(null);
  const onTrip = useMemo(() => new Set(data.members.map((m) => m.id)), [data.members]);
  const myKey = data.me ? groupKey(data.me) : null;
  const invitedCount = data.members.filter((m) => m.status === "invited").length;

  async function newLink() {
    const { error } = await sb().rpc("new_trip_link", { p_trip: trip.id });
    if (error) toast(friendly(error)); else { await reload(); toast("New link made. The old one no longer works."); }
  }

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}`} title="People" sub={`${data.members.length} people · ${data.groups.length} households${invitedCount ? ` · ${invitedCount} invited` : ""}`} />
      <div className="stack">
        {data.groups.map((g) => {
          const mine = g.key === myKey;
          return (
            <div key={g.key} className="card">
              <div className="between">
                <div className="h-card">{g.name}{mine && <span className="sub" style={{ fontFamily: "var(--body)", fontWeight: 600 }}> · yours</span>}</div>
                <span className="sub" style={{ whiteSpace: "nowrap" }}>{fmtShares(g.shares)}</span>
              </div>
              <div className="sub">
                {g.arrive_at ? `Arrive ${fmtTs(g.arrive_at)}` : "Arrival not set"}{g.leave_at ? ` · leave ${fmtTs(g.leave_at)}` : ""}
                {!g.household_id && " · not in a household yet"}
              </div>
              {g.members.map((m) => {
                const differs = (m.arrive_at && m.arrive_at !== g.arrive_at) || (m.leave_at && m.leave_at !== g.leave_at);
                return (
                  <button key={m.id} className="row" style={{ minHeight: 44, border: 0, background: "none", padding: 0, textAlign: "left", width: "100%" }}
                    onClick={() => data.isOrganizer || m.id === data.myPersonId ? setPerson(m) : undefined}>
                    <Avatar name={m.name} color={m.color} size={30} />
                    <div className="grow">
                      <span className="strong">{m.name}</span>
                      <span className="sub"> {m.id === data.myPersonId ? "· you" : ""}{m.is_organizer ? " · organizer" : ""}</span>
                      {m.status === "invited" && <div className="sub">{m.profile_id ? "Invited · hasn't accepted yet" : m.email ? `Invited as ${m.email}` : "Invited · no email, share the trip link"}</div>}
                      {differs && <div className="sub" style={{ color: "var(--apricot-ink)" }}>{m.leave_at !== g.leave_at ? `Leaves ${fmtTs(m.leave_at)}` : `Arrives ${fmtTs(m.arrive_at)}`}</div>}
                    </div>
                    {m.status === "invited" ? <span className="chip invited">Invited</span> : <span className={`chip ${m.weight < 1 ? "butter" : ""}`}>{fmtShares(m.weight)}</span>}
                  </button>
                );
              })}
              {mine && <Link className="btn sm soft" href={`/t/${trip.id}/household`}>Your household and times</Link>}
            </div>
          );
        })}

        {data.isOrganizer && data.declined.length > 0 && (
          <div className="card">
            <div className="h-item">Can't make it</div>
            <div className="sub">{data.declined.map((m) => m.name).join(", ")}</div>
          </div>
        )}
        {data.isOrganizer ? <TripLinkCard tripName={trip.name} token={trip.join_token} onReset={newLink} />
          : <div className="sub center">Only organizers can invite people or change shares.</div>}
      </div>

      {data.isOrganizer && (
        <div className="dock"><button className="btn" onClick={() => setInviting(true)}><IconPlus size={18} color="#fff" width={2.2} />Invite people</button></div>
      )}

      <Sheet open={inviting} onClose={() => setInviting(false)} title="Invite people">
        <InvitePeople tripId={trip.id} excludeIds={onTrip} onInvited={async (n) => { setInviting(false); await reload(); toast(`${n} invited`); }} />
      </Sheet>
      <PersonAdminSheet person={person} onClose={() => setPerson(null)} onChanged={async (msg) => { setPerson(null); await reload(); toast(msg); }} />
      {toastNode}
    </main>
  );
}

function PersonAdminSheet({ person, onClose, onChanged }: { person: Member | null; onClose: () => void; onChanged: (msg: string) => void }) {
  const { data } = useTripCtx();
  const [weight, setWeight] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWeight(person?.weight_override != null ? String(person.weight_override) : ""); }, [person]);
  if (!person) return null;
  const def = defaultWeight(person.birth_date, data.trip.start_date);
  const isMe = person.id === data.myPersonId;

  async function run(fn: string, args: Record<string, unknown>, msg: string) {
    setBusy(true);
    const { error } = await sb().rpc(fn, args);
    setBusy(false);
    if (error) alert(friendly(error)); else onChanged(msg);
  }

  return (
    <Sheet open onClose={onClose} title={person.name}>
      {data.isOrganizer && (
        <div className="card">
          <div className="h-item">Cost share on this trip</div>
          <div className="row">
            <input className="input" inputMode="decimal" placeholder={`${def} (default)`} value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Share" />
            <button className="btn xs" style={{ height: 46 }} disabled={busy}
              onClick={() => run("set_weight", { p_trip: data.trip.id, p_person: person.id, p_weight: weight === "" ? null : Number(weight) }, "Share updated")}>Save</button>
          </div>
          <div className="sub">Default comes from age: 0 under 1, 0.5 from 1 to 5, 1 from 6 up. Leave blank to use it.</div>
        </div>
      )}
      {data.isOrganizer && person.profile_id && person.status === "joined" && (
        <div className="card">
          <div className="between">
            <div><div className="h-item">Organizer</div><div className="sub">Can invite people, set shares and change trip settings.</div></div>
            <Switch on={person.is_organizer} label="Organizer"
              onChange={(on) => run("set_organizer", { p_trip: data.trip.id, p_person: person.id, p_on: on }, on ? `${person.name} is now an organizer` : `${person.name} is no longer an organizer`)} />
          </div>
        </div>
      )}
      <button className="btn danger" disabled={busy}
        onClick={() => confirm(isMe ? "Leave this trip?" : `Take ${person.name} off this trip?`) && run("remove_from_trip", { p_trip: data.trip.id, p_person: person.id }, isMe ? "You left the trip" : `${person.name} removed`)}>
        <IconTrash size={18} />{isMe ? "Leave this trip" : "Remove from trip"}
      </button>
    </Sheet>
  );
}
