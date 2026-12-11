"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useRouter, useSearchParams } from "next/navigation";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { presentAt, type Member, type TripData } from "@/lib/trip.ts";
import { agendaForDay, type AgendaItem } from "@/lib/agenda.ts";
import { setupSteps } from "@/lib/setup.ts";
import { dayShort, fmtTime, fullDay, localToday, monthDay, tripDays } from "@/lib/dates.ts";
import { pc } from "@/lib/colors.ts";
import { Avatar, AvatarStack, IconRepeat, IconSettings, Seg, TabBar, TopBar } from "@/components/ui.tsx";

export default function TodayPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const params = useSearchParams();
  const router = useRouter();
  const days = useMemo(() => tripDays(trip.start_date, trip.end_date), [trip.start_date, trip.end_date]);
  const today = localToday();
  const initial = params.get("day") && days.includes(params.get("day")!) ? params.get("day")! : days.includes(today) ? today : days[0];
  const [day, setDay] = useState(initial);
  useEffect(() => { if (!days.includes(day)) setDay(days[0]); }, [days, day]);

  const items = agendaForDay(day, trip.meal_defaults, data.meals, data.events, data.blocks, data.members);
  // Point organizers at the first setup step that isn't done (by the app or ticked off by hand)
  const openSteps = data.isOrganizer ? setupSteps(data).filter((s) => !s.done) : [];
  const useLong = days.length > 7;

  const pick = (d: string) => { setDay(d); router.replace(`/t/${trip.id}?day=${d}`, { scroll: false }); };

  return (
    <main className="page">
      <TopBar
        back="/"
        title={trip.name}
        sub={fullDay(day)}
        right={
          <div className="row" style={{ gap: 4 }}>
            <Link href={`/t/${trip.id}/people`} aria-label="People on this trip"><AvatarStack people={data.members} ring="var(--oat)" /></Link>
            <Link href={`/t/${trip.id}/settings`} aria-label="Trip settings" className="back" style={{ width: 40, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <IconSettings size={20} color="#5C675E" />
            </Link>
          </div>
        }
      />
      <div className="stack s9">
        {days.length > 1 && (
          <Seg className="days" value={day} onChange={pick}
            options={days.map((d) => ({ value: d, label: useLong ? `${dayShort(d)} ${monthDay(d).split(" ")[1]}` : dayShort(d) }))} />
        )}

        {data.me?.status === "invited" && <InviteBanner />}

        {openSteps.length > 0 && (
          <Link href={`/t/${trip.id}/setup`} className="banner" style={{ textDecoration: "none" }}>
            Finish setting up: {openSteps[0].title.toLowerCase()}{openSteps.length > 1 ? ` and ${openSteps.length - 1} more` : ""} →
          </Link>
        )}

        <WhoIsHere data={data} day={day} />

        {items.length === 0 && (
          <div className="empty">
            <div className="h-card">Nothing planned yet</div>
            <div>All meals are off for this day. Organizers can turn them back on in meal times.</div>
          </div>
        )}
        {items.map((it, i) => <TimelineRow key={i} item={it} data={data} day={day} />)}
      </div>
      <TabBar tripId={trip.id} active="today" />
    </main>
  );
}

function WhoIsHere({ data, day }: { data: TripData; day: string }) {
  const now = new Date();
  const isToday = day === localToday();
  const at = `${day}T${isToday ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` : "12:00"}:00`;
  const here = data.members.filter((m) => presentAt(m, at));
  const arrivals = data.members.filter((m) => m.arrive_at?.startsWith(day));
  const leaving = data.members.filter((m) => m.leave_at?.startsWith(day));
  const notes: string[] = [];
  const group = (ms: Member[], verb: string) => {
    const byTime = new Map<string, Member[]>();
    for (const m of ms) {
      const t = (verb === "arrive" ? m.arrive_at : m.leave_at)!.slice(11, 16);
      byTime.set(t, [...(byTime.get(t) ?? []), m]);
    }
    for (const [t, list] of byTime) {
      const names = list.length > 2 ? `${list[0].name} and ${list.length - 1} others` : list.map((m) => m.name).join(" and ");
      notes.push(`${names} ${list.length === 1 ? verb + "s" : verb} ${fmtTime(t)}`);
    }
  };
  group(arrivals, "arrive"); group(leaving, "leave");
  const notHere = data.members.filter((m) => !presentAt(m, at));
  const unknownTimes = data.groups.some((g) => !g.arrive_at);
  return (
    <div className="card soft">
      <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>{here.length} of {data.members.length} here</span>
      <span className="grow sub" style={{ fontSize: 13 }}>
        {notes.length ? notes.join(" · ") : unknownTimes ? "Some households haven't set travel times" : "Everyone's here"}
      </span>
      {notHere.length > 0 && <AvatarStack people={notHere} size={24} max={3} />}
    </div>
  );
}

function TimelineRow({ item, data, day }: { item: AgendaItem; data: TripData; day: string }) {
  const tripId = data.trip.id;
  const time = item.time === "99:99" ? "Any time" : fmtTime(item.time);
  let body: React.ReactNode;

  if (item.kind === "meal") {
    const { slot } = item;
    const row = slot.row;
    const owner = row?.owner_person_id ? data.byId.get(row.owner_person_id) : null;
    const href = `/t/${tripId}/meal/${day}/${slot.type}`;
    if (!owner) {
      body = (
        <div className="slot open">
          <Link href={href} style={{ textDecoration: "none", color: "inherit" }}>
            <div className="h-item">{slot.name}</div>
            <div className="sub" style={{ fontWeight: 600 }}>Nobody has claimed this yet</div>
          </Link>
          <div className="row" style={{ gap: 6 }}>
            <Link className="btn sm" href={`${href}?mode=cook`}>I'll cook</Link>
            <Link className="btn sm soft" href={`${href}?mode=order`}>I'll order</Link>
          </div>
        </div>
      );
    } else {
      const c = pc(owner.color);
      const mine = owner.id === data.myPersonId;
      const cleanup = row?.cleanup_person_id ? data.byId.get(row.cleanup_person_id) : null;
      const eaters = row?.eater_ids ?? data.members.map((m) => m.id);
      const noteCount = data.members.filter((m) => eaters.includes(m.id)).reduce((n, m) => n + m.notes.length, 0);
      const who = mine ? (row?.mode === "cook" ? "You're cooking" : row?.mode === "order" ? "You're ordering" : "You're hosting") : `${owner.name} ${row?.mode === "order" ? "orders" : row?.mode === "eat_out" ? "picked" : "cooks"}`;
      const bits = [who];
      if (cleanup) bits.push(`${cleanup.id === data.myPersonId ? "you clean" : cleanup.name + " cleans"} up`);
      if (noteCount) bits.push(`${noteCount} food note${noteCount === 1 ? "" : "s"}`);
      body = (
        <Link href={href} className="slot" style={{ background: c.bg }}>
          <div className="row">
            <Avatar name={owner.name} color={owner.color} size={32} ring={c.bg} />
            <div className="grow">
              <div className="h-item">{row?.title || slot.name}</div>
              <div style={{ fontSize: 13, color: c.ink, fontWeight: 600 }}>{bits.join(" · ")}</div>
            </div>
            {!cleanup && <span className="chip warn">Cleanup open</span>}
          </div>
        </Link>
      );
    }
  } else if (item.kind === "event") {
    const e = item.event;
    const owner = e.owner_person_id ? data.byId.get(e.owner_person_id) : null;
    const c = pc(owner?.color ?? "blue");
    const going = e.attendee_ids?.length ?? data.members.length;
    if (e.status === "proposed") {
      body = (
        <div className="slot proposed" style={{ borderColor: c.ring }}>
          <div className="row">
            {owner && <Avatar name={owner.name} color={owner.color} size={32} />}
            <div className="grow">
              <div className="h-item">{e.title}</div>
              <div style={{ fontSize: 13, color: c.ink, fontWeight: 600 }}>{owner ? `${owner.name} suggests` : "Suggested"}{e.duration_minutes ? ` · ${Math.round(e.duration_minutes / 60 * 10) / 10} hours` : ""}</div>
            </div>
          </div>
        </div>
      );
    } else {
      body = (
        <div className="slot" style={{ background: c.bg }}>
          <div className="row">
            {owner && <Avatar name={owner.name} color={owner.color} size={32} ring={c.bg} />}
            <div className="grow">
              <div className="h-item">{e.title}</div>
              <div style={{ fontSize: 13, color: c.ink, fontWeight: 600 }}>{owner ? `${owner.name} owns` : "No owner yet"} · {going} going</div>
            </div>
            {e.needs_tickets && e.ticket_status !== "bought" && <span className="chip warn">Tickets to buy</span>}
          </div>
        </div>
      );
    }
  } else {
    const b = item.block;
    const people = b.person_ids.map((id) => data.byId.get(id)).filter(Boolean) as Member[];
    const first = people[0];
    body = (
      <Link href={`/t/${tripId}/household`} className="slot" style={{ background: "var(--butter)", flexDirection: "row", alignItems: "center", gap: 10 }}>
        {first && <Avatar name={first.name} color={first.color} size={32} ring="var(--butter)" />}
        <div className="grow">
          <div className="h-item">{b.title}, {fmtTime(b.start_time)} to {fmtTime(b.end_time)}</div>
          <div style={{ fontSize: 13, color: "var(--butter-ink)", fontWeight: 600 }}>{people.map((p) => p.name).join(", ")} · every day</div>
        </div>
        <IconRepeat size={18} color="#6A5100" width={2} />
      </Link>
    );
  }

  return (
    <div className="tl">
      <div className="time">{time}</div>
      <div style={{ flex: 1, minWidth: 0 }}>{body}</div>
    </div>
  );
}

function InviteBanner() {
  const { data, reload } = useTripCtx();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function respond(accept: boolean) {
    setBusy(true);
    const { error } = await sb().rpc("respond_to_trip", { p_trip: data.trip.id, p_accept: accept });
    setBusy(false);
    if (error) { alert(friendly(error)); return; }
    if (accept) router.push(`/t/${data.trip.id}/household?welcome=1`); else router.replace("/");
    await reload();
  }
  const by = data.members.find((m) => m.is_organizer);
  return (
    <div className="card hero">
      <div className="h-card">You're invited{by ? ` by ${by.name}` : ""}</div>
      <div style={{ color: "var(--sage-ink)" }}>Join to claim meals, vote on plans and add your household.</div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => respond(true)} disabled={busy}>Join the trip</button>
        <button className="btn sm ghost" onClick={() => respond(false)} disabled={busy}>Can't make it</button>
      </div>
    </div>
  );
}
