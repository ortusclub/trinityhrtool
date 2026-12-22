"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Unlock } from "lucide-react";

/** One review as the release controls need it. */
export type ReleaseTarget = {
  reviewId: string;
  employeeName: string;
  primaryReviewerId: string | null;
  /** Complete or already released: nothing to release. */
  done: boolean;
  /** Reviewers who haven't submitted and still have time; releasing ends that. */
  cutOff: string[];
};

async function release(
  cycleId: string,
  body: Record<string, unknown>,
  targets: ReleaseTarget[],
  what: string
): Promise<string | null> {
  const live = targets.filter((t) => !t.done);
  if (live.length === 0) return "Nothing to release: those reviews are complete or already released.";
  const cut = live.flatMap((t) => t.cutOff.map((n) => `• ${n} (reviewing ${t.employeeName})`));
  const msg =
    `Release reviewer scores for ${what}?\n\n` +
    "Reviewer scores become final and reviewers can't change them. Each person sees their score once their self review is in.\n" +
    (cut.length
      ? `\nThese reviewers haven't submitted and still have time. Releasing locks them out:\n${cut.join("\n")}\n`
      : "");
  if (!confirm(msg)) return null;
  const res = await fetch(`/api/admin/review-cycles/${cycleId}/release`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return (await res.json().catch(() => ({}))).error ?? "Release failed";
  return null;
}

/** Per-person button on a participant row. */
export function ReleaseOne({ cycleId, target }: { cycleId: string; target: ReleaseTarget }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (target.done) return null;
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const err = await release(cycleId, { review_ids: [target.reviewId] }, [target], target.employeeName);
          setBusy(false);
          setError(err);
          if (!err) router.refresh();
        }}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-50"
      >
        <Unlock size={11} /> Release score
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}

/** Bulk release in the Participants header: a manager's team, or everyone. */
export function ReleaseBulk({
  cycleId,
  targets,
  managers,
}: {
  cycleId: string;
  targets: ReleaseTarget[];
  managers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [manager, setManager] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remaining = targets.filter((t) => !t.done).length;
  if (remaining === 0) return null;

  const run = async (body: Record<string, unknown>, subset: ReleaseTarget[], what: string) => {
    setBusy(true);
    const err = await release(cycleId, body, subset, what);
    setBusy(false);
    setError(err);
    if (!err) {
      setOpen(false);
      router.refresh();
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
      >
        <Unlock size={12} /> Release scores
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-1 w-72 space-y-3 rounded-lg border border-gray-200 bg-white p-3 text-xs shadow-lg">
          <p className="text-gray-600">
            Scores show automatically once a review is complete. Release early to lock in reviewer
            scores now; each person sees theirs once their self review is in.
          </p>
          <div className="space-y-1.5">
            <p className="font-medium text-gray-800">A manager&apos;s team</p>
            <div className="flex gap-1.5">
              <select
                value={manager}
                onChange={(e) => setManager(e.target.value)}
                className="min-w-0 flex-1 rounded border border-gray-300 px-1.5 py-1"
              >
                <option value="">Pick a primary reviewer…</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !manager}
                onClick={() => {
                  const subset = targets.filter((t) => t.primaryReviewerId === manager);
                  const name = managers.find((m) => m.id === manager)?.name ?? "this manager";
                  run({ primary_reviewer_id: manager }, subset, `everyone ${name} reviews`);
                }}
                className="rounded bg-blue-600 px-2 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Release
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-gray-100 pt-2">
            <span className="text-gray-600">Everyone ({remaining} not yet released)</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => run({ all: true }, targets, `everyone in this cycle (${remaining})`)}
              className="rounded border border-gray-300 px-2 py-1 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Release all
            </button>
          </div>
          {error && <p className="text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
