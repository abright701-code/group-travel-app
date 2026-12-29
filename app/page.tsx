"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useRouter } from "next/navigation";
import { useRequireAuth } from "@/lib/auth.tsx";
import { dateRange, dayLong, fmtTime, localToday, tripDays } from "@/lib/dates.ts";
import { agendaForDay } from "@/lib/agenda.ts";
import { TYPE_COLORS } from "@/lib/colors.ts";
import type { Block, EventRow, Person, Trip } from "@/lib/trip.ts";
import type { MealRow } from "@/lib/meals.ts";
import { Avatar, AvatarStack, Brand, IconChevron, IconPlus, Spinner } from "@/components/ui.tsx";

type TripSummary = Trip & { people: Person[]; householdCount: number; isOrganizer: boolean; hasKeyDates: boolean; myStatus: string; inviter: string | null };
type HRequest = { id: string; household: string; from: string | null };
type Now = { trip: TripSummary; lines: { time: string; text: string; color: string }[] };

export default function Home() {
  const auth = useRequireAuth();
  const router = useRouter();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [now, setNow] = useState<Now | null>(null);
  const [requests, setRequests] = useState<HRequest[]>([]);
  const [tick, setTick] = useState(0);
  const [showPast, setShowPast] = useState(false);

  useEffect(() => {
    if (!auth.ok || !auth.personId) return;
    (async () => {
      const s = sb();
      const { data: reqs } = await s.from("household_requests").select("id, households(name), requester:people!household_requests_requested_by_fkey(name)")
        .eq("person_id", auth.personId!).eq("status", "pending");
      setRequests(((reqs ?? []) as unknown as { id: string; households: { name: string }; requester: { name: string } | null }[])
        .map((r) => ({ id: r.id, household: r.households?.name ?? "a household", from: r.requester?.name ?? null })));
      const { data: mine } = await s.from("trip_people").select("trip_id, is_organizer, status, inviter:people!trip_people_invited_by_fkey(name)")
        .eq("person_id", auth.personId!).neq("status", "declined");
      const ids = (mine ?? []).map((r) => r.trip_id);
      if (!ids.length) { setTrips([]); return; }
      const [t, tp] = await Promise.all([
        s.from("trips").select("*").in("id", ids).order("start_date"),
        s.from("trip_people").select("trip_id, people!trip_people_person_id_fkey(*)").in("trip_id", ids).neq("status", "declined"),
      ]);
      const list: TripSummary[] = (t.data ?? []).map((trip) => {
        const people = (tp.data ?? []).filter((r) => r.trip_id === trip.id).map((r) => r.people as unknown as Person);
        const mineRow = mine?.find((m) => m.trip_id === trip.id);
        return {
          ...(trip as Trip),
          people,
          householdCount: new Set(people.map((p) => p.household_id ?? p.id)).size,
          isOrganizer: !!mineRow?.is_organizer,
          hasKeyDates: !!(trip.ideas_close || trip.voting_ends || trip.draft_due),
          myStatus: mineRow?.status ?? "joined",
          inviter: (mineRow?.inviter as unknown as { name: string } | null)?.name ?? null,
        };
      });
      setTrips(list);

      const today = localToday();
      const active = list.find((x) => x.myStatus !== "invited" && x.start_date <= today && x.end_date >= today);
      if (active) {
        const ids = active.people.map((p) => p.id);
        const [m, e, b, tp2] = await Promise.all([
          s.from("meals").select("*").eq("trip_id", active.id).eq("day", today),
          s.from("events").select("*").eq("trip_id", active.id).eq("day", today).neq("status", "dropped"),
          s.from("person_blocks").select("*").in("person_id", ids),
          s.from("trip_people").select("person_id, arrive_at, leave_at").eq("trip_id", active.id).neq("status", "declined"),
        ]);
        const names = new Map(active.people.map((p) => [p.id, p]));
        const presence = (tp2.data ?? []).map((r) => ({ id: r.person_id as string, arrive_at: r.arrive_at as string | null, leave_at: r.leave_at as string | null }));
        const items = agendaForDay(today, active.meal_defaults, (m.data ?? []) as MealRow[], (e.data ?? []) as EventRow[], (b.data ?? []) as Block[], presence);
        const lines = items.slice(0, 4).map((it) => {
          if (it.kind === "meal") {
            const owner = it.slot.row?.owner_person_id ? names.get(it.slot.row.owner_person_id) : null;
            const mine = owner?.id === auth.personId;
            const text = owner
              ? (mine ? `You're on ${it.slot.row?.title || it.slot.name.toLowerCase()}` : `${it.slot.row?.title || it.slot.name} · ${owner.name}`)
              : `${it.slot.name} · nobody yet`;
            return { time: it.time, text, color: owner ? TYPE_COLORS[it.slot.row?.mode === "eat_out" ? "meal_out" : "meal"].ring : "#A8AEA4" };
          }
          if (it.kind === "event") {
            const owner = it.event.owner_person_id ? names.get(it.event.owner_person_id) : null;
            const extra = it.event.needs_tickets && it.event.ticket_status !== "bought" ? " · tickets to buy" : "";
            return { time: it.time, text: `${it.event.title}${extra}`, color: TYPE_COLORS.event.ring };
          }
          return { time: it.time, text: `${it.block.title} · ${it.block.person_ids.map((id) => names.get(id)?.name).filter(Boolean).join(", ")}`, color: TYPE_COLORS.hold.ring };
        });
        setNow({ trip: active, lines });
      }
    })();
  }, [auth.ok, auth.personId, tick]);

  if (!auth.ok || trips === null) return <main className="page"><Spinner /></main>;

  const today = localToday();
  const invites = trips.filter((t) => t.myStatus === "invited" && t.end_date >= today);
  const joined = trips.filter((t) => t.myStatus !== "invited");
  // Anything not finished yet: upcoming, plus any trip underway that isn't the one shown in "Happening now"
  const upcoming = joined.filter((t) => t.end_date >= today && t.id !== now?.trip.id);
  const past = joined.filter((t) => t.end_date < today).reverse();

  async function respondTrip(id: string, accept: boolean) {
    const { error } = await sb().rpc("respond_to_trip", { p_trip: id, p_accept: accept });
    if (error) { alert(friendly(error)); return; }
    if (accept) router.push(`/t/${id}/household?welcome=1`); else setTick((x) => x + 1);
  }
  async function respondHousehold(id: string, accept: boolean) {
    const { error } = await sb().rpc("respond_household_request", { p_request: id, p_accept: accept });
    if (error) { alert(friendly(error)); return; }
    await auth.refresh(); setTick((x) => x + 1);
  }

  return (
    <main className="page">
      <div className="home-top">
        <div className="between">
          <Brand />
          <Link href="/me" aria-label="Your account" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Avatar name={auth.profile!.display_name} color={auth.profile!.color} size={34} ring="var(--oat)" />
          </Link>
        </div>
        <h1 className="h-hero">Hi {auth.profile!.display_name}</h1>

        {requests.map((r) => (
          <div key={r.id} className="card hero">
            <div className="h-card">{r.from ?? "Someone"} added you to {r.household}</div>
            <div style={{ color: "var(--sage-ink)" }}>Join their household? You'll share trips, times and costs as one household.</div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn sm" onClick={() => respondHousehold(r.id, true)}>Join household</button>
              <button className="btn sm ghost" onClick={() => respondHousehold(r.id, false)}>Not now</button>
            </div>
          </div>
        ))}

        {invites.map((t) => (
          <div key={t.id} className="card hero">
            <span className="chip card" style={{ alignSelf: "flex-start" }}>Invitation{t.inviter ? ` from ${t.inviter}` : ""}</span>
            <div>
              <div className="h-page" style={{ fontSize: 21 }}>{t.name}</div>
              <div style={{ fontSize: 14, color: "var(--sage-ink)", marginTop: 2 }}>{dateRange(t.start_date, t.end_date)} · {t.people.length} people</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn sm" onClick={() => respondTrip(t.id, true)}>Join</button>
              <Link className="btn sm ghost" href={`/t/${t.id}`}>See the plan</Link>
            </div>
            <button className="btn xs ghost" style={{ alignSelf: "flex-start", boxShadow: "none", background: "transparent" }} onClick={() => respondTrip(t.id, false)}>Can't make it</button>
          </div>
        ))}

        {now && (
          <>
            <div className="label">Happening now</div>
            <div className="card hero">
              <div className="between">
                <span className="chip card">Day {tripDays(now.trip.start_date, today).length} of {tripDays(now.trip.start_date, now.trip.end_date).length} · {dayLong(today)}</span>
                <AvatarStack people={now.trip.people} size={26} ring="var(--leaf)" />
              </div>
              <div>
                <div className="h-page" style={{ fontSize: 23 }}>{now.trip.name}</div>
                <div style={{ fontSize: 14, color: "var(--sage-ink)", marginTop: 2 }}>
                  {dateRange(now.trip.start_date, now.trip.end_date)} · {now.trip.people.length} people · {now.trip.householdCount} households
                </div>
              </div>
              {now.lines.length > 0 && (
                <div className="card flat" style={{ borderRadius: 18, padding: "4px 14px", gap: 0 }}>
                  {now.lines.map((l, i) => (
                    <div key={i} className="row" style={{ gap: 12, minHeight: 44, borderTop: i ? "1px solid var(--line)" : 0 }}>
                      <span className="dot" style={{ background: l.color }} />
                      <span style={{ width: 64, fontWeight: 600, fontSize: 14 }}>{fmtTime(l.time)}</span>
                      <span style={{ fontSize: 14 }} className="grow">{l.text}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                <Link className="btn sm" style={{ height: 50, borderRadius: 16, fontSize: 15 }} href={`/t/${now.trip.id}`}>Open today</Link>
                <Link className="btn sm ghost" style={{ height: 50, borderRadius: 16, fontSize: 15, boxShadow: "none" }} href={`/t/${now.trip.id}/money`}>Settle up</Link>
              </div>
            </div>
          </>
        )}

        {upcoming.length > 0 && <div className="label" style={{ marginTop: 4 }}>Coming up</div>}
        {upcoming.map((t) => <TripCard key={t.id} t={t} />)}

        {trips.length === 0 && (
          <div className="card" style={{ marginTop: 8 }}>
            <div className="h-card">No trips yet</div>
            <div className="sub" style={{ fontSize: 15 }}>Start one and invite the people coming with you. If someone invited you by email, it shows up here.</div>
          </div>
        )}

        {past.length > 0 && (
          <button type="button" className="past-toggle" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
            <span className="grow">Previous trips <span className="past-count">{past.length}</span></span>
            <span style={{ display: "flex", transform: showPast ? "rotate(-90deg)" : "rotate(90deg)", transition: "transform .2s" }}><IconChevron size={18} color="#5C675E" /></span>
          </button>
        )}
        {showPast && past.map((t) => <TripCard key={t.id} t={t} />)}
      </div>
      <Link href="/trips/new" className="fab"><IconPlus size={20} color="#fff" width={2.2} />New trip</Link>
    </main>
  );
}

function TripCard({ t }: { t: TripSummary }) {
  const others = t.people.length;
  const sub = t.householdCount <= 1 && others <= 1 ? "just you so far" : `${others} people · ${t.householdCount} households`;
  return (
    <Link href={`/t/${t.id}`} className="card">
      <div className="between">
        <div>
          <div className="h-card" style={{ fontSize: 18 }}>{t.name}</div>
          <div style={{ fontSize: 14, color: "var(--muted)", marginTop: 2 }}>{dateRange(t.start_date, t.end_date)} · {sub}</div>
        </div>
        <IconChevron color="#5C675E" />
      </div>
      {t.isOrganizer && (t.householdCount <= 1 || !t.hasKeyDates) && (
        <div className="wrap" style={{ gap: 8 }}>
          {t.householdCount <= 1 && <span className="chip butter">Invite people</span>}
          {!t.hasKeyDates && <span className="chip">Set key dates</span>}
        </div>
      )}
    </Link>
  );
}
