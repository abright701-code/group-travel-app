"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase.ts";
import { fmtTime } from "@/lib/dates.ts";
import { TYPE_COLORS } from "@/lib/colors.ts";
import type { DraftItem, PreviewEntry } from "@/lib/draft.ts";
import type { TripData } from "@/lib/trip.ts";
import { Avatar } from "./ui.tsx";

export function useDraftItems(draftId: string | null) {
  const [items, setItems] = useState<DraftItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    if (!draftId) { setItems([]); setLoaded(true); return; }
    const { data } = await sb().from("draft_items").select("*").eq("draft_id", draftId).order("day").order("start_time");
    setItems((data ?? []) as DraftItem[]);
    setLoaded(true);
  }, [draftId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!draftId) return;
    const s = sb();
    const ch = s.channel(`draft-${draftId}`).on("postgres_changes", { event: "*", schema: "public", table: "draft_items", filter: `draft_id=eq.${draftId}` }, () => load()).subscribe();
    return () => { s.removeChannel(ch); };
  }, [draftId, load]);
  return { items, loaded, reload: load, setItems };
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function colorsFor(e: PreviewEntry) {
  if (e.kind === "hold") return TYPE_COLORS.hold;
  if (e.kind === "event" || e.kind === "draft_event") return TYPE_COLORS.event;
  if (e.kind === "draft_meal_out" || e.sub === "Eating out") return TYPE_COLORS.meal_out;
  return TYPE_COLORS.meal;
}

