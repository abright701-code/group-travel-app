"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { localToday, shortDay } from "@/lib/dates.ts";
import { MEAL_NAMES } from "@/lib/meals.ts";
import { toCents } from "@/lib/ideas.ts";
import { evenly, landsOn, usd, type Expense, type Share } from "@/lib/money.ts";
import { useMoney } from "@/components/money.tsx";
import { Avatar, Field, IconCheck, IconPlus, IconTrash, Seg, Spinner, TopBar, useToast } from "@/components/ui.tsx";

type Link = "" | `event:${string}` | `meal:${string}` | "groceries";

export default function ExpensePage() {
  const { expenseId } = useParams<{ expenseId: string }>();
  const q = useSearchParams();
  const isNew = expenseId === "new";
  const { data } = useTripCtx();
  const { trip } = data;
  const money = useMoney(trip.id);
  const existing = isNew ? null : money.expenses?.find((e) => e.id === expenseId) ?? null;
  if (!isNew && money.expenses === null) return <main className="page"><Spinner /></main>;
  if (!isNew && !existing) return <main className="page"><TopBar back={`/t/${trip.id}/money`} title="Expense" /><div className="empty"><div>This expense was removed.</div></div></main>;
  return <ExpenseForm key={existing?.id ?? "new"} existing={existing} shares={money.shares.filter((s) => s.expense_id === existing?.id)} q={q} />;
}

