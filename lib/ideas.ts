import type { TripData, Vote } from "./trip.ts";

export function voteCount(votes: Vote[], type: Vote["target_type"], id: string): number {
  return votes.filter((v) => v.target_type === type && v.target_id === id).reduce((n, v) => n + v.value, 0);
}

export function iVoted(votes: Vote[], type: Vote["target_type"], id: string, me: string | null): boolean {
  return !!me && votes.some((v) => v.target_type === type && v.target_id === id && v.voter_id === me);
}

export function voters(votes: Vote[], type: Vote["target_type"], id: string): string[] {
  return votes.filter((v) => v.target_type === type && v.target_id === id && v.value > 0).map((v) => v.voter_id);
}

export function dollars(cents: number | null | undefined): string {
  if (cents == null) return "";
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

export function toCents(v: string): number | null {
  const n = parseFloat(v.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function fmtDuration(min: number | null | undefined): string {
  if (!min) return "";
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} hour${h === 1 ? "" : "s"}`;
}

export type Todo = { key: string; text: string; sub: string; href: string; urgent: boolean };

// Open tasks for owners, and events nobody owns for organizers. Shown in the app until notifications arrive.
export function todosFor(data: TripData, today: string): Todo[] {
  const me = data.myPersonId;
  const out: Todo[] = [];
  const daysUntil = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
  for (const e of data.events) {
    if (e.status === "dropped") continue;
    const href = `/t/${data.trip.id}/event/${e.id}`;
    if (e.owner_person_id === me && e.needs_tickets && e.ticket_status !== "bought" && (!e.day || e.day >= today)) {
      const left = e.purchase_deadline ? daysUntil(e.purchase_deadline) : null;
      out.push({
        key: `tix-${e.id}`, href, urgent: left !== null && left <= 2,
        text: `Buy tickets for ${e.title}`,
        sub: left === null ? "No deadline set" : left < 0 ? "Deadline passed" : left === 0 ? "Due today" : `Due in ${left} day${left === 1 ? "" : "s"}`,
      });
    }
    if (e.owner_person_id === me && e.status === "confirmed" && e.attendee_ids && e.attendee_ids.length === 0 && e.day && daysUntil(e.day) <= 1 && daysUntil(e.day) >= 0) {
      out.push({ key: `att-${e.id}`, href, urgent: true, text: `Nobody is going to ${e.title}`, sub: "Add people or drop it" });
    }
    if (data.isOrganizer && e.status === "confirmed" && !e.owner_person_id && e.day && daysUntil(e.day) <= 3 && daysUntil(e.day) >= 0) {
      out.push({ key: `own-${e.id}`, href, urgent: true, text: `${e.title} has no owner`, sub: "Claim it or hand it to someone" });
    }
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
