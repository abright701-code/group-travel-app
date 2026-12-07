"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function sb(): SupabaseClient {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    );
  }
  return client;
}

// Turn a Supabase error into a sentence people can read
export function friendly(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err);
  if (/Invalid login credentials/i.test(msg)) return "That email and password don't match.";
  if (/already registered/i.test(msg)) return "There's already an account with that email. Try signing in.";
  if (/Password should be/i.test(msg)) return "Passwords need at least 8 characters.";
  if (/rate limit/i.test(msg)) return "Too many emails sent just now. Wait a minute and try again.";
  if (/Failed to fetch|NetworkError/i.test(msg)) return "You look offline. Try again when you have signal.";
  return msg;
}
