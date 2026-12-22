"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseCsv } from "@/components/kpi/kpi-import";

const HEADERS = [
  "template",
  "department",
  "role",
  "template_description",
  "kpi",
  "unit",
  "counted",
  "currency",
  "start",
  "target",
  "weight",
  "kpi_description",
];

const SAMPLE = [
  HEADERS,
  ["Sales AM, quarterly", "Sales", "Account Manager", "Standard quarter for AMs", "Meetings booked", "number", "meetings", "", "0", "40", "50", ""],
  ["Sales AM, quarterly", "Sales", "Account Manager", "", "Revenue", "currency", "", "USD", "0", "50000", "30", ""],
  ["Sales AM, quarterly", "Sales", "Account Manager", "", "Cancellation rate", "percent", "", "", "30", "10", "20", "Lower is better"],
  ["Ops, monthly", "", "", "Any department", "Tickets closed", "number", "tickets", "", "0", "100", "70", ""],
  ["Ops, monthly", "", "", "", "Complete onboarding checklist", "pass_fail", "", "", "", "", "30", ""],
];

type Outcome = { name: string; kpis: number; status: "ok" | "exists" | "error"; message?: string };
type Result = { committed: boolean; outcomes: Outcome[]; ok: number; exists: number; errors: number };

/** HR: add many KPI library templates at once from a CSV (one row per KPI). */
export function TemplateImport() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState<unknown[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const downloadSample = () => {
    const csv = SAMPLE.map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    a.download = "kpi-library-template.csv";
    a.click();
  };

  const send = async (templates: unknown[], commit: boolean) => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/kpis/templates/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templates, commit }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Upload failed");
      return;
    }
    setResult(data);
    if (commit) router.refresh();
  };

  const onFile = async (file: File) => {
    setResult(null);
    setError(null);
    setFileName(file.name);
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      setError("The file is empty");
      return;
    }
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (name: string) => head.indexOf(name);
    for (const req of ["template", "kpi", "weight"]) {
      if (col(req) < 0) {
        setError(`Missing the "${req}" column. Download the template to see the format.`);
        return;
      }
    }
    const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");
    // Template-level fields come from the first row of each template that fills them in.
    const grouped = new Map<
      string,
      { name: string; department: string; role: string; description: string; items: Record<string, string>[] }
    >();
    for (const r of rows.slice(1)) {
      const name = get(r, "template");
      const key = name.toLowerCase();
      const g = grouped.get(key) ?? { name, department: "", role: "", description: "", items: [] };
      g.department ||= get(r, "department");
      g.role ||= get(r, "role");
      g.description ||= get(r, "template_description");
      g.items.push({
        name: get(r, "kpi"),
        unit_type: get(r, "unit") || "number",
        unit: get(r, "counted"),
        currency: get(r, "currency"),
        start_value: get(r, "start"),
        target: get(r, "target"),
        weight: get(r, "weight"),
        description: get(r, "kpi_description"),
      });
      grouped.set(key, g);
    }
    const list = Array.from(grouped.values());
    setPayload(list);
    await send(list, false);
  };

  const reset = () => {
    setPayload(null);
    setResult(null);
    setError(null);
    setFileName("");
    if (fileRef.current) fileRef.current.value = "";
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
      >
        <Upload size={14} /> Upload templates (CSV)
      </button>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">Upload templates from a CSV</p>
          <p className="mt-0.5 text-xs text-gray-600">
            One row per KPI. Rows with the same <code>template</code> name become one template, and their weights must
            add up to 100. <code>department</code>, <code>role</code> and <code>template_description</code> only need
            filling in once per template; leave department blank for any department. Units: <code>number</code>,{" "}
            <code>percent</code>, <code>currency</code> or <code>pass_fail</code>. A name already in the library is
            skipped, never overwritten.
          </p>
        </div>
        <button type="button" onClick={() => (reset(), setOpen(false))} className="rounded p-1 text-gray-400 hover:bg-gray-100">
          <X size={16} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={downloadSample}
          className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <Download size={12} /> Download template
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          className="text-xs text-gray-700 file:mr-2 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
        />
        {busy && <span className="text-xs text-gray-500">Checking…</span>}
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {result && (
        <div className="space-y-2">
          <p className="text-sm text-gray-800">
            {result.committed ? (
              <>
                <strong>Done.</strong> Added {result.ok} {result.ok === 1 ? "template" : "templates"} to the library
                {result.exists ? `, skipped ${result.exists} already there` : ""}
                {result.errors ? `, ${result.errors} with errors not added` : ""}.
              </>
            ) : (
              <>
                <strong>{fileName}</strong>: {result.ok} ready to add
                {result.exists ? `, ${result.exists} already in the library (will be skipped)` : ""}
                {result.errors ? `, ${result.errors} with errors (fix and re-upload, or add the rest)` : ""}.
              </>
            )}
          </p>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Template</th>
                  <th className="px-3 py-1.5 font-medium">KPIs</th>
                  <th className="px-3 py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {result.outcomes.map((o, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 text-gray-900">{o.name || "(no name)"}</td>
                    <td className="px-3 py-1.5 text-gray-700">{o.kpis}</td>
                    <td
                      className={cn(
                        "px-3 py-1.5",
                        o.status === "ok" ? "text-emerald-700" : o.status === "exists" ? "text-amber-700" : "text-red-700"
                      )}
                    >
                      {o.status === "ok" ? (result.committed ? "Added" : "Ready") : o.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            {!result.committed && result.ok > 0 && payload && (
              <button
                type="button"
                disabled={busy}
                onClick={() => send(payload, true)}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Upload size={14} /> Add {result.ok} {result.ok === 1 ? "template" : "templates"}
              </button>
            )}
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {result.committed ? "Upload another file" : "Choose a different file"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
