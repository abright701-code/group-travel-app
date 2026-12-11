// Trip dates are wall-clock local values (a "2026-07-17" date, a "18:30" time), never time zones.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function parseDate(d: string): Date {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const x = parseDate(d);
  x.setUTCDate(x.getUTCDate() + n);
  return toISODate(x);
}

export function tripDays(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function dayShort(d: string) { return DAYS[parseDate(d).getUTCDay()]; }
export function dayLong(d: string) { return LONG_DAYS[parseDate(d).getUTCDay()]; }
export function monthDay(d: string) { const x = parseDate(d); return `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`; }
export function fullDay(d: string) { return `${dayLong(d)}, ${monthDay(d)}`; }
export function shortDay(d: string) { return `${dayShort(d)}, ${monthDay(d)}`; }

// "Jul 16 to 19" or "Jul 30 to Aug 2"
export function dateRange(start: string, end: string): string {
  const a = parseDate(start), b = parseDate(end);
  if (start === end) return monthDay(start);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${monthDay(start)} to ${b.getUTCDate()}`;
  return `${monthDay(start)} to ${monthDay(end)}`;
}

export function longRange(start: string, end: string): string {
  return `${dayShort(start)} ${monthDay(start)} to ${dayShort(end)} ${monthDay(end)}`;
}

// "18:30" or "18:30:00" => "6:30 PM"
export function fmtTime(t?: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${ap}` : `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}
export function fmtTimeFull(t?: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}

export function hhmm(t?: string | null): string { return t ? t.slice(0, 5) : ""; }
export function minutes(t: string): number { const [h, m] = t.split(":").map(Number); return h * 60 + m; }

// Timestamp "2026-07-16T16:00:00" pieces
export function tsDate(ts?: string | null) { return ts ? ts.slice(0, 10) : ""; }
export function tsTime(ts?: string | null) { return ts ? ts.slice(11, 16) : ""; }
export function joinTs(date: string, time: string): string | null {
  if (!date) return null;
  return `${date}T${time || "12:00"}:00`;
}
export function fmtTs(ts?: string | null): string {
  if (!ts) return "";
  return `${dayShort(tsDate(ts))} ${fmtTime(tsTime(ts))}`;
}

// Today's date in the person's own time zone
export function localToday(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

export function ageOn(birth: string, on: string): number {
  const b = parseDate(birth), d = parseDate(on);
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  const m = d.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && d.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

// A parent can give an age instead of a birthday. We store that many years before `today`
// (Feb 29 becomes Feb 28 in non-leap years) so the age keeps counting up.
export function birthFromAge(age: number, today = localToday()): string {
  const y = Number(today.slice(0, 4)) - age;
  let md = today.slice(5);
  if (md === "02-29" && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) md = "02-28";
  return `${String(y).padStart(4, "0")}-${md}`;
}
