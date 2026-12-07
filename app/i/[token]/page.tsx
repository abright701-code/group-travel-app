"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useAuth } from "@/lib/auth.tsx";
import { dayShort, longRange } from "@/lib/dates.ts";
import { Avatar, Brand, IconCalendar, IconPin, IconUsers, Spinner } from "@/components/ui.tsx";

type Preview = {
  trip_id: string; trip_name: string; start_date: string; end_date: string; location: string | null;
  household_id: string; household_name: string; inviter: string | null; inviter_color: string | null;
  people_count: number; household_count: number;
  members: { id: string; name: string; color: string; has_account: boolean }[];
  planned: { day: string; title: string; status: string; owner_color: string | null; owner_name: string | null }[];
};

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const auth = useAuth();
  const router = useRouter();
  const [p, setP] = useState<Preview | null | undefined>(undefined);
  const [already, setAlready] = useState(false);
  const [claim, setClaim] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    sb().rpc("get_invite_preview", { p_token: token }).then(({ data }) => setP((data as Preview) ?? null));
  }, [token]);

  useEffect(() => {
    if (!p || !auth.personId) return;
    sb().from("trip_people").select("person_id").eq("trip_id", p.trip_id).eq("person_id", auth.personId).maybeSingle()
      .then(({ data }) => setAlready(!!data));
    // Pre-select the person whose name matches the account
    const me = auth.profile?.display_name.trim().toLowerCase();
    const match = p.members.find((m) => !m.has_account && m.name.trim().toLowerCase() === me);
    if (match) setClaim(match.id);
  }, [p, auth.personId, auth.profile]);

  async function join() {
    if (!p) return;
    const open = p.members.filter((m) => !m.has_account);
    if (open.length > 0 && claim === null) { setError("Pick which one is you."); return; }
    setBusy(true); setError(null);
    const { data, error } = await sb().rpc("accept_invite", { p_token: token, p_claim: claim && claim !== "new" ? claim : null });
    if (error) { setError(friendly(error)); setBusy(false); return; }
    await auth.refresh();
    router.replace(`/t/${data}/household?welcome=1`);
  }

  if (p === undefined || !auth.ready) return <main className="page"><Spinner /></main>;
  if (p === null) {
    return (
      <main className="page">
        <div className="home-top"><Brand /></div>
        <div className="stack" style={{ marginTop: 20 }}>
          <div className="card">
            <div className="h-card">This invite link isn't active</div>
            <div>It may have been replaced with a new one. Ask whoever invited you to send it again.</div>
            <Link className="btn ghost" href="/">Go home</Link>
          </div>
        </div>
      </main>
    );
  }

  const names = p.members.map((m) => m.name);
  const nameList = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const byDay = new Map<string, Preview["planned"]>();
  for (const e of p.planned) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const openPeople = p.members.filter((m) => !m.has_account);
  const next = `/i/${token}`;

  return (
    <main className="page" style={{ paddingBottom: 220 }}>
      <div className="home-top" style={{ paddingTop: 20 }}>
        <Brand />
        <div className="row" style={{ gap: 12, marginTop: 6 }}>
          {p.inviter && <Avatar name={p.inviter} color={p.inviter_color} size={36} ring="var(--oat)" />}
          <div style={{ fontSize: 15, lineHeight: 1.4 }}><b>{p.inviter ?? "Someone"}</b> invited your household to a trip</div>
        </div>
        <div className="card hero" style={{ gap: 10 }}>
          <div className="h-page" style={{ fontSize: 25 }}>{p.trip_name}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: "var(--sage-ink)" }}>
            <div className="row" style={{ gap: 8 }}><IconCalendar size={17} color="#2F5A2A" />{longRange(p.start_date, p.end_date)}</div>
            {p.location && <div className="row" style={{ gap: 8 }}><IconPin size={17} color="#2F5A2A" />{p.location}</div>}
            <div className="row" style={{ gap: 8 }}><IconUsers size={17} color="#2F5A2A" />{p.people_count} people · {p.household_count} households</div>
          </div>
        </div>

        <div className="card">
          <div className="label">Your household, set up by {p.inviter ?? "the organizer"}</div>
          <div className="row">
            <span className="av-stack">{p.members.map((m) => <Avatar key={m.id} name={m.name} color={m.color} size={30} />)}</span>
            <div style={{ fontSize: 15 }}>{nameList}</div>
          </div>
        </div>

        {byDay.size > 0 && (
          <div className="card">
            <div className="label">Planned so far</div>
            <div className="list">
              {[...byDay].map(([day, list]) => (
                <div key={day} className="li" style={{ minHeight: 44 }}>
                  <span style={{ width: 34, fontWeight: 700, fontSize: 14, color: "var(--muted)" }}>{dayShort(day)}</span>
                  <span className="grow" style={{ fontSize: 14 }}>{list.map((e) => e.status === "proposed" ? `${e.title} (proposed)` : e.title).join(" · ")}</span>
                  {list[0].owner_name && <Avatar name={list[0].owner_name} color={list[0].owner_color} size={26} />}
                </div>
              ))}
            </div>
          </div>
        )}

        {auth.session && !already && openPeople.length > 0 && (
          <div className="card">
            <div className="h-card">Which one are you?</div>
            <div className="wrap">
              {openPeople.map((m) => (
                <button key={m.id} className={`chip ${claim === m.id ? "leaf" : ""}`} aria-pressed={claim === m.id} style={{ fontSize: 14, padding: "8px 14px" }} onClick={() => setClaim(m.id)}>{m.name}</button>
              ))}
              <button className={`chip ${claim === "new" ? "leaf" : ""}`} aria-pressed={claim === "new"} style={{ fontSize: 14, padding: "8px 14px" }} onClick={() => setClaim("new")}>Someone else</button>
            </div>
          </div>
        )}
      </div>

      <div className="dock">
        {error && <div className="err center">{error}</div>}
        {!auth.session ? (
          <>
            <Link className="btn" href={`/login?mode=signup&next=${encodeURIComponent(next)}`}>Create an account to join</Link>
            <Link className="btn ghost" href={`/login?next=${encodeURIComponent(next)}`}>I already have an account</Link>
            <div className="sub center">Joining takes about 2 minutes. Your details are already filled in.</div>
          </>
        ) : already ? (
          <Link className="btn" href={`/t/${p.trip_id}`}>You're on this trip. Open it</Link>
        ) : (
          <>
            <button className="btn" onClick={join} disabled={busy}>{busy ? "Joining…" : `Join ${p.trip_name}`}</button>
            <div className="sub center">Signed in as {auth.profile?.display_name}. Not you? <button className="btn xs ghost" style={{ display: "inline-flex", height: 30 }} onClick={() => sb().auth.signOut()}>Sign out</button></div>
          </>
        )}
      </div>
    </main>
  );
}
