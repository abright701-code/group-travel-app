"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase.ts";
import type { Expense, Settlement, Share } from "@/lib/money.ts";

export type Handles = Map<string, { venmo: string | null; cashapp: string | null }>;

export function useMoney(tripId: string) {
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [shares, setShares] = useState<Share[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [handles, setHandles] = useState<Handles>(new Map());
  const load = useCallback(async () => {
    const s = sb();
    const [e, sh, st, h] = await Promise.all([
      s.from("expenses").select("*").eq("trip_id", tripId).order("spent_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      s.from("expense_shares").select("expense_id, person_id, amount_cents, expenses!inner(trip_id)").eq("expenses.trip_id", tripId),
      s.from("settlements").select("*").eq("trip_id", tripId).order("created_at", { ascending: false }),
      s.rpc("trip_pay_handles", { p_trip: tripId }),
    ]);
    setExpenses((e.data ?? []) as Expense[]);
    setShares(((sh.data ?? []) as unknown as Share[]).map(({ expense_id, person_id, amount_cents }) => ({ expense_id, person_id, amount_cents })));
    setSettlements((st.data ?? []) as Settlement[]);
    setHandles(new Map(((h.data ?? []) as { person_id: string; venmo: string | null; cashapp: string | null }[]).map((r) => [r.person_id, { venmo: r.venmo, cashapp: r.cashapp }])));
  }, [tripId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const s = sb();
    const ch = s.channel(`money-${tripId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses", filter: `trip_id=eq.${tripId}` }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "settlements", filter: `trip_id=eq.${tripId}` }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "expense_shares" }, () => load())
      .subscribe();
    return () => { s.removeChannel(ch); };
  }, [tripId, load]);
  return { expenses, shares, settlements, handles, reload: load };
}
