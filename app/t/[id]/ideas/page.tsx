"use client";
import Link from "next/link";
import { useState } from "react";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dollars, fmtDuration, voteCount } from "@/lib/ideas.ts";
import { dayShort, fmtTime, monthDay } from "@/lib/dates.ts";
import { MEAL_NAMES, type MealType } from "@/lib/meals.ts";
import { pc } from "@/lib/colors.ts";
import type { Idea } from "@/lib/trip.ts";
import { VoteButton } from "@/components/social.tsx";
import { Avatar, IconChevron, IconPlus, Seg, TabBar, TopBar } from "@/components/ui.tsx";

export default function IdeasPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const [filter, setFilter] = useState<"all" | "activity" | "meal">("all");

  const keyDates = [["Ideas close", trip.ideas_close], ["Voting ends", trip.voting_ends], ["Draft due", trip.draft_due]].filter(([, d]) => d) as [string, string][];
  const proposedEvents = data.events.filter((e) => e.status === "proposed");
  const proposedMeals = data.mealProposals.filter((p) => p.status === "proposed");
  const wishlist = data.ideas
    .filter((i) => i.status === "wishlist" && (filter === "all" || i.kind === filter))
    .sort((a, b) => voteCount(data.votes, "idea", b.id) - voteCount(data.votes, "idea", a.id) || b.created_at.localeCompare(a.created_at));

  const proposals = [
    ...proposedEvents.map((e) => ({ key: e.id, kind: "event" as const, day: e.day, time: e.start_time, title: e.title, by: e.suggested_by ?? e.owner_person_id, href: `/t/${trip.id}/event/${e.id}`, voteType: "event" as const })),
    ...proposedMeals.map((p) => {
      const idea = data.ideas.find((i) => i.id === p.idea_id);
      return { key: p.id, kind: "meal" as const, day: p.day, time: null, title: idea?.title ?? "Restaurant", by: p.suggested_by, href: `/t/${trip.id}/ideas/${p.idea_id}`, voteType: "meal" as const, mealType: p.meal_type };
    }),
  ].filter((p) => filter === "all" || (filter === "meal") === (p.kind === "meal"))
    .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "") || (a.time ?? "").localeCompare(b.time ?? ""));

  return (
    <main className="page">
      <TopBar title="Ideas" sub={`${trip.name} · sorted by votes`}
        right={<Link href={`/t/${trip.id}/ideas/new`} aria-label="Add an idea" style={{ width: 44, height: 44, borderRadius: 22, background: "var(--sage)", display: "flex", alignItems: "center", justifyContent: "center" }}><IconPlus color="#fff" width={2.4} /></Link>} />
      <div className="stack s9">
        {keyDates.length > 0 && (
          <div className="card flat" style={{ display: "grid", gridTemplateColumns: `repeat(${keyDates.length}, minmax(0, 1fr))`, gap: 8, borderRadius: 18, padding: "12px 14px" }}>
            {keyDates.map(([label, d]) => <div key={label}><div className="label small">{label}</div><div className="strong" style={{ fontSize: 14 }}>{monthDay(d)}</div></div>)}
          </div>
        )}
        <Seg value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "activity", label: "Activities" }, { value: "meal", label: "Meals out" }]} />

        {proposals.length > 0 && <div className="label" style={{ marginTop: 4 }}>Proposed for a day</div>}
        {proposals.map((p) => {
          const by = p.by ? data.byId.get(p.by) : null;
          return (
            <Link key={p.key} href={p.href} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, padding: "12px 14px", border: `2px dashed ${pc(by?.color ?? "blue").ring}`, boxShadow: "none" }}>
              {by && <Avatar name={by.name} color={by.color} size={32} />}
              <div className="grow">
                <div className="h-item">{p.title}</div>
                <div className="sub">{p.day ? `${dayShort(p.day)} ${monthDay(p.day)}` : "No day yet"}{p.kind === "meal" && "mealType" in p ? ` · ${MEAL_NAMES[p.mealType as MealType]}` : p.time ? ` · ${fmtTime(p.time)}` : ""}{by ? ` · ${by.name}'s pick` : ""}</div>
              </div>
              <VoteButton type={p.voteType} id={p.key} label={p.title} />
            </Link>
          );
        })}

        <div className="label" style={{ marginTop: 4 }}>Wishlist</div>
        {wishlist.length === 0 && (
          <div className="card">
            <div className="h-card">No ideas yet</div>
            <div className="sub" style={{ fontSize: 15 }}>Add anything you'd like to do or eat. No dates needed. Everyone votes, and the best ideas rise to the top.</div>
            <Link className="btn soft" href={`/t/${trip.id}/ideas/new`}><IconPlus size={18} />Add the first idea</Link>
          </div>
        )}
        {wishlist.map((i) => <IdeaRow key={i.id} idea={i} />)}

        {data.activeDraft ? (
          <Link href={`/t/${trip.id}/draft/${data.activeDraft.id}`} className="card flat" style={{ background: "var(--leaf)", flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4, color: "var(--sage-ink)" }}>
            <div className="grow"><div className="strong">{data.activeDraft.author_id === data.myPersonId ? "Your" : `${data.byId.get(data.activeDraft.author_id ?? "")?.name ?? "A"}'s`} draft is out for votes</div><div className="small">Review it, vote and suggest changes.</div></div>
            <IconChevron size={20} />
          </Link>
        ) : (
          <Link href={`/t/${trip.id}/explore`} className="card flat" style={{ background: "var(--leaf)", flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4, color: "var(--sage-ink)" }}>
            <div className="grow"><div className="strong">Turn ideas into a plan</div><div className="small">Explore: place ideas on the days, see what overlaps, then send a draft for votes.</div></div>
            <IconChevron size={20} />
          </Link>
        )}
      </div>
      <TabBar tripId={trip.id} active="ideas" />
    </main>
  );
}

