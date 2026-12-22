"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";

const HEADERS = ["email", "period", "kpi", "unit", "counted", "currency", "start", "target", "weight", "description"];

const SAMPLE = [
  HEADERS,
  ["ana@example.com", "Q1 2027", "Meetings booked", "number", "meetings", "", "0", "40", "40", "Booked via the CRM"],
  ["ana@example.com", "Q1 2027", "Cancellation rate", "percent", "", "", "30", "10", "30", "Lower is better"],
  ["ana@example.com", "Q1 2027", "Revenue", "currency", "", "PHP", "0", "1000000", "20", ""],
  ["ana@example.com", "Q1 2027", "Complete CRM training", "pass_fail", "", "", "", "", "10", ""],
  ["mark@example.com", "Q1 2027", "Meetings booked", "number", "meetings", "", "0", "30", "100", ""],
];

/** Minimal CSV parser: commas, quoted fields with "" escapes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

type Outcome = { email: string; period: string; name?: string; kpis: number; status: "ok" | "exists" | "error"; message?: string };
type Result = { committed: boolean; outcomes: Outcome[]; ok: number; exists: number; errors: number };

/** HR: upload KPIs for many people at once from a CSV (one row per KPI). */
export function KpiImport() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [sets, setSets] = useState<unknown[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const downloadSample = () => {
    const csv = SAMPLE.map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    a.download = "kpi-upload-template.csv";
    a.click();
  };

  const send = async (payload: unknown[], commit: boolean) => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/kpis/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sets: payload, commit }),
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
    for (const req of ["email", "period", "kpi", "weight"]) {
      if (col(req) < 0) {
        setError(`Missing the "${req}" column. Download the template to see the format.`);
        return;
      }
    }
    const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");
    const grouped = new Map<string, { email: string; period: string; items: Record<string, string>[] }>();
    for (const r of rows.slice(1)) {
      const email = get(r, "email");
      const period = get(r, "period");
      const key = `${email.toLowerCase()}|${period.replace(/\s+/g, " ")}`;
      if (!grouped.has(key)) grouped.set(key, { email, period, items: [] });
      grouped.get(key)!.items.push({
        name: get(r, "kpi"),
        unit_type: get(r, "unit") || "number",
        unit: get(r, "counted"),
        currency: get(r, "currency"),
        start_value: get(r, "start"),
        target: get(r, "target"),
        weight: get(r, "weight"),
        description: get(r, "description"),
      });
    }
    const payload = Array.from(grouped.values());
    setSets(payload);
    await send(payload, false);
  };

  const reset = () => {
    setSets(null);
    setResult(null);
    setError(null);
    setFileName("");
    if (fileRef.current) fileRef.current.value = "";
  };

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <Upload size={14} /> Upload KPIs (CSV)
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">Upload KPIs from a CSV</p>
          <p className="mt-0.5 text-xs text-gray-600">
            One row per KPI. Rows with the same email and period become one set of KPIs, and their weights must add up
            to 100. Units: <code>number</code>, <code>percent</code>, <code>currency</code> or <code>pass_fail</code>.
            Periods look like <code>Q1 2027</code>, <code>H2 2027</code>, <code>Annual 2027</code> or{" "}
            <code>Jan 2027</code>. A target below the start means lower is better. People who already have KPIs for
            that period are skipped, never overwritten.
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
                <strong>Done.</strong> Created KPIs for {result.ok} {result.ok === 1 ? "person" : "people"}
                {result.exists ? `, skipped ${result.exists} who already had them` : ""}
                {result.errors ? `, ${result.errors} with errors not uploaded` : ""}.
              </>
            ) : (
              <>
                <strong>{fileName}</strong>: {result.ok} ready to upload
                {result.exists ? `, ${result.exists} already have KPIs (will be skipped)` : ""}
                {result.errors ? `, ${result.errors} with errors (fix and re-upload, or upload the rest)` : ""}.
              </>
            )}
          </p>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Person</th>
                  <th className="px-3 py-1.5 font-medium">Period</th>
                  <th className="px-3 py-1.5 font-medium">KPIs</th>
                  <th className="px-3 py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {result.outcomes.map((o, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5">
                      <span className="text-gray-900">{o.name ?? o.email}</span>
                      {o.name && <span className="block text-gray-400">{o.email}</span>}
                    </td>
                    <td className="px-3 py-1.5 text-gray-700">{o.period}</td>
                    <td className="px-3 py-1.5 text-gray-700">{o.kpis}</td>
                    <td
                      className={cn(
                        "px-3 py-1.5",
                        o.status === "ok" ? "text-emerald-700" : o.status === "exists" ? "text-amber-700" : "text-red-700"
                      )}
                    >
                      {o.status === "ok" ? (result.committed ? "Created" : "Ready") : o.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            {!result.committed && result.ok > 0 && sets && (
              <button
                type="button"
                disabled={busy}
                onClick={() => send(sets, true)}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Upload size={14} /> Upload {result.ok} {result.ok === 1 ? "set" : "sets"}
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
