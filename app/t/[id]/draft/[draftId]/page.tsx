"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dayLong, localToday, tripDays } from "@/lib/dates.ts";
import { describeItem, previewDay, type Draft, type DraftItem, type PreviewEntry } from "@/lib/draft.ts";
import { DayStrip } from "@/components/daystrip.tsx";
import { DayGrid, GridLegend, useDraftItems } from "@/components/draftview.tsx";
import { Comments, VoteButton } from "@/components/social.tsx";
import { Avatar, Seg, Sheet, Spinner, Switch, TopBar, useToast } from "@/components/ui.tsx";

type Approval = { draft_id: string; household_id: string; approved_by: string | null; created_at: string };

export default function DraftPage() {
  const { draftId } = useParams<{ draftId: string }>();
  const { data, reload: reloadTrip } = useTripCtx();
  const { trip } = data;
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const { items, reload } = useDraftItems(draftId);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [view, setView] = useState<"list" | "calendar">("list");
  const [open, setOpen] = useState<DraftItem | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "withdraw" | null>(null);
  const [busy, setBusy] = useState(false);

  const days = useMemo(() => tripDays(trip.start_date, trip.end_date), [trip.start_date, trip.end_date]);
  const draftDays = useMemo(() => days.filter((d) => items.some((i) => i.day === d)), [days, items]);
  const [day, setDay] = useState<string | null>(null);
  const shownDay = day ?? draftDays[0] ?? (days.includes(localToday()) ? localToday() : days[0]);

  async function loadDraft() {
    const s = sb();
    const [d, a] = await Promise.all([
      s.from("drafts").select("*").eq("id", draftId).maybeSingle(),
      s.from("draft_approvals").select("*").eq("draft_id", draftId),
    ]);
    setDraft((d.data as Draft) ?? null);
    setApprovals((a.data ?? []) as Approval[]);
  }
  useEffect(() => { loadDraft(); }, [draftId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = sb();
    const ch = s.channel(`draft-meta-${draftId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "drafts", filter: `id=eq.${draftId}` }, () => loadDraft())
      .on("postgres_changes", { event: "*", schema: "public", table: "draft_approvals", filter: `draft_id=eq.${draftId}` }, () => loadDraft())
      .subscribe();
    return () => { s.removeChannel(ch); };
  }, [draftId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (draft === undefined) return <main className="page"><Spinner /></main>;
  if (!draft) return (
    <main className="page"><TopBar back={`/t/${trip.id}/ideas`} title="Draft" />
      <div className="empty"><div>This draft isn't available. It may still be private to its author.</div></div></main>
  );

  const author = draft.author_id ? data.byId.get(draft.author_id) : null;
  const mine = draft.author_id === data.myPersonId;
  const live = draft.status === "sent";
  const myHousehold = data.me?.household_id ?? null;
  const myHouseholdName = data.groups.find((g) => g.household_id === myHousehold)?.name ?? "my household";
  const approvedByUs = !!myHousehold && approvals.some((a) => a.household_id === myHousehold);
  const householdCount = data.groups.length;
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  async function toggleApproval(on: boolean) {
    if (!myHousehold) return;
    const s = sb();
    const { error } = on
      ? await s.from("draft_approvals").insert({ draft_id: draftId, household_id: myHousehold, approved_by: data.myPersonId })
      : await s.from("draft_approvals").delete().eq("draft_id", draftId).eq("household_id", myHousehold);
    if (error) toast(friendly(error)); else { await loadDraft(); toast(on ? `Approved for ${myHouseholdName}` : "Approval taken back"); }
  }

  async function lockItem(it: DraftItem) {
    const { error } = await sb().rpc("lock_draft_item", { p_item: it.id });
    if (error) toast(friendly(error)); else { await reload(); await reloadTrip(); toast("Locked in. It's on the calendar now."); }
  }

  async function act(kind: "publish" | "withdraw") {
    setBusy(true);
    if (kind === "publish") {
      const { data: skipped, error } = await sb().rpc("publish_draft", { p_draft: draftId });
      setBusy(false); setConfirm(null);
      if (error) { toast(friendly(error)); return; }
      await reloadTrip(); await loadDraft();
      const list = (skipped ?? []) as string[];
      toast(list.length ? `Published. Skipped: ${list.join("; ")}` : "Published. It's all on the calendar.");
    } else {
      const { error } = await sb().rpc("withdraw_draft", { p_draft: draftId });
      setBusy(false); setConfirm(null);
      if (error) { toast(friendly(error)); return; }
      await reloadTrip();
      router.replace(`/t/${trip.id}/ideas`);
    }
  }

  const byDay = draftDays.map((d) => ({ day: d, items: items.filter((i) => i.day === d) }));
  const entries = previewDay({
    day: shownDay, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks,
    people: data.members, items: live || draft.status === "private" ? items.filter((i) => !i.locked) : [], ideas: data.ideas,
  });
  const conflictFor = (it: DraftItem) => previewDay({
    day: it.day, tripId: trip.id, defaults: trip.meal_defaults, meals: data.meals, events: data.events, blocks: data.blocks,
    people: data.members, items: items.filter((i) => !i.locked), ideas: data.ideas,
  }).find((e) => e.item?.id === it.id)?.conflicts ?? [];

  const statusLine = draft.status === "published" ? `Published ${draft.published_at ? fmtDate(draft.published_at) : ""}`
    : draft.status === "withdrawn" ? "Withdrawn" : draft.status === "private" ? "Not sent yet"
    : `Sent ${draft.sent_at ? fmtDate(draft.sent_at) : ""} · ${items.length} item${items.length === 1 ? "" : "s"} over ${draftDays.length} day${draftDays.length === 1 ? "" : "s"}`;

  return (
    <main className="page" style={{ paddingBottom: data.isOrganizer && live ? 170 : 40 }}>
      <TopBar back={`/t/${trip.id}`} title={`${author ? `${mine ? "Your" : `${author.name}'s`}` : "A"} draft`} sub={statusLine} />
      <div className="stack s9">
        {live && draft.deadline && (
          <div className="banner" style={{ background: "var(--butter)", color: "#6A5100" }}>
            Vote by {new Date(draft.deadline).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}. An organizer publishes it.
          </div>
        )}
        {!live && draft.status !== "private" && (
          <div className="banner" style={{ background: "var(--oat)", color: "var(--muted)" }}>
            {draft.status === "published" ? "This draft is on the calendar now. It's here for the record." : "This draft was withdrawn. Nothing in it was added to the calendar."}
          </div>
        )}

        {live && myHousehold && (
          <div className="card">
            <div className="between">
              <div>
                <div className="strong">Approve for {myHouseholdName}</div>
                <div className="sub">{approvals.length} of {householdCount} household{householdCount === 1 ? "" : "s"} approved</div>
              </div>
              <Switch on={approvedByUs} onChange={toggleApproval} label={`Approve for ${myHouseholdName}`} />
            </div>
          </div>
        )}

        <Seg value={view} onChange={setView} options={[{ value: "list", label: "List" }, { value: "calendar", label: "Calendar" }]} />

        {view === "list" ? (
          byDay.length === 0 ? <div className="empty"><div>Nothing in this draft.</div></div> : byDay.map(({ day: d, items: its }) => (
            <section key={d} className="stack" style={{ gap: 8 }}>
              <div className="h-item">{dayLong(d)}</div>
              {its.map((it) => {
                const { title, sub } = describeItem(it, data.ideas);
                const conflicts = it.locked ? [] : conflictFor(it);
                const idea = it.idea_id ? data.ideas.find((i) => i.id === it.idea_id) : null;
                const owner = idea?.suggested_by ? data.byId.get(idea.suggested_by) : null;
                return (
                  <div key={it.id} className="card" style={{ gap: 8 }}>
                    <button type="button" onClick={() => setOpen(it)} className="row" style={{ border: 0, background: "none", padding: 0, textAlign: "left", font: "inherit", color: "inherit" }}>
                      {owner && <Avatar name={owner.name} color={owner.color} size={32} />}
                      <div className="grow">
                        <div className="strong">{title}</div>
                        <div className="sub">{sub}</div>
                      </div>
                      {it.locked && <span className="chip leaf">Locked in</span>}
                    </button>
                    {conflicts.length > 0 && <div className="row small" style={{ gap: 6, color: "var(--danger)", fontWeight: 600, alignItems: "flex-start" }}><span>⚠</span><span>{conflicts.join(". ")}.</span></div>}
                    <div className="row" style={{ gap: 8 }}>
                      <VoteButton type="draft_item" id={it.id} label={title} compact />
                      <button type="button" className="chip" style={{ minHeight: 36 }} onClick={() => setOpen(it)}>Comment or suggest a change</button>
                      {data.isOrganizer && live && !it.locked && <button type="button" className="chip leaf" style={{ minHeight: 36, marginLeft: "auto" }} onClick={() => lockItem(it)}>Lock in</button>}
                    </div>
                  </div>
                );
              })}
            </section>
          ))
        ) : (
          <>
            <DayStrip days={days} value={shownDay} onChange={setDay} />
            <GridLegend />
            <DayGrid data={data} entries={entries} onTap={(e: PreviewEntry) => e.item && setOpen(e.item)} />
          </>
        )}

        {live && <div className="card"><div className="strong">Comments on the whole draft</div><Comments type="draft" id={draftId} /></div>}
      </div>

      {(data.isOrganizer || mine) && live && (
        <div className="dock" style={{ background: "var(--card)", borderRadius: "24px 24px 0 0", boxShadow: "0 -4px 18px rgba(70,80,60,0.08)" }}>
          {data.isOrganizer && <button className="btn" onClick={() => setConfirm("publish")}>Publish to the calendar</button>}
          <button className="btn ghost" onClick={() => setConfirm("withdraw")}>Withdraw draft</button>
        </div>
      )}

      {open && (
        <Sheet open onClose={() => setOpen(null)} title={describeItem(open, data.ideas).title}>
          <div className="card">
            <div className="sub">{dayLong(open.day)} · {describeItem(open, data.ideas).sub}</div>
            <VoteButton type="draft_item" id={open.id} label={describeItem(open, data.ideas).title} />
          </div>
          <div className="card">
            <div className="strong">Comments and suggested changes</div>
            <Comments type="draft" id={open.id} />
          </div>
        </Sheet>
      )}

      {confirm && (
        <Sheet open onClose={() => setConfirm(null)} title={confirm === "publish" ? "Publish this draft?" : "Withdraw this draft?"}>
          <div className="card">
            {confirm === "publish" ? (
              <>
                <div>Everything in it goes on the calendar. Activities belong to whoever suggested them. Meals someone else already claimed are skipped and listed.</div>
                <div className="sub">{approvals.length} of {householdCount} household{householdCount === 1 ? "" : "s"} approved so far.</div>
              </>
            ) : <div>Nothing in it goes on the calendar{items.some((i) => i.locked) ? " (items already locked in stay)" : ""}. Someone else can then send a new draft.</div>}
            <button className={`btn ${confirm === "withdraw" ? "danger" : ""}`} disabled={busy} onClick={() => act(confirm)}>
              {busy ? "Working…" : confirm === "publish" ? "Publish" : "Withdraw"}
            </button>
          </div>
        </Sheet>
      )}
      {toastNode}
    </main>
  );
}
