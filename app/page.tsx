"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase.ts";
import { useRequireAuth } from "@/lib/auth.tsx";
import { dateRange, dayLong, fmtTime, localToday, tripDays } from "@/lib/dates.ts";
import { agendaForDay } from "@/lib/agenda.ts";
import { pc } from "@/lib/colors.ts";
import type { Block, EventRow, Person, Trip } from "@/lib/trip.ts";
import type { MealRow } from "@/lib/meals.ts";
import { Avatar, AvatarStack, Brand, IconChevron, IconPlus, Spinner } from "@/components/ui.tsx";

type TripSummary = Trip & { people: Person[]; householdCount: number; isOrganizer: boolean; hasKeyDates: boolean };
type Now = { trip: TripSummary; lines: { time: string; text: string; color: string }[] };

export default function Home() {
  const auth = useRequireAuth();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [now, setNow] = useState<Now | null>(null);

  useEffect(() => {
    if (!auth.ok || !auth.personId) return;
    (async () => {
      const s = sb();
      const { data: mine } = await s.from("trip_people").select("trip_id, is_organizer").eq("person_id", auth.personId!);
      const ids = (mine ?? []).map((r) => r.trip_id);
      if (!ids.length) { setTrips([]); return; }
      const [t, tp, th] = await Promise.all([
        s.from("trips").select("*").in("id", ids).order("start_date"),
        s.from("trip_people").select("trip_id, people(*)").in("trip_id", ids),
        s.from("trip_households").select("trip_id, household_id").in("trip_id", ids),
      ]);
      const list: TripSummary[] = (t.data ?? []).map((trip) => ({
        ...(trip as Trip),
        people: (tp.data ?? []).filter((r) => r.trip_id === trip.id).map((r) => r.people as unknown as Person),
        householdCount: (th.data ?? []).filter((r) => r.trip_id === trip.id).length,
        isOrganizer: !!mine?.find((m) => m.trip_id === trip.id)?.is_organizer,
        hasKeyDates: !!(trip.ideas_close || trip.voting_ends || trip.draft_due),
      }));
      setTrips(list);

      const today = localToday();
      const active = list.find((x) => x.start_date <= today && x.end_date >= today);
      if (active) {
        const [m, e, b] = await Promise.all([
          s.from("meals").select("*").eq("trip_id", active.id).eq("day", today),
          s.from("events").select("*").eq("trip_id", active.id).eq("day", today).neq("status", "dropped"),
          s.from("recurring_blocks").select("*").eq("trip_id", active.id),
        ]);
        const names = new Map(active.people.map((p) => [p.id, p]));
        const items = agendaForDay(today, active.meal_defaults, (m.data ?? []) as MealRow[], (e.data ?? []) as EventRow[], (b.data ?? []) as Block[]);
        const lines = items.slice(0, 4).map((it) => {
          if (it.kind === "meal") {
            const owner = it.slot.row?.owner_person_id ? names.get(it.slot.row.owner_person_id) : null;
            const mine = owner?.id === auth.personId;
            const text = owner
              ? (mine ? `You're on ${it.slot.row?.title || it.slot.name.toLowerCase()}` : `${it.slot.row?.title || it.slot.name} · ${owner.name}`)
              : `${it.slot.name} · nobody yet`;
            return { time: it.time, text, color: owner ? pc(owner.color).ring : "#A8AEA4" };
          }
          if (it.kind === "event") {
            const owner = it.event.owner_person_id ? names.get(it.event.owner_person_id) : null;
            const extra = it.event.needs_tickets && it.event.ticket_status !== "bought" ? " · tickets to buy" : "";
            return { time: it.time, text: `${it.event.title}${extra}`, color: owner ? pc(owner.color).ring : "#5B7FCB" };
          }
          return { time: it.time, text: it.block.title, color: "#E8B92E" };
        });
        setNow({ trip: active, lines });
      }
    })();
  }, [auth.ok, auth.personId]);

  if (!auth.ok || trips === null) return <main className="page"><Spinner /></main>;

  const today = localToday();
  const upcoming = trips.filter((t) => t.start_date > today);
  const past = trips.filter((t) => t.end_date < today).reverse();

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
            <div className="sub" style={{ fontSize: 15 }}>Start one and invite the households coming with you. If someone invited you, open their link.</div>
          </div>
        )}

        {past.length > 0 && <div className="label" style={{ marginTop: 4 }}>Past trips</div>}
        {past.map((t) => <TripCard key={t.id} t={t} />)}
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
          {t.householdCount <= 1 && <span className="chip butter">Invite households</span>}
          {!t.hasKeyDates && <span className="chip">Set key dates</span>}
        </div>
      )}
    </Link>
  );
}
