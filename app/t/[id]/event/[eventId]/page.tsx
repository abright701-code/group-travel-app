"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dollars, fmtDuration, toCents, voteCount } from "@/lib/ideas.ts";
import { dayLong, fmtTime, localToday, monthDay, shortDay } from "@/lib/dates.ts";
import { pc } from "@/lib/colors.ts";
import type { EventRow, Member } from "@/lib/trip.ts";
import { DURATIONS, DayPicker } from "@/components/ideaform.tsx";
import { ClearableInput } from "@/components/fields.tsx";
import { Comments, VoteButton, VoterList } from "@/components/social.tsx";
import { Avatar, Field, IconCheck, IconClock, IconLink, IconPin, IconWallet, Sheet, Switch, TopBar, useToast } from "@/components/ui.tsx";

export default function EventPage() {
  const { data, reload } = useTripCtx();
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [editing, setEditing] = useState(false);
  const [handing, setHanding] = useState(false);
  const [buying, setBuying] = useState(false);
  const [dropped, setDropped] = useState<EventRow | null>(null);
  const { trip } = data;
  const e = data.events.find((x) => x.id === eventId);

  // Dropped events aren't in the trip data; fetch it so the page can say so
  useEffect(() => {
    if (e) return;
    sb().from("events").select("*").eq("id", eventId).maybeSingle().then(({ data: d }) => setDropped((d as EventRow) ?? null));
  }, [e, eventId]);

  if (!e) {
    return (
      <main className="page">
        <TopBar back={`/t/${trip.id}`} title={dropped?.title ?? "Event not found"} sub={dropped ? "This event was dropped" : undefined} />
        <div className="stack"><div className="card"><div>{dropped ? "It's no longer on the calendar." : "It may have been removed."}</div><Link className="btn ghost" href={`/t/${trip.id}`}>Back to Today</Link></div></div>
      </main>
    );
  }

  const me = data.myPersonId;
  const owner = e.owner_person_id ? data.byId.get(e.owner_person_id) : null;
  const suggester = e.suggested_by ? data.byId.get(e.suggested_by) : null;
  const isOwner = !!owner && owner.id === me;
  const canManage = isOwner || data.isOrganizer;
  const going = data.members.filter((m) => !e.attendee_ids || e.attendee_ids.includes(m.id));
  const holder = e.ticket_holder_id ? data.byId.get(e.ticket_holder_id) : null;
  const votes = voteCount(data.votes, "event", e.id);
  const today = localToday();
  const daysLeft = e.purchase_deadline ? Math.round((Date.parse(e.purchase_deadline) - Date.parse(today)) / 86400000) : null;

  async function patch(p: Partial<EventRow>, msg = "Saved") {
    const { error } = await sb().from("events").update(p).eq("id", e!.id);
    if (error) toast(friendly(error)); else { await reload(); toast(msg); }
  }
  async function rpc(fn: string, msg: string, after?: () => void) {
    const { error } = await sb().rpc(fn, { p_event: e!.id });
    if (error) toast(friendly(error)); else { await reload(); toast(msg); after?.(); }
  }
  function toggleGoing(m: Member) {
    if (!(canManage || m.id === me || (m.household_id && m.household_id === data.me?.household_id))) return;
    const base = e!.attendee_ids ?? data.members.map((x) => x.id);
    const next = base.includes(m.id) ? base.filter((x) => x !== m.id) : [...base, m.id];
    patch({ attendee_ids: next.length === data.members.length ? null : next }, next.includes(m.id) ? `${m.name} is going` : `${m.name} is out`);
  }

  const when = e.day ? `${shortDay(e.day)}${e.start_time ? ` · ${fmtTime(e.start_time)}` : ""}` : "No day yet";
  const total = e.cost_per_person_cents != null ? e.cost_per_person_cents * going.length : null;

  return (
    <main className="page">
      <TopBar back={e.day ? `/t/${trip.id}?day=${e.day}` : `/t/${trip.id}/ideas`} title={e.title} sub={`${e.status === "proposed" ? "Proposed · " : ""}${when}`}
        right={canManage && <button className="btn xs ghost" onClick={() => setEditing(true)}>Edit</button>} />
      <div className="stack">
        {e.status === "proposed" && (
          <div className="card" style={{ border: `2px dashed ${pc(suggester?.color ?? "blue").ring}`, boxShadow: "none" }}>
            <div className="row">
              <div className="grow">
                <div className="h-item">Proposed{suggester ? ` by ${suggester.id === me ? "you" : suggester.name}` : ""}</div>
                <VoterList type="event" id={e.id} />
              </div>
              <VoteButton type="event" id={e.id} label={e.title} />
            </div>
            <div className="row" style={{ gap: 8 }}>
              {data.isOrganizer && <button className="btn sm" onClick={() => rpc("lock_event", "Locked in. It's on the calendar.")}><IconCheck size={17} color="#fff" width={2.4} />Lock it in</button>}
              {(canManage || e.suggested_by === me) && <button className="btn sm ghost" onClick={() => confirm("Drop this proposal?") && rpc("drop_event", "Dropped", () => router.replace(`/t/${trip.id}/ideas`))}>Drop it</button>}
            </div>
            {!data.isOrganizer && <div className="sub">Vote if you're in. An organizer locks it in.</div>}
          </div>
        )}

        {e.needs_tickets && e.ticket_status !== "bought" && (
          <div className="card" style={{ background: "var(--apricot-soft)", boxShadow: "none", flexDirection: "row", alignItems: "center", gap: 12 }}>
            <span className="check" style={{ background: "var(--card)", boxShadow: "none", width: 42, height: 42, borderRadius: 14 }}><IconWallet size={20} color="#7A3F08" /></span>
            <div className="grow" style={{ color: "var(--apricot-ink)" }}>
              <div className="strong">{e.purchase_deadline ? `Buy tickets by ${shortDay(e.purchase_deadline)}` : "Tickets to buy"}</div>
              <div className="small">{daysLeft === null ? "No deadline set" : daysLeft < 0 ? "Deadline passed" : daysLeft === 0 ? "Due today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}{owner ? ` · reminder for ${owner.id === me ? "you" : owner.name}` : ""}</div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="row" style={{ gap: 12 }}>
            {owner ? <Avatar name={owner.name} color={owner.color} size={36} /> : <span style={{ width: 36, height: 36, flex: "none", borderRadius: 18, border: "2px dashed var(--dash)" }} />}
            <div className="grow">
              <div className="strong">{owner ? (isOwner ? "You own this" : `${owner.name} owns this`) : "Nobody owns this yet"}</div>
              <div className="sub">{suggester ? (suggester.id === me ? "Your idea" : `${suggester.name}'s idea`) : "Added to the calendar"} · {votes} vote{votes === 1 ? "" : "s"}</div>
            </div>
            {isOwner && <button className="btn xs ghost" onClick={() => setHanding(true)}>Hand off</button>}
            {!owner && <button className="btn xs soft" onClick={() => patch({ owner_person_id: me }, "It's yours")}>Claim it</button>}
            {owner && !isOwner && data.isOrganizer && <button className="btn xs ghost" onClick={() => setHanding(true)}>Change</button>}
            {owner && !isOwner && !data.isOrganizer && <button className="btn xs ghost" onClick={() => confirm(`Take this over from ${owner.name}?`) && patch({ owner_person_id: me }, "It's yours now")}>Take over</button>}
          </div>
          <div className="sub">The owner makes sure it happens: tickets, reservations, getting people there.</div>
        </div>

        <div className="card">
          <div className="between"><div className="h-card">Who's going</div><span className="sub strong">{going.length} of {data.members.length}</span></div>
          <div className="wrap" style={{ gap: 5 }}>
            {data.members.map((m) => {
              const on = going.includes(m);
              return (
                <button key={m.id} onClick={() => toggleGoing(m)} aria-pressed={on} aria-label={`${m.name}${on ? " is going" : " isn't going"}`}
                  style={{ border: 0, background: "none", padding: 2, opacity: on ? 1 : 0.35 }}>
                  <Avatar name={m.name} color={m.color} size={34} />
                </button>
              );
            })}
          </div>
          <div className="sub">Tap someone to change it. You can change yourself and your household{canManage ? ", and as the owner or an organizer, anyone" : ""}.</div>
        </div>

        <div className="card" style={{ gap: 0 }}>
          <Detail icon={<IconClock size={19} color="#5C675E" />} text={e.day ? `${dayLong(e.day)}, ${monthDay(e.day)}${e.start_time ? ` at ${fmtTime(e.start_time)}` : ""}` : "No day or time yet"} sub={fmtDuration(e.duration_minutes) || undefined} />
          {(e.cost_per_person_cents != null) && <Detail icon={<IconWallet size={19} color="#5C675E" />} text={`${dollars(e.cost_per_person_cents)} a person · ${dollars(total)} total`} sub={`For the ${going.length} going, not the whole trip`} />}
          {e.needs_tickets && <Detail icon={<IconCheck size={19} color="#5C675E" />} text={`Tickets: ${e.ticket_status === "bought" ? "bought" : "to buy"}`} sub={holder ? `${holder.id === me ? "You" : holder.name} ${e.ticket_status === "bought" ? "has" : "will hold"} them` : "Nobody's holding them yet"} />}
          {e.location && <Detail icon={<IconPin size={19} color="#5C675E" />} text={e.location} />}
          {e.link && <Detail icon={<IconLink size={19} color="#5C675E" />} text={<a href={e.link} target="_blank" rel="noreferrer">{e.link.replace(/^https?:\/\/(www\.)?/, "").slice(0, 44)}</a>} />}
          {e.notes && <div style={{ padding: "10px 0", whiteSpace: "pre-wrap" }}>{e.notes}</div>}
        </div>

        {(e.needs_tickets || e.cost_per_person_cents != null) && (
          <Link className="btn soft" href={`/t/${data.trip.id}/expense/new?event=${e.id}&title=${encodeURIComponent(`${e.title}${e.needs_tickets ? " tickets" : ""}`)}&people=${going.map((m) => m.id).join(",")}${e.cost_per_person_cents != null ? `&amount=${((e.cost_per_person_cents * going.length) / 100).toFixed(2)}` : ""}`}>
            <IconWallet size={18} />{e.needs_tickets ? "Log the ticket cost" : "Log the cost"}
          </Link>
        )}

        <Comments type="event" id={e.id} />
      </div>

      {e.needs_tickets && e.ticket_status !== "bought" && (isOwner || data.isOrganizer) && (
        <div className="dock"><button className="btn" onClick={() => setBuying(true)}><IconCheck size={18} color="#fff" width={2.4} />I bought the tickets</button></div>
      )}

      {editing && <EditEventSheet event={e} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await reload(); toast("Saved"); }} />}
      {handing && <PickPersonSheet title="Hand it off to" exclude={owner?.id} onClose={() => setHanding(false)}
        onPick={(p) => { setHanding(false); patch({ owner_person_id: p.id }, `${p.name} owns it now`); }} />}
      {buying && <PickPersonSheet title="Who's holding the tickets?" note="After this, log the cost from this page so it lands on the right people." preselect={me ?? undefined} onClose={() => setBuying(false)}
        onPick={(p) => { setBuying(false); patch({ ticket_status: "bought", ticket_holder_id: p.id }, "Tickets marked bought"); }} />}
      {toastNode}
    </main>
  );
}

function Detail({ icon, text, sub }: { icon: React.ReactNode; text: React.ReactNode; sub?: string }) {
  return (
    <div className="row" style={{ minHeight: 48, gap: 12, alignItems: "center" }}>
      {icon}
      <div className="grow"><div style={{ fontSize: 15 }}>{text}</div>{sub && <div className="sub">{sub}</div>}</div>
    </div>
  );
}

function PickPersonSheet({ title, note, exclude, preselect, onClose, onPick }: { title: string; note?: string; exclude?: string; preselect?: string; onClose: () => void; onPick: (m: Member) => void }) {
  const { data } = useTripCtx();
  const people = data.members.filter((m) => m.id !== exclude && (m.profile_id || m.weight >= 1));
  return (
    <Sheet open onClose={onClose} title={title}>
      <div className="card">
        {note && <div className="sub">{note}</div>}
        {people.map((m) => (
          <button key={m.id} className="row" style={{ minHeight: 48, border: 0, background: m.id === preselect ? "var(--leaf)" : "none", borderRadius: 14, padding: "4px 8px", textAlign: "left" }} onClick={() => onPick(m)}>
            <Avatar name={m.name} color={m.color} size={32} />
            <span className="grow strong">{m.id === data.myPersonId ? `${m.name} (you)` : m.name}</span>
            {!m.profile_id && <span className="sub">no account</span>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function EditEventSheet({ event, onClose, onSaved }: { event: EventRow; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    title: event.title, day: event.day ?? "", time: event.start_time?.slice(0, 5) ?? "", duration: event.duration_minutes ? String(event.duration_minutes) : "",
    location: event.location ?? "", link: event.link ?? "", cost: event.cost_per_person_cents != null ? String(event.cost_per_person_cents / 100) : "",
    tickets: event.needs_tickets, deadline: event.purchase_deadline ?? "", bought: event.ticket_status === "bought", notes: event.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });

  async function save() {
    if (!f.title.trim()) { alert("Give it a name."); return; }
    setBusy(true);
    const { error } = await sb().from("events").update({
      title: f.title.trim(), day: f.day || null, start_time: f.time || null, duration_minutes: f.duration ? Number(f.duration) : null,
      location: f.location.trim() || null, link: f.link.trim() || null, cost_per_person_cents: f.cost ? toCents(f.cost) : null,
      needs_tickets: f.tickets, ticket_status: f.tickets ? (f.bought ? "bought" : "to_buy") : null, purchase_deadline: f.tickets ? f.deadline || null : null,
      notes: f.notes.trim() || null,
    }).eq("id", event.id);
    setBusy(false);
    if (error) alert(friendly(error)); else onSaved();
  }

  return (
    <Sheet open onClose={onClose} title="Edit event">
      <div className="card">
        <Field label="Name"><ClearableInput label="Name" value={f.title} onChange={(v) => set({ title: v })} /></Field>
        <div className="between"><span className="label">Day</span>{f.day && <button className="btn xs ghost" style={{ height: 30 }} onClick={() => set({ day: "", time: "" })}>Clear day</button>}</div>
        <DayPicker value={f.day} onChange={(d) => set({ day: d })} />
        <div className="grid2">
          <Field label="Start time"><ClearableInput type="time" label="Start time" value={f.time} onChange={(v) => set({ time: v })} /></Field>
          <Field label="How long">
            <select className="input" value={f.duration} onChange={(e) => set({ duration: e.target.value })}>
              {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Where"><ClearableInput label="Where" value={f.location} onChange={(v) => set({ location: v })} /></Field>
        <Field label="Link"><ClearableInput label="Link" value={f.link} onChange={(v) => set({ link: v })} /></Field>
        <Field label="Cost per person ($)"><ClearableInput label="Cost per person" inputMode="decimal" value={f.cost} onChange={(v) => set({ cost: v })} /></Field>
      </div>
      <div className="card">
        <div className="between"><div className="strong">Needs tickets</div><Switch on={f.tickets} onChange={(v) => set({ tickets: v })} label="Needs tickets" /></div>
        {f.tickets && (
          <>
            <Field label="Buy by"><ClearableInput type="date" label="Buy by" value={f.deadline} onChange={(v) => set({ deadline: v })} /></Field>
            <div className="between"><div className="strong">Already bought</div><Switch on={f.bought} onChange={(v) => set({ bought: v })} label="Tickets bought" /></div>
          </>
        )}
      </div>
      <div className="card"><Field label="Notes"><textarea className="input" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field></div>
      <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
    </Sheet>
  );
}
