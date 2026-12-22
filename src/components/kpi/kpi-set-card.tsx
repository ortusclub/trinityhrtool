"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { ChevronDown, Pencil, Target, Trash2, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { cleanNumber, fmtKpiValue, fmtNum, kpiAchievement, kpiSetScore, type KpiItem, type KpiSet } from "@/lib/kpi";
import { KpiSetEditor } from "@/components/kpi/kpi-set-editor";

/**
 * One period's KPIs. Collapsed: period + overall score. Expanded: each
 * component with target, weight, actual and score. Managers get a Score
 * button per component and an Edit button for the whole set.
 */
export function KpiSetCard({
  set,
  canManage,
  defaultOpen = false,
}: {
  set: KpiSet;
  canManage: boolean;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [editing, setEditing] = useState(false);
  const score = kpiSetScore(set.items);
  const range = `${format(parseISO(set.period_start), "MMM d")} – ${format(parseISO(set.period_end), "MMM d, yyyy")}`;

  if (editing) {
    return (
      <KpiSetEditor
        employeeId={set.employee_id}
        setId={set.id}
        initialPeriod={set.period_label}
        initialItems={set.items}
        onDone={() => setEditing(false)}
      />
    );
  }

  const remove = async () => {
    if (!confirm(`Delete the ${set.period_label} KPIs, including any scores?`)) return;
    const res = await fetch(`/api/kpis/sets/${set.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else alert((await res.json().catch(() => ({}))).error ?? "Delete failed");
  };

  return (
    <div className={cn("rounded-xl border bg-white", open ? "border-blue-200" : "border-gray-200")}>
      <div className="flex items-center">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left hover:bg-gray-50/60"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
          <Target size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-900">{set.period_label}</span>
          <span className="block text-xs text-gray-500">
            {range} · {set.items.length} KPI{set.items.length === 1 ? "" : "s"}
          </span>
        </span>
        <span className="text-right">
          <span className="block text-lg font-semibold leading-tight text-gray-900">
            {score.value === null ? "—" : `${fmtNum(score.value)} / 100`}
          </span>
          <span className="block text-[11px] text-gray-500">
            {score.value === null
              ? "No results yet"
              : score.complete
                ? "Final score"
                : `${score.recorded} of ${score.total} recorded`}
          </span>
          {score.exceeded > 0 && (
            <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 text-[10px] font-semibold text-emerald-800">
              <TrendingUp size={10} /> {score.exceeded} exceeded
            </span>
          )}
        </span>
        <ChevronDown size={16} className={cn("shrink-0 text-gray-400 transition-transform", open && "rotate-180")} />
      </button>
      {canManage && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mr-4 inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Pencil size={12} /> Edit KPIs
        </button>
      )}
      </div>

      {open && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3">
          <ul className="space-y-2">
            {set.items.map((it) => (
              <KpiRow key={it.id} item={it} canManage={canManage} />
            ))}
          </ul>
          {canManage && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={remove}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function KpiRow({ item, canManage }: { item: KpiItem; canManage: boolean }) {
  const router = useRouter();
  const pf = item.unit_type === "pass_fail";
  const [editing, setEditing] = useState(false);
  const [actual, setActual] = useState(item.actual === null ? "" : String(item.actual));
  const [note, setNote] = useState(item.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = kpiAchievement(item);
  const preview = kpiAchievement({ ...item, actual: cleanNumber(actual) === "" ? null : Number(cleanNumber(actual)) });

  const save = async (clear = false) => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/kpis/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clear ? { actual: null, note: null } : { actual, note }),
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Save failed");
      return;
    }
    setEditing(false);
    router.refresh();
  };

  const fmt = (v: number | null) => fmtKpiValue(item, v);
  const bar = result ? Math.min(result.pct, 100) : 0;

  return (
    <li className="rounded-lg border border-gray-200 p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
            {item.name}
            {item.direction === "lower" && !pf && (
              <span className="rounded-full bg-gray-100 px-1.5 text-[10px] font-medium text-gray-600">Lower is better</span>
            )}
            {result?.exceeded && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 text-[10px] font-semibold text-emerald-800">
                <TrendingUp size={10} /> Exceeded
              </span>
            )}
          </p>
          {item.description && <p className="text-xs text-gray-500">{item.description}</p>}
          <p className="mt-1 text-xs text-gray-600">
            {pf ? "Pass / fail" : <>From {fmt(item.start_value)} to {fmt(item.target)}</>} · Weight {fmtNum(item.weight)}%
            {" · "}Result <span className="font-medium text-gray-800">{fmt(item.actual)}</span>
          </p>
          {result && !pf && (
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-gray-200">
                <div
                  className={cn("h-full rounded-full", result.exceeded ? "bg-emerald-500" : "bg-blue-600")}
                  style={{ width: `${bar}%` }}
                />
              </div>
              <span className={cn("text-xs font-medium", result.exceeded ? "text-emerald-700" : "text-gray-600")}>
                {Math.round(result.pct)}% of target
              </span>
            </div>
          )}
          {item.note && <p className="mt-1 text-xs italic text-gray-500">“{item.note}”</p>}
        </div>
        <div className="text-right">
          <p className="text-base font-semibold text-gray-900">
            {result ? fmtNum(result.points) : "—"}
            <span className="text-xs font-normal text-gray-400"> / {fmtNum(item.weight)}</span>
          </p>
          {canManage && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
            >
              {item.actual === null ? "Record result" : "Update result"}
            </button>
          )}
        </div>
      </div>

      {editing && (
        <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3">
          <div className="flex flex-wrap items-end gap-3">
            {pf ? (
              <div className="flex gap-1">
                {[
                  { v: "1", label: "Pass" },
                  { v: "0", label: "Fail" },
                ].map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setActual(o.v)}
                    className={cn(
                      "rounded-lg border px-3 py-1 text-sm font-medium",
                      actual === o.v ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700"
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            ) : (
              <label className="text-xs font-medium text-gray-700">
                Result
                {item.unit_type === "percent" ? " (%)" : item.unit_type === "currency" && item.currency ? ` (${item.currency})` : item.unit ? ` (${item.unit})` : ""}
                <input
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                  inputMode="decimal"
                  className="mt-1 block w-32 rounded border border-gray-300 px-2 py-1 text-sm"
                />
              </label>
            )}
            {preview && (
              <p className="pb-1 text-xs text-gray-600">
                {!pf && <>{Math.round(preview.pct)}% of target → </>}
                <span className="font-semibold text-gray-900">
                  {fmtNum(preview.points)} of {fmtNum(item.weight)} points
                </span>
                {preview.exceeded && <span className="ml-1 font-medium text-emerald-700">(exceeded)</span>}
              </p>
            )}
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            className="block w-full rounded border border-gray-300 px-2 py-1 text-xs"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || actual === ""}
              onClick={() => save()}
              className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Save result
            </button>
            {item.actual !== null && (
              <button type="button" disabled={busy} onClick={() => save(true)} className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100">
                Clear
              </button>
            )}
            <button type="button" onClick={() => setEditing(false)} className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
