"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, friendly } from "@/lib/supabase.ts";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { localToday, shortDay } from "@/lib/dates.ts";
import { dollars, toCents } from "@/lib/ideas.ts";
import {
  buildList, CATEGORIES, fmtAmount, groupByCategory, itemKey, mealsForList,
  type ExtraItem, type GroceryLine, type GroceryState, type Ingredient,
} from "@/lib/groceries.ts";
import { Avatar, Field, IconCheck, IconPlus, IconTrash, Sheet, Spinner, TabBar, TopBar, useToast } from "@/components/ui.tsx";

type Run = { trip_id: string; shopper_id: string | null };
type Receipt = { id: string; title: string; amount_cents: number; paid_by: string; receipt_path: string | null; created_by: string | null; spent_on: string | null; created_at: string };

function useGroceries(tripId: string) {
  const [ings, setIngs] = useState<Ingredient[] | null>(null);
  const [extras, setExtras] = useState<ExtraItem[]>([]);
  const [state, setState] = useState<GroceryState[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const load = useCallback(async () => {
    const s = sb();
    const [i, e, st, r, x] = await Promise.all([
      s.from("meal_ingredients").select("id, meal_id, name, amount, unit, form").eq("trip_id", tripId),
      s.from("grocery_items").select("*").eq("trip_id", tripId).order("created_at"),
      s.from("grocery_state").select("*").eq("trip_id", tripId),
      s.from("shopping_runs").select("trip_id, shopper_id").eq("trip_id", tripId).maybeSingle(),
      s.from("expenses").select("id, title, amount_cents, paid_by, receipt_path, created_by, spent_on, created_at").eq("trip_id", tripId).eq("is_groceries", true).order("created_at"),
    ]);
    setIngs((i.data ?? []) as Ingredient[]);
    setExtras((e.data ?? []) as ExtraItem[]);
    setState((st.data ?? []) as GroceryState[]);
    setRun((r.data as Run) ?? null);
    setReceipts((x.data ?? []) as Receipt[]);
  }, [tripId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const s = sb();
    let ch = s.channel(`groceries-${tripId}`);
    for (const table of ["meal_ingredients", "grocery_items", "grocery_state", "shopping_runs", "expenses"]) {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table, filter: `trip_id=eq.${tripId}` }, () => load());
    }
    ch.subscribe();
    return () => { s.removeChannel(ch); };
  }, [tripId, load]);
  return { ings, extras, state, setState, run, receipts, reload: load };
}

// "2 bags" or "1.5 lb" or "6"; anything else counts as a unit with no amount
function parseAmount(v: string): { amount: number | null; unit: string | null } {
  const t = v.trim();
  if (!t) return { amount: null, unit: null };
  const m = t.match(/^(\d+(?:\.\d+)?|\d+\/\d+)\s*(.*)$/);
  if (!m) return { amount: null, unit: t };
  const n = m[1].includes("/") ? Number(m[1].split("/")[0]) / Number(m[1].split("/")[1]) : Number(m[1]);
  return { amount: n, unit: m[2].trim() || null };
}

