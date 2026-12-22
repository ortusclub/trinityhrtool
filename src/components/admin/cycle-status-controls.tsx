"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Play, Lock } from "lucide-react";
import type { ReviewCycleStatus } from "@/types/database";

export function CycleStatusControls({
  cycleId,
  status,
  stillWriting = [],
}: {
  cycleId: string;
  status: ReviewCycleStatus;
  /** People who can still write right now (before their deadline or on an extension). */
  stillWriting?: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const setStatus = async (next: ReviewCycleStatus) => {
    setBusy(true);
    await fetch(`/api/admin/review-cycles/${cycleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    setBusy(false);
    router.refresh();
  };
  const remove = async () => {
    if (!confirm("Delete this cycle and all its reviews?")) return;
    setBusy(true);
    const res = await fetch(`/api/admin/review-cycles/${cycleId}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (res.ok) router.push("/performance/manage");
  };
  return (
    <div className="flex gap-2">
      {status === "draft" && (
        <button
          type="button"
          onClick={() => setStatus("open")}
          disabled={busy}
          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Play size={12} /> Open cycle
        </button>
      )}
      {status === "open" && (
        <button
          type="button"
          onClick={() => {
            const msg =
              stillWriting.length > 0
                ? `${stillWriting.length} ${
                    stillWriting.length === 1 ? "person can" : "people can"
                  } still write:\n\n${stillWriting.map((w) => `• ${w}`).join("\n")}\n\nClosing now locks them out and releases every score. Close anyway?`
                : "Close this cycle? Nobody can write anymore, and every score is released.";
            if (confirm(msg)) setStatus("closed");
          }}
          disabled={busy}
          className="flex items-center gap-1 rounded-lg bg-gray-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          <Lock size={12} /> Close cycle
        </button>
      )}
      {status === "closed" && (
        <button
          type="button"
          onClick={() => setStatus("open")}
          disabled={busy}
          className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Reopen
        </button>
      )}
      <button
        type="button"
        onClick={remove}
        disabled={busy}
        className="flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
      >
        <Trash2 size={12} /> Delete
      </button>
    </div>
  );
}
