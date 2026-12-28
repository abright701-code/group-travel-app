"use client";
import { useEffect, useRef } from "react";
import { dayShort, localToday } from "@/lib/dates.ts";

// Scrollable row of trip days. The frame stays put and the days slide under its rounded edges.
// Every day is the same width, so the selected highlight never gets squeezed at the ends.
export function DayStrip({ days, value, onChange }: { days: string[]; value: string; onChange: (d: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const today = localToday();

  // Bring the selected day fully into view (on open, and whenever it changes)
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-day="${value}"]`);
    const box = scroller.current;
    if (!el || !box) return;
    const left = el.offsetLeft, right = left + el.offsetWidth;
    if (left < box.scrollLeft + 6) box.scrollTo({ left: left - 6, behavior: "smooth" });
    else if (right > box.scrollLeft + box.clientWidth - 6) box.scrollTo({ left: right - box.clientWidth + 6, behavior: "smooth" });
  }, [value]);

  return (
    <div className="daystrip" role="tablist" aria-label="Trip days">
      <div className="daystrip-scroll" ref={scroller}>
        {days.map((d) => {
          const on = d === value;
          return (
            <button key={d} type="button" role="tab" data-day={d} aria-selected={on} className={`daystrip-day ${on ? "on" : ""} ${d === today ? "today" : ""}`} onClick={() => onChange(d)}>
              <span className="dw">{dayShort(d)}</span>
              <span className="dn">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
