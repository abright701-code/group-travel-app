"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { fmtTs, joinTs, tsDate, tsTime } from "@/lib/dates.ts";
import { groupKey, type Member, type Person } from "@/lib/trip.ts";
import { HouseholdCard } from "@/components/household.tsx";
import Link from "next/link";
import { Avatar, IconChevron, Sheet, TabBar, TopBar, useToast } from "@/components/ui.tsx";

export default function HouseholdPage() {
  const { data, reload } = useTripCtx();
  const auth = useAuth();
  const router = useRouter();
  const welcome = useSearchParams().get("welcome") === "1";
  const { toast, toastNode } = useToast();
  const { trip } = data;
  const [householdId, setHouseholdId] = useState<string | null>(data.me?.household_id ?? null);
  const group = data.groups.find((g) => data.me && g.key === groupKey(data.me));
  const onTrip = group?.members ?? (data.me ? [data.me] : []);

  const [arriveD, setArriveD] = useState(tsDate(group?.arrive_at) || trip.start_date);
  const [arriveT, setArriveT] = useState(tsTime(group?.arrive_at) || "16:00");
  const [leaveD, setLeaveD] = useState(tsDate(group?.leave_at) || trip.end_date);
  const [leaveT, setLeaveT] = useState(tsTime(group?.leave_at) || "11:00");
  const [exception, setException] = useState<Member | null>(null);
  const [offTrip, setOffTrip] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!householdId) sb().rpc("ensure_my_household").then(({ data: h }) => setHouseholdId(h as string));
  }, [householdId]);

  // Household members who aren't on this trip yet
  useEffect(() => {
    if (!householdId) return;
    sb().from("people").select("*").eq("household_id", householdId).then(({ data: ppl }) =>
      setOffTrip(((ppl ?? []) as Person[]).filter((p) => !data.byId.has(p.id) || data.byId.get(p.id)!.status === "declined")));
  }, [householdId, data.byId]);

  const groupArrive = joinTs(arriveD, arriveT), groupLeave = joinTs(leaveD, leaveT);
  const exceptions = onTrip.filter((m) => (m.arrive_at && m.arrive_at !== group?.arrive_at) || (m.leave_at && m.leave_at !== group?.leave_at));

  // Times save as they change. People on their own schedule keep theirs.
  async function saveTimes(ad: string, at: string, ld: string, lt: string) {
    const arrive = joinTs(ad, at), leave = joinTs(ld, lt);
    if (!arrive || !leave || leave < arrive) return;
    await Promise.all(onTrip.filter((m) => !exceptions.includes(m)).map((m) =>
      sb().from("trip_people").update({ arrive_at: arrive, leave_at: leave }).eq("trip_id", trip.id).eq("person_id", m.id)));
    await reload();
  }

  async function bringAlong(p: Person) {
    const { error } = await sb().rpc("invite_to_trip", { p_trip: trip.id, p_person_ids: [p.id], p_new: [] });
    if (error) toast(friendly(error)); else { await reload(); toast(`${p.name} is on the trip`); }
  }

  async function finish() {
    setBusy(true);
    // Everyone gets the household times, then anyone on their own schedule keeps theirs
    const { error } = await sb().rpc("set_household_times", { p_trip: trip.id, p_arrive: groupArrive, p_leave: groupLeave });
    if (error) { toast(friendly(error)); setBusy(false); return; }
    for (const m of exceptions) await sb().from("trip_people").update({ arrive_at: m.arrive_at, leave_at: m.leave_at }).eq("trip_id", trip.id).eq("person_id", m.id);
    if (auth.profile && !auth.profile.onboarded) {
      await sb().from("profiles").update({ onboarded: true }).eq("id", auth.profile.id);
      await auth.refresh();
    }
    await reload();
    router.push(welcome ? `/t/${trip.id}` : `/t/${trip.id}/people`);
  }

  return (
    <main className="page">
      <TopBar title={welcome ? `Welcome, ${data.me?.name}` : "Your household"} sub={welcome ? `${trip.name} · last step` : "The same on every trip"} />
      <div className="stack" style={{ paddingTop: 4 }}>
        {welcome && <div className="banner">Add your family to your household. Anyone already invited to this trip is under "From your trips".</div>}
        {householdId && <HouseholdCard householdId={householdId} refDate={trip.start_date} onChanged={reload}
          weightOverrides={new Map(onTrip.map((m) => [m.id, m.weight_override]))} />}

        <Link href="/me" className="card soft" style={{ textDecoration: "none", color: "var(--ink)", minHeight: 52 }}>
          <div className="grow"><div className="strong">Account and payments</div><div className="sub">Venmo, Cash App, password, sign out</div></div>
          <IconChevron color="#5C675E" />
        </Link>

        <div className="trip-divider"><span>On {trip.name}</span></div>

        {offTrip.length > 0 && (
          <div className="card">
            <div className="h-item">Not on this trip yet</div>
            {offTrip.map((p) => (
              <div key={p.id} className="row" style={{ minHeight: 44 }}>
                <Avatar name={p.name} color={p.color} size={30} />
                <div className="grow strong">{p.name}</div>
                <button className="btn xs soft" onClick={() => bringAlong(p)}>Bring along</button>
              </div>
            ))}
          </div>
        )}

        <div className="card">
          <div className="h-card">When are you there?</div>
          <div className="sub">Saves as you change it.</div>
          <div className="grid2">
            <div className="field">
              <span className="label">Arrive</span>
              <input className="input" type="date" aria-label="Arrive date" value={arriveD} min={trip.start_date} max={trip.end_date} onChange={(e) => { setArriveD(e.target.value); saveTimes(e.target.value, arriveT, leaveD, leaveT); }} />
              <input className="input" type="time" aria-label="Arrive time" value={arriveT} onChange={(e) => { setArriveT(e.target.value); saveTimes(arriveD, e.target.value, leaveD, leaveT); }} />
            </div>
            <div className="field">
              <span className="label">Leave</span>
              <input className="input" type="date" aria-label="Leave date" value={leaveD} min={arriveD} max={trip.end_date} onChange={(e) => { setLeaveD(e.target.value); saveTimes(arriveD, arriveT, e.target.value, leaveT); }} />
              <input className="input" type="time" aria-label="Leave time" value={leaveT} onChange={(e) => { setLeaveT(e.target.value); saveTimes(arriveD, arriveT, leaveD, e.target.value); }} />
            </div>
          </div>
          {exceptions.map((m) => (
            <div key={m.id} className="note row">
              <Avatar name={m.name} color={m.color} size={28} ring="var(--apricot-soft)" />
              <div className="grow"><b>{m.name} {m.leave_at !== group?.leave_at ? "leaves" : "arrives"}</b> · {fmtTs(m.leave_at !== group?.leave_at ? m.leave_at : m.arrive_at)}</div>
              <button className="btn xs" style={{ background: "transparent", color: "var(--apricot-ink)" }} onClick={() => setException(m)}>Edit</button>
            </div>
          ))}
          {onTrip.length > 1 && (
            <div className="wrap">
              <span className="sub" style={{ alignSelf: "center" }}>Someone on a different schedule?</span>
              {onTrip.filter((m) => !exceptions.includes(m)).map((m) => <button key={m.id} className="chip" onClick={() => setException(m)}>{m.name}</button>)}
            </div>
          )}
        </div>
        <div className="sub center">Tap a person to add food notes. They show on every meal they eat, and only people on this trip can see them.</div>
      </div>
      {welcome ? <div className="dock"><button className="btn" onClick={finish} disabled={busy}>{busy ? "Saving…" : "Looks good"}</button></div>
        : <TabBar tripId={trip.id} active="household" />}
      <ExceptionSheet person={exception} onClose={() => setException(null)} defaults={{ arrive: groupArrive, leave: groupLeave }}
        onSaved={async () => { setException(null); await reload(); }} />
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
    const arr = person.arrive_at ?? defaults.arrive; const lv = person.leave_at ?? defaults.leave;
    setA({ d: tsDate(arr), t: tsTime(arr) }); setL({ d: tsDate(lv), t: tsTime(lv) });
  }, [person]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!person) return null;
  async function save(same = false) {
    const { error } = await sb().from("trip_people").update({
      arrive_at: same ? defaults.arrive : joinTs(a.d, a.t), leave_at: same ? defaults.leave : joinTs(l.d, l.t),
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
      <button className="btn ghost" onClick={() => save(true)}>Same as the household</button>
    </Sheet>
  );
}
