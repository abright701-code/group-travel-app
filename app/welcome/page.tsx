"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase.ts";
import { useRequireAuth } from "@/lib/auth.tsx";
import { HouseholdCard } from "@/components/household.tsx";
import { Field, Spinner, TopBar } from "@/components/ui.tsx";

function WelcomeInner() {
  const auth = useRequireAuth({ allowUnonboarded: true });
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [venmo, setVenmo] = useState("");
  const [cashapp, setCashapp] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!auth.ok) return;
    if (auth.profile?.onboarded) { router.replace(next); return; }
    sb().rpc("ensure_my_household").then(({ data }) => setHouseholdId(data as string));
    setVenmo(auth.profile?.venmo_handle ?? ""); setCashapp(auth.profile?.cashapp_handle ?? "");
  }, [auth.ok]); // eslint-disable-line react-hooks/exhaustive-deps

  async function finish() {
    setBusy(true);
    await sb().from("profiles").update({
      onboarded: true,
      venmo_handle: venmo.trim().replace(/^@/, "") || null,
      cashapp_handle: cashapp.trim().replace(/^\$/, "") || null,
    }).eq("id", auth.profile!.id);
    await auth.refresh();
    router.replace(next);
  }

  if (!auth.ok || !householdId) return <main className="page"><Spinner /></main>;

  return (
    <main className="page">
      <TopBar title={`Welcome, ${auth.profile?.display_name}`} sub="Set up your household once. Every trip reuses it." />
      <div className="stack">
        <HouseholdCard householdId={householdId} myPersonId={auth.personId} />
        <div className="card">
          <div className="h-card">How people pay you back</div>
          <div className="sub">Optional. Used for the settle-up links at the end of a trip.</div>
          <div className="grid2">
            <Field label="Venmo"><input className="input" placeholder="@username" value={venmo} onChange={(e) => setVenmo(e.target.value)} /></Field>
            <Field label="Cash App"><input className="input" placeholder="$cashtag" value={cashapp} onChange={(e) => setCashapp(e.target.value)} /></Field>
          </div>
        </div>
      </div>
      <div className="dock"><button className="btn" onClick={finish} disabled={busy}>Looks good</button></div>
    </main>
  );
}

export default function WelcomePage() {
  return <Suspense><WelcomeInner /></Suspense>;
}
