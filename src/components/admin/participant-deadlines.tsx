"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { CalendarClock, Check, Trash2, Undo2, X } from "lucide-react";

export type WriterDeadline = {
  key: string;
  part: "self" | "reviewer";
  reviewerId?: string;
  label: string;
  /** Their own extension, or null if on the cycle's due date. */
  extendedTo: string | null;
  submitted: boolean;
  /** Past their own deadline on their own clock. */
  pastDue: boolean;
  pending: null | {
    id: string;
    requestedUntil: string;
    reason: string | null;
  };
};

const fmt = (d: string) => format(parseISO(d), "MMM d, yyyy");

/**
 * Per-participant due dates on the cycle page: each writer (self + each
 * reviewer) can have their own extension. HR approves/declines requests or
 * extends directly; also removes the person from the cycle.
 */
export function ParticipantDeadlines({
  cycleId,
  reviewId,
  employeeId,
  employeeName,
  cycleDue,
  writers,
  locked,
  cycleOpen,
  released = false,
  canRemove,
}: {
  cycleId: string;
  reviewId: string;
  employeeId: string;
  employeeName: string;
  cycleDue: string;
  writers: WriterDeadline[];
  locked: boolean;
  /** Returning submitted answers needs an open cycle (even after sign-off). */
  cycleOpen: boolean;
  /** Scores released early: the reviewers' side is final. */
  released?: boolean;
  canRemove: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [returning, setReturning] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Something went wrong");
      return false;
    }
    setEditing(null);
    router.refresh();
    return true;
  };

  const extend = (w: WriterDeadline, until: string | null) =>
    run(`/api/admin/reviews/${reviewId}/extension`, {
      method: "POST",
      body: JSON.stringify({ part: w.part, reviewer_id: w.reviewerId, until }),
    });

  const today = format(new Date(), "yyyy-MM-dd");
  const giveBack = async (w: WriterDeadline, until: string | null) => {
    const ok = await run(`/api/admin/reviews/${reviewId}/return`, {
      method: "POST",
      body: JSON.stringify({ part: w.part, reviewer_id: w.reviewerId, until }),
    });
    if (ok) setReturning(null);
  };

  const decide = (requestId: string, action: "approve" | "decline", until?: string) =>
    run(`/api/admin/extension-requests/${requestId}`, {
      method: "PATCH",
      body: JSON.stringify({ action, until }),
    });

  const remove = () => {
    const anySubmitted = writers.some((w) => w.submitted);
    if (
      !confirm(
        `Remove ${employeeName} from this cycle? Their review${
          anySubmitted ? ", including what's already been submitted," : ""
        } will be deleted.`
      )
    )
      return;
    run(`/api/admin/review-cycles/${cycleId}/participants?employee_id=${employeeId}`, {
      method: "DELETE",
    });
  };

  const small =
    "inline-flex items-center gap-0.5 rounded px-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-50";

  return (
    <div className="mt-2 space-y-1.5">
      {writers.map((w) => {
        const due = w.extendedTo ?? cycleDue;
        const final = released && w.part === "reviewer";
        return (
          <div key={w.key} className="text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <CalendarClock size={11} className="text-gray-400" />
              <span className="text-gray-500">{w.label}:</span>
              <span className={w.extendedTo ? "font-medium text-blue-700" : "text-gray-700"}>
                {w.submitted ? "Submitted" : final ? "Didn't submit (scores released)" : `Due ${fmt(due)}`}
                {w.extendedTo && !w.submitted && !final && " (extended)"}
              </span>
              {cycleOpen && w.submitted && !final && (
                <button
                  type="button"
                  className={small}
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    setReturning(returning === w.key ? null : w.key);
                    setDate(w.pastDue ? "" : due);
                  }}
                >
                  <Undo2 size={10} /> Return for changes
                </button>
              )}
              {!locked && !w.submitted && !final && (
                <>
                  <button
                    type="button"
                    className={small}
                    disabled={busy}
                    onClick={() => {
                      setEditing(editing === w.key ? null : w.key);
                      setDate(due);
                    }}
                  >
                    Extend
                  </button>
                  {w.extendedTo && (
                    <button type="button" className={small} disabled={busy} onClick={() => extend(w, null)}>
                      Reset to cycle date
                    </button>
                  )}
                </>
              )}
            </div>

            {w.pending && !locked && !final && (
              <div className="ml-4 mt-1 flex flex-wrap items-center gap-1.5 rounded-lg bg-amber-50 px-2 py-1 text-amber-900">
                <span className="font-medium">
                  Extension requested until {fmt(w.pending.requestedUntil)}
                </span>
                {w.pending.reason && <span className="italic">“{w.pending.reason}”</span>}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide(w.pending!.id, "approve")}
                  className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check size={10} /> Approve
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(w.key);
                    setDate(w.pending!.requestedUntil);
                  }}
                  className={small}
                >
                  Different date
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide(w.pending!.id, "decline")}
                  className="inline-flex items-center gap-0.5 rounded px-1 text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                >
                  <X size={10} /> Decline
                </button>
              </div>
            )}

            {returning === w.key && (
              <div className="ml-4 mt-1 space-y-1 rounded-lg bg-gray-50 px-2 py-1.5">
                <p className="text-gray-600">
                  Sends {w.part === "self" ? "the self review" : `${w.label}'s review`} back to draft so
                  they can change it and submit again. Their answers are kept.
                  {w.pastDue
                    ? " Their deadline has passed, so pick a new due date."
                    : ` They keep their due date (${fmt(due)}).`}
                </p>
                <div className="flex items-center gap-1.5">
                  {w.pastDue && (
                    <input
                      type="date"
                      value={date}
                      min={today}
                      onChange={(e) => setDate(e.target.value)}
                      className="rounded border border-gray-300 px-2 py-0.5 text-xs"
                    />
                  )}
                  <button
                    type="button"
                    disabled={busy || (w.pastDue && !date)}
                    onClick={() => giveBack(w, w.pastDue ? date : null)}
                    className="rounded bg-blue-600 px-2 py-0.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    Return
                  </button>
                  <button type="button" className={small} onClick={() => setReturning(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {editing === w.key && (
              <div className="ml-4 mt-1 flex items-center gap-1.5">
                <input
                  type="date"
                  value={date}
                  min={cycleDue}
                  onChange={(e) => setDate(e.target.value)}
                  className="rounded border border-gray-300 px-2 py-0.5 text-xs"
                />
                <button
                  type="button"
                  disabled={busy || !date}
                  onClick={() => (w.pending ? decide(w.pending.id, "approve", date) : extend(w, date))}
                  className="rounded bg-blue-600 px-2 py-0.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  Save
                </button>
                <button type="button" className={small} onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        );
      })}

      {canRemove && (
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-red-600 disabled:opacity-50"
        >
          <Trash2 size={11} /> Remove from cycle
        </button>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
