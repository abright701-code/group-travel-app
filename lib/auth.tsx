"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase.ts";

export type Profile = {
  id: string; display_name: string; color: string; onboarded: boolean;
  venmo_handle: string | null; cashapp_handle: string | null;
};

type AuthState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  personId: string | null;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthState>({ ready: false, session: null, profile: null, personId: null, refresh: async () => {} });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); setPersonId(null); return; }
    const [p, person] = await Promise.all([
      sb().from("profiles").select("*").eq("id", s.user.id).maybeSingle(),
      sb().from("people").select("id").eq("profile_id", s.user.id).maybeSingle(),
    ]);
    setProfile((p.data as Profile) ?? null);
    setPersonId(person.data?.id ?? null);
  }, []);

  useEffect(() => {
    const client = sb();
    client.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setReady(true);
    });
    const { data: sub } = client.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      // defer so we don't call Supabase inside its own callback
      setTimeout(() => loadProfile(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const refresh = useCallback(async () => { await loadProfile(session); }, [loadProfile, session]);

  return <Ctx.Provider value={{ ready, session, profile, personId, refresh }}>{children}</Ctx.Provider>;
}

export function useAuth() { return useContext(Ctx); }

// Sends signed-out people to sign in, and new accounts through setup first
export function useRequireAuth(opts: { allowUnonboarded?: boolean } = {}) {
  const auth = useAuth();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (!auth.ready) return;
    if (!auth.session) {
      router.replace(`/login?next=${encodeURIComponent(path)}`);
    } else if (auth.profile && !auth.profile.onboarded && !opts.allowUnonboarded) {
      router.replace(`/welcome?next=${encodeURIComponent(path)}`);
    }
  }, [auth.ready, auth.session, auth.profile, path, router, opts.allowUnonboarded]);
  const ok = auth.ready && !!auth.session && !!auth.profile && (opts.allowUnonboarded || auth.profile.onboarded);
  return { ...auth, ok };
}