function IdeaRow({ idea }: { idea: Idea }) {
  const { data } = useTripCtx();
  const by = idea.suggested_by ? data.byId.get(idea.suggested_by) : null;
  const comments = data.commentCounts.get(idea.id) ?? 0;
  const events = data.events.filter((e) => e.idea_id === idea.id);
  const mealProps = data.mealProposals.filter((p) => p.idea_id === idea.id);
  const bits: string[] = [];
  if (idea.kind === "meal") bits.push("Meal out");
  if (idea.cost_per_person_cents != null) bits.push(`${dollars(idea.cost_per_person_cents)} a person`);
  if (idea.duration_minutes) bits.push(fmtDuration(idea.duration_minutes));
  if (idea.needs_tickets) bits.push("needs tickets");
  if (idea.kind === "meal" && idea.location) bits.push(idea.location);
  if (comments) bits.push(`${comments} comment${comments === 1 ? "" : "s"}`);
  const sub = bits.length ? bits.join(" · ") : idea.notes ?? (by ? `${by.name}'s idea` : "");

  return (
    <Link href={`/t/${data.trip.id}/ideas/${idea.id}`} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, padding: "12px 14px" }}>
      {by ? <Avatar name={by.name} color={by.color} size={32} /> : <span style={{ width: 32 }} />}
      <div className="grow">
        <div className="h-item">{idea.title}</div>
        {sub && <div className="sub" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
        {(idea.meal_types.length > 0 || events.length > 0 || mealProps.length > 0) && (
          <div className="wrap" style={{ marginTop: 5, gap: 5 }}>
            {events.some((e) => e.status === "confirmed") && <span className="chip leaf">On the calendar</span>}
            {events.filter((e) => e.status === "proposed").slice(0, 1).map((e) => <span key={e.id} className="chip">Proposed {e.day ? dayShort(e.day) : ""}</span>)}
            {mealProps.some((p) => p.status === "locked") && <span className="chip leaf">On the calendar</span>}
            {idea.kind === "meal" && idea.meal_types.map((t) => <span key={t} className="chip butter">{MEAL_NAMES[t as MealType] ?? t}</span>)}
          </div>
        )}
      </div>
      <VoteButton type="idea" id={idea.id} label={idea.title} />
    </Link>
  );
}
