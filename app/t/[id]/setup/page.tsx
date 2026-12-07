"use client";
import Link from "next/link";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dateRange, fmtTs } from "@/lib/dates.ts";
import { IconCheck, IconChevron, IconPlus, TopBar } from "@/components/ui.tsx";

export default function SetupPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const myH = data.households.find((h) => h.household_id === data.me?.household_id);
  const others = data.households.length - 1;
  const sub = others <= 0 ? "just you so far" : `${data.members.length} people · ${data.households.length} households`;

  const steps = [
    { done: true, title: "Dates and place", sub: `${dateRange(trip.start_date, trip.end_date)}${trip.location ? ` · ${trip.location}` : ""}`, href: `/t/${trip.id}/settings` },
    { done: !!myH?.arrive_at, title: "Your household", sub: myH?.arrive_at ? `${myH.members.length} people · arriving ${fmtTs(myH.arrive_at)}` : "Check who's coming and when you arrive", href: `/t/${trip.id}/household` },
    { done: others > 0, title: "Invite households", sub: others > 0 ? `${others} invited` : "Add each family or friend and send their link", href: `/t/${trip.id}/people` },
    { done: !!(trip.ideas_close || trip.voting_ends || trip.draft_due), title: "Key dates", sub: "When ideas close, voting ends, draft is due", href: `/t/${trip.id}/settings#key-dates` },
    { done: data.blocks.length > 0, title: "Naps and quiet time", sub: "Add recurring blocks so plans work around them", href: `/t/${trip.id}/settings#blocks` },
  ];

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}`} title={trip.name} sub={`${dateRange(trip.start_date, trip.end_date)} · ${sub}`} />
      <div className="stack" style={{ gap: 14, paddingTop: 6 }}>
        <div style={{ background: "#DFEAF3", borderRadius: 26, height: 150, position: "relative", overflow: "hidden" }}>
          <svg viewBox="0 0 358 150" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", inset: 0 }}>
            <circle cx="300" cy="44" r="22" fill="#FAEFC9" />
            <path d="M0 98 C 60 86 120 108 180 96 S 300 84 358 96 V150 H0Z" fill="#BFD7E8" />
            <path d="M0 118 C 70 108 140 126 210 116 S 320 108 358 116 V150 H0Z" fill="#F1E6CC" />
          </svg>
          <div style={{ position: "absolute", left: 20, top: 22, width: 210 }} className="h-page">
            <span style={{ color: "#24506A", fontSize: 21, lineHeight: 1.25 }}>A blank page. Let's fill it.</span>
          </div>
        </div>
        <div className="card" style={{ paddingBottom: 6 }}>
          <div className="h-card">Get {trip.name} ready</div>
          <div className="list">
            {steps.map((s) => (
              <Link key={s.title} href={s.href} className="li" style={{ minHeight: 56, color: s.done ? "var(--muted)" : "var(--ink)" }}>
                <span className={`check ${s.done ? "done" : ""}`}>{s.done && <IconCheck size={16} color="#fff" width={2.6} />}</span>
                <div className="grow">
                  <div className="strong">{s.title}</div>
                  <div className="sub">{s.sub}</div>
                </div>
                {!s.done && <IconChevron color="#5C675E" />}
              </Link>
            ))}
          </div>
        </div>
      </div>
      <div className="dock">
        <Link className="btn" href={`/t/${trip.id}/people`}><IconPlus size={18} color="#fff" width={2.2} />Invite households</Link>
        <Link className="btn ghost" href={`/t/${trip.id}`}>Go to the trip</Link>
      </div>
    </main>
  );
}
