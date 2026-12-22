"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Plus, RefreshCw, X } from "lucide-react";
import { PeoplePicker, type PickerUser } from "@/components/performance/people-picker";

export type ReviewerChip = {
  reviewerId: string;
  role: "primary" | "additional";
  submitted: boolean;
  name: string;
  /** Deactivated (left the company). */
  left?: boolean;
};

/**
 * Per-participant reviewer management on the cycle page. HR sees WHO reviews
 * and whether they've submitted — never what they wrote.
 */
export function ReviewerControls({
  reviewId,
  employeeId,
  currentManagerId,
  reviewers,
  candidates,
  locked,
}: {
  reviewId: string;
  employeeId: string;
  currentManagerId: string | null;
  reviewers: ReviewerChip[];
  candidates: PickerUser[];
  locked: boolean;
}) {
  const router = useRouter();
  const [picking, setPicking] = useState<null | "primary" | "additional">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const primary = reviewers.find((r) => r.role === "primary");
  const additional = reviewers.filter((r) => r.role === "additional");
  const notCurrentManager =
    !!primary && !!currentManagerId && primary.reviewerId !== currentManagerId;

  const call = async (init: RequestInit, query = "") => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/reviews/${reviewId}/reviewers${query}`, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Something went wrong");
      return false;
    }
    setPicking(null);
    router.refresh();
    return true;
  };

  const assign = (reviewerId: string, role: "primary" | "additional") => {
    const replacing = role === "primary" && primary && primary.reviewerId !== reviewerId;
    if (
      replacing &&
      !confirm(
        `Replace ${primary!.name} as the reviewer? They'll lose access to this review${
          primary!.submitted ? ", and the review they submitted will be removed" : ""
        }.`
      )
    )
      return;
    call({ method: "POST", body: JSON.stringify({ reviewer_id: reviewerId, role }) });
  };

  const remove = (r: ReviewerChip) => {
    if (
      !confirm(
        `Remove ${r.name} as a reviewer? They'll lose access to this review${
          r.submitted ? ", and the review they submitted will be removed" : ""
        }.`
      )
    )
      return;
    call({ method: "DELETE" }, `?reviewer_id=${r.reviewerId}`);
  };

  const exclude = [employeeId, ...reviewers.map((r) => r.reviewerId)];

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-gray-500">Reviewer:</span>
        {primary ? (
          <Chip chip={primary} />
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700">
            <AlertTriangle size={11} /> No reviewer
          </span>
        )}
        {!locked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setPicking(picking === "primary" ? null : "primary")}
            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
          >
            <RefreshCw size={11} /> {primary ? "Change reviewer" : "Assign reviewer"}
          </button>
        )}
        {notCurrentManager && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
            <AlertTriangle size={11} /> Not their current manager
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-gray-500">Additional:</span>
        {additional.length === 0 && <span className="text-gray-400">None</span>}
        {additional.map((r) => (
          <Chip key={r.reviewerId} chip={r} onRemove={locked ? undefined : () => remove(r)} />
        ))}
        {!locked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setPicking(picking === "additional" ? null : "additional")}
            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
          >
            <Plus size={11} /> Add reviewer
          </button>
        )}
      </div>

      {picking && (
        <div className="max-w-sm">
          <p className="mb-1 text-[11px] font-medium text-gray-600">
            {picking === "primary" ? "Choose the reviewer" : "Add an additional reviewer"}
          </p>
          <PeoplePicker
            candidates={candidates}
            selectedIds={[]}
            onChange={(ids) => ids[0] && assign(ids[0], picking)}
            placeholder="Search by name or email…"
            excludeIds={exclude}
            singleSelect
          />
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

function Chip({ chip, onRemove }: { chip: ReviewerChip; onRemove?: () => void }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
        chip.left && !chip.submitted ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-800"
      }`}
    >
      {chip.name}
      {chip.left && <span className="font-normal">(left)</span>}
      {chip.submitted && (
        <span title="Submitted" className="text-emerald-600">
          <Check size={11} />
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Remove"
          className="text-gray-400 hover:text-red-600"
        >
          <X size={11} />
        </button>
      )}
    </span>
  );
}

