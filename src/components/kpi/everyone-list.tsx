"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { fmtNum } from "@/lib/kpi";

export type EveryoneRow = {
  id: string;
  name: string;
  job_title: string | null;
  department: string | null;
  manager: string | null;
  /** Score for the selected period: null = no results yet; undefined = no KPIs for it. */
  score?: number | null;
  recorded?: number;
  total?: number;
};

/** HR: every active employee and their KPI score for one period. */
export function EveryoneList({
  rows,
  departments,
  periods,
  period,
}: {
  rows: EveryoneRow[];
  departments: string[];
  periods: string[];
  period: string;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [only, setOnly] = useState<"" | "missing" | "unscored">("");
  const shown = rows.filter(
    (r) =>
      (!dept || r.department === dept) &&
      (!q || `${r.name} ${r.job_title ?? ""} ${r.manager ?? ""}`.toLowerCase().includes(q.toLowerCase())) &&
      (only === "" ||
        (only === "missing" && r.total === undefined) ||
        (only === "unscored" && r.total !== undefined && (r.recorded ?? 0) < (r.total ?? 0)))
  );
  const withKpis = rows.filter((r) => r.total !== undefined).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={period}
          onChange={(e) => router.push(`/performance/kpis?view=all&p=${encodeURIComponent(e.target.value)}`)}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm font-medium"
        >
          {periods.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, title or manager…"
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm sm:max-w-xs"
        />
        <select value={dept} onChange={(e) => setDept(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={only}
          onChange={(e) => setOnly(e.target.value as typeof only)}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        >
          <option value="">Everyone</option>
          <option value="missing">No KPIs for {period}</option>
          <option value="unscored">Results still missing</option>
        </select>
      </div>
      <p className="text-xs text-gray-500">
        {withKpis} of {rows.length} people have KPIs for {period}. Showing {shown.length}.
      </p>
      <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
        {shown.map((r) => (
          <li key={r.id}>
            <Link
              href={`/performance/kpis?view=all&p=${encodeURIComponent(period)}&u=${r.id}`}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-gray-900">{r.name}</span>
                <span className="block truncate text-xs text-gray-500">
                  {[r.job_title, r.department, r.manager ? `reports to ${r.manager}` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs">
                {r.total === undefined ? (
                  <span className="text-amber-700">No KPIs</span>
                ) : (
                  <>
                    <span className="block font-semibold text-gray-900">
                      {r.score === null || r.score === undefined ? "—" : `${fmtNum(r.score)} / 100`}
                    </span>
                    <span className="block text-gray-500">
                      {r.recorded} of {r.total} recorded
                    </span>
                  </>
                )}
              </span>
              <ChevronRight size={16} className="shrink-0 text-gray-300" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
