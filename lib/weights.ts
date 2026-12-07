import { ageOn } from "./dates.ts";

// P0 weighted shares: 0 under 1, 0.5 from 1 through 5, 1 from 6 up.
// No birth date = adult. Organizers can override per trip.
export function defaultWeight(birthDate: string | null | undefined, tripStart: string): number {
  if (!birthDate) return 1;
  const age = ageOn(birthDate, tripStart);
  if (age < 1) return 0;
  if (age <= 5) return 0.5;
  return 1;
}

export function weightFor(
  person: { birth_date?: string | null },
  tripStart: string,
  override?: number | string | null,
): number {
  if (override !== null && override !== undefined && override !== "") return Number(override);
  return defaultWeight(person.birth_date, tripStart);
}

export function fmtShares(n: number): string {
  const s = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
  return `${s} ${n === 1 ? "share" : "shares"}`;
}
