"use client";
import { useCallback, useEffect, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { iVoted, voteCount, voters } from "@/lib/ideas.ts";
import type { Vote } from "@/lib/trip.ts";
import { Avatar } from "./ui.tsx";

const IconUp = ({ color }: { color: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
);

// One tap to vote, tap again to take it back
export function VoteButton({ type, id, label, compact }: { type: Vote["target_type"]; id: string; label: string; compact?: boolean }) {
  const { data, reload } = useTripCtx();
  const [pending, setPending] = useState<boolean | null>(null);
  const mine = pending ?? iVoted(data.votes, type, id, data.myPersonId);
  const base = voteCount(data.votes, type, id) - (iVoted(data.votes, type, id, data.myPersonId) ? 1 : 0);
  const count = base + (mine ? 1 : 0);

  async function toggle(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    if (!data.myPersonId) return;
    const next = !mine;
    setPending(next);
    const s = sb();
    const { error } = next
      ? await s.from("votes").insert({ trip_id: data.trip.id, target_type: type, target_id: id, voter_id: data.myPersonId, value: 1 })
      : await s.from("votes").delete().eq("target_type", type).eq("target_id", id).eq("voter_id", data.myPersonId);
    if (error) alert(friendly(error));
    await reload();
    setPending(null);
  }

  const size = compact ? 40 : 52;
  return (
    <button type="button" onClick={toggle} aria-pressed={mine} aria-label={`${mine ? "Remove your vote for" : "Vote for"} ${label}, ${count} vote${count === 1 ? "" : "s"}`}
      style={{
        width: size, height: size, flex: "none", borderRadius: compact ? 13 : 16, border: 0, fontWeight: 700, fontSize: compact ? 14 : 15,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 0,
        background: mine ? "var(--leaf)" : "var(--chip)", color: mine ? "var(--sage-ink)" : "var(--ink)",
        boxShadow: mine ? "inset 0 0 0 2px #74B356" : "none",
      }}>
      <IconUp color={mine ? "#2F5A2A" : "#5C675E"} />{count}
    </button>
  );
}

export function VoterList({ type, id }: { type: Vote["target_type"]; id: string }) {
  const { data } = useTripCtx();
  const ids = voters(data.votes, type, id);
  if (!ids.length) return <span className="sub">No votes yet</span>;
  const people = ids.map((v) => data.byId.get(v)).filter(Boolean);
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className="av-stack">{people.slice(0, 6).map((p) => <Avatar key={p!.id} name={p!.name} color={p!.color} size={24} />)}</span>
      <span className="sub">{people.length <= 2 ? people.map((p) => p!.name).join(" and ") : `${people[0]!.name} and ${people.length - 1} others`}</span>
    </span>
  );
}

type Comment = { id: string; author_id: string | null; body: string; created_at: string };

function ago(ts: string) {
  const m = Math.round((Date.now() - Date.parse(ts)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

export function Comments({ type, id }: { type: "idea" | "event" | "meal" | "trip" | "draft"; id: string }) {
  const { data, reload } = useTripCtx();
  const [list, setList] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data: c } = await sb().from("comments").select("id, author_id, body, created_at").eq("target_type", type).eq("target_id", id).order("created_at");
    setList((c ?? []) as Comment[]);
  }, [type, id]);
  // Reload when the trip's comment counts change (someone else posted)
  const count = data.commentCounts.get(id) ?? 0;
  useEffect(() => { load(); }, [load, count]);

  async function post() {
    if (!body.trim() || !data.myPersonId) return;
    setBusy(true);
    const { error } = await sb().from("comments").insert({ trip_id: data.trip.id, target_type: type, target_id: id, author_id: data.myPersonId, body: body.trim() });
    setBusy(false);
    if (error) { alert(friendly(error)); return; }
    setBody(""); await load(); reload();
  }
  async function remove(cid: string) {
    await sb().from("comments").delete().eq("id", cid);
    await load(); reload();
  }

  return (
    <div className="card">
      <div className="h-card">Comments</div>
      {list.length === 0 && <div className="sub">No comments yet. Start the conversation.</div>}
      {list.map((c) => {
        const a = c.author_id ? data.byId.get(c.author_id) : null;
        return (
          <div key={c.id} className="row" style={{ alignItems: "flex-start", gap: 10 }}>
            <Avatar name={a?.name ?? "?"} color={a?.color} size={30} />
            <div className="grow">
              <div><span className="strong">{a?.name ?? "Someone"}</span> <span className="sub">· {ago(c.created_at)}</span></div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: 15 }}>{c.body}</div>
            </div>
            {c.author_id === data.myPersonId && <button className="btn xs ghost" style={{ height: 30, boxShadow: "none", background: "transparent" }} onClick={() => remove(c.id)}>Delete</button>}
          </div>
        );
      })}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <textarea className="input" style={{ minHeight: 46, height: 46 }} rows={1} placeholder="Add a comment" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Comment" />
        <button className="btn xs" style={{ height: 46 }} onClick={post} disabled={busy || !body.trim()}>Post</button>
      </div>
    </div>
  );
}
