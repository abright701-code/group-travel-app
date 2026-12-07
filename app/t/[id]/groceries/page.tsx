"use client";
import { ComingSoon } from "@/components/coming.tsx";

export default function GroceriesPage() {
  return <ComingSoon tab="groceries" title="Groceries" blurb="Ingredients from claimed meals are already being saved. The merged list comes next."
    bullets={["One master list from every claimed meal", "Matching items combine, with the meals that need them", "Assign a shopper and check items off", "Log one or more receipts to the shared pot"]} />;
}
