// Splitting and settle-up. All amounts are whole cents; every split adds back up to the expense exactly.

export type MoneyMember = { id: string; name: string; household_id: string | null; weight: number };
export type Expense = {
  id: string; trip_id: string; title: string; amount_cents: number; paid_by: string;
  split_mode: "shared" | "people"; excluded_ids: string[]; meal_id: string | null; event_id: string | null;
  is_groceries: boolean; receipt_path: string | null; created_by: string | null; spent_on: string | null; created_at: string;
};
export type Share = { expense_id: string; person_id: string; amount_cents: number };
export type Settlement = { id: string; trip_id: string; from_household: string; to_household: string; amount_cents: number; marked_by: string | null; created_at: string };

export const hhKey = (m: { household_id: string | null; id: string }) => m.household_id ?? `solo:${m.id}`;

// Split total across weights by the largest-remainder method, so the parts add up exactly.
export function allocate(total: number, weights: { id: string; w: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  const live = weights.filter((x) => x.w > 0);
  const sum = live.reduce((n, x) => n + x.w, 0);
  if (!live.length || sum <= 0) return out;
  const raw = live.map((x) => ({ id: x.id, exact: (total * x.w) / sum }));
  let given = 0;
  for (const r of raw) { const f = Math.floor(r.exact); out.set(r.id, f); given += f; }
  const left = total - given;
  raw.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)) || a.id.localeCompare(b.id));
  for (let i = 0; i < left; i++) out.set(raw[i % raw.length].id, out.get(raw[i % raw.length].id)! + 1);
  return out;
}

export type PersonPart = { exact: number; shared: number };
// What each person owes on one expense: exact amounts first, the rest split by weight
// (shared) or evenly among the people picked (people).
export function splitExpense(e: Expense, members: MoneyMember[], shares: Share[]): Map<string, PersonPart> {
  const mine = shares.filter((s) => s.expense_id === e.id);
  const parts = new Map<string, PersonPart>();
  const add = (id: string, exact: number, shared: number) => {
    const p = parts.get(id) ?? { exact: 0, shared: 0 };
    p.exact += exact; p.shared += shared; parts.set(id, p);
  };
  let exactSum = 0;
  for (const s of mine) { add(s.person_id, s.amount_cents, 0); exactSum += s.amount_cents; }
  const rest = e.amount_cents - exactSum;
  if (rest > 0) {
    let pool: { id: string; w: number }[];
    if (e.split_mode === "people") pool = mine.map((s) => ({ id: s.person_id, w: 1 }));
    else {
      const out = new Set(e.excluded_ids ?? []);
      pool = members.filter((m) => !out.has(m.id)).map((m) => ({ id: m.id, w: m.weight }));
    }
    const got = allocate(rest, pool);
    if (got.size === 0) add(e.paid_by, 0, rest);           // nobody to split with: it stays with the payer
    else for (const [id, c] of got) add(id, 0, c);
  }
  return parts;
}

export type HouseholdLine = {
  key: string; household_id: string | null; name: string; memberIds: string[]; shares: number;
  paid: number; owedShared: number; owedExact: number; settledOut: number; settledIn: number;
  balance: number;   // > 0 is owed money, < 0 owes
};
export type Group = { key: string; household_id: string | null; name: string; members: { id: string }[] };