export default function GroceriesPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const g = useGroceries(trip.id);
  const { toast, toastNode } = useToast();
  const [newName, setNewName] = useState("");
  const [newAmt, setNewAmt] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [hideChecked, setHideChecked] = useState(false);
  const [shopperSheet, setShopperSheet] = useState(false);
  const [receiptSheet, setReceiptSheet] = useState<Receipt | "new" | null>(null);

  const lines = useMemo(() => (g.ings ? buildList(data.meals, g.ings, g.extras, g.state) : []), [data.meals, g.ings, g.extras, g.state]);
  const groups = useMemo(() => groupByCategory(lines), [lines]);
  const mealCount = useMemo(() => {
    const ids = new Set(mealsForList(data.meals).map((m) => m.id));
    return new Set((g.ings ?? []).filter((i) => ids.has(i.meal_id)).map((i) => i.meal_id)).size;
  }, [data.meals, g.ings]);
  const done = lines.filter((l) => l.checked).length;
  const shopper = g.run?.shopper_id ? data.byId.get(g.run.shopper_id) : null;
  const iAmShopper = !!shopper && shopper.id === data.myPersonId;
  const spent = g.receipts.reduce((n, r) => n + r.amount_cents, 0);

  if (!g.ings) return <main className="page"><Spinner /></main>;

  async function upsertState(key: string, patch: Partial<GroceryState>) {
    const cur = g.state.find((s) => s.item_key === key);
    const next = { trip_id: trip.id, item_key: key, checked: cur?.checked ?? false, merged_into: cur?.merged_into ?? null, category: cur?.category ?? null, checked_by: cur?.checked_by ?? null, checked_at: cur?.checked_at ?? null, ...patch };
    g.setState([...g.state.filter((s) => s.item_key !== key), next]);   // show it right away
    const { error } = await sb().from("grocery_state").upsert(next, { onConflict: "trip_id,item_key" });
    if (error) { toast(friendly(error)); g.reload(); }
  }
  const toggle = (l: GroceryLine) => upsertState(l.key, l.checked
    ? { checked: false, checked_by: null, checked_at: null }
    : { checked: true, checked_by: data.myPersonId, checked_at: new Date().toISOString() });

  async function addExtra() {
    const name = newName.trim();
    if (!name) return;
    const { amount, unit } = parseAmount(newAmt);
    const { error } = await sb().from("grocery_items").insert({ trip_id: trip.id, name, amount, unit, added_by: data.myPersonId });
    if (error) { toast(friendly(error)); return; }
    // Adding something already bought brings it back onto the list
    const st = g.state.find((s) => s.item_key === itemKey(name));
    if (st?.checked) await upsertState(itemKey(name), { checked: false, checked_by: null, checked_at: null });
    setNewName(""); setNewAmt(""); g.reload();
  }

  async function setShopper(id: string | null) {
    const { error } = await sb().from("shopping_runs").upsert({ trip_id: trip.id, shopper_id: id, assigned_by: data.myPersonId, updated_at: new Date().toISOString() }, { onConflict: "trip_id" });
    if (error) toast(friendly(error)); else { setShopperSheet(false); g.reload(); toast(id ? (id === data.myPersonId ? "You're shopping" : `${data.byId.get(id)?.name} is shopping`) : "No shopper now"); }
  }

  const openLine = open ? lines.find((l) => l.key === open) ?? null : null;

  return (
    <main className="page has-add">
      <TopBar back={`/t/${trip.id}/meals`} title="Groceries" sub={lines.length ? `${lines.length} item${lines.length === 1 ? "" : "s"} from ${mealCount} meal${mealCount === 1 ? "" : "s"}` : trip.name} />
      <div className="stack s9">
        <div className="card" style={{ gap: 10 }}>
          <div className="row">
            {shopper ? <Avatar name={shopper.name} color={shopper.color} size={38} /> : <span className="shopper-empty" aria-hidden="true">?</span>}
            <div className="grow">
              <div className="label" style={{ margin: 0 }}>Shopper</div>
              <div className="strong">{shopper ? (iAmShopper ? "You" : shopper.name) : "Nobody yet"}</div>
            </div>
            {!shopper
              ? <button className="btn xs" onClick={() => setShopper(data.myPersonId)}>I'll shop</button>
              : <button className="btn xs soft" onClick={() => setShopperSheet(true)}>Change</button>}
          </div>
          {lines.length > 0 && (
            <>
              <div className="between small"><span className="strong">{done} of {lines.length} in the cart</span>
                <button type="button" className="link-btn" onClick={() => setHideChecked((v) => !v)}>{hideChecked ? "Show checked" : "Hide checked"}</button></div>
              <div className="progress"><span style={{ width: `${lines.length ? (done / lines.length) * 100 : 0}%` }} /></div>
            </>
          )}
        </div>

        <form className="card" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); addExtra(); }}>
          <div className="strong">Add something</div>
          <div className="row" style={{ gap: 8 }}>
            <input className="input grow" placeholder="Coffee, sunscreen, snacks" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Item" />
            <input className="input" style={{ width: 92 }} placeholder="2 bags" value={newAmt} onChange={(e) => setNewAmt(e.target.value)} aria-label="Amount" />
            <button className="btn" style={{ width: 50, padding: 0, flex: "none" }} aria-label="Add to list" disabled={!newName.trim()}><IconPlus size={20} color="#fff" /></button>
          </div>
        </form>

        {lines.length === 0 ? (
          <div className="card">
            <div className="h-card">Nothing on the list yet</div>
            <div className="sub" style={{ fontSize: 15 }}>When someone claims a meal they're cooking and adds its ingredients, they show up here, combined. You can also add extras like coffee or paper towels above.</div>
          </div>
        ) : groups.map(({ category, items }) => {
          const shown = [...items].sort((a, b) => Number(a.checked) - Number(b.checked)).filter((l) => !hideChecked || !l.checked);
          if (!shown.length) return null;
          return (
            <section key={category} className="stack" style={{ gap: 6 }}>
              <div className="label">{category}</div>
              <div className="card flat" style={{ padding: "2px 6px 2px 2px", gap: 0 }}>
                {shown.map((l, i) => <LineRow key={l.key} line={l} first={i === 0} onToggle={() => toggle(l)} onOpen={() => setOpen(l.key)} />)}
              </div>
            </section>
          );
        })}
        {lines.length > 1 && <div className="sub" style={{ textAlign: "center" }}>Same item listed twice? Tap one to merge it into the other.</div>}

        <section className="stack" style={{ gap: 8, marginTop: 8 }}>
          <div className="between"><div className="label" style={{ margin: 0 }}>Receipts</div>{spent > 0 && <span className="strong">{dollars(spent)} so far</span>}</div>
          {g.receipts.map((r) => {
            const payer = data.byId.get(r.paid_by);
            return (
              <button key={r.id} type="button" className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, textAlign: "left", font: "inherit", border: 0 }} onClick={() => setReceiptSheet(r)}>
                {payer && <Avatar name={payer.name} color={payer.color} size={34} />}
                <div className="grow">
                  <div className="strong">{r.title}</div>
                  <div className="sub">{payer?.id === data.myPersonId ? "You" : payer?.name ?? "Someone"} paid{r.spent_on ? ` · ${shortDay(r.spent_on)}` : ""}{r.receipt_path ? " · photo" : ""}</div>
                </div>
                <div className="strong">{dollars(r.amount_cents)}</div>
              </button>
            );
          })}
          <div className="sub">Grocery receipts go to the shared pot. Splitting by household comes with the Money tab.</div>
        </section>
      </div>

      <button type="button" className="add-float" style={{ border: 0 }} onClick={() => setReceiptSheet("new")}><IconPlus size={20} color="#fff" width={2.2} />Log a receipt</button>

      {openLine && <LineSheet line={openLine} lines={lines} extras={g.extras} onClose={() => setOpen(null)} upsertState={upsertState}
        onChanged={(msg) => { g.reload(); toast(msg); }} />}
      {shopperSheet && (
        <Sheet open onClose={() => setShopperSheet(false)} title="Who's shopping?">
          <div className="card flat" style={{ gap: 0, padding: "2px 12px" }}>
            {data.members.filter((m) => m.status !== "declined").map((m, i) => (
              <button key={m.id} type="button" className="row" onClick={() => setShopper(m.id)}
                style={{ minHeight: 52, border: 0, borderTop: i ? "1px solid var(--line)" : 0, background: "none", font: "inherit", textAlign: "left", gap: 10 }}>
                <Avatar name={m.name} color={m.color} size={30} />
                <span className="grow strong">{m.id === data.myPersonId ? `${m.name} (you)` : m.name}</span>
                {g.run?.shopper_id === m.id && <IconCheck size={18} color="var(--sage)" />}
              </button>
            ))}
          </div>
          {shopper && <button className="btn ghost" onClick={() => setShopper(null)}>No shopper for now</button>}
        </Sheet>
      )}
      {receiptSheet && <ReceiptSheet receipt={receiptSheet === "new" ? null : receiptSheet} onClose={() => setReceiptSheet(null)}
        onDone={(msg) => { setReceiptSheet(null); g.reload(); toast(msg); }} />}
      {toastNode}
      <TabBar tripId={trip.id} active="meals" />
    </main>
  );
}

