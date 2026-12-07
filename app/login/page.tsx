"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import { Brand, Field, Seg } from "@/components/ui.tsx";

function LoginInner() {
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const router = useRouter();
  const { ready, session } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">(params.get("mode") === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    if (ready && session) router.replace(next);
  }, [ready, session, next, router]);

  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (mode === "signup") {
        if (!name.trim()) throw new Error("Add your first name so your group knows who you are.");
        if (password.length < 8) throw new Error("Passwords need at least 8 characters.");
        const { data, error } = await sb().auth.signUp({
          email: email.trim(), password,
          options: { data: { display_name: name.trim() }, emailRedirectTo: redirectTo() },
        });
        if (error) throw error;
        if (!data.session) setSent(`We sent a confirmation link to ${email.trim()}. Open it on this device to finish.`);
      } else {
        const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (err) {
      setError(friendly(err));
    } finally {
      setBusy(false);
    }
  }

  async function magicLink() {
    if (!email.trim()) { setError("Enter your email first."); return; }
    setBusy(true); setError(null);
    const { error } = await sb().auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirectTo(), shouldCreateUser: false } });
    setBusy(false);
    if (error) setError(/Signups not allowed|not found/i.test(error.message) ? "No account with that email yet. Create one instead." : friendly(error));
    else setSent(`Check ${email.trim()} for a sign-in link. Open it on this device.`);
  }

  async function forgot() {
    if (!email.trim()) { setError("Enter your email first, then tap Forgot password."); return; }
    setBusy(true); setError(null);
    const { error } = await sb().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/me?reset=1")}` });
    setBusy(false);
    if (error) setError(friendly(error));
    else setSent(`If there's an account for ${email.trim()}, a reset link is on its way.`);
  }

  return (
    <main className="page tight">
      <div className="home-top" style={{ paddingTop: 40 }}>
        <Brand />
        <h1 className="h-hero">{mode === "signup" ? "Make your account" : "Welcome back"}</h1>
        <div className="sub" style={{ fontSize: 15 }}>
          {mode === "signup" ? "Plan the trip, claim a meal and settle up, all in one place." : "Sign in to see your trips."}
        </div>
      </div>

      <div className="stack" style={{ marginTop: 18 }}>
        <Seg value={mode} onChange={(v) => { setMode(v); setError(null); setSent(null); }}
          options={[{ value: "signin", label: "Sign in" }, { value: "signup", label: "Create account" }]} />

        {sent ? (
          <div className="card">
            <div className="h-card">Check your email</div>
            <div>{sent}</div>
            <button className="btn ghost" onClick={() => setSent(null)}>Back</button>
          </div>
        ) : (
          <form className="card" onSubmit={submit}>
            {mode === "signup" && (
              <Field label="First name">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
              </Field>
            )}
            <Field label="Email">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" required />
            </Field>
            <Field label="Password">
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : undefined} />
            </Field>
            {error && <div className="err" role="alert">{error}</div>}
            <button className="btn" type="submit" disabled={busy}>{busy ? "One moment…" : mode === "signup" ? "Create account" : "Sign in"}</button>
            {mode === "signin" && (
              <div className="between">
                <button type="button" className="btn xs soft" onClick={magicLink} disabled={busy}>Email me a sign-in link</button>
                <button type="button" className="btn xs ghost" onClick={forgot} disabled={busy}>Forgot password</button>
              </div>
            )}
          </form>
        )}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return <Suspense><LoginInner /></Suspense>;
}
