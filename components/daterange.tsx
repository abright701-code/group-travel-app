"use client";
import { useState } from "react";
import { addDays, localToday, longRange, parseDate, toISODate, tripDays } from "@/lib/dates.ts";
import { IconBack, IconChevron } from "./ui.tsx";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["S", "M", "T", "W", "T", "F", "S"];

function monthStart(d: string) { return `${d.slice(0, 7)}-01`; }
function shiftMonth(m: string, n: number) {
  const x = parseDate(m); x.setUTCMonth(x.getUTCMonth() + n); return toISODate(x).slice(0, 7) + "-01";
}

// One calendar: tap the first day, then the last. Tapping again starts over.
export function DateRange({ start, end, onChange, label = "Dates" }: {
  start: string; end: string; onChange: (start: string, end: string) => void; label?: string;
}) {
  const [month, setMonth] = useState(monthStart(start || localToday()));
  const [picking, setPicking] = useState<"start" | "end">(start && !end ? "end" : "start");

  const first = parseDate(month);
  const lead = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => addDays(month, i))];
  while (cells.length % 7) cells.push(null);
  const today = localToday();

  function tap(d: string) {
    if (picking === "start" || !start || d < start) { onChange(d, ""); setPicking("end"); }
    else { onChange(start, d); setPicking("start"); }
  }

  const nights = start && end ? tripDays(start, end).length - 1 : 0;
  const summary = start && end ? `${longRange(start, end)} · ${nights === 0 ? "day trip" : `${nights} night${nights === 1 ? "" : "s"}`}`
    : start ? "Now tap the last day" : "Tap the first day";

  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="cal">
        <div className="between" style={{ padding: "0 2px 6px" }}>
          <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><IconBack size={20} /></button>
          <span className="strong" style={{ fontFamily: "var(--title)" }}>{MONTHS[first.getUTCMonth()]} {first.getUTCFullYear()}</span>
          <button type="button" className="cal-nav" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><IconChevron size={20} /></button>
        </div>
        <div className="cal-grid" role="grid">
          {WEEK.map((w, i) => <span key={i} className="cal-wd">{w}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={i} />;
            const inRange = start && end && d >= start && d <= end;
            const isEdge = d === start || d === end;
            const cls = ["cal-day", inRange ? "in" : "", isEdge ? "edge" : "", d === start ? "s" : "", d === end ? "e" : "", d === today ? "today" : ""].join(" ");
            return (
              <button key={i} type="button" className={cls} aria-pressed={!!isEdge} aria-label={d} onClick={() => tap(d)}>
                <span>{Number(d.slice(8))}</span>
              </button>
            );
          })}
        </div>
        <div className="sub center" style={{ paddingTop: 6, fontWeight: 600 }}>{summary}</div>
      </div>
    </div>
  );
}
