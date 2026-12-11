"use client";
import Link from "next/link";
import { useState } from "react";
import { useTripCtx } from "@/lib/tripctx.tsx";
import { dayLong, fmtTime, monthDay, tripDays } from "@/lib/dates.ts";
import { slotsForDay } from "@/lib/meals.ts";
import { pc } from "@/lib/colors.ts";
import { Avatar, IconCart, IconChevron, Seg, TabBar, TopBar } from "@/components/ui.tsx";

export default function MealsPage() {
  const { data } = useTripCtx();
  const { trip } = data;
  const [filter, setFilter] = useState<"all" | "open" | "mine">("all");
  const days = tripDays(trip.start_date, trip.end_date);
  const all = days.flatMap((d) => slotsForDay(d, trip.meal_defaults, data.meals).filter((s) => s.enabled));
  const open = all.filter((s) => !s.row?.owner_person_id).length;
  const mineCount = all.filter((s) => s.row?.owner_person_id === data.myPersonId || s.row?.cleanup_person_id === data.myPersonId).length;

  return (
    <main className="page">
      <TopBar title="Meals" sub={`${all.length} meals · ${open} open${mineCount ? ` · ${mineCount} yours` : ""}`} />
      <div className="stack s9">
        <Link href={`/t/${trip.id}/groceries`} className="card soft" style={{ textDecoration: "none", color: "var(--ink)", minHeight: 56, padding: "10px 14px" }}>
          <span className="check" style={{ background: "var(--leaf)", boxShadow: "none", width: 36, height: 36, borderRadius: 12 }}><IconCart size={19} color="#2F5A2A" /></span>
          <div className="grow"><div className="strong">Grocery list</div><div className="sub">Everything the claimed meals need, combined</div></div>
          <IconChevron color="#5C675E" />
        </Link>
        <Seg value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "open", label: `Open (${open})` }, { value: "mine", label: "Mine" }]} />
        {days.map((day) => {
          const slots = slotsForDay(day, trip.meal_defaults, data.meals).filter((s) => s.enabled).filter((s) =>
            filter === "all" ? true : filter === "open" ? !s.row?.owner_person_id : s.row?.owner_person_id === data.myPersonId || s.row?.cleanup_person_id === data.myPersonId);
          if (!slots.length) return null;
          return (
            <div key={day} className="card" style={{ gap: 4, paddingBottom: 6 }}>
              <div className="between"><div className="h-item">{dayLong(day)}</div><span className="sub">{monthDay(day)}</span></div>
              <div className="list">
                {slots.map((s) => {
                  const owner = s.row?.owner_person_id ? data.byId.get(s.row.owner_person_id) : null;
                  const cleanup = s.row?.cleanup_person_id ? data.byId.get(s.row.cleanup_person_id) : null;
                  return (
                    <Link key={s.type} href={`/t/${trip.id}/meal/${day}/${s.type}`} className="li" style={{ minHeight: 56 }}>
                      {owner ? <Avatar name={owner.name} color={owner.color} size={32} />
                        : <span style={{ width: 32, height: 32, flex: "none", borderRadius: 16, border: "2px dashed var(--dash)" }} />}
                      <div className="grow">
                        <div className="strong">{s.row?.title || s.name} <span className="sub" style={{ fontWeight: 500 }}>· {fmtTime(s.time)}</span></div>
                        <div className="sub" style={owner ? { color: pc(owner.color).ink, fontWeight: 600 } : undefined}>
                          {owner ? `${owner.id === data.myPersonId ? "You" : owner.name} · ${s.row?.mode === "order" ? "ordering" : s.row?.mode === "eat_out" ? "eating out" : "cooking"}` : "Open · tap to claim"}
                          {owner && (cleanup ? ` · ${cleanup.name} cleans up` : " · cleanup open")}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
        {filter !== "all" && all.length > 0 && <div className="sub center">Nothing else here.</div>}
      </div>
      <TabBar tripId={trip.id} active="meals" />
    </main>
  );
}
