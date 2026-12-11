"use client";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { TabBar, TopBar } from "./ui.tsx";

// Placeholder for tabs that land in the next build rounds
export function ComingSoon({ tab, title, blurb, bullets }: { tab: "ideas" | "groceries" | "money"; title: string; blurb: string; bullets: string[] }) {
  const { data } = useTripCtx();
  return (
    <main className="page">
      <TopBar back={tab === "groceries" ? `/t/${data.trip.id}/meals` : `/t/${data.trip.id}`} title={title} sub={data.trip.name} />
      <div className="stack">
        <div className="card hero">
          <div className="h-card">Coming in the next build round</div>
          <div style={{ color: "var(--sage-ink)" }}>{blurb}</div>
        </div>
        <div className="card">
          <div className="label">What this tab will do</div>
          <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
            {bullets.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </div>
      </div>
      <TabBar tripId={data.trip.id} active={tab === "groceries" ? "meals" : tab} />
    </main>
  );
}
