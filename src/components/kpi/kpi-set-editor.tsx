"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { kpiPeriod, KPI_PERIODS, parseKpiPeriod, type KpiItem, type KpiPeriodType } from "@/lib/kpi";
import { blank, fromItem, KpiItemsEditor, rowPayload, type KpiTemplate, type Row } from "@/components/kpi/kpi-items-editor";

export type { KpiTemplate };

export type BulkPerson = { id: string; name: string; periods: string[] };

/**
 * Assign a new KPI set (employeeId, no setId) or edit an existing one.
 * With `people`, assigns the same KPIs to everyone ticked (bulk).
 * With `templates`, new sets can start from a saved template.
 * Components: name, description, target + unit, weight (weights add to 100).
 */
export function KpiSetEditor({
  employeeId,
  setId,
  initialPeriod,
  initialItems,
  onDone,
  templates = [],
  people,
  department,
}: {
  employeeId?: string;
  setId?: string;
  initialPeriod?: string;
  initialItems?: KpiItem[];
  onDone: () => void;
  templates?: KpiTemplate[];
  people?: BulkPerson[];
  /** The person's department: matching templates are suggested first. */
  department?: string | null;
}) {
  const router = useRouter();
  const start = parseKpiPeriod(initialPeriod);
  const [type, setType] = useState<KpiPeriodType>(start.type);
  const [period, setPeriod] = useState(start.period || KPI_PERIODS[start.type][0]);
  const [year, setYear] = useState(start.year);
  const [rows, setRows] = useState<Row[]>(
    initialItems?.length ? initialItems.map((i) => fromItem(i, i.id)) : [blank()]
  );
  const [templateId, setTemplateId] = useState("");
  const [source, setSource] = useState<"manual" | "template">("manual");
  // "From template" with nothing picked yet: hide the form until one is chosen.
  const waiting = !setId && source === "template" && !templateId;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<string | null>(null);
  const label = kpiPeriod(type, type === "Annual" ? "" : period, year).label;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisYear = new Date().getFullYear();
  const save = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    const items = rows.map(rowPayload);
    const periodBody = { period_type: type, period: type === "Annual" ? "" : period, year };
    const fail = async (res: Response) => {
      setBusy(false);
      setError((await res.json().catch(() => ({}))).error ?? "Save failed");
    };

    if (people && picked.size === 0) {
      setBusy(false);
      setError("Tick at least one person");
      return;
    }
    if (people) {
      if (picked.size === 0) {
        setBusy(false);
        setError("Tick at least one person");
        return;
      }
      const res = await fetch("/api/kpis/sets/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...periodBody, employee_ids: Array.from(picked), items }),
      });
      if (!res.ok) return fail(res);
      const data = await res.json();
      setBusy(false);
      router.refresh();
      if (data.skipped?.length) {
        setResult(
          `Assigned to ${data.created}. Skipped ${data.skipped.join(", ")}: they already have ${data.period} KPIs.`
        );
        setPicked(new Set());
        return;
      }
      onDone();
      return;
    }

    const res = await fetch(setId ? `/api/kpis/sets/${setId}` : "/api/kpis/sets", {
      method: setId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...periodBody, employee_id: employeeId, items }),
    });
    if (!res.ok) return fail(res);
    setBusy(false);
    onDone();
    router.refresh();
  };


  return (
    <div className="space-y-4 rounded-xl border border-blue-200 bg-white p-4">
      {people && <p className="text-sm font-semibold text-gray-900">Bulk assign KPIs</p>}
      {!setId && (
        <div className="space-y-2">
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-sm font-medium">
            {(["manual", "template"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setSource(m);
                  if (m === "manual") {
                    setTemplateId("");
                    setRows([blank()]);
                  }
                }}
                className={`rounded-md px-3 py-1 ${source === m ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}
              >
                {m === "manual" ? "Manual" : "From template"}
              </button>
            ))}
          </div>
          {source === "template" &&
            (templates.length === 0 ? (
              <p className="text-xs text-gray-500">
                The KPI library is empty. HR adds templates under Performance → Manage → KPI library.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={templateId}
                  onChange={(e) => {
                    const t = templates.find((x) => x.id === e.target.value);
                    setTemplateId(e.target.value);
                    setRows(t ? t.items.map((i) => fromItem(i)) : [blank()]);
                  }}
                  className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                >
                  <option value="">Pick a template…</option>
                  {(() => {
                    const opt = (t: KpiTemplate) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.role ? ` · ${t.role}` : ""} ({t.items.length} KPI{t.items.length === 1 ? "" : "s"})
                      </option>
                    );
                    const suggested = department ? templates.filter((t) => t.department === department) : [];
                    if (suggested.length === 0) return templates.map(opt);
                    return (
                      <>
                        <optgroup label={`Suggested for ${department}`}>{suggested.map(opt)}</optgroup>
                        <optgroup label="All other templates">
                          {templates.filter((t) => t.department !== department).map(opt)}
                        </optgroup>
                      </>
                    );
                  })()}
                </select>
                <span className="text-xs text-gray-500">The template fills in below; you can still change anything.</span>
              </div>
            ))}
        </div>
      )}
      {!waiting && (
        <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-gray-700">Period</span>
        <select
          value={type}
          onChange={(e) => {
            const t = e.target.value as KpiPeriodType;
            setType(t);
            setPeriod(KPI_PERIODS[t][0]);
          }}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        >
          <option value="Quarterly">Quarter</option>
          <option value="Biannual">Half year</option>
          <option value="Annual">Year</option>
          <option value="Monthly">Month</option>
        </select>
        {type !== "Annual" && (
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
          >
            {KPI_PERIODS[type].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        )}
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        >
          {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      <KpiItemsEditor key={`${source}:${templateId}`} rows={rows} setRows={setRows} />
      {people && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">Assign to</span>
            <button
              type="button"
              onClick={() =>
                setPicked(
                  picked.size === people.filter((p) => !p.periods.includes(label)).length
                    ? new Set()
                    : new Set(people.filter((p) => !p.periods.includes(label)).map((p) => p.id))
                )
              }
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              {picked.size > 0 && picked.size === people.filter((p) => !p.periods.includes(label)).length
                ? "Clear all"
                : "Select all"}
            </button>
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            {people.map((p) => {
              const has = p.periods.includes(label);
              return (
                <label
                  key={p.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    has ? "border-gray-100 text-gray-400" : "border-gray-200 text-gray-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={has}
                    checked={picked.has(p.id) && !has}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(p.id);
                      else next.delete(p.id);
                      setPicked(next);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {has && <span className="text-[11px]">has {label}</span>}
                </label>
              );
            })}
          </div>
        </div>
      )}
      {result && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{result}</p>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={busy || waiting}
          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Save size={14} /> {busy
            ? "Saving…"
            : setId
              ? "Save changes"
              : people
                ? `Assign to ${picked.size} ${picked.size === 1 ? "person" : "people"}`
                : "Assign KPIs"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
