"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, UserPlus } from "lucide-react";
import { ScopePicker } from "@/components/admin/scope-picker";
import { PeoplePicker, type PickerUser } from "@/components/performance/people-picker";
import type { ReviewCycleStatus } from "@/types/database";

const input =
  "w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

/**
 * Edit a cycle's details + add people. What's editable follows the cycle's
 * status (the API enforces the same rules):
 *   draft → everything · open → name + due date · closed → name only
 */
export function CycleEditor({
  cycle,
  templates,
  candidates,
  participantIds,
}: {
  cycle: {
    id: string;
    name: string;
    status: ReviewCycleStatus;
    template_id: string | null;
    scope: string | null;
    start_date: string;
    end_date: string;
  };
  templates: { id: string; name: string }[];
  candidates: PickerUser[];
  participantIds: string[];
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<null | "edit" | "add">(null);
  const [name, setName] = useState(cycle.name);
  const [templateId, setTemplateId] = useState(cycle.template_id ?? "");
  const [scope, setScope] = useState(cycle.scope ?? "");
  const [start, setStart] = useState(cycle.start_date);
  const [end, setEnd] = useState(cycle.end_date);
  const [toAdd, setToAdd] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDraft = cycle.status === "draft";
  const canDue = cycle.status !== "closed";

  const save = async () => {
    setBusy(true);
    setError(null);
    const patch: Record<string, unknown> = { name };
    if (canDue) patch.end_date = end;
    if (isDraft) Object.assign(patch, { template_id: templateId, scope, start_date: start });
    if (cycle.status === "open" && end < cycle.end_date) {
      if (!confirm("Moving the due date earlier cuts everyone's time short. Continue?")) {
        setBusy(false);
        return;
      }
    }
    const res = await fetch(`/api/admin/review-cycles/${cycle.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Save failed");
      return;
    }
    setPanel(null);
    router.refresh();
  };

  const add = async () => {
    if (toAdd.length === 0) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/review-cycles/${cycle.id}/participants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employee_ids: toAdd }),
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Couldn't add people");
      return;
    }
    setToAdd([]);
    setPanel(null);
    router.refresh();
  };

  const btn =
    "inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => setPanel(panel === "edit" ? null : "edit")}>
          <Pencil size={12} /> Edit details
        </button>
        {cycle.status !== "closed" && (
          <button type="button" className={btn} onClick={() => setPanel(panel === "add" ? null : "add")}>
            <UserPlus size={12} /> Add people
          </button>
        )}
      </div>

      {panel === "edit" && (
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-gray-600">
              Cycle name
              <input value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${input}`} />
            </label>
            {isDraft && (
              <label className="block text-xs font-medium text-gray-600">
                Form template
                <select
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  className={`mt-1 ${input}`}
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isDraft && (
              <div className="text-xs font-medium text-gray-600">
                Scope
                <div className="mt-1">
                  <ScopePicker value={cycle.scope} onChange={setScope} className={input} />
                </div>
              </div>
            )}
            {isDraft && (
              <label className="block text-xs font-medium text-gray-600">
                Reviews open
                <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`mt-1 ${input}`} />
              </label>
            )}
            {canDue && (
              <label className="block text-xs font-medium text-gray-600">
                Reviews due
                <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={`mt-1 ${input}`} />
                <span className="mt-1 block font-normal text-gray-500">
                  Applies to everyone without their own extension.
                </span>
              </label>
            )}
          </div>
          {!isDraft && (
            <p className="text-xs text-gray-500">
              {cycle.status === "open"
                ? "While the cycle is open, only the name and due date can change. Template, scope and open date are locked."
                : "The cycle is closed, so only the name can change. Reopen it to change more."}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className={btn} onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {panel === "add" && (
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs text-gray-600">
            Each person added gets the cycle&apos;s due date, with their manager as reviewer. You
            can change reviewers below afterwards.
          </p>
          <div className="max-w-md">
            <PeoplePicker
              candidates={candidates}
              selectedIds={toAdd}
              onChange={setToAdd}
              placeholder="Search by name or email…"
              excludeIds={participantIds}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={add}
              disabled={busy || toAdd.length === 0}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? "Adding…" : `Add ${toAdd.length || ""} ${toAdd.length === 1 ? "person" : "people"}`}
            </button>
            <button type="button" className={btn} onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
