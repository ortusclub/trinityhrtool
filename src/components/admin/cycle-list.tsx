"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { STAGE_LABEL, STAGE_STYLE, type CycleStage } from "@/lib/performance/stage";

export type CycleRow = {
  id: string;
  name: string;
  /** Draft / Open / Locked (due date passed) / Closed. */
  stage: CycleStage;
  scope: string | null;
  start_date: string;
  end_date: string;
  templateName: string | null;
  total: number;
  signed: number;
  /** Reviews stuck because someone left the company. */
  attention: number;
};

type Filter = "all" | CycleStage;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "locked", label: "Locked" },
  { key: "closed", label: "Closed" },
  { key: "draft", label: "Drafts" },
];


/** Existing cycles with a status filter and a name/scope search. */
export function CycleList({ cycles }: { cycles: CycleRow[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const countOf = (f: Filter) => (f === "all" ? cycles.length : cycles.filter((c) => c.stage === f).length);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cycles.filter(
      (c) =>
        (filter === "all" || c.stage === filter) &&
        (!q || c.name.toLowerCase().includes(q) || (c.scope ?? "").toLowerCase().includes(q))
    );
  }, [cycles, filter, query]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5 text-xs dark:border-gray-600 dark:bg-gray-800">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium",
                filter === f.key
                  ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                  : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
              )}
            >
              {f.label} <span className="opacity-60">({countOf(f.key)})</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px] flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or scope (e.g. Q1 2027, Monthly)…"
            className="w-full rounded-lg border border-gray-300 py-1.5 pl-8 pr-3 text-sm"
          />
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
          No cycles match.
        </p>
      ) : (
        <div className="space-y-2">
          {shown.map((c) => (
            <Link
              key={c.id}
              href={`/performance/manage/cycles/${c.id}`}
              className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:bg-gray-50"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-gray-900">{c.name}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${STAGE_STYLE[c.stage]}`}
                  >
                    {STAGE_LABEL[c.stage]}
                  </span>
                  {c.attention > 0 && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-red-700">
                      {c.attention} need{c.attention === 1 ? "s" : ""} attention
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  {c.scope ? `${c.scope} · ` : ""}
                  Opens {format(parseISO(c.start_date), "MMM d")} · Due{" "}
                  {format(parseISO(c.end_date), "MMM d, yyyy")} · {c.templateName ?? "(template missing)"}
                </p>
              </div>
              <p className="shrink-0 text-xs text-gray-500">
                {c.signed}/{c.total} signed off
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