function ExpenseForm({ existing, shares, q }: { existing: Expense | null; shares: Share[]; q: URLSearchParams }) {
  const { data } = useTripCtx();
  const { trip } = data;
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const adults = data.members;
  const everyone = data.members.map((m) => m.id);

  const startLink: Link = existing
    ? (existing.is_groceries ? "groceries" : existing.event_id ? `event:${existing.event_id}` : existing.meal_id ? `meal:${existing.meal_id}` : "")
    : (q.get("event") ? `event:${q.get("event")}` : q.get("meal") ? `meal:${q.get("meal")}` : "");
  const startPeople = existing?.split_mode === "people" ? shares.map((s) => s.person_id) : (q.get("people")?.split(",").filter((id) => data.byId.has(id)) ?? []);

  const [title, setTitle] = useState(existing?.title ?? q.get("title") ?? "");
  const [amount, setAmount] = useState(existing ? (existing.amount_cents / 100).toFixed(2) : q.get("amount") ?? "");
  const [paidBy, setPaidBy] = useState(existing?.paid_by ?? data.myPersonId ?? "");
  const [day, setDay] = useState(existing?.spent_on ?? (localToday() >= trip.start_date && localToday() <= trip.end_date ? localToday() : trip.start_date));
  const [mode, setMode] = useState<"shared" | "people">(existing?.split_mode ?? (startPeople.length ? "people" : "shared"));
  const [excluded, setExcluded] = useState<string[]>(existing?.excluded_ids ?? (q.get("exclude")?.split(",").filter((id) => data.byId.has(id)) ?? []));
  const [picked, setPicked] = useState<string[]>(startPeople);
  const [custom, setCustom] = useState(existing?.split_mode === "people" && new Set(shares.map((s) => s.amount_cents)).size > 1);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(shares.map((s) => [s.person_id, (s.amount_cents / 100).toFixed(2)])));
  const [exact, setExact] = useState<{ person: string; amount: string }[]>(existing?.split_mode === "shared" ? shares.map((s) => ({ person: s.person_id, amount: (s.amount_cents / 100).toFixed(2) })) : []);
  const [link, setLink] = useState<Link>(startLink);
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canEdit = !existing || existing.created_by === data.myPersonId || existing.paid_by === data.myPersonId || data.isOrganizer;
  const cents = toCents(amount) ?? 0;

  useEffect(() => {
    if (!existing?.receipt_path) return;
    sb().storage.from("receipts").createSignedUrl(existing.receipt_path, 3600).then(({ data: d }) => setPhoto(d?.signedUrl ?? null));
  }, [existing?.receipt_path]);

  // The shares this form would save
  const draftShares: Share[] = useMemo(() => {
    if (mode === "people") {
      if (!picked.length) return [];
      if (!custom) return [...evenly(cents, picked)].map(([person_id, amount_cents]) => ({ expense_id: "x", person_id, amount_cents }));
      return picked.map((id) => ({ expense_id: "x", person_id: id, amount_cents: toCents(amounts[id] ?? "") ?? 0 }));
    }
    const byPerson = new Map<string, number>();
    for (const x of exact) if (x.person) byPerson.set(x.person, (byPerson.get(x.person) ?? 0) + (toCents(x.amount) ?? 0));
    return [...byPerson].filter(([, c]) => c > 0).map(([person_id, amount_cents]) => ({ expense_id: "x", person_id, amount_cents }));
  }, [mode, picked, custom, amounts, exact, cents]);
  const shareSum = draftShares.reduce((n, s) => n + s.amount_cents, 0);
  const preview = useMemo(() => {
    const e = { id: "x", amount_cents: cents, paid_by: paidBy, split_mode: mode, excluded_ids: excluded } as Expense;
    return landsOn(e, data.members, draftShares, data.groups);
  }, [cents, paidBy, mode, excluded, draftShares, data.members, data.groups]);
  const included = data.members.filter((m) => !excluded.includes(m.id));

  let problem: string | null = null;
  if (cents <= 0) problem = "Enter the amount.";
  else if (!title.trim()) problem = "Say what it was for.";
  else if (mode === "people" && !picked.length) problem = "Pick who it's for.";
  else if (mode === "people" && custom && shareSum !== cents) problem = `The amounts add up to ${usd(shareSum)}, not ${usd(cents)}.`;
  else if (mode === "shared" && shareSum > cents) problem = `Exact amounts (${usd(shareSum)}) are more than the total.`;
  else if (mode === "shared" && shareSum < cents && !included.some((m) => m.weight > 0)) problem = "Everyone's left out. Bring someone back in, or pick people instead.";

  async function save() {
    if (problem) { toast(problem); return; }
    setBusy(true);
    try {
      const s = sb();
      let path = existing?.receipt_path ?? null;
      if (file) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        path = `${trip.id}/${crypto.randomUUID()}.${ext}`;
        const up = await s.storage.from("receipts").upload(path, file, { contentType: file.type || "image/jpeg" });
        if (up.error) throw up.error;
        if (existing?.receipt_path) await s.storage.from("receipts").remove([existing.receipt_path]);
      }
      const row = {
        title: title.trim(), amount_cents: cents, paid_by: paidBy, spent_on: day || null, split_mode: mode,
        excluded_ids: mode === "shared" ? excluded : [], receipt_path: path,
        event_id: link.startsWith("event:") ? link.slice(6) : null, meal_id: link.startsWith("meal:") ? link.slice(5) : null, is_groceries: link === "groceries",
      };
      let id = existing?.id;
      if (existing) {
        const { error } = await s.from("expenses").update(row).eq("id", existing.id);
        if (error) throw error;
        const del = await s.from("expense_shares").delete().eq("expense_id", existing.id);
        if (del.error) throw del.error;
      } else {
        const { data: ins, error } = await s.from("expenses").insert({ ...row, trip_id: trip.id, created_by: data.myPersonId }).select("id").single();
        if (error) throw error;
        id = ins.id;
      }
      if (draftShares.length) {
        const { error } = await s.from("expense_shares").insert(draftShares.map((x) => ({ ...x, expense_id: id })));
        if (error) throw error;
      }
      router.replace(`/t/${trip.id}/money?saved=${encodeURIComponent(row.title)}`);
    } catch (e) { toast(friendly(e)); setBusy(false); }
  }
  async function remove() {
    if (!existing || !confirm(`Remove "${existing.title}"? It comes off everyone's balance.`)) return;
    setBusy(true);
    const s = sb();
    const { error } = await s.from("expenses").delete().eq("id", existing.id);
    if (!error && existing.receipt_path) await s.storage.from("receipts").remove([existing.receipt_path]);
    if (error) { toast(friendly(error)); setBusy(false); } else router.replace(`/t/${trip.id}/money`);
  }

  const togglePick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleOut = (id: string) => setExcluded((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const each = picked.length && !custom ? evenly(cents, picked) : null;
  const eachValues = each ? [...new Set(each.values())] : [];

  return (
    <main className="page" style={{ paddingBottom: 120 }}>
      <TopBar back={`/t/${trip.id}/money`} title={existing ? (canEdit ? "Edit expense" : "Expense") : "Log an expense"} sub={trip.name} />
      <div className="stack s9">
        <div className="card" style={{ alignItems: "center", gap: 4, paddingTop: 18 }}>
          <input className="amount-input" inputMode="decimal" placeholder="$0" value={amount} disabled={!canEdit}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Amount" />
          <input className="input" style={{ textAlign: "center", fontWeight: 700 }} placeholder="What was it? Rental, tickets, pizza" value={title} disabled={!canEdit} onChange={(e) => setTitle(e.target.value)} aria-label="What it was for" />
        </div>

        <div className="card">
          <div className="grid2">
            <Field label="Paid by">
              <select className="input" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} disabled={!canEdit}>
                {adults.map((m) => <option key={m.id} value={m.id}>{m.id === data.myPersonId ? `${m.name} (you)` : m.name}</option>)}
              </select>
            </Field>
            <Field label="Date"><input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} disabled={!canEdit} /></Field>
          </div>
          <Field label="What it's for (optional)">
            <select className="input" value={link} onChange={(e) => setLink(e.target.value as Link)} disabled={!canEdit}>
              <option value="">Nothing in particular</option>
              <option value="groceries">Groceries</option>
              {data.events.filter((e) => e.status !== "dropped").map((e) => <option key={e.id} value={`event:${e.id}`}>{e.title}{e.day ? ` · ${shortDay(e.day)}` : ""}</option>)}
              {data.meals.filter((m) => m.owner_person_id || m.title).map((m) => <option key={m.id} value={`meal:${m.id}`}>{m.title || m.restaurant_name || MEAL_NAMES[m.meal_type]} · {shortDay(m.day)}</option>)}
            </select>
          </Field>
        </div>

        <Seg value={mode} onChange={(v) => canEdit && setMode(v)} options={[{ value: "shared", label: "Whole trip" }, { value: "people", label: "Some people" }]} />

        {mode === "shared" ? (
          <div className="card" style={{ gap: 10 }}>
            <div>
              <div className="strong">Split by household shares</div>
              <div className="sub">Kids count by age, as set for the trip. Tap anyone who should be left out.</div>
            </div>
            <div className="wrap" style={{ gap: 8 }}>
              {data.members.map((m) => {
                const out = excluded.includes(m.id);
                return (
                  <button key={m.id} type="button" disabled={!canEdit} onClick={() => toggleOut(m.id)} aria-pressed={!out}
                    className={`person-chip ${out ? "out" : "on"}`}>
                    <Avatar name={m.name} color={m.color} size={26} ring="transparent" />
                    <span>{m.name}</span>
                    <span className="small">{out ? "left out" : m.weight === 1 ? "1" : m.weight}</span>
                  </button>
                );
              })}
            </div>
            <div className="label" style={{ margin: "4px 0 0" }}>Exact amounts (optional)</div>
            <div className="sub">For something one person had on their own, like a bigger meal. The rest is split by shares.</div>
            {exact.map((x, i) => (
              <div key={i} className="row" style={{ gap: 8 }}>
                <select className="input grow" value={x.person} disabled={!canEdit} onChange={(e) => setExact(exact.map((y, j) => (j === i ? { ...y, person: e.target.value } : y)))} aria-label="Person">
                  <option value="">Who</option>
                  {data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <input className="input" style={{ width: 100 }} inputMode="decimal" placeholder="$0" value={x.amount} disabled={!canEdit}
                  onChange={(e) => setExact(exact.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} aria-label="Amount" />
                {canEdit && <button type="button" className="check-btn" aria-label="Remove exact amount" onClick={() => setExact(exact.filter((_, j) => j !== i))}><IconTrash size={17} color="#5C675E" /></button>}
              </div>
            ))}
            {canEdit && <button type="button" className="btn dashed" onClick={() => setExact([...exact, { person: "", amount: "" }])}><IconPlus size={18} />Add an exact amount</button>}
          </div>
        ) : (
          <div className="card" style={{ gap: 10 }}>
            <div className="between">
              <div>
                <div className="strong">Who it's for</div>
                <div className="sub">{picked.length ? (custom ? "Enter each person's amount" : eachValues.length === 1 ? `${usd(eachValues[0])} each` : `About ${usd(Math.round(cents / picked.length))} each`) : "Each person pays the actual amount, no shares."}</div>
              </div>
              {canEdit && picked.length > 0 && (
                <button type="button" className="link-btn" onClick={() => {
                  if (!custom) setAmounts(Object.fromEntries(picked.map((id) => [id, ((each?.get(id) ?? 0) / 100).toFixed(2)])));
                  setCustom(!custom);
                }}>{custom ? "Split evenly" : "Custom amounts"}</button>
              )}
            </div>
            <div className="wrap" style={{ gap: 8 }}>
              {data.members.map((m) => {
                const on = picked.includes(m.id);
                return (
                  <button key={m.id} type="button" disabled={!canEdit} onClick={() => togglePick(m.id)} aria-pressed={on} className={`person-chip ${on ? "on" : ""}`}>
                    <Avatar name={m.name} color={m.color} size={26} ring="transparent" />
                    <span>{m.name}</span>
                    {on && <IconCheck size={14} color="var(--sage)" width={2.6} />}
                  </button>
                );
              })}
            </div>
            {canEdit && <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn xs soft" onClick={() => setPicked(everyone)}>Everyone</button>
              {data.groups.length > 1 && data.groups.map((g) => (
                <button key={g.key} type="button" className="btn xs ghost" style={{ boxShadow: "inset 0 0 0 1.5px var(--line)" }} onClick={() => setPicked([...new Set([...picked, ...g.members.map((m) => m.id)])])}>+ {g.name}</button>
              )).slice(0, 3)}
              {picked.length > 0 && <button type="button" className="link-btn" onClick={() => setPicked([])}>Clear</button>}
            </div>}
            {custom && picked.map((id) => (
              <div key={id} className="between">
                <span className="strong">{data.byId.get(id)?.name}</span>
                <input className="input" style={{ width: 110 }} inputMode="decimal" value={amounts[id] ?? ""} disabled={!canEdit}
                  onChange={(e) => setAmounts({ ...amounts, [id]: e.target.value })} aria-label={`Amount for ${data.byId.get(id)?.name}`} />
              </div>
            ))}
          </div>
        )}

        {cents > 0 && (
          <div className="card" style={{ gap: 0, padding: "12px 16px" }}>
            <div className="label" style={{ margin: "0 0 4px" }}>Lands on each household</div>
            {preview.map((p, i) => (
              <div key={p.key} className="between" style={{ minHeight: 40, borderTop: i ? "1px solid var(--line)" : 0 }}>
                <span><span className="strong">{p.name}</span> <span className="small" style={{ color: "var(--muted)" }}>· {p.people.length ? p.people.join(", ") : "not in this one"}</span></span>
                <span className="strong">{usd(p.amount)}</span>
              </div>
            ))}
          </div>
        )}

        {photo && !file && <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="Receipt" style={{ width: "100%", maxHeight: 280, objectFit: "contain", borderRadius: 16, background: "var(--card)" }} /></a>}
        {canEdit && (
          <label className="btn dashed" style={{ cursor: "pointer" }}>
            <input type="file" accept="image/*,application/pdf" capture="environment" style={{ display: "none" }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {file ? `Photo: ${file.name}` : existing?.receipt_path ? "Replace receipt photo" : "Add receipt photo"}
          </label>
        )}
        {!canEdit && <div className="sub">Only the person who logged or paid, or an organizer, can change this.</div>}
        {existing && canEdit && <button className="btn danger" onClick={remove} disabled={busy}><IconTrash size={18} />Remove expense</button>}
      </div>
      {canEdit && (
        <div className="dock">
          {problem && cents > 0 && <div className="small" style={{ color: "var(--danger)", fontWeight: 600, textAlign: "center" }}>{problem}</div>}
          <button className="btn" onClick={save} disabled={busy || !!problem}>{busy ? "Saving…" : "Save expense"}</button>
        </div>
      )}
      {toastNode}
    </main>
  );
}