function LineRow({ line, first, onToggle, onOpen }: { line: GroceryLine; first: boolean; onToggle: () => void; onOpen: () => void }) {
  const { data } = useTripCtx();
  const from = line.sources.map((s) => (s.kind === "meal" ? s.label.split(" · ")[0] : `Added by ${s.personId === data.myPersonId ? "you" : data.byId.get(s.personId ?? "")?.name ?? "someone"}`));
  const uniq = [...new Set(from)];
  return (
    <div className="row" style={{ gap: 4, minHeight: 58, borderTop: first ? 0 : "1px solid var(--line)", opacity: line.checked ? 0.55 : 1 }}>
      <button type="button" className="check-btn" aria-pressed={line.checked} aria-label={line.checked ? `Uncheck ${line.name}` : `Check off ${line.name}`} onClick={onToggle}>
        <span className={`gcheck ${line.checked ? "on" : ""}`}>{line.checked && <IconCheck size={15} color="#fff" width={2.6} />}</span>
      </button>
      <button type="button" onClick={onOpen} className="row grow" style={{ border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", padding: "8px 6px 8px 0", gap: 10, alignItems: "flex-start" }}>
        <div className="grow">
          <div className="strong" style={{ textDecoration: line.checked ? "line-through" : "none" }}>{line.name}{line.mergedKeys.length > 0 && <span className="small" style={{ color: "var(--muted)", fontWeight: 600 }}> · merged</span>}</div>
          <div className="small" style={{ color: "var(--muted)" }}>{uniq.join(", ")}</div>
        </div>
        <div style={{ textAlign: "right", flex: "none", maxWidth: "45%" }}>
          {line.amounts.map((a, i) => <div key={i} className="small strong" style={{ color: "var(--sage-ink)" }}>{fmtAmount(a)}</div>)}
        </div>
      </button>
    </div>
  );
}

function LineSheet({ line, lines, extras, onClose, upsertState, onChanged }: {
  line: GroceryLine; lines: GroceryLine[]; extras: ExtraItem[]; onClose: () => void;
  upsertState: (key: string, patch: Partial<GroceryState>) => Promise<void>; onChanged: (msg: string) => void;
}) {
  const { data } = useTripCtx();
  const [target, setTarget] = useState("");
  const others = lines.filter((l) => l.key !== line.key);
  const myExtras = extras.filter((e) => line.sources.some((s) => s.kind === "extra" && s.itemId === e.id));
  const checker = line.checkedBy ? data.byId.get(line.checkedBy) : null;

  async function merge() {
    if (!target) return;
    // This line and anything already folded into it move under the target
    await upsertState(line.key, { merged_into: target });
    for (const k of line.mergedKeys) await upsertState(k, { merged_into: target });
    onChanged(`Merged into ${lines.find((l) => l.key === target)?.name}`); onClose();
  }
  async function split(key: string) { await upsertState(key, { merged_into: null }); onChanged("Split back out"); }
  async function removeExtra(id: string) {
    const { error } = await sb().from("grocery_items").delete().eq("id", id);
    if (error) alert(friendly(error)); else { onChanged("Taken off the list"); if (myExtras.length === 1 && line.sources.length === 1) onClose(); }
  }

  return (
    <Sheet open onClose={onClose} title={line.name}>
      <div className="card" style={{ gap: 8 }}>
        <div className="label" style={{ margin: 0 }}>Amounts</div>
        {line.amounts.map((a, i) => <div key={i} className="strong">{fmtAmount(a)}</div>)}
        <div className="label" style={{ margin: "6px 0 0" }}>Needed for</div>
        {line.sources.map((s, i) => s.kind === "meal"
          ? <div key={i}>{s.label}</div>
          : <div key={i} className="between"><span>Added by {s.personId === data.myPersonId ? "you" : data.byId.get(s.personId ?? "")?.name ?? "someone"}</span>
              <button type="button" className="btn xs danger" onClick={() => removeExtra(s.itemId)}><IconTrash size={15} />Remove</button></div>)}
        {line.checked && <div className="sub">Checked off{checker ? ` by ${checker.id === data.myPersonId ? "you" : checker.name}` : ""}.</div>}
      </div>

      <div className="card">
        <Field label="Aisle">
          <select className="input" value={line.category} onChange={(e) => { upsertState(line.key, { category: e.target.value }); onChanged(`Moved to ${e.target.value}`); }}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>

      {line.mergedKeys.length > 0 && (
        <div className="card" style={{ gap: 8 }}>
          <div className="strong">Merged into this line</div>
          {line.mergedKeys.map((k) => (
            <div key={k} className="between"><span style={{ textTransform: "capitalize" }}>{line.names.find((n) => itemKey(n) === k) ?? k}</span>
              <button type="button" className="btn xs soft" onClick={() => split(k)}>Split out</button></div>
          ))}
        </div>
      )}

      {others.length > 0 && (
        <div className="card" style={{ gap: 8 }}>
          <div className="strong">Same as another item?</div>
          <div className="sub">Merging puts both on one line and keeps each amount, so nothing gets bought twice.</div>
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Merge into">
            <option value="">Pick the item to merge into</option>
            {others.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
          </select>
          <button className="btn" disabled={!target} onClick={merge}>Merge</button>
        </div>
      )}
    </Sheet>
  );
}

function ReceiptSheet({ receipt, onClose, onDone }: { receipt: Receipt | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { data } = useTripCtx();
  const { trip } = data;
  const [title, setTitle] = useState(receipt?.title ?? "Groceries");
  const [amount, setAmount] = useState(receipt ? (receipt.amount_cents / 100).toFixed(2) : "");
  const [paidBy, setPaidBy] = useState(receipt?.paid_by ?? data.myPersonId ?? "");
  const [day, setDay] = useState(receipt?.spent_on ?? (localToday() >= trip.start_date && localToday() <= trip.end_date ? localToday() : trip.start_date));
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = !receipt || receipt.created_by === data.myPersonId || receipt.paid_by === data.myPersonId || data.isOrganizer;

  useEffect(() => {
    if (!receipt?.receipt_path) return;
    sb().storage.from("receipts").createSignedUrl(receipt.receipt_path, 3600).then(({ data: d }) => setPhoto(d?.signedUrl ?? null));
  }, [receipt?.receipt_path]);

  async function save() {
    const cents = toCents(amount);
    if (!cents || cents <= 0) { alert("Enter the total from the receipt."); return; }
    setBusy(true);
    try {
      const s = sb();
      let path = receipt?.receipt_path ?? null;
      if (file) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        path = `${trip.id}/${crypto.randomUUID()}.${ext}`;
        const up = await s.storage.from("receipts").upload(path, file, { contentType: file.type || "image/jpeg" });
        if (up.error) throw up.error;
        if (receipt?.receipt_path) await s.storage.from("receipts").remove([receipt.receipt_path]);
      }
      const row = { title: title.trim() || "Groceries", amount_cents: cents, paid_by: paidBy, spent_on: day || null, receipt_path: path };
      const { error } = receipt
        ? await s.from("expenses").update(row).eq("id", receipt.id)
        : await s.from("expenses").insert({ ...row, trip_id: trip.id, is_groceries: true, split_mode: "shared", created_by: data.myPersonId });
      if (error) throw error;
      onDone(receipt ? "Receipt updated" : `Receipt logged: ${dollars(cents)}`);
    } catch (e) { alert(friendly(e)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!receipt) return;
    setBusy(true);
    const s = sb();
    const { error } = await s.from("expenses").delete().eq("id", receipt.id);
    if (!error && receipt.receipt_path) await s.storage.from("receipts").remove([receipt.receipt_path]);
    setBusy(false);
    if (error) alert(friendly(error)); else onDone("Receipt removed");
  }

  return (
    <Sheet open onClose={onClose} title={receipt ? "Receipt" : "Log a receipt"}>
      <div className="card">
        <Field label="Store or note"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} placeholder="Groceries" /></Field>
        <div className="grid2">
          <Field label="Total"><input className="input" inputMode="decimal" placeholder="$0.00" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!canEdit} /></Field>
          <Field label="Date"><input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} disabled={!canEdit} /></Field>
        </div>
        <Field label="Who paid">
          <select className="input" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} disabled={!canEdit}>
            {data.members.filter((m) => m.status !== "declined").map((m) => <option key={m.id} value={m.id}>{m.id === data.myPersonId ? `${m.name} (you)` : m.name}</option>)}
          </select>
        </Field>
        {photo && !file && <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="Receipt" style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 14, background: "var(--oat)" }} /></a>}
        {canEdit && (
          <label className="btn dashed" style={{ cursor: "pointer" }}>
            <input type="file" accept="image/*,application/pdf" capture="environment" style={{ display: "none" }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {file ? `Photo: ${file.name}` : receipt?.receipt_path ? "Replace the photo" : "Add a photo of the receipt"}
          </label>
        )}
        <div className="sub">More than one store or trip to the store? Log each receipt on its own.</div>
        {canEdit && <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : receipt ? "Save" : "Log receipt"}</button>}
        {!canEdit && <div className="sub">Only the person who logged or paid, or an organizer, can change this.</div>}
      </div>
      {receipt && canEdit && <button className="btn danger" onClick={remove} disabled={busy}><IconTrash size={18} />Remove receipt</button>}
    </Sheet>
  );
}
