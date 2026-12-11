"use client";
import { useEffect, useState } from "react";
import { ageOn, birthFromAge, localToday } from "@/lib/dates.ts";
import { IconX, Seg } from "./ui.tsx";

// Text or date input with a clear button. onCommit fires when the value should be saved.
export function ClearableInput({ value, onChange, onCommit, type = "text", placeholder, label, disabled, min, max, inputMode }: {
  value: string; onChange: (v: string) => void; onCommit?: (v: string) => void;
  type?: "text" | "date" | "time" | "email"; placeholder?: string; label?: string; disabled?: boolean;
  min?: string; max?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  // Dates and times save as soon as they're picked; text saves when you leave the field
  const instant = type === "date" || type === "time";
  return (
    <div className="clearable">
      <input className="input" type={type} value={value} placeholder={placeholder} aria-label={label} disabled={disabled}
        min={min} max={max} inputMode={inputMode}
        onChange={(e) => { onChange(e.target.value); if (instant) onCommit?.(e.target.value); }}
        onBlur={(e) => { if (!instant) onCommit?.(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {value && !disabled && (
        <button type="button" className="clear-x" aria-label={`Clear ${label ?? "field"}`} onClick={() => { onChange(""); onCommit?.(""); }}>
          <IconX size={17} />
        </button>
      )}
    </div>
  );
}

// Birth date for working out shares. Parents can type an age instead; we store today's date that many years ago,
// so the age keeps counting up.

export function AgeOrBirthday({ value, onChange }: { value: string; onChange: (birth: string) => void }) {
  const [mode, setMode] = useState<"age" | "birthday">("age");
  const [age, setAge] = useState(value ? String(ageOn(value, localToday())) : "");
  useEffect(() => { if (value && mode === "age") setAge(String(ageOn(value, localToday()))); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="field">
      <div className="between">
        <span className="label">{mode === "age" ? "Age (for shares)" : "Birthday (for shares)"}</span>
        <Seg className="mini" value={mode} onChange={setMode} options={[{ value: "age", label: "Age" }, { value: "birthday", label: "Birthday" }]} />
      </div>
      {mode === "age" ? (
        <ClearableInput type="text" inputMode="numeric" label="Age" placeholder="e.g. 3" value={age}
          onChange={(v) => {
            const clean = v.replace(/[^0-9]/g, "").slice(0, 3);
            setAge(clean);
            onChange(clean === "" ? "" : birthFromAge(Number(clean)));
          }} />
      ) : (
        <ClearableInput type="date" label="Birthday" value={value} max={localToday()} onChange={onChange} />
      )}
    </div>
  );
}
