"use client";
import { ComingSoon } from "@/components/coming.tsx";

export default function MoneyPage() {
  return <ComingSoon tab="money" title="Settle up" blurb="Expenses and settle-up come after groceries. Shares from kids' ages are already working."
    bullets={["Log expenses with a receipt photo", "Split by household using each person's share", "Assign costs to specific people, like tickets for six", "See the fewest payments to settle, with Venmo and Cash App links"]} />;
}
