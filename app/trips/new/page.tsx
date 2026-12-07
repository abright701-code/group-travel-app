"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useRequireAuth } from "@/lib/auth.tsx";
import { Field, Spinner, TopBar } from "@/components/ui.tsx";

export default function NewTrip() {
  const auth = useRequireAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !start || !end) { setError("Add a name and both dates."); return; }
    if (end < start) { setError("The trip has to end on or after the day it starts."); return; }
    setBusy(true); setError(null);
    const { data, error } = await sb().rpc("create_trip", { p_name: name.trim(), p_start: start, p_end: end, p_location: location.trim() || null });
    if (error) { setError(friendly(error)); setBusy(false); return; }
    router.replace(`/t/${data}/setup`);
  }

  if (!auth.ok) return <main className="page"><Spinner /></main>;

  return (
    <main className="page">
      <TopBar title="New trip" sub="You can change any of this later" back="/" />
      <form className="stack" onSubmit={create}>
        <div className="card">
          <Field label="Trip name"><input className="input" placeholder="Lake House Weekend" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="Where (address or place name)"><input className="input" placeholder="Optional" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
          <div className="grid2">
            <Field label="Starts"><input className="input" type="date" value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} /></Field>
            <Field label="Ends"><input className="input" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
          <div className="sub">Your household comes along automatically. You'll invite the others next.</div>
        </div>
        {error && <div className="err" role="alert">{error}</div>}
        <div className="dock"><button className="btn" type="submit" disabled={busy}>{busy ? "Creating…" : "Create trip"}</button></div>
      </form>
    </main>
  );
}
