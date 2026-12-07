"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { fmtTs, joinTs, tsDate, tsTime } from "@/lib/dates.ts";
import type { Member } from "@/lib/trip.ts";
import { HouseholdCard } from "@/components/household.tsx";
import { Avatar, Sheet, TopBar, useToast } from "@/components/ui.tsx";

export default function HouseholdPage() {
  const { data, reload } = useTripCtx();
  const auth = useAuth();
  const router = useRouter();
  const welcome = useSearchParams().get("welcome") === "1";
  const { toast, toastNode } = useToast();
  const { trip } = data;
  const h = data.households.find((x) => x.household_id === data.me?.household_id)!;

  const [arriveD, setArriveD] = useState(tsDate(h.arrive_at) || trip.start_date);
  const [arriveT, setArriveT] = useState(tsTime(h.arrive_at) || "16:00");
  const [leaveD, setLeaveD] = useState(tsDate(h.leave_at) || trip.end_date);
  const [leaveT, setLeaveT] = useState(tsTime(h.leave_at) || "11:00");
  const [exception, setException] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);

  const exceptions = h.members.filter((m) => m.own_arrive_at || m.own_leave_at);
  const overrides = new Map(h.members.map((m) => [m.id, m.weight_override]));

  async function finish() {
    setBusy(true);
    const { error } = await sb().from("trip_households").update({
      arrive_at: joinTs(arriveD, arriveT), leave_at: joinTs(leaveD, leaveT), confirmed: true,
    }).eq("trip_id", trip.id).eq("household_id", h.household_id);
    if (error) { toast(friendly(error)); setBusy(false); return; }
    if (auth.profile && !auth.profile.onboarded) {
      await sb().from("profiles").update({ onboarded: true }).eq("id", auth.profile.id);
      await auth.refresh();
    }
    await reload();
    router.push(welcome ? `/t/${trip.id}` : `/t/${trip.id}/people`);
  }

  return (
    <main className="page">
      <TopBar back={welcome ? undefined : `/t/${trip.id}/people`}
        title={welcome ? `Welcome, ${data.me?.name}` : "Your household"}
        sub={welcome ? `${trip.name} · last step` : trip.name} />
      <div className="stack" style={{ paddingTop: 4 }}>
        <HouseholdCard householdId={h.household_id} myPersonId={data.myPersonId} refDate={trip.start_date} title={`${h.name}`} weightOverrides={overrides} onChanged={reload} />

        <div className="card">
          <div className="h-card">When are you there?</div>
          <div className="grid2">
            <div className="field">
              <span className="label">Arrive</span>
              <input className="input" type="date" aria-label="Arrive date" value={arriveD} min={trip.start_date} max={trip.end_date} onChange={(e) => setArriveD(e.target.value)} />
              <input className="input" type="time" aria-label="Arrive time" value={arriveT} onChange={(e) => setArriveT(e.target.value)} />
            </div>
            <div className="field">
              <span className="label">Leave</span>
              <input className="input" type="date" aria-label="Leave date" value={leaveD} min={arriveD} max={trip.end_date} onChange={(e) => setLeaveD(e.target.value)} />
              <input className="input" type="time" aria-label="Leave time" value={leaveT} onChange={(e) => setLeaveT(e.target.value)} />
            </div>
          </div>
          {exceptions.map((m) => (
            <div key={m.id} className="note row">
              <Avatar name={m.name} color={m.color} size={28} ring="var(--apricot-soft)" />
              <div className="grow">
                <b>{m.name} {m.own_leave_at ? "leaves early" : "arrives late"}</b> · {fmtTs(m.own_leave_at ?? m.own_arrive_at)}
              </div>
              <button className="btn xs" style={{ background: "transparent", color: "var(--apricot-ink)" }} onClick={() => setException(m)}>Edit</button>
            </div>
          ))}
          {h.members.length > 1 && (
            <div className="wrap">
              <span className="sub" style={{ alignSelf: "center" }}>Someone on a different schedule?</span>
              {h.members.filter((m) => !exceptions.includes(m)).map((m) => (
                <button key={m.id} className="chip" onClick={() => setException(m)}>{m.name}</button>
              ))}
            </div>
          )}
        </div>
        <div className="sub center">Tap a person to add food notes. They show on every meal they eat, and only people on this trip can see them.</div>
      </div>
      <div className="dock"><button className="btn" onClick={finish} disabled={busy}>{busy ? "Saving…" : "Looks good"}</button></div>
      <ExceptionSheet person={exception} onClose={() => setException(null)} onSaved={async () => { setException(null); await reload(); }}
        defaults={{ arrive: joinTs(arriveD, arriveT), leave: joinTs(leaveD, leaveT) }} />
      {toastNode}
    </main>
  );
}

function ExceptionSheet({ person, onClose, onSaved, defaults }: { person: Member | null; onClose: () => void; onSaved: () => void; defaults: { arrive: string | null; leave: string | null } }) {
  const { data } = useTripCtx();
  const [a, setA] = useState({ d: "", t: "" });
  const [l, setL] = useState({ d: "", t: "" });
  useEffect(() => {
    if (!person) return;
    const arr = person.own_arrive_at ?? defaults.arrive; const lv = person.own_leave_at ?? defaults.leave;
    setA({ d: tsDate(arr), t: tsTime(arr) }); setL({ d: tsDate(lv), t: tsTime(lv) });
  }, [person]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!person) return null;
  async function save(clear = false) {
    const arrive = clear ? null : joinTs(a.d, a.t); const leave = clear ? null : joinTs(l.d, l.t);
    const { error } = await sb().from("trip_people").update({
      arrive_at: arrive === defaults.arrive ? null : arrive, leave_at: leave === defaults.leave ? null : leave,
    }).eq("trip_id", data.trip.id).eq("person_id", person!.id);
    if (error) alert(friendly(error)); else onSaved();
  }
  return (
    <Sheet open onClose={onClose} title={`${person.name}'s schedule`}>
      <div className="card">
        <div className="grid2">
          <div className="field"><span className="label">Arrive</span>
            <input className="input" type="date" value={a.d} onChange={(e) => setA({ ...a, d: e.target.value })} />
            <input className="input" type="time" value={a.t} onChange={(e) => setA({ ...a, t: e.target.value })} /></div>
          <div className="field"><span className="label">Leave</span>
            <input className="input" type="date" value={l.d} onChange={(e) => setL({ ...l, d: e.target.value })} />
            <input className="input" type="time" value={l.t} onChange={(e) => setL({ ...l, t: e.target.value })} /></div>
        </div>
        <div className="sub">The calendar flags the difference and leaves {person.name} off meals they'll miss.</div>
        <button className="btn" onClick={() => save()}>Save</button>
      </div>
      {(person.own_arrive_at || person.own_leave_at) && <button className="btn ghost" onClick={() => save(true)}>Same as the household</button>}
    </Sheet>
  );
}
