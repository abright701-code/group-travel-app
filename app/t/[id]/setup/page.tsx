"use client";
import Link from "next/link";
import { useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dateRange, fmtTs } from "@/lib/dates.ts";
import { IconCheck, IconChevron, IconPlus, TopBar } from "@/components/ui.tsx";

export default function SetupPage() {
  const { data, reload } = useTripCtx();
  const { trip } = data;
  const [manual, setManual] = useState<string[]>(trip.setup_done ?? []);
  const myH = data.groups[0];
  const others = data.members.filter((m) => !myH?.members.includes(m)).length;
  const sub = others <= 0 ? "just you so far" : `${data.members.length} people · ${data.groups.length} households`;

  const auto = [
    { key: "dates", done: true, title: "Dates and place", sub: `${dateRange(trip.start_date, trip.end_date)}${trip.location ? ` · ${trip.location}` : ""}`, href: `/t/${trip.id}/settings` },
    { key: "household", done: !!myH?.arrive_at, title: "Your household", sub: myH?.arrive_at ? `${myH.members.length} people · arriving ${fmtTs(myH.arrive_at)}` : "Check who's coming and when you arrive", href: `/t/${trip.id}/household` },
    { key: "invite", done: others > 0, title: "Invite people", sub: others > 0 ? `${others} invited` : "Add names, and emails if you have them", href: `/t/${trip.id}/people?invite=1` },
    { key: "key_dates", done: !!(trip.ideas_close || trip.voting_ends || trip.draft_due), title: "Key dates", sub: "When ideas close, voting ends, draft is due", href: `/t/${trip.id}/settings#key-dates` },
    { key: "naps", done: data.blocks.length > 0, title: "Naps and quiet time", sub: "Add them to the person in your household", href: `/t/${trip.id}/household` },
  ];
  const steps = auto.map((s) => ({ ...s, done: s.done || manual.includes(s.key), auto: s.done }));

  // Tap the circle to mark a step done (or not) by hand
  async function toggle(key: string) {
    const next = manual.includes(key) ? manual.filter((k) => k !== key) : [...manual, key];
    setManual(next);
    const { error } = await sb().from("trips").update({ setup_done: next }).eq("id", trip.id);
    if (error) { setManual(manual); alert(friendly(error)); } else reload();
  }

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
              <div key={s.key} className="li" style={{ minHeight: 60, gap: 4 }}>
                <Link href={s.href} className="row grow" style={{ textDecoration: "none", color: s.done ? "var(--muted)" : "var(--ink)", minHeight: 52 }}>
                  <div className="grow">
                    <div className="strong" style={s.done ? { textDecoration: "line-through", textDecorationColor: "var(--dash)" } : undefined}>{s.title}</div>
                    <div className="sub">{s.sub}</div>
                  </div>
                  <IconChevron color="#A8AEA4" size={18} />
                </Link>
                <button type="button" className="check-btn" aria-pressed={s.done} disabled={!data.isOrganizer || s.auto}
                  aria-label={s.done ? `${s.title} is done` : `Mark ${s.title} done`} onClick={() => toggle(s.key)} style={{ opacity: 1 }}>
                  <span className={`check ${s.done ? "done" : ""}`}>{s.done && <IconCheck size={16} color="#fff" width={2.6} />}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="dock">
        <Link className="btn" href={`/t/${trip.id}/people?invite=1`}><IconPlus size={18} color="#fff" width={2.2} />Invite people</Link>
        <Link className="btn ghost" href={`/t/${trip.id}`}>Go to the trip</Link>
      </div>
    </main>
  );
}