// The Explore timeline: what's on the calendar with the draft laid over it
export function PreviewList({ data, entries, onTap }: { data: TripData; entries: PreviewEntry[]; onTap?: (e: PreviewEntry) => void }) {
  if (!entries.length) return <div className="empty"><div>Nothing on this day yet.</div></div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {entries.map((e) => {
        const time = <div className="time" style={{ width: 58, flex: "none", fontSize: 13, fontWeight: 600, color: "var(--muted)", paddingTop: e.kind === "arrive" || e.kind === "leave" ? 2 : 12 }}>{fmtTime(hhmm(e.start))}</div>;
        if (e.kind === "arrive" || e.kind === "leave") {
          return (
            <div key={e.key} className="tl">
              {time}
              <div className="row" style={{ flex: 1, gap: 8, color: "var(--apricot-ink)", fontSize: 13, fontWeight: 700 }}>
                <span style={{ flex: "none", width: 10, height: 10, borderRadius: 5, background: "#F0913A" }} />
                <span>{e.title}</span>
                <span style={{ flex: 1, height: 1.5, background: "#F0C597" }} />
              </div>
            </div>
          );
        }
        const c = colorsFor(e);
        const owner = e.ownerId ? data.byId.get(e.ownerId) : null;
        const draft = e.inDraft;
        const skip = e.kind === "draft_meal_change" && e.start === e.end;
        return (
          <div key={e.key} className="tl">
            {time}
            <button type="button" onClick={() => onTap?.(e)} disabled={!onTap}
              className="slot" style={{
                textAlign: "left", cursor: onTap ? "pointer" : "default", font: "inherit",
                background: skip ? "var(--card)" : draft ? c.bg : "var(--card)",
                border: draft ? `2px dashed ${c.ring}` : "2px solid transparent",
                boxShadow: draft ? "none" : "inset 0 0 0 1.5px var(--line)",
                opacity: skip ? 0.85 : 1,
              }}>
              <div className="row">
                {owner && <Avatar name={owner.name} color={owner.color} size={30} ring={draft ? c.bg : "var(--card)"} />}
                <div className="grow">
                  <div className="h-item" style={{ fontSize: 15, textDecoration: skip ? "line-through" : "none" }}>{e.title}</div>
                  <div className="small" style={{ color: draft ? c.ink : "var(--muted)", fontWeight: 600 }}>{draft ? (e.sub || "In this draft") : e.sub}{e.kind === "hold" ? "" : ""}</div>
                </div>
                {draft && <span className="chip" style={{ background: "var(--card)", color: c.ink }}>Draft</span>}
              </div>
              {e.conflicts.length > 0 && (
                <div className="row small" style={{ gap: 6, color: "var(--danger)", fontWeight: 600, alignItems: "flex-start" }}>
                  <span aria-hidden="true">⚠</span><span>{e.conflicts.join(". ")}.</span>
                </div>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// An hour-by-hour view of one day, with draft items marked and overlaps flagged
export function DayGrid({ data, entries, onTap }: { data: TripData; entries: PreviewEntry[]; onTap?: (e: PreviewEntry) => void }) {
  const blocks = entries.filter((e) => e.end > e.start);
  const marks = entries.filter((e) => e.kind === "arrive" || e.kind === "leave");
  const first = Math.min(8 * 60, ...entries.map((e) => Math.floor(e.start / 60) * 60));
  const last = Math.max(21 * 60, ...entries.map((e) => Math.ceil(e.end / 60) * 60));
  const PX = 1; // one pixel per minute
  // Side-by-side lanes for things that overlap
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  const laneEnd: number[] = [];
  const lane = new Map<string, number>();
  for (const b of sorted) {
    let l = laneEnd.findIndex((end) => end <= b.start);
    if (l === -1) { l = laneEnd.length; laneEnd.push(b.end); } else laneEnd[l] = b.end;
    lane.set(b.key, l);
  }
  const lanes = Math.max(1, laneEnd.length);
  const hours: number[] = [];
  for (let h = first; h <= last; h += 60) hours.push(h);

  return (
    <div style={{ position: "relative", height: (last - first) * PX + 16, marginLeft: 44 }}>
      {hours.map((h) => (
        <div key={h} style={{ position: "absolute", left: -44, right: 0, top: (h - first) * PX, borderTop: "1px solid var(--line)" }}>
          <span className="small" style={{ position: "absolute", left: 0, top: -9, width: 40, color: "var(--muted)", fontWeight: 600, background: "var(--oat)" }}>
            {fmtTime(hhmm(h)).replace(":00", "")}
          </span>
        </div>
      ))}
      {sorted.map((e) => {
        const c = colorsFor(e);
        const l = lane.get(e.key)!;
        const owner = e.ownerId ? data.byId.get(e.ownerId) : null;
        const height = Math.max(26, (e.end - e.start) * PX - 3);
        return (
          <button key={e.key} type="button" onClick={() => onTap?.(e)} disabled={!onTap}
            style={{
              position: "absolute", top: (e.start - first) * PX + 1, height, left: `calc(${(l / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)`,
              background: e.inDraft ? c.bg : "var(--card)", border: e.inDraft ? `2px dashed ${c.ring}` : `1.5px solid ${c.ring}55`, borderRadius: 12,
              padding: "4px 8px", textAlign: "left", overflow: "hidden", font: "inherit", color: "var(--ink)",
            }}>
            <div className="strong" style={{ fontSize: 13, lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.title}</div>
            {height > 40 && <div className="small" style={{ color: e.inDraft ? c.ink : "var(--muted)", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {e.inDraft ? "Draft" : e.kind === "hold" ? "Hold · every day" : "On the calendar"}{owner ? ` · ${owner.name}` : ""}
            </div>}
            {e.conflicts.length > 0 && <span aria-label="Overlap" title={e.conflicts.join(". ")} style={{ position: "absolute", top: 3, right: 6, color: "var(--danger)", fontWeight: 800 }}>⚠</span>}
          </button>
        );
      })}
      {marks.map((m) => (
        <div key={m.key} style={{ position: "absolute", left: 0, right: 0, top: (m.start - first) * PX, borderTop: "2px solid #F0913A", zIndex: 2 }}>
          <span className="small" style={{ position: "absolute", right: 0, top: -9, background: "var(--apricot-soft)", color: "var(--apricot-ink)", fontWeight: 700, padding: "1px 8px", borderRadius: 999 }}>{m.title}</span>
        </div>
      ))}
    </div>
  );
}

export function GridLegend() {
  return (
    <div className="row sub" style={{ gap: 12, flexWrap: "wrap" }}>
      <span className="row" style={{ gap: 5 }}><span style={{ width: 14, height: 14, borderRadius: 4, background: "var(--card)", border: "1.5px solid var(--line)" }} />On the calendar</span>
      <span className="row" style={{ gap: 5 }}><span style={{ width: 14, height: 14, borderRadius: 4, background: "var(--leaf)", border: "2px dashed #74B356" }} />In this draft</span>
      <span className="row" style={{ gap: 5 }}><span style={{ width: 14, height: 14, borderRadius: 4, background: TYPE_COLORS.hold.bg }} />Hold</span>
      <span className="row" style={{ gap: 5 }}><span style={{ color: "var(--danger)", fontWeight: 800 }}>⚠</span>Overlap</span>
    </div>
  );
}
