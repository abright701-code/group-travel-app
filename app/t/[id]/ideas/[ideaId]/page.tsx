"use client";
import Link from "next/link";
import { useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dollars, fmtDuration } from "@/lib/ideas.ts";
import { dayLong, dayShort, fmtTime, monthDay } from "@/lib/dates.ts";
import { MEAL_NAMES, slotsForDay, type MealType } from "@/lib/meals.ts";
import type { MealProposal } from "@/lib/trip.ts";
import { DayPicker, IdeaForm } from "@/components/ideaform.tsx";
import { ClearableInput } from "@/components/fields.tsx";
import { Comments, VoteButton, VoterList } from "@/components/social.tsx";
import { Avatar, Field, IconCalendar, IconClock, IconLink, IconPin, IconTrash, IconWallet, Sheet, TopBar, useToast } from "@/components/ui.tsx";

export default function IdeaPage() {
  const { data, reload } = useTripCtx();
  const { ideaId } = useParams<{ ideaId: string }>();
  const router = useRouter();
  const editing = useSearchParams().get("edit") === "1";
  const { toast, toastNode } = useToast();
  const [suggesting, setSuggesting] = useState(false);
  const idea = data.ideas.find((i) => i.id === ideaId);
  const { trip } = data;

  if (!idea) {
    return (
      <main className="page">
        <TopBar back={`/t/${trip.id}/ideas`} title="Idea not found" />
        <div className="stack"><div className="card"><div>It may have been removed.</div><Link className="btn ghost" href={`/t/${trip.id}/ideas`}>Back to ideas</Link></div></div>
      </main>
    );
  }
  if (editing) {
    return (
      <main className="page">
        <TopBar back={`/t/${trip.id}/ideas/${idea.id}`} title="Edit idea" sub={idea.title} />
        <IdeaForm idea={idea} />
      </main>
    );
  }

  const by = idea.suggested_by ? data.byId.get(idea.suggested_by) : null;
  const mine = idea.suggested_by === data.myPersonId;
  const canEdit = mine || data.isOrganizer;
  const events = data.events.filter((e) => e.idea_id === idea.id);
  const props = data.mealProposals.filter((p) => p.idea_id === idea.id);

  async function remove() {
    if (!confirm(`Remove ${idea!.title} from the wishlist?`)) return;
    const { error } = await sb().from("ideas").update({ status: "dropped" }).eq("id", idea!.id);
    if (error) toast(friendly(error)); else { await reload(); router.replace(`/t/${trip.id}/ideas`); }
  }

  async function lockMeal(p: MealProposal) {
    const { error } = await sb().rpc("lock_meal_proposal", { p_proposal: p.id });
    if (error) toast(friendly(error)); else { await reload(); toast("Locked in. It's on the calendar."); }
  }
  async function dropMeal(p: MealProposal) {
    const { error } = await sb().from("meal_proposals").update({ status: "dropped" }).eq("id", p.id);
    if (error) { toast(friendly(error)); return; }
    // Back to the wishlist if nothing else is proposed for it
    if (idea!.status === "scheduled" && !props.some((x) => x.id !== p.id && x.status !== "dropped")) {
      await sb().from("ideas").update({ status: "wishlist" }).eq("id", idea!.id);
    }
    await reload(); toast("Proposal dropped");
  }

  const rows: [React.ReactNode, string][] = [];
  if (idea.link) rows.push([<IconLink key="l" size={19} color="#5C675E" />, idea.link]);
  if (idea.location || idea.restaurant_address) rows.push([<IconPin key="p" size={19} color="#5C675E" />, (idea.location || idea.restaurant_address)!]);
  if (idea.restaurant_hours) rows.push([<IconClock key="h" size={19} color="#5C675E" />, idea.restaurant_hours]);
  if (idea.duration_minutes) rows.push([<IconClock key="d" size={19} color="#5C675E" />, fmtDuration(idea.duration_minutes)]);
  if (idea.cost_per_person_cents != null || idea.needs_tickets) rows.push([<IconWallet key="c" size={19} color="#5C675E" />,
    [idea.cost_per_person_cents != null ? `${dollars(idea.cost_per_person_cents)} a person` : "", idea.needs_tickets ? "needs tickets" : ""].filter(Boolean).join(" · ")]);

  return (
    <main className="page">
      <TopBar back={`/t/${trip.id}/ideas`} title={idea.title} sub={`${idea.kind === "meal" ? "Meal out" : "Activity"} · ${by ? (mine ? "your idea" : `${by.name}'s idea`) : "wishlist"}`}
        right={canEdit && <Link className="btn xs ghost" href={`/t/${trip.id}/ideas/${idea.id}?edit=1`}>Edit</Link>} />
      <div className="stack">
        <div className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {by && <Avatar name={by.name} color={by.color} size={36} />}
          <div className="grow"><VoterList type="idea" id={idea.id} /></div>
          <VoteButton type="idea" id={idea.id} label={idea.title} />
        </div>

        {(rows.length > 0 || idea.notes || idea.meal_types.length > 0) && (
          <div className="card" style={{ gap: 0 }}>
            {rows.map(([icon, text], i) => (
              <div key={i} className="row" style={{ minHeight: 44, gap: 12 }}>
                {icon}
                {i === 0 && idea.link ? <a href={idea.link} target="_blank" rel="noreferrer" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text.replace(/^https?:\/\/(www\.)?/, "")}</a>
                  : <span>{text}</span>}
              </div>
            ))}
            {idea.menu_url && <div className="row" style={{ minHeight: 44, gap: 12 }}><IconLink size={19} color="#5C675E" /><a href={idea.menu_url} target="_blank" rel="noreferrer">Menu</a></div>}
            {idea.meal_types.length > 0 && <div className="wrap" style={{ padding: "8px 0" }}>{idea.meal_types.map((t) => <span key={t} className="chip butter">{MEAL_NAMES[t as MealType] ?? t}</span>)}</div>}
            {idea.notes && <div style={{ padding: "8px 0", whiteSpace: "pre-wrap" }}>{idea.notes}</div>}
          </div>
        )}

        {(events.length > 0 || props.length > 0) && (
          <div className="card">
            <div className="h-card">On the calendar</div>
            {events.map((e) => (
              <Link key={e.id} href={`/t/${trip.id}/event/${e.id}`} className="row" style={{ minHeight: 44, textDecoration: "none", color: "var(--ink)" }}>
                <IconCalendar size={19} color="#5C675E" />
                <span className="grow">{e.day ? `${dayLong(e.day)}, ${monthDay(e.day)}` : "No day yet"}{e.start_time ? ` · ${fmtTime(e.start_time)}` : ""}</span>
                <span className={`chip ${e.status === "confirmed" ? "leaf" : ""}`}>{e.status === "confirmed" ? "Locked in" : "Proposed"}</span>
              </Link>
            ))}
            {props.map((p) => (
              <div key={p.id} className="row" style={{ minHeight: 48 }}>
                <IconCalendar size={19} color="#5C675E" />
                <span className="grow">{dayShort(p.day)} {monthDay(p.day)} · {MEAL_NAMES[p.meal_type as MealType]}</span>
                {p.status === "locked" ? <span className="chip leaf">Locked in</span> : (
                  <>
                    <VoteButton type="meal" id={p.id} label={`${idea.title} for ${dayLong(p.day)} ${p.meal_type}`} compact />
                    {data.isOrganizer && <button className="btn xs" onClick={() => lockMeal(p)}>Lock in</button>}
                    {(data.isOrganizer || p.suggested_by === data.myPersonId || mine) && <button className="btn xs ghost" aria-label="Drop proposal" onClick={() => dropMeal(p)}><IconTrash size={16} /></button>}
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        <button className="btn soft" onClick={() => setSuggesting(true)}><IconCalendar size={18} />{idea.kind === "meal" ? "Suggest it for a meal" : "Suggest a day and time"}</button>
        <Comments type="idea" id={idea.id} />
        {canEdit && <button className="btn danger" onClick={remove}><IconTrash size={18} />Remove from wishlist</button>}
      </div>
      {suggesting && <SuggestSheet ideaId={idea.id} onClose={() => setSuggesting(false)} onDone={async (msg, href) => { setSuggesting(false); await reload(); toast(msg); if (href) router.push(href); }} />}
      {toastNode}
    </main>
  );
}

// Propose a wishlist idea for a day: an activity becomes a proposed event, a restaurant a proposal for one meal
function SuggestSheet({ ideaId, onClose, onDone }: { ideaId: string; onClose: () => void; onDone: (msg: string, href?: string) => void }) {
  const { data } = useTripCtx();
  const idea = data.ideas.find((i) => i.id === ideaId)!;
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [meal, setMeal] = useState<string>(idea.meal_types[0] ?? "dinner");
  const [busy, setBusy] = useState(false);
  const slots = day ? slotsForDay(day, data.trip.meal_defaults, data.meals).filter((s) => s.enabled) : [];
  // The person who had the idea owns what it becomes
  const owner = idea.suggested_by ?? data.myPersonId;

  async function go() {
    if (!day) { alert("Pick a day."); return; }
    setBusy(true);
    const s = sb();
    if (idea.kind === "meal") {
      const { error } = await s.from("meal_proposals").insert({ trip_id: data.trip.id, idea_id: idea.id, day, meal_type: meal, suggested_by: owner });
      setBusy(false);
      if (error) alert(friendly(error)); else onDone(`Proposed for ${dayLong(day)} ${meal}`);
    } else {
      const { data: ev, error } = await s.from("events").insert({
        trip_id: data.trip.id, idea_id: idea.id, title: idea.title, status: "proposed", owner_person_id: owner, suggested_by: owner,
        day, start_time: time || null, duration_minutes: idea.duration_minutes, location: idea.location, link: idea.link, notes: idea.notes,
        cost_per_person_cents: idea.cost_per_person_cents, needs_tickets: idea.needs_tickets, ticket_status: idea.needs_tickets ? "to_buy" : null,
      }).select("id").single();
      setBusy(false);
      if (error) alert(friendly(error)); else onDone("Proposed on the calendar", `/t/${data.trip.id}/event/${ev.id}`);
    }
  }

  return (
    <Sheet open onClose={onClose} title={idea.kind === "meal" ? "Suggest for a meal" : "Suggest a day and time"}>
      <div className="card">
        <div className="label">Day</div>
        <DayPicker value={day} onChange={setDay} />
        {day && idea.kind === "activity" && <Field label="Start time (optional)"><ClearableInput type="time" label="Start time" value={time} onChange={setTime} /></Field>}
        {day && idea.kind === "meal" && (
          <>
            <div className="label">Meal</div>
            <div className="wrap">
              {slots.map((sl) => (
                <button key={sl.type} type="button" className={`chip ${meal === sl.type ? "leaf" : ""}`} aria-pressed={meal === sl.type} style={{ minHeight: 38 }} onClick={() => setMeal(sl.type)}>
                  {sl.name} {fmtTime(sl.time)}{sl.row?.owner_person_id ? " · claimed" : ""}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="sub">It shows on the calendar as a proposal open to votes. An organizer locks it in. {idea.suggested_by && idea.suggested_by !== data.myPersonId ? `${data.byId.get(idea.suggested_by)?.name ?? "Whoever had the idea"} will own it.` : "You'll own it."}</div>
        <button className="btn" onClick={go} disabled={busy}>{busy ? "Proposing…" : "Propose it"}</button>
      </div>
    </Sheet>
  );
}
