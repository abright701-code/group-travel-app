"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { shortDay } from "@/lib/dates.ts";
import { fmtShares } from "@/lib/weights.ts";
import { balances, cashAppLink, settleUp, splitExpense, usd, venmoLink, type HouseholdLine, type Payment } from "@/lib/money.ts";
import type { Group } from "@/lib/trip.ts";
import { useMoney } from "@/components/money.tsx";
import { AvatarStack, Avatar, IconCheck, IconPlus, Seg, Sheet, Spinner, TabBar, TopBar, useToast } from "@/components/ui.tsx";

export default function MoneyPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const money = useMoney(trip.id);
  const router = useRouter();
  const q = useSearchParams();
  const { toast, toastNode } = useToast();
  const [filter, setFilter] = useState<"all" | "mine">("all");
  const [confirmPay, setConfirmPay] = useState<Payment | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const saved = q.get("saved");
    if (saved) { toast(`Saved: ${saved}`); router.replace(`/t/${trip.id}/money`); }
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = data.groups;
  const groupByKey = useMemo(() => new Map(groups.map((g) => [g.key, g])), [groups]);
  const lines = useMemo(() => money.expenses ? balances(groups, data.members, money.expenses, money.shares, money.settlements) : [],
    [groups, data.members, money.expenses, money.shares, money.settlements]);
  const payments = useMemo(() => settleUp(lines), [lines]);
  if (!money.expenses) return <main className="page"><Spinner /></main>;

  const myKey = data.me ? (data.me.household_id ?? `solo:${data.me.id}`) : null;
  const mine = lines.find((l) => l.key === myKey) ?? null;
  const myPayments = payments.filter((p) => p.from === myKey || p.to === myKey);
  const otherPayments = payments.filter((p) => p.from !== myKey && p.to !== myKey);
  const total = money.expenses.reduce((n, e) => n + e.amount_cents, 0);
  const totalShares = data.members.reduce((n, m) => n + m.weight, 0);
  // Cost of one share across expenses split the whole-trip way with nobody left out
  const sharedPlain = money.expenses.filter((e) => e.split_mode === "shared" && !e.excluded_ids.length && !money.shares.some((s) => s.expense_id === e.id));
  const perShare = totalShares ? sharedPlain.reduce((n, e) => n + e.amount_cents, 0) / totalShares : 0;

  const nameOf = (key: string) => (key === myKey ? "You" : groupByKey.get(key)?.name ?? "Someone");
  const biggestPaid = (key: string) => {
    const g = groupByKey.get(key);
    const ids = new Set(g?.members.map((m) => m.id));
    const top = money.expenses!.filter((e) => ids.has(e.paid_by)).sort((a, b) => b.amount_cents - a.amount_cents)[0];
    return top ? `paid the ${top.title.toLowerCase()}` : "";
  };
  // Who in a household gets the money: the member with a handle who paid the most
  function payee(key: string) {
    const g = groupByKey.get(key);
    if (!g) return null;
    const paid = (id: string) => money.expenses!.filter((e) => e.paid_by === id).reduce((n, e) => n + e.amount_cents, 0);
    const withHandle = g.members.filter((m) => money.handles.get(m.id)?.venmo || money.handles.get(m.id)?.cashapp);
    return [...(withHandle.length ? withHandle : g.members)].sort((a, b) => paid(b.id) - paid(a.id))[0] ?? null;
  }

  async function markPaid(p: Payment) {
    const from = groupByKey.get(p.from)?.household_id, to = groupByKey.get(p.to)?.household_id;
    if (!from || !to) { toast("That person needs a household before payments can be marked."); return; }
    const { error } = await sb().from("settlements").insert({ trip_id: trip.id, from_household: from, to_household: to, amount_cents: p.amount, marked_by: data.myPersonId });
    setConfirmPay(null);
    if (error) toast(friendly(error)); else { money.reload(); toast(`Marked ${usd(p.amount)} as paid`); }
  }
  async function undoSettlement(id: string) {
    const { error } = await sb().from("settlements").delete().eq("id", id);
    if (error) toast(friendly(error)); else { money.reload(); toast("Payment mark removed"); }
  }

  const expenses = filter === "mine" && myKey
    ? money.expenses.filter((e) => {
        const ids = new Set(groupByKey.get(myKey)?.members.map((m) => m.id));
        if (ids.has(e.paid_by)) return true;
        return [...splitExpense(e, data.members, money.shares)].some(([pid, part]) => ids.has(pid) && part.exact + part.shared > 0);
      })
    : money.expenses;

  return (
    <main className="page has-add">
      <TopBar title="Settle up" sub={`${trip.name} · USD`} />
      <div className="stack s9">
        {mine && <MyCard line={mine} payments={myPayments} myKey={myKey!} nameOf={nameOf} payee={payee} handles={money.handles} tripName={trip.name}
          onPaid={(p) => setConfirmPay(p)} hasExpenses={money.expenses.length > 0} />}

        {money.expenses.length > 0 && (
          <div className="card" style={{ gap: 0, padding: "12px 16px" }}>
            <div className="between" style={{ marginBottom: 4 }}>
              <div className="label" style={{ margin: 0 }}>Everyone</div>
              {perShare > 0 && <span className="small strong" style={{ color: "var(--sage-ink)" }}>{usd(Math.round(perShare))} a share</span>}
            </div>
            {lines.map((l, i) => {
              const g = groupByKey.get(l.key);
              return (
                <div key={l.key} className="row" style={{ minHeight: 56, gap: 10, borderTop: i ? "1px solid var(--line)" : 0 }}>
                  <AvatarStack people={g?.members ?? []} size={26} max={3} />
                  <div className="grow">
                    <div className="strong">{l.key === myKey ? `${l.name} (you)` : l.name}</div>
                    <div className="small" style={{ color: "var(--muted)" }}>{fmtShares(l.shares)}{biggestPaid(l.key) ? ` · ${biggestPaid(l.key)}` : ""}</div>
                  </div>
                  <span className={`bal ${l.balance > 0 ? "plus" : l.balance < 0 ? "minus" : ""}`}>
                    {l.balance > 0 ? `Gets ${usd(l.balance)}` : l.balance < 0 ? `Owes ${usd(-l.balance)}` : "Square"}
                  </span>
                </div>
              );
            })}
            {otherPayments.length > 0 && (
              <>
                <button type="button" className="link-btn" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Hide other payments" : `Other payments to settle (${otherPayments.length})`}
                </button>
                {showAll && otherPayments.map((p, i) => (
                  <div key={i} className="between small" style={{ minHeight: 36 }}>
                    <span>{nameOf(p.from)} pays {nameOf(p.to)}</span>
                    <span className="row" style={{ gap: 8 }}><span className="strong">{usd(p.amount)}</span>
                      {data.isOrganizer && <button type="button" className="btn xs soft" onClick={() => setConfirmPay(p)}>Paid</button>}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {money.settlements.length > 0 && (
          <div className="card" style={{ gap: 0, padding: "12px 16px" }}>
            <div className="label" style={{ margin: "0 0 4px" }}>Payments made</div>
            {money.settlements.map((s, i) => {
              const fromKey = groups.find((g) => g.household_id === s.from_household)?.key ?? "";
              const toKey = groups.find((g) => g.household_id === s.to_household)?.key ?? "";
              const mineToo = data.me?.household_id && [s.from_household, s.to_household].includes(data.me.household_id);
              return (
                <div key={s.id} className="between" style={{ minHeight: 44, borderTop: i ? "1px solid var(--line)" : 0 }}>
                  <span className="small"><span className="strong">{nameOf(fromKey)}</span> paid <span className="strong">{nameOf(toKey)}</span> {usd(s.amount_cents)}<span style={{ color: "var(--muted)" }}> · {shortDay(s.created_at.slice(0, 10))}</span></span>
                  {(mineToo || data.isOrganizer) && <button type="button" className="link-btn small" onClick={() => undoSettlement(s.id)}>Undo</button>}
                </div>
              );
            })}
          </div>
        )}

        <div className="between" style={{ marginTop: 4 }}>
          <div className="label" style={{ margin: 0 }}>Expenses{total ? ` · ${usd(total)}` : ""}</div>
          {money.expenses.length > 0 && (
            <Seg className="mini" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "mine", label: "Mine" }]} />
          )}
        </div>
        {money.expenses.length === 0 && (
          <div className="card">
            <div className="h-card">No expenses yet</div>
            <div className="sub" style={{ fontSize: 15 }}>Log the rental, tickets or a dinner out. Whole-trip costs split by household shares, so kids count by age. Grocery receipts from the grocery list show up here too.</div>
          </div>
        )}
        {expenses.map((e) => {
          const payer = data.byId.get(e.paid_by);
          const n = money.shares.filter((s) => s.expense_id === e.id).length;
          const how = e.split_mode === "people" ? `${n} ${n === 1 ? "person" : "people"}` : e.excluded_ids.length ? `whole trip, ${e.excluded_ids.length} left out` : "whole trip";
          const myPart = myKey ? [...splitExpense(e, data.members, money.shares)].filter(([pid]) => groupByKey.get(myKey)?.members.some((m) => m.id === pid)).reduce((t, [, p]) => t + p.exact + p.shared, 0) : 0;
          return (
            <Link key={e.id} href={`/t/${trip.id}/expense/${e.id}`} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, textDecoration: "none", color: "var(--ink)" }}>
              {payer && <Avatar name={payer.name} color={payer.color} size={34} />}
              <div className="grow">
                <div className="strong">{e.title}{e.is_groceries && <span className="chip leaf" style={{ marginLeft: 6, padding: "1px 8px" }}>Groceries</span>}</div>
                <div className="small" style={{ color: "var(--muted)" }}>{payer?.id === data.myPersonId ? "You" : payer?.name ?? "Someone"} paid · {how}{e.spent_on ? ` · ${shortDay(e.spent_on)}` : ""}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="strong">{usd(e.amount_cents)}</div>
                {myPart > 0 && <div className="small" style={{ color: "var(--muted)" }}>yours {usd(myPart)}</div>}
              </div>
            </Link>
          );
        })}
      </div>

      <Link href={`/t/${trip.id}/expense/new`} className="add-float"><IconPlus size={20} color="#fff" width={2.2} />Log an expense</Link>

      {confirmPay && (
        <Sheet open onClose={() => setConfirmPay(null)} title="Mark as paid?">
          <div className="card">
            <div>{nameOf(confirmPay.from)} paid {nameOf(confirmPay.to).replace(/^You$/, "you")} <b>{usd(confirmPay.amount)}</b>.</div>
            <div className="sub">The app doesn't move money. This records a payment made in Venmo, Cash App or any other way, and updates everyone's balance.</div>
            <button className="btn" onClick={() => markPaid(confirmPay)}><IconCheck size={18} color="#fff" width={2.4} />Mark paid</button>
          </div>
        </Sheet>
      )}
      {toastNode}
      <TabBar tripId={trip.id} active="money" />
    </main>
  );
}

function MyCard({ line, payments, myKey, nameOf, payee, handles, tripName, onPaid, hasExpenses }: {
  line: HouseholdLine; payments: Payment[]; myKey: string; nameOf: (k: string) => string;
  payee: (k: string) => Group["members"][number] | null; handles: Map<string, { venmo: string | null; cashapp: string | null }>;
  tripName: string; onPaid: (p: Payment) => void; hasExpenses: boolean;
}) {
  const owes = line.balance < 0, gets = line.balance > 0;
  const parts: string[] = [];
  if (line.owedShared) parts.push(`Shared ${usd(line.owedShared)} (${fmtShares(line.shares)})`);
  if (line.owedExact) parts.push(`assigned ${usd(line.owedExact)}`);
  let explain = parts.join(" + ");
  if (line.paid) explain += `${explain ? ", minus " : ""}${usd(line.paid)} you paid`;
  if (line.settledOut) explain += `, minus ${usd(line.settledOut)} paid back`;
  if (line.settledIn) explain += `, ${usd(line.settledIn)} already received`;

  return (
    <div className="card hero" style={{ gap: 10 }}>
      <div className="label" style={{ margin: 0, color: "var(--sage-ink)" }}>{!hasExpenses ? "Nothing logged yet" : owes ? "Your household owes" : gets ? "Your household is owed" : "You're all square"}</div>
      {hasExpenses && <div className="h-hero" style={{ margin: 0 }}>{usd(Math.abs(line.balance))}</div>}
      {explain && <div className="small" style={{ color: "var(--sage-ink)" }}>{explain}</div>}
      {payments.length > 0 && <div className="strong" style={{ color: "var(--sage-ink)", marginTop: 4 }}>{payments.length} payment{payments.length === 1 ? "" : "s"} settle{payments.length === 1 ? "s" : ""} you up</div>}
      {payments.map((p, i) => {
        const iPay = p.from === myKey;
        const other = iPay ? p.to : p.from;
        const person = payee(other);
        const h = iPay && person ? handles.get(person.id) : null;
        return (
          <div key={i} className="card flat" style={{ borderRadius: 18, gap: 10, padding: 12 }}>
            <div className="row" style={{ gap: 10 }}>
              {person && <Avatar name={person.name} color={person.color} size={32} />}
              <div className="grow">
                <div className="small" style={{ color: "var(--muted)", fontWeight: 600 }}>{iPay ? "Pay" : "Gets paid by"}</div>
                <div className="strong">{iPay ? (person?.name ?? nameOf(other)) : nameOf(other)}{iPay && nameOf(other) !== person?.name ? <span className="small" style={{ color: "var(--muted)" }}> · {nameOf(other)}</span> : null}</div>
              </div>
              <div className="h-card" style={{ fontSize: 20 }}>{usd(p.amount)}</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {iPay && h?.venmo && <a className="btn xs pay venmo" href={venmoLink(h.venmo, p.amount, `${tripName} settle-up`)} target="_blank" rel="noreferrer">Venmo</a>}
              {iPay && h?.cashapp && <a className="btn xs pay cashapp" href={cashAppLink(h.cashapp, p.amount)} target="_blank" rel="noreferrer">Cash App</a>}
              {iPay && !h?.venmo && !h?.cashapp && <span className="small grow" style={{ color: "var(--muted)" }}>{person?.name ?? "They"} hasn't added Venmo or Cash App yet.</span>}
              <button type="button" className="btn xs soft" style={{ marginLeft: "auto" }} onClick={() => onPaid(p)}>{iPay ? "I paid" : "Got it"}</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
