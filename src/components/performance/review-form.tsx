"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Save, Send, Star } from "lucide-react";
import { format, parseISO } from "date-fns";
import type {
  ReviewFormTemplate,
  ReviewQuestion,
  ReviewResponses,
  ReviewStatus,
} from "@/types/database";

type Response = { rating: number | null; comment: string };

/** A submitted set of answers shown for reference (self review or a reviewer). */
export type ResponseBlock = { label: string; responses: ReviewResponses };

const STATUS_LABEL: Record<ReviewStatus, string> = {
  not_started: "Not started",
  self_done: "Self done",
  manager_done: "Reviewers done",
  signed_off: "Signed off",
};

/**
 * One review, as the viewer is allowed to see it.
 *  - mode "self":     the reviewee filling in their self review
 *  - mode "reviewer": an assigned reviewer (primary or additional) filling in theirs
 *  - mode "view":     read-only
 * `reference` holds other people's SUBMITTED answers the viewer may see
 * (e.g. the self review for a reviewer; reviewers' answers for the reviewee).
 */
export function ReviewForm({
  reviewId,
  status,
  template,
  mode,
  mine,
  myLabel,
  reference,
  cycleName,
  cycleScope,
  cycleDue,
  pastDue,
  extended,
  canRequestExtension,
  lastRequest,
}: {
  reviewId: string;
  status: ReviewStatus;
  template: ReviewFormTemplate;
  mode: "self" | "reviewer" | "view";
  /** The viewer's own answers (draft or submitted), if they write on this review. */
  mine: ReviewResponses | null;
  myLabel: string;
  reference: ResponseBlock[];
  cycleName: string;
  cycleScope: string | null;
  /** The viewer's own due date (their extension, or the cycle's). */
  cycleDue: string;
  pastDue: boolean;
  extended: boolean;
  canRequestExtension: boolean;
  lastRequest: null | {
    status: "pending" | "approved" | "declined";
    requested_until: string;
    approved_until: string | null;
  };
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<ReviewResponses>(() => ({ ...(mine ?? {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = mode !== "view";
  const [asking, setAsking] = useState(false);
  const [askUntil, setAskUntil] = useState("");
  const [askReason, setAskReason] = useState("");

  const requestExtension = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/reviews/${reviewId}/extension`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requested_until: askUntil, reason: askReason }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Couldn't send the request");
      return;
    }
    setAsking(false);
    router.refresh();
  };
  const pendingRequest = lastRequest?.status === "pending";

  const questions = template.questions.filter((q) =>
    mode === "self"
      ? q.roles.includes("self")
      : mode === "reviewer"
        ? q.roles.includes("manager")
        : true
  );

  const setRating = (qid: string, rating: number) =>
    setDraft({ ...draft, [qid]: { rating, comment: draft[qid]?.comment ?? "" } });
  const setComment = (qid: string, comment: string) =>
    setDraft({ ...draft, [qid]: { rating: draft[qid]?.rating ?? null, comment } });

  const save = async (submit: boolean) => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/reviews/${reviewId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: mode, responses: draft, submit }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Save failed");
      return;
    }
    router.refresh();
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-sm uppercase tracking-wide text-gray-500">
            {cycleName}
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            {mode === "self" && "Your self review"}
            {mode === "reviewer" && "Your review (the self review is shown for reference once submitted)"}
            {mode === "view" && "Review summary"}
          </p>
          <p className="mt-0.5 text-xs text-gray-400">
            {cycleScope && <>{cycleScope} · </>}
            {pastDue ? (
              <>Closed · was due {format(parseISO(cycleDue), "MMM d, yyyy")}</>
            ) : (
              <>
                {extended ? "Extended to" : "Due"} {format(parseISO(cycleDue), "MMM d, yyyy")}, by
                11:59 pm your time
              </>
            )}
          </p>
          {lastRequest && (
            <p
              className={`mt-1 text-xs ${
                lastRequest.status === "pending"
                  ? "text-amber-700"
                  : lastRequest.status === "approved"
                    ? "text-emerald-700"
                    : "text-gray-500"
              }`}
            >
              {lastRequest.status === "pending" &&
                `Extension requested until ${format(parseISO(lastRequest.requested_until), "MMM d")} · waiting for HR`}
              {lastRequest.status === "approved" &&
                `Extension approved until ${format(parseISO(lastRequest.approved_until ?? lastRequest.requested_until), "MMM d")}`}
              {lastRequest.status === "declined" &&
                `Your extension request (until ${format(parseISO(lastRequest.requested_until), "MMM d")}) was declined`}
            </p>
          )}
          {canRequestExtension && !pendingRequest && !asking && (
            <button
              type="button"
              onClick={() => {
                setAsking(true);
                setAskUntil("");
              }}
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
            >
              <CalendarClock size={12} /> Request extension
            </button>
          )}
          {asking && (
            <div className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
              <label className="block text-xs font-medium text-gray-700">
                New date you need
                <input
                  type="date"
                  value={askUntil}
                  min={cycleDue}
                  onChange={(e) => setAskUntil(e.target.value)}
                  className="mt-1 block rounded border border-gray-300 px-2 py-1 text-xs"
                />
              </label>
              <label className="block text-xs font-medium text-gray-700">
                Reason (optional)
                <input
                  type="text"
                  value={askReason}
                  onChange={(e) => setAskReason(e.target.value)}
                  placeholder="e.g. on leave the week it's due"
                  className="mt-1 block w-full rounded border border-gray-300 px-2 py-1 text-xs"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || !askUntil}
                  onClick={requestExtension}
                  className="rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  Send to HR
                </button>
                <button
                  type="button"
                  onClick={() => setAsking(false)}
                  className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-gray-600">
          {STATUS_LABEL[status]}
        </span>
      </div>

      {error && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}

      <div className="space-y-5">
        {questions.map((q) => (
          <QuestionRow
            key={q.id}
            question={q}
            editing={editing}
            myLabel={myLabel}
            myAnswer={editing ? draft[q.id] : mine?.[q.id]}
            reference={reference
              .map((b) => ({ label: b.label, answer: b.responses[q.id] }))
              .filter((b): b is { label: string; answer: Response } => !!b.answer)}
            onRating={(r) => setRating(q.id, r)}
            onComment={(c) => setComment(q.id, c)}
          />
        ))}
      </div>

      {editing && (
        <div className="mt-5 flex flex-wrap gap-2 border-t border-gray-100 pt-4">
          <button
            type="button"
            onClick={() => save(false)}
            disabled={busy}
            className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <Save size={12} /> {busy ? "Saving..." : "Save draft"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!confirm("Submit this review? It locks once everyone has submitted.")) return;
              save(true);
            }}
            disabled={busy}
            className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Send size={12} /> Submit
          </button>
        </div>
      )}
    </div>
  );
}

function QuestionRow({
  question,
  editing,
  myLabel,
  myAnswer,
  reference,
  onRating,
  onComment,
}: {
  question: ReviewQuestion;
  editing: boolean;
  myLabel: string;
  myAnswer: Response | undefined;
  reference: { label: string; answer: Response }[];
  onRating: (r: number) => void;
  onComment: (c: string) => void;
}) {
  return (
    <div className="rounded-lg border border-gray-200 p-4">
      <p className="text-sm font-medium text-gray-900">{question.text}</p>

      {reference.map((b) => (
        <div key={b.label} className="mt-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            {b.label}
          </p>
          <Stars rating={b.answer.rating ?? 0} readonly />
          {b.answer.comment && (
            <p className="mt-1 text-xs italic text-gray-700">{b.answer.comment}</p>
          )}
        </div>
      ))}

      {editing ? (
        <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
            {myLabel}
          </p>
          <Stars rating={myAnswer?.rating ?? 0} onChange={onRating} />
          <textarea
            value={myAnswer?.comment ?? ""}
            onChange={(e) => onComment(e.target.value)}
            rows={3}
            placeholder="Comment…"
            className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>
      ) : (
        myAnswer && (
          <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
              {myLabel}
            </p>
            <Stars rating={myAnswer.rating ?? 0} readonly />
            {myAnswer.comment && (
              <p className="mt-1 text-xs italic text-gray-700">{myAnswer.comment}</p>
            )}
          </div>
        )
      )}
    </div>
  );
}

function Stars({
  rating,
  readonly,
  onChange,
}: {
  rating: number;
  readonly?: boolean;
  onChange?: (r: number) => void;
}) {
  return (
    <div className="mt-1 flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={readonly}
          onClick={() => onChange?.(n)}
          className={`p-0.5 ${readonly ? "cursor-default" : "cursor-pointer"}`}
        >
          <Star
            size={18}
            className={n <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}
          />
        </button>
      ))}
    </div>
  );
}
