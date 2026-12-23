"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Download, Check } from "lucide-react";
import { parseCsv } from "@/components/kpi/kpi-import";

type Outcome = {
  email: string;
  employee: string;
  current_plan: string;
  new_plan: string;
  status: "scheduled" | "would_schedule" | "same_plan" | "already_scheduled" | "error";
  message?: string;
  replaces?: string;
  effective_date?: string;
};
type Result = {
  dry_run: boolean;
  scheduled: number;
  would_schedule: number;
  same_plan: number;
  already_scheduled: number;
  errors: number;
  outcomes: Outcome[];
};
type Change = { email: string; current_plan: string; new_plan: string; effective_date: string };

const STATUS_LABEL: Record<Outcome["status"], string> = {
  scheduled: "Scheduled",
  would_schedule: "Ready",
  same_plan: "No change",
  already_scheduled: "Already scheduled",
  error: "Problem",
};
const STATUS_CLASS: Record<Outcome["status"], string> = {
  scheduled: "bg-green-50 text-green-700",
  would_schedule: "bg-blue-50 text-blue-700",
  same_plan: "bg-gray-100 text-gray-600",
  already_scheduled: "bg-gray-100 text-gray-600",
  error: "bg-red-50 text-red-700",
};

function nextJan1(): string {
  return `${new Date().getFullYear() + 1}-01-01`;
}

export function SchedulePlanChanges() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(nextJan1());
  const [changes, setChanges] = useState<Change[]>([]);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (dryRun: boolean, rows = changes) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/schedule-plan-changes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ effective_date: date, changes: rows, dry_run: dryRun }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setResult(data);
      if (!dryRun) router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResult(null);
    setError("");
    const rows = parseCsv(await file.text());
    const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
    const col = (n: string) => header.indexOf(n);
    const [ie, ic, inew, idt] = [col("email"), col("current_plan"), col("new_plan"), col("effective_date")];
    if (ie < 0 || inew < 0) {
      setError('The CSV needs "email" and "new_plan" columns.');
      setChanges([]);
      return;
    }
    const parsed = rows
      .slice(1)
      .filter((r) => (r[ie] ?? "").includes("@"))
      .map((r) => ({
        email: (r[ie] ?? "").trim(),
        current_plan: ic >= 0 ? (r[ic] ?? "").trim() : "",
        new_plan: (r[inew] ?? "").trim(),
        effective_date: idt >= 0 ? (r[idt] ?? "").trim() : "",
      }));
    setFileName(file.name);
    setChanges(parsed);
    if (parsed.length > 0) await run(true, parsed);
    if (fileRef.current) fileRef.current.value = "";
  };

  const downloadSample = () => {
    const csv =
      "email,new_plan,effective_date\n" +
      "jane@ortusclub.com,\"Annual Leave - Philippines, Y1\",2027-01-01\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "scheduled-plan-changes-sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const ready = result?.dry_run ? result.would_schedule : 0;

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-6 py-4">
        <h2 className="flex items-center gap-2 font-display text-[20px] text-gray-900">
          <CalendarClock size={20} />
          Schedule Plan Changes
        </h2>
        <p className="text-sm text-gray-500">
          Move people to a new plan from a set date (e.g. Jan 1). The new plan replaces whatever plan
          they&apos;re on for the same leave type, which ends the day before, so past years keep their
          old figures. Plans for other leave types stay as they are.
        </p>
      </div>
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-gray-50 p-4 text-xs text-gray-600">
          <p className="font-medium">CSV columns:</p>
          <pre className="mt-1 rounded border bg-white p-2 text-[11px] text-gray-700">email,new_plan,effective_date</pre>
          <p className="mt-2">
            <code>effective_date</code> is optional: rows without one use the &ldquo;Effective from&rdquo; date
            here. Plan names must match exactly. The plan being replaced is found automatically (an optional{" "}
            <code>current_plan</code> column is still accepted). You&apos;ll see a preview before anything changes.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600">Effective from</label>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setResult(null);
              }}
              className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            onChange={onFile}
            disabled={busy}
            className="text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-blue-700 hover:file:bg-blue-100"
          />
          <button
            type="button"
            onClick={downloadSample}
            className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
          >
            <Download size={14} />
            Sample
          </button>
        </div>

        {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        {result && (
          <div className="space-y-3">
            <p className="text-sm text-gray-700">
              {result.dry_run ? (
                <>
                  Preview of <span className="font-medium">{fileName}</span> for {date}:{" "}
                  {result.would_schedule} ready, {result.same_plan} no change, {result.already_scheduled} already
                  scheduled, {result.errors} with problems.
                </>
              ) : (
                <>
                  Scheduled {result.scheduled} change(s) from {date}
                  {result.errors > 0 ? `; ${result.errors} not done (see below)` : ""}.
                </>
              )}
            </p>
            <div className="max-h-80 overflow-y-auto rounded-lg border border-gray-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Employee</th>
                    <th className="px-3 py-2">From</th>
                    <th className="px-3 py-2">Replaces</th>
                    <th className="px-3 py-2">New plan</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {result.outcomes.map((o, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-gray-900">{o.employee || o.email}</p>
                        {o.employee && <p className="text-gray-500">{o.email}</p>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-700">{o.effective_date ?? "—"}</td>
                      <td className="px-3 py-2 text-gray-700">{o.replaces || o.current_plan || "— (adds a plan)"}</td>
                      <td className="px-3 py-2 text-gray-700">{o.new_plan}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS_CLASS[o.status]}`}>
                          {STATUS_LABEL[o.status]}
                        </span>
                        {o.message && <p className="mt-1 text-red-600">{o.message}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.dry_run && ready > 0 && (
              <button
                onClick={() => run(false)}
                disabled={busy}
                className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Check size={16} />
                {busy ? "Scheduling..." : `Schedule ${ready} change(s) from ${date}`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
