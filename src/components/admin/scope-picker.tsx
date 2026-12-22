"use client";

import { useState } from "react";
import { buildScope, type ScopeType } from "@/lib/performance/scope";

const TYPES: ScopeType[] = ["Annual", "Biannual", "Quarterly", "Monthly"];
const PERIODS: Partial<Record<ScopeType, string[]>> = {
  Biannual: ["H1", "H2"],
  Quarterly: ["Q1", "Q2", "Q3", "Q4"],
};

function parse(scope: string | null): { type: ScopeType; period: string; year: number } {
  const thisYear = new Date().getFullYear();
  if (!scope || scope === "Monthly") return { type: scope ? "Monthly" : "Quarterly", period: "Q1", year: thisYear };
  const [head, y] = scope.split(" ");
  const year = Number(y) || thisYear;
  if (head === "Annual") return { type: "Annual", period: "", year };
  if (head === "H1" || head === "H2") return { type: "Biannual", period: head, year };
  return { type: "Quarterly", period: head, year };
}

/** Controlled scope picker (Annual / Biannual / Quarterly / Monthly). */
export function ScopePicker({
  value,
  onChange,
  className,
}: {
  value: string | null;
  onChange: (scope: string) => void;
  className: string;
}) {
  const initial = parse(value);
  const [type, setType] = useState<ScopeType>(initial.type);
  const [period, setPeriod] = useState(initial.period || PERIODS[initial.type]?.[0] || "");
  const [year, setYear] = useState(initial.year);
  const thisYear = new Date().getFullYear();

  const emit = (t: ScopeType, p: string, y: number) => onChange(buildScope(t, p, y));

  return (
    <div className="flex gap-2">
      <select
        value={type}
        onChange={(e) => {
          const t = e.target.value as ScopeType;
          const p = PERIODS[t]?.[0] ?? "";
          setType(t);
          setPeriod(p);
          emit(t, p, year);
        }}
        className={className}
      >
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      {PERIODS[type] && (
        <select
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value);
            emit(type, e.target.value, year);
          }}
          className={className}
        >
          {PERIODS[type]!.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      )}
      {type !== "Monthly" && (
        <select
          value={year}
          onChange={(e) => {
            setYear(Number(e.target.value));
            emit(type, period, Number(e.target.value));
          }}
          className={className}
        >
          {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
