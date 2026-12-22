"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cleanNumber, UNIT_LABEL, type KpiItem, type KpiUnitType } from "@/lib/kpi";

export type Row = {
  id?: string;
  key: string;
  name: string;
  description: string;
  unit_type: KpiUnitType;
  unit: string;
  currency: string;
  start_value: string;
  target: string;
  weight: string;
};

export const blank = (): Row => ({
  key: crypto.randomUUID(),
  name: "",
  description: "",
  unit_type: "number",
  unit: "",
  currency: "PHP",
  start_value: "0",
  target: "",
  weight: "",
});

export type KpiTemplate = {
  id: string;
  name: string;
  description: string | null;
  department: string | null; // null = any department
  role: string | null; // free text, e.g. "Account Manager"; null = any
  created_by: string | null;
  items: Omit<KpiItem, "id" | "set_id" | "actual" | "note" | "recorded_by" | "recorded_at" | "sort_order">[];
};


export const fromItem = (i: KpiTemplate["items"][number], id?: string): Row => ({
  id,
  key: id ?? crypto.randomUUID(),
  name: i.name,
  description: i.description ?? "",
  unit_type: i.unit_type,
  unit: i.unit ?? "",
  currency: i.currency ?? "PHP",
  start_value: String(i.start_value ?? 0),
  target: i.target === null || i.target === undefined ? "" : String(i.target),
  weight: String(i.weight),
});

/** Payload shape the API expects for a row. */
export const rowPayload = (r: Row) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  unit_type: r.unit_type,
  unit: r.unit,
  currency: r.currency,
  start_value: r.start_value,
  target: r.target,
  weight: r.weight,
});

/**
 * The list of KPI components: name, weight, unit, start → target, description.
 * Warns when weights don't add to 100 (e.g. after removing one) and offers to
 * spread the difference evenly. Remount (change `key`) when replacing rows
 * wholesale so the "you removed…" note resets.
 */
