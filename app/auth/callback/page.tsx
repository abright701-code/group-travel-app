"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase.ts";
import { Spinner } from "@/components/ui.tsx";

// Landing spot for email links. The Supabase client finishes sign-in from the URL on load.
function CallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = params.get("next") || "/";
    const errDesc = params.get("error_description");
    if (errDesc) { setError(errDesc); return; }
    const client = sb();
    let done = false;
    const go = () => { if (!done) { done = true; router.replace(next); } };
    const code = params.get("code");
    (async () => {
      const { data } = await client.auth.getSession();
      if (data.session) return go();
      if (code) {
        const { error } = await client.auth.exchangeCodeForSession(code);
        if (!error) return go();
        const again = await client.auth.getSession();
        if (again.data.session) return go();
        setError("That link has expired or was opened on a different device. Request a new one.");
      }
    })();
    const { data: sub } = client.auth.onAuthStateChange((_e, s) => { if (s) go(); });
    return () => sub.subscription.unsubscribe();
  }, [params, router]);

  return (
    <main className="page tight">
      {error ? (
        <div className="stack" style={{ marginTop: 60 }}>
          <div className="card">
            <div className="h-card">That link didn't work</div>
            <div>{error}</div>
            <a className="btn" href="/login">Back to sign in</a>
          </div>
        </div>
      ) : <Spinner />}
    </main>
  );
}

export default function CallbackPage() {
  return <Suspense><CallbackInner /></Suspense>;
}
