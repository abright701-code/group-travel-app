"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { pc } from "@/lib/colors.ts";

/* Icons: simple strokes, matching the designs */
type IconProps = { size?: number; color?: string; width?: number };
const svg = (d: React.ReactNode) =>
  function Icon({ size = 21, color = "currentColor", width = 1.8 }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
    );
  };
export const IconBack = svg(<path d="m15 18-6-6 6-6" />);
export const IconChevron = svg(<path d="m9 18 6-6-6-6" />);
export const IconPlus = svg(<path d="M12 5v14M5 12h14" />);
export const IconCheck = svg(<path d="M20 6 9 17l-5-5" />);
export const IconCalendar = svg(<><rect x="3" y="4" width="18" height="18" rx="4" /><path d="M16 2v4M8 2v4M3 10h18" /></>);
export const IconIdea = svg(<><path d="M9 18h6M10 22h4" /><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2Z" /></>);
export const IconMeal = svg(<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />);
export const IconCart = svg(<><circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" /></>);
export const IconWallet = svg(<><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" /></>);
export const IconRepeat = svg(<><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>);
export const IconPin = svg(<><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>);
export const IconUsers = svg(<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>);
export const IconLink = svg(<><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>);
export const IconSettings = svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></>);
export const IconX = svg(<path d="M18 6 6 18M6 6l12 12" />);
export const IconTrash = svg(<><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></>);
export const IconHome = svg(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></>);
export const IconClock = svg(<><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>);

/* Avatars */
export function Avatar({ name, color, size = 28, ring }: { name: string; color?: string | null; size?: number; ring?: string }) {
  const c = pc(color);
  return (
    <span
      className="av"
      title={name}
      style={{
        width: size, height: size, background: c.bg, color: c.ink,
        fontSize: Math.round(size * 0.42),
        boxShadow: `0 0 0 2px ${ring ?? "var(--card)"}, inset 0 0 0 2px ${c.ring}`,
      }}
    >
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function AvatarStack({ people, max = 3, size = 28, ring }: { people: { name: string; color?: string | null; id?: string }[]; max?: number; size?: number; ring?: string }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="av-stack">
      {shown.map((p, i) => <Avatar key={p.id ?? i} name={p.name} color={p.color} size={size} ring={ring} />)}
      {extra > 0 && (
        <span className="av" style={{ width: size, height: size, background: "var(--chip)", boxShadow: `0 0 0 2px ${ring ?? "var(--card)"}`, fontFamily: "var(--body)", fontWeight: 600, fontSize: 11 }}>
          +{extra}
        </span>
      )}
    </span>
  );
}

/* Header with back button */
export function TopBar({ title, sub, back, right }: { title: React.ReactNode; sub?: React.ReactNode; back?: string | true; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <div className="topbar">
      <div className="row" style={{ gap: 2, minWidth: 0 }}>
        {back && (
          typeof back === "string"
            ? <Link href={back} className="back" aria-label="Back"><IconBack size={24} color="#2E3830" width={2} /></Link>
            : <button className="back" aria-label="Back" onClick={() => router.back()}><IconBack size={24} color="#2E3830" width={2} /></button>
        )}
        {!back && <span style={{ width: 10 }} />}
        <div className="titles">
          <div className="h-page">{title}</div>
          {sub && <div className="sub">{sub}</div>}
        </div>
      </div>
      {right}
    </div>
  );
}

/* App name is intentionally blank until it's final; the logo is a placeholder block */
export function Brand() {
  return (
    <div className="row" style={{ gap: 10 }}>
      <span className="logo-ph" aria-label="Logo placeholder" role="img" />
    </div>
  );
}

/* Bottom tabs: four for this trip, then Household, which is yours across every trip */
export type TabKey = "today" | "ideas" | "meals" | "money" | "household";
export function TabBar({ tripId, active }: { tripId: string; active: TabKey }) {
  const tabs = [
    { key: "today", label: "Today", href: `/t/${tripId}`, Icon: IconCalendar },
    { key: "ideas", label: "Ideas", href: `/t/${tripId}/ideas`, Icon: IconIdea },
    { key: "meals", label: "Meals", href: `/t/${tripId}/meals`, Icon: IconMeal },
    { key: "money", label: "Money", href: `/t/${tripId}/money`, Icon: IconWallet },
  ] as const;
  const tab = (key: TabKey, label: string, href: string, Icon: (p: IconProps) => React.ReactElement, extra?: string) => {
    const on = key === active;
    return (
      <Link key={key} href={href} aria-current={on ? "page" : undefined} className={extra}>
        <span className="pill"><Icon color={on ? "#2F5A2A" : "#5C675E"} width={on ? 2 : 1.8} /></span>
        {label}
      </Link>
    );
  };
  return (
    <nav className="tabbar" aria-label="Trip sections">
      {tabs.map(({ key, label, href, Icon }) => tab(key, label, href, Icon))}
      <span className="tab-sep" aria-hidden="true" />
      {tab("household", "Household", `/t/${tripId}/household`, IconHome, "tab-global")}
    </nav>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />;
}

export function Seg<T extends string>({ value, options, onChange, className }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`seg ${className ?? ""}`}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <div className="between">
          <div className="h-card">{title}</div>
          <button className="back" style={{ width: 40, height: 40, border: 0, background: "transparent" }} aria-label="Close" onClick={onClose}><IconX /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Spinner() { return <div className="spinner" role="status" aria-label="Loading" />; }

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return { toast: setMsg, toastNode: node };
}

export function FoodNoteChip({ name, color, note }: { name: string; color?: string | null; note: string }) {
  const c = pc(color);
  return <span className="chip" style={{ background: c.bg, color: c.ink }}>{name} · {note}</span>;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span className="label">{label}</span>{children}</label>;
}