export function balances(groups: Group[], members: MoneyMember[], expenses: Expense[], shares: Share[], settlements: Settlement[]): HouseholdLine[] {
  const byPerson = new Map(members.map((m) => [m.id, m]));
  const lines = new Map<string, HouseholdLine>();
  for (const g of groups) {
    lines.set(g.key, {
      key: g.key, household_id: g.household_id, name: g.name, memberIds: g.members.map((m) => m.id),
      shares: g.members.reduce((n, m) => n + (byPerson.get(m.id)?.weight ?? 0), 0),
      paid: 0, owedShared: 0, owedExact: 0, settledOut: 0, settledIn: 0, balance: 0,
    });
  }
  const keyOf = (personId: string) => { const m = byPerson.get(personId); return m ? hhKey(m) : null; };
  for (const e of expenses) {
    const pk = keyOf(e.paid_by);
    if (pk && lines.has(pk)) lines.get(pk)!.paid += e.amount_cents;
    for (const [pid, part] of splitExpense(e, members, shares)) {
      const k = keyOf(pid);
      const l = k ? lines.get(k) : null;
      if (l) { l.owedShared += part.shared; l.owedExact += part.exact; }
    }
  }
  const byHousehold = new Map([...lines.values()].filter((l) => l.household_id).map((l) => [l.household_id!, l]));
  for (const s of settlements) {
    const from = byHousehold.get(s.from_household), to = byHousehold.get(s.to_household);
    if (from) from.settledOut += s.amount_cents;
    if (to) to.settledIn += s.amount_cents;
  }
  for (const l of lines.values()) l.balance = l.paid - l.owedShared - l.owedExact + l.settledOut - l.settledIn;
  return [...lines.values()];
}

export type Payment = { from: string; to: string; amount: number };   // household keys
// Fewest payments, greedily: the biggest debt pays the biggest credit until everyone is square.
export function settleUp(lines: HouseholdLine[]): Payment[] {
  const debt = lines.filter((l) => l.balance < 0).map((l) => ({ key: l.key, amt: -l.balance }));
  const cred = lines.filter((l) => l.balance > 0).map((l) => ({ key: l.key, amt: l.balance }));
  const out: Payment[] = [];
  const sort = () => { debt.sort((a, b) => b.amt - a.amt || a.key.localeCompare(b.key)); cred.sort((a, b) => b.amt - a.amt || a.key.localeCompare(b.key)); };
  sort();
  while (debt.length && cred.length) {
    const d = debt[0], c = cred[0];
    const amt = Math.min(d.amt, c.amt);
    if (amt > 0) out.push({ from: d.key, to: c.key, amount: amt });
    d.amt -= amt; c.amt -= amt;
    if (d.amt === 0) debt.shift();
    if (c.amt === 0) cred.shift();
    sort();
  }
  return out;
}

// Per-household amounts on one expense, for the "lands on each household" view
export function landsOn(e: Expense, members: MoneyMember[], shares: Share[], groups: Group[]): { key: string; name: string; people: string[]; amount: number }[] {
  const parts = splitExpense(e, members, shares);
  const byPerson = new Map(members.map((m) => [m.id, m]));
  return groups.map((g) => {
    const ids = g.members.map((m) => m.id).filter((id) => (parts.get(id)?.exact ?? 0) + (parts.get(id)?.shared ?? 0) > 0);
    const amount = g.members.reduce((n, m) => n + (parts.get(m.id)?.exact ?? 0) + (parts.get(m.id)?.shared ?? 0), 0);
    return { key: g.key, name: g.name, people: ids.map((id) => byPerson.get(id)?.name ?? ""), amount };
  });
}

export function usd(cents: number, opts: { sign?: boolean } = {}): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const s = abs % 100 === 0 ? `$${(abs / 100).toLocaleString("en-US")}` : `$${(abs / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return neg ? `-${s}` : opts.sign && cents > 0 ? `+${s}` : s;
}

export function venmoLink(handle: string, cents: number, note: string) {
  const h = handle.replace(/^@/, "");
  return `https://venmo.com/${encodeURIComponent(h)}?txn=pay&amount=${(cents / 100).toFixed(2)}&note=${encodeURIComponent(note)}`;
}
export function cashAppLink(tag: string, cents: number) {
  const t = tag.replace(/^\$/, "");
  return `https://cash.app/$${encodeURIComponent(t)}/${(cents / 100).toFixed(2)}`;
}

// Split an amount evenly across picked people, for "Some people" expenses
export function evenly(total: number, ids: string[]): Map<string, number> {
  return allocate(total, [...ids].sort().map((id) => ({ id, w: 1 })));
}
