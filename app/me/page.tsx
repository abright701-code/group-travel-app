"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useRequireAuth } from "@/lib/auth.tsx";
import { HouseholdCard } from "@/components/household.tsx";
import { Field, Spinner, TopBar, useToast } from "@/components/ui.tsx";

function MeInner() {
  const auth = useRequireAuth();
  const router = useRouter();
  const reset = useSearchParams().get("reset") === "1";
  const { toast, toastNode } = useToast();
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [venmo, setVenmo] = useState("");
  const [cashapp, setCashapp] = useState("");
  const [pw, setPw] = useState("");

  useEffect(() => {
    if (!auth.ok) return;
    sb().rpc("ensure_my_household").then(({ data }) => setHouseholdId(data as string));
    setVenmo(auth.profile?.venmo_handle ?? ""); setCashapp(auth.profile?.cashapp_handle ?? "");
  }, [auth.ok]); // eslint-disable-line react-hooks/exhaustive-deps

  async function savePay() {
    const { error } = await sb().from("profiles").update({
      venmo_handle: venmo.trim().replace(/^@/, "") || null, cashapp_handle: cashapp.trim().replace(/^\$/, "") || null,
    }).eq("id", auth.profile!.id);
    if (error) toast(friendly(error)); else { await auth.refresh(); toast("Saved"); }
  }
  async function changePw() {
    if (pw.length < 8) { toast("Passwords need at least 8 characters."); return; }
    const { error } = await sb().auth.updateUser({ password: pw });
    if (error) toast(friendly(error)); else { setPw(""); toast("Password updated"); }
  }
  async function signOut() {
    await sb().auth.signOut();
    router.replace("/login");
  }

  if (!auth.ok || !householdId) return <main className="page"><Spinner /></main>;
  return (
    <main className="page">
      <TopBar back="/" title="You and your household" sub={auth.session?.user.email} />
      <div className="stack">
        {reset && <div className="banner">Set a new password below.</div>}
        <HouseholdCard householdId={householdId} myPersonId={auth.personId} onChanged={() => auth.refresh()} />
        <div className="card">
          <div className="h-card">How people pay you back</div>
          <div className="grid2">
            <Field label="Venmo"><input className="input" placeholder="@username" value={venmo} onChange={(e) => setVenmo(e.target.value)} /></Field>
            <Field label="Cash App"><input className="input" placeholder="$cashtag" value={cashapp} onChange={(e) => setCashapp(e.target.value)} /></Field>
          </div>
          <button className="btn soft" onClick={savePay}>Save</button>
        </div>
        <div className="card">
          <div className="h-card">Password</div>
          <div className="row">
            <input className="input" type="password" autoComplete="new-password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn xs" style={{ height: 46 }} onClick={changePw}>Update</button>
          </div>
        </div>
        <button className="btn ghost" onClick={signOut}>Sign out</button>
      </div>
      {toastNode}
    </main>
  );
}

export default function MePage() { return <Suspense><MeInner /></Suspense>; }
