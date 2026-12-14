"use client";
import { useSearchParams } from "next/navigation";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { IdeaForm } from "@/components/ideaform.tsx";
import { TopBar } from "@/components/ui.tsx";

export default function NewIdeaPage() {
  const { data } = useTripCtx();
  const q = useSearchParams();
  const when = q.get("when") === "meal" ? "meal" : q.get("when") === "time" ? "time" : undefined;
  return (
    <main className="page">
      <TopBar back={q.get("from") === "today" ? `/t/${data.trip.id}${q.get("day") ? `?day=${q.get("day")}` : ""}` : `/t/${data.trip.id}/ideas`}
        title={when ? "Propose something" : "New idea"} sub={`${data.trip.name} · ${when ? "for a specific day" : "wishlist"}`} />
      <IdeaForm preset={{ when, day: q.get("day") ?? undefined, time: q.get("time") ?? undefined, meal: q.get("meal") ?? undefined }} />
    </main>
  );
}
