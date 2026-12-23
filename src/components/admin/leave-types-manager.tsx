"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Check, X, Pencil, Trash2 } from "lucide-react";
import type { LeaveTypeRow } from "@/lib/leave-types-registry";

interface Props {
  initialTypes: LeaveTypeRow[];
  /** Leave requests per type, so HR can see what's in use. */
  usage: Record<string, number>;
}

export function LeaveTypesManager({ initialTypes, usage }: Props) {
  const router = useRouter();
  const [types, setTypes] = useState(initialTypes);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newUniversal, setNewUniversal] = useState(false);
  const [newNoNegative, setNewNoNegative] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  const call = async (method: "POST" | "PATCH", body: object, tag: string) => {
    setBusy(tag);
    setError("");
    try {
      const res = await fetch("/api/admin/leave-types", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      const row = data.type as LeaveTypeRow;
      setTypes((prev) =>
        prev.some((t) => t.key === row.key) ? prev.map((t) => (t.key === row.key ? row : t)) : [...prev, row]
      );
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const remove = async (t: LeaveTypeRow) => {
    if (!confirm(`Delete ${t.label}? This can't be undone.`)) return;
    setBusy(`del-${t.key}`);
    setError("");
    try {
      const res = await fetch("/api/admin/leave-types", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: t.key }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setTypes((prev) => prev.filter((x) => x.key !== t.key));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (await call("POST", { label: newLabel, universal: newUniversal, no_negative: newNoNegative }, "add")) {
      setAdding(false);
      setNewLabel("");
      setNewUniversal(false);
      setNewNoNegative(false);
    }
  };

  const sorted = [...types].sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order);

  const Toggle = ({ on, onClick, disabled }: { on: boolean; onClick: () => void; disabled?: boolean }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        on ? "bg-blue-600" : "bg-gray-300"
      }`}
      aria-pressed={on}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : "translate-x-0.5"}`} />
    </button>
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-6 py-4">
        <div>
          <h2 className="font-display text-[20px] text-gray-900">Leave Types</h2>
          <p className="text-sm text-gray-500">
            The kinds of leave people can file. Give days through a plan or credits.
          </p>
        </div>
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus size={14} /> Add leave type
          </button>
        )}
      </div>

      <div className="space-y-4 p-6">
        {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        {adding && (
          <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-4">
            <div>
              <label className="block text-xs font-medium text-gray-600">Name</label>
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Sick Leave"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                autoFocus
              />
            </div>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={newUniversal} onChange={(e) => setNewUniversal(e.target.checked)} className="mt-0.5" />
              <span>
                Everyone can file it
                <span className="block text-xs text-gray-500">Off: only people on a plan that includes it</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={newNoNegative} onChange={(e) => setNewNoNegative(e.target.checked)} className="mt-0.5" />
              <span>
                Can&apos;t go negative
                <span className="block text-xs text-gray-500">Off: going over is allowed and the extra days count as unpaid</span>
              </span>
            </label>
            <div className="flex gap-2">
              <button
                onClick={add}
                disabled={!newLabel.trim() || busy === "add"}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy === "add" ? "Adding..." : "Add"}
              </button>
              <button
                onClick={() => setAdding(false)}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-4 py-2">Leave type</th>
                <th className="px-4 py-2">Everyone can file</th>
                <th className="px-4 py-2">Can&apos;t go negative</th>
                <th className="px-4 py-2">In use</th>
                <th className="px-4 py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sorted.map((t) => (
                <tr key={t.key} className={t.active ? "" : "bg-gray-50 text-gray-400"}>
                  <td className="px-4 py-2.5">
                    {editing === t.key ? (
                      <div className="flex items-center gap-1">
                        <input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="w-48 rounded border border-gray-300 px-2 py-1 text-sm"
                          autoFocus
                        />
                        <button
                          onClick={async () => {
                            if (await call("PATCH", { key: t.key, label: editLabel }, `label-${t.key}`)) setEditing(null);
                          }}
                          className="rounded p-1 text-green-600 hover:bg-green-50"
                          title="Save"
                        >
                          <Check size={14} />
                        </button>
                        <button onClick={() => setEditing(null)} className="rounded p-1 text-gray-400 hover:bg-gray-100" title="Cancel">
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        <span className={`font-medium ${t.active ? "text-gray-900" : ""}`}>{t.label}</span>
                        <button
                          onClick={() => {
                            setEditing(t.key);
                            setEditLabel(t.label);
                          }}
                          className="rounded p-0.5 text-gray-300 hover:bg-gray-100 hover:text-gray-600"
                          title="Rename"
                        >
                          <Pencil size={12} />
                        </button>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Toggle
                      on={t.universal}
                      disabled={busy !== null}
                      onClick={() => call("PATCH", { key: t.key, universal: !t.universal }, `u-${t.key}`)}
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <Toggle
                      on={t.no_negative}
                      disabled={busy !== null}
                      onClick={() => call("PATCH", { key: t.key, no_negative: !t.no_negative }, `n-${t.key}`)}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500">
                    {usage[t.key] ? `${usage[t.key]} request${usage[t.key] === 1 ? "" : "s"}` : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {!usage[t.key] && (
                      <button
                        onClick={() => remove(t)}
                        disabled={busy !== null}
                        className="mr-2 rounded p-1 align-middle text-gray-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                        title="Delete (only if nothing uses it)"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        if (
                          t.active &&
                          !confirm(`Retire ${t.label}? Nobody can file it any more. Existing requests and balances stay as they are.`)
                        )
                          return;
                        call("PATCH", { key: t.key, active: !t.active }, `a-${t.key}`);
                      }}
                      disabled={busy !== null}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                        t.active ? "bg-green-50 text-green-700 hover:bg-red-50 hover:text-red-600" : "bg-gray-200 text-gray-600 hover:bg-green-50 hover:text-green-700"
                      }`}
                      title={t.active ? "Retire this leave type" : "Bring it back"}
                    >
                      {t.active ? "Active" : "Retired"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500">
          A leave type can only be deleted while nothing uses it (no requests, credits or plans). Once it&apos;s in
          use, retire it instead: nobody can file it, and its history stays.
        </p>
      </div>
    </div>
  );
}
