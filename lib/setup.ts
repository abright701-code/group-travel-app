import { dateRange, fmtTs } from "./dates.ts";
import type { TripData } from "./trip.ts";

export type SetupStep = { key: string; title: string; sub: string; href: string; done: boolean; auto: boolean };

// The "Get [trip] ready" checklist. A step is done when the app can tell it's done,
// or when an organizer ticked it off by hand (stored in trips.setup_done).
export function setupSteps(data: TripData, manual: string[] = data.trip.setup_done ?? []): SetupStep[] {
  const { trip } = data;
  const myH = data.groups[0];
  const others = data.members.filter((m) => !myH?.members.includes(m)).length;
  const auto = [
    { key: "dates", done: true, title: "Dates and place", sub: `${dateRange(trip.start_date, trip.end_date)}${trip.location ? ` · ${trip.location}` : ""}`, href: `/t/${trip.id}/settings` },
    { key: "household", done: !!myH?.arrive_at, title: "Your household", sub: myH?.arrive_at ? `${myH.members.length} people · arriving ${fmtTs(myH.arrive_at)}` : "Check who's coming and when you arrive", href: `/t/${trip.id}/household` },
    { key: "invite", done: others > 0, title: "Invite people", sub: others > 0 ? `${others} invited` : "Add names, and emails if you have them", href: `/t/${trip.id}/people?invite=1` },
    { key: "key_dates", done: !!(trip.ideas_close || trip.voting_ends || trip.draft_due), title: "Key dates", sub: "When ideas close, voting ends, draft is due", href: `/t/${trip.id}/settings#key-dates` },
    { key: "naps", done: data.blocks.length > 0, title: "Naps and quiet time", sub: "Add them to the person in your household", href: `/t/${trip.id}/household` },
  ];
  return auto.map((s) => ({ ...s, done: s.done || manual.includes(s.key), auto: s.done }));
}
