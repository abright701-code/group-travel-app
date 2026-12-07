"use client";
import { Suspense } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useRequireAuth } from "@/lib/auth.tsx";
import { useTrip } from "@/lib/trip.ts";
import { TripCtx } from "@/lib/tripctx.tsx";
import { Spinner } from "@/components/ui.tsx";

export default function TripLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const auth = useRequireAuth();
  const { data, error, reload } = useTrip(auth.ok ? id : undefined);

  if (!auth.ok) return <main className="page"><Spinner /></main>;
  if (error === "not_found" || (data && !data.me)) {
    return (
      <main className="page">
        <div className="stack" style={{ marginTop: 60 }}>
          <div className="card">
            <div className="h-card">You're not on this trip</div>
            <div>Ask an organizer for an invite link, or check you're signed in with the right email.</div>
            <Link className="btn" href="/">Go to your trips</Link>
          </div>
        </div>
      </main>
    );
  }
  if (error) return <main className="page"><div className="stack" style={{ marginTop: 60 }}><div className="err">{error}</div><button className="btn" onClick={reload}>Try again</button></div></main>;
  if (!data) return <main className="page"><Spinner /></main>;
  return <TripCtx.Provider value={{ data, reload }}><Suspense fallback={<main className="page"><Spinner /></main>}>{children}</Suspense></TripCtx.Provider>;
}
