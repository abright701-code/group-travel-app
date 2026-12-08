"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useRequireAuth } from "@/lib/auth.tsx";
import { DateRange } from "@/components/daterange.tsx";
import { InvitePeople } from "@/components/invite.tsx";
import { Field, Spinner, TopBar } from "@/components/ui.tsx";

export default function NewTrip() {
  const auth = useRequireAuth();
  const router = useRouter();
  const [step, setStep] = useState<"details" | "people">("details");
  const [tripId, setTripId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const none = useMemo(() => new Set<string>(), []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the trip a name."); return; }
    if (!start) { setError("Pick the trip dates."); return; }
    setBusy(true); setError(null);
    const { data, error } = await sb().rpc("create_trip", { p_name: name.trim(), p_start: start, p_end: end || start, p_location: location.trim() || null });
    setBusy(false);
    if (error) { setError(friendly(error)); return; }
    setTripId(data as string);
    setStep("people");
    window.scrollTo(0, 0);
  }

  if (!auth.ok) return <main className="page"><Spinner /></main>;

  if (step === "people" && tripId) {
    return (
      <main className="page">
        <TopBar title="Who's coming?" sub={`${name} · optional, you can do this later`} />
        <div className="stack">
          <InvitePeople tripId={tripId} excludeIds={none} submitLabel="Add people" onInvited={() => router.replace(`/t/${tripId}/setup`)} />
          <button className="btn ghost" onClick={() => router.replace(`/t/${tripId}/setup`)}>Skip for now</button>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <TopBar title="New trip" sub="You can change any of this later" back="/" />
      <form className="stack" onSubmit={create}>
        <div className="card">
          <Field label="Trip name"><input className="input" placeholder="Lake House Weekend" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="Where (optional)"><input className="input" placeholder="Address or place name" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
          <DateRange start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e); }} />
        </div>
        {error && <div className="err" role="alert">{error}</div>}
        <div className="dock"><button className="btn" type="submit" disabled={busy}>{busy ? "Creating…" : "Next: who's coming"}</button></div>
      </form>
    </main>
  );
}
