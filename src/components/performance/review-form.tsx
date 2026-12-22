"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Save, Send } from "lucide-react";
import { addDays, format, parseISO } from "date-fns";
import type {
  ReviewAnswerValue,
  ReviewFormTemplate,
  ReviewQuestion,
  ReviewResponses,
  ReviewStatus,
} from "@/types/database";
import { AUDIENCE_LABEL, missingRequired, sectionsFor } from "@/lib/performance/template";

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
  writerRole,
  reference,
  cycleName,
  cycleScope,
  cycleDue,
  pastDue,
  cycleClosed = false,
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
  /** Which part the viewer writes on this review, if any. */
  writerRole: "self" | "reviewer" | null;
  reference: ResponseBlock[];
  cycleName: string;
  cycleScope: string | null;
  /** The viewer's own due date (their extension, or the cycle's). */
  cycleDue: string;
  pastDue: boolean;
  /** HR closed the cycle: finished for everyone, extensions included. */
  cycleClosed?: boolean;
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
  // What's on the server, to spot unsaved edits.
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(mine ?? {}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = mode !== "view";
  const dirty = editing && JSON.stringify(draft) !== savedJson;

  // Warn before leaving with unsaved answers: closing/reloading the tab
  // (beforeunload) and clicking any in-app link (Next links don't unload).
  useEffect(() => {
    if (!dirty) return;
    const message = "You have unsaved changes in your review. Leave without saving?";
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank") return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  // The browser Back button can't be cancelled directly, so while there are
  // unsaved changes we keep one extra history entry for this same page on
  // top. Back pops that entry (staying here) and asks; "Cancel" puts the
  // entry back, "OK" goes back for real. Once saved, the extra entry is
  // removed so Back behaves normally again.
  const guardOn = useRef(false);
  useEffect(() => {
    if (!dirty) {
      if (guardOn.current) {
        guardOn.current = false;
        window.history.back(); // drop the extra entry; same URL, so no navigation
      }
      return;
    }
    const message = "You have unsaved changes in your review. Leave without saving?";
    if (!guardOn.current) {
      window.history.pushState(window.history.state, "", window.location.href);
      guardOn.current = true;
    }
    const onPop = () => {
      guardOn.current = false;
      if (confirm(message)) {
        window.removeEventListener("popstate", onPop);
        window.history.back();
      } else {
        window.history.pushState(window.history.state, "", window.location.href);
        guardOn.current = true;
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [dirty]);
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

  // Sections this viewer sees: the ones they answer when writing, all of
  // them when reading.
  const sections =
    mode === "self"
      ? sectionsFor(template.sections ?? [], "self")
      : mode === "reviewer"
        ? sectionsFor(template.sections ?? [], "reviewer")
        : (template.sections ?? []);
  const iAnswer = (audience: "self" | "reviewer" | "both") =>
    writerRole !== null && (audience === "both" || audience === writerRole);

  const setValue = (qid: string, value: ReviewAnswerValue) =>
    setDraft((d) => ({ ...d, [qid]: { ...d[qid], value } }));
  const setComment = (qid: string, comment: string) =>
    setDraft((d) => ({ ...d, [qid]: { value: d[qid]?.value ?? null, comment } }));

  const save = async (submit: boolean) => {
    if (submit && mode !== "view") {
      const missing = missingRequired(template.sections ?? [], mode, draft);
      if (missing.length > 0) {
        setError(
          `Finish the required answers and comments first: ${missing
            .map((q) => `"${q.text}"`)
            .join(", ")}`
        );
        return;
      }
      if (!confirm("Submit this review? You won't be able to change your answers after this.")) return;
    }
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
    setSavedJson(JSON.stringify(draft));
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
            {cycleClosed ? (
              <>Closed · was due {format(parseISO(cycleDue), "MMM d, yyyy")}</>
            ) : pastDue ? (
              <>Locked · was due {format(parseISO(cycleDue), "MMM d, yyyy")}</>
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
                  min={[format(addDays(parseISO(cycleDue), 1), "yyyy-MM-dd"), format(new Date(), "yyyy-MM-dd")].sort()[1]}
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

      <div className="space-y-6">
        {sections.map((sec) => (
          <section key={sec.id} className="space-y-3">
            <div className="border-l-4 border-blue-600 pl-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-gray-900">{sec.title}</h3>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                  {AUDIENCE_LABEL[sec.audience]}
                </span>
              </div>
              {sec.description && (
                <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-600">{sec.description}</p>
              )}
            </div>
            {sec.questions.map((q) => {
              const others = reference
                .map((b) => ({
                  label: b.label,
                  value: b.responses[q.id]?.value,
                  comment: b.responses[q.id]?.comment,
                }))
                .filter((b) => (b.value !== undefined && b.value !== null) || !!b.comment);
              const myValue = editing ? draft[q.id]?.value : mine?.[q.id]?.value;
              const myComment = editing ? draft[q.id]?.comment : mine?.[q.id]?.comment;
              return (
                <div key={q.id} className="rounded-lg border border-gray-200 p-4">
                  <p className="text-sm font-medium text-gray-900">
                    {q.text}
                    {q.required && editing && <span className="ml-0.5 text-red-500">*</span>}
                  </p>
                  {q.description && (
                    <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-500">{q.description}</p>
                  )}

                  {others.map((b) => (
                    <div key={b.label} className="mt-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                        {b.label}
                      </p>
                      <AnswerDisplay q={q} value={b.value ?? null} />
                      {b.comment && <CommentText text={b.comment} />}
                    </div>
                  ))}

                  {editing ? (
                    <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                        {myLabel}
                      </p>
                      <AnswerInput q={q} value={myValue ?? null} onChange={(v) => setValue(q.id, v)} />
                      {q.allowComment && (
                        <textarea
                          value={myComment ?? ""}
                          onChange={(e) => setComment(q.id, e.target.value)}
                          rows={2}
                          placeholder={q.commentRequired ? "Comment (required)" : "Comment (optional)"}
                          className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
                        />
                      )}
                    </div>
                  ) : (
                    iAnswer(sec.audience) &&
                    ((myValue !== undefined && myValue !== null) || !!myComment) && (
                      <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                          {myLabel}
                        </p>
                        <AnswerDisplay q={q} value={myValue ?? null} />
                        {myComment && <CommentText text={myComment} />}
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </section>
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
            onClick={() => save(true)}
            disabled={busy}
            className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Send size={12} /> Submit
          </button>
          {dirty && (
            <span className="self-center text-xs text-amber-700">Unsaved changes</span>
          )}
        </div>
      )}
    </div>
  );
}

/** Input for one question, by type. */
export function AnswerInput({
  q,
  value,
  onChange,
}: {
  q: ReviewQuestion;
  value: ReviewAnswerValue;
  onChange: (v: ReviewAnswerValue) => void;
}) {
  switch (q.type) {
    case "single_choice":
      return (
        <div className="space-y-1.5">
          {(q.options ?? []).map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
              <input
                type="radio"
                checked={value === o}
                onChange={() => onChange(o)}
                className="h-4 w-4 border-gray-300 text-blue-600"
              />
              {o}
            </label>
          ))}
        </div>
      );
    case "multiple_choice": {
      const picked = Array.isArray(value) ? value : [];
      return (
        <div className="space-y-1.5">
          {(q.options ?? []).map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={picked.includes(o)}
                onChange={() =>
                  onChange(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o])
                }
                className="h-4 w-4 rounded border-gray-300 text-blue-600"
              />
              {o}
            </label>
          ))}
        </div>
      );
    }
    case "short_text":
      return (
        <input
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          placeholder="Your answer"
        />
      );
    case "long_text":
      return (
        <textarea
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          placeholder="Your answer"
        />
      );
    case "likert": {
      const labels = q.labels ?? [];
      return (
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
          {labels.map((l, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onChange(i + 1)}
              className={`rounded-lg border px-1.5 py-2 text-center text-xs font-medium transition-colors ${
                value === i + 1
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 bg-white text-gray-700 hover:border-blue-300"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      );
    }
    case "rating": {
      // Linear scale set by the template creator (min 0/1 to max ≤ 10), with
      // optional end labels, like Google Forms.
      const min = q.min ?? 1;
      const max = q.max ?? 5;
      const points = Array.from({ length: max - min + 1 }, (_, k) => min + k);
      if (points.length > 11) {
        return (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {q.minLabel && <span className="text-xs text-gray-500">{q.minLabel}</span>}
            <input
              type="number"
              min={min}
              max={max}
              value={typeof value === "number" ? value : ""}
              onChange={(e) => {
                if (e.target.value === "") return onChange(null);
                const n = Math.round(Number(e.target.value));
                onChange(Math.min(max, Math.max(min, n)));
              }}
              className="w-24 rounded-lg border border-gray-300 px-3 py-1.5"
            />
            <span className="text-xs text-gray-500">
              {min}–{max}
            </span>
            {q.maxLabel && <span className="text-xs text-gray-500">{q.maxLabel}</span>}
          </div>
        );
      }
      return (
        <div className="flex flex-wrap items-center gap-2">
          {q.minLabel && <span className="text-xs text-gray-500">{q.minLabel}</span>}
          <div className="flex flex-wrap gap-1">
            {points.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChange(n)}
                className={`h-9 min-w-9 rounded-lg border px-2 text-sm font-medium ${
                  value === n
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-gray-300 bg-white text-gray-700 hover:border-blue-300"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          {q.maxLabel && <span className="text-xs text-gray-500">{q.maxLabel}</span>}
        </div>
      );
    }
  }
}

/** Read-only rendering of an answer, by type. */
function AnswerDisplay({ q, value }: { q: ReviewQuestion; value: ReviewAnswerValue }) {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return <p className="text-xs italic text-gray-400">No answer</p>;
  }
  if (q.type === "likert" && typeof value === "number") {
    const labels = q.labels ?? [];
    return (
      <p className="text-sm text-gray-800">
        {labels[value - 1] ?? value}{" "}
        <span className="text-xs text-gray-400">
          ({value} of {labels.length})
        </span>
      </p>
    );
  }
  if (q.type === "rating" && typeof value === "number") {
    const min = q.min ?? 1;
    const max = q.max ?? 5;
    const label = value === min ? q.minLabel : value === max ? q.maxLabel : undefined;
    return (
      <p className="text-sm font-medium text-gray-800">
        {value}{" "}
        <span className="text-xs font-normal text-gray-400">
          on a {min}–{max} scale{label ? ` · ${label}` : ""}
        </span>
      </p>
    );
  }
  if (Array.isArray(value)) {
    return <p className="text-sm text-gray-800">{value.join(", ")}</p>;
  }
  return <p className="whitespace-pre-wrap text-sm text-gray-800">{String(value)}</p>;
}

function CommentText({ text }: { text: string }) {
  return (
    <p className="mt-1.5 whitespace-pre-wrap border-l-2 border-gray-300 pl-2 text-xs italic text-gray-700">
      {text}
    </p>
  );
}