export function KpiItemsEditor({
  rows,
  setRows,
}: {
  rows: Row[];
  setRows: React.Dispatch<React.SetStateAction<Row[]>>;
}) {
  const [removed, setRemoved] = useState<{ name: string; weight: number } | null>(null);
  const totalWeight = rows.reduce((a, r) => a + (Number(r.weight) || 0), 0);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const removeRow = (row: Row) => {
    setRows((rs) => rs.filter((x) => x.key !== row.key));
    const w = Number(row.weight) || 0;
    if (w > 0) setRemoved({ name: row.name.trim() || "a KPI", weight: w });
  };

  // Spread whatever's missing from 100% evenly across the KPIs (2 decimals;
  // the last one takes the rounding remainder so the total is exactly 100).
  const missing = Math.round((100 - totalWeight) * 100) / 100;
  const spreadEvenly = () => {
    setRows((rs) => {
      const share = Math.floor((missing / rs.length) * 100) / 100;
      const next = rs.map((r) => ({ ...r, weight: String(Math.round(((Number(r.weight) || 0) + share) * 100) / 100) }));
      const sum = next.reduce((a, r) => a + Number(r.weight), 0);
      const last = next[next.length - 1];
      last.weight = String(Math.round((Number(last.weight) + (100 - sum)) * 100) / 100);
      return next;
    });
    setRemoved(null);
  };

  const input = "w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm";

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {rows.map((r, idx) => {
          const pf = r.unit_type === "pass_fail";
          // Direction follows the numbers: a target below the start means lower is better.
          const sv = Number(cleanNumber(r.start_value || "0"));
          const tv = Number(cleanNumber(r.target));
          const dir = r.target.trim() === "" || !Number.isFinite(sv) || !Number.isFinite(tv) || sv === tv ? null : tv < sv ? "lower" : "higher";
          return (
            <div key={r.key} className="space-y-2 rounded-lg border border-gray-200 p-3">
              <div className="flex gap-2">
                <span className="mt-2 w-5 shrink-0 text-xs font-semibold text-gray-400">{idx + 1}.</span>
                <input
                  value={r.name}
                  onChange={(e) => update(r.key, { name: e.target.value })}
                  placeholder="KPI name, e.g. Meetings booked"
                  className={`${input} font-medium`}
                />
                <label className="flex shrink-0 items-center gap-1 text-xs text-gray-600">
                  <input
                    value={r.weight}
                    onChange={(e) => update(r.key, { weight: e.target.value })}
                    placeholder="0"
                    inputMode="decimal"
                    className="w-16 rounded-lg border border-gray-300 px-2 py-1.5 text-right text-sm"
                  />
                  % weight
                </label>
                <button
                  type="button"
                  title="Remove"
                  disabled={rows.length === 1}
                  onClick={() => removeRow(r)}
                  className="flex w-8 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-3 pl-7">
                <label className="text-xs font-medium text-gray-600">
                  Unit
                  <select
                    value={r.unit_type}
                    onChange={(e) => update(r.key, { unit_type: e.target.value as KpiUnitType })}
                    className="mt-1 block rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                  >
                    {(Object.keys(UNIT_LABEL) as KpiUnitType[]).map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABEL[u]}
                      </option>
                    ))}
                  </select>
                </label>
                {r.unit_type === "number" && (
                  <label className="text-xs font-medium text-gray-600">
                    What&apos;s counted <span className="font-normal text-gray-400">(optional)</span>
                    <input
                      value={r.unit}
                      onChange={(e) => update(r.key, { unit: e.target.value })}
                      placeholder="e.g. meetings"
                      className="mt-1 block w-32 rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                    />
                  </label>
                )}
                {r.unit_type === "currency" && (
                  <label className="text-xs font-medium text-gray-600">
                    Currency
                    <input
                      value={r.currency}
                      onChange={(e) => update(r.key, { currency: e.target.value.toUpperCase() })}
                      placeholder="PHP"
                      maxLength={3}
                      className="mt-1 block w-16 rounded-lg border border-gray-300 px-2 py-1.5 text-sm uppercase"
                    />
                  </label>
                )}
                {!pf && (
                  <>
                    <label className="text-xs font-medium text-gray-600">
                      Starting point
                      <span className="mt-1 flex items-center gap-1">
                        {r.unit_type === "currency" && <span className="text-xs text-gray-500">{r.currency || "—"}</span>}
                        <input
                          value={r.start_value}
                          onChange={(e) => update(r.key, { start_value: e.target.value })}
                          inputMode="decimal"
                          className="block w-24 rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                        />
                        {r.unit_type === "percent" && <span className="text-sm text-gray-500">%</span>}
                        {r.unit_type === "number" && r.unit && <span className="text-xs text-gray-500">{r.unit}</span>}
                      </span>
                    </label>
                    <label className="text-xs font-medium text-gray-600">
                      Target
                      <span className="mt-1 flex items-center gap-1">
                        {r.unit_type === "currency" && <span className="text-xs text-gray-500">{r.currency || "—"}</span>}
                        <input
                          value={r.target}
                          onChange={(e) => update(r.key, { target: e.target.value })}
                          inputMode="decimal"
                          className="block w-24 rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                        />
                        {r.unit_type === "percent" && <span className="text-sm text-gray-500">%</span>}
                        {r.unit_type === "number" && r.unit && <span className="text-xs text-gray-500">{r.unit}</span>}
                      </span>
                    </label>
                  </>
                )}
                {pf && <p className="pb-2 text-xs text-gray-500">Pass earns the full weight; fail earns nothing.</p>}
                {!pf && dir && (
                  <p className="pb-2 text-xs text-gray-500">
                    {dir === "lower" ? "↓ Lower is better (target is below the start)" : "↑ Higher is better"}
                  </p>
                )}
              </div>
              <div className="pl-7">
                <input
                  value={r.description}
                  onChange={(e) => update(r.key, { description: e.target.value })}
                  placeholder="Description (optional): how it's measured"
                  className={`${input} text-xs`}
                />
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setRows((rs) => [...rs, blank()])}
            className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-blue-300 hover:text-blue-700"
          >
            <Plus size={12} /> Add KPI
          </button>
          <span
            className={`text-xs font-medium ${
              Math.abs(totalWeight - 100) < 0.01 ? "text-emerald-700" : "text-amber-700"
            }`}
          >
            Weights: {totalWeight}% of 100%
          </span>
        </div>
      </div>

      {missing > 0 && rows.length > 0 && (removed || totalWeight > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">
            {removed && (
              <>
                You removed <strong>{removed.name}</strong> ({removed.weight}%).{" "}
              </>
            )}
            Weights add up to {Math.round(totalWeight * 100) / 100}%, so {missing}% needs to go somewhere. Change the
            weights yourself, or:
          </span>
          <button
            type="button"
            onClick={spreadEvenly}
            className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700"
          >
            Spread {missing}% evenly ({Math.round((missing / rows.length) * 100) / 100}% each)
          </button>
        </div>
      )}
      {missing < 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Weights add up to {Math.round(totalWeight * 100) / 100}%, which is {-missing}% too much. Lower some weights to
          reach 100%.
        </p>
      )}
    </div>
  );
}
