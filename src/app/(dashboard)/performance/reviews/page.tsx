import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import type {
  ReviewCycle,
  ReviewFormTemplate,
  ReviewResponses,
  ReviewStatus,
} from "@/types/database";
import { displayName } from "@/lib/utils";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import { reviewScopeLabel } from "@/lib/performance/scope";
import { formatScore, reviewerScore, writerScore } from "@/lib/performance/score";
import { scoreVisibility } from "@/lib/performance/release";

type Emp = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  hire_date: string | null;
  is_active?: boolean;
};

const one = <T,>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

/**
 * What a person needs from reviews, and nothing else:
 *  1. Pending: reviews they still have to write in an open cycle (their own
 *     self review and anyone they review), soonest deadline first.
 *  2. Your results: their OWN reviews once finished (signed off, or the cycle
 *     closed), with the score. Reviews they wrote for others drop off once done.
 */
export default async function PerformanceReviewsPage() {
  const user = await getCurrentUser();
  const admin = createAdminClient();

  const [{ data: mine }, { data: assignments }] = await Promise.all([
    admin
      .from("reviews")
      .select("id, cycle_id, status, self_submitted_at, self_due_date, self_responses, released_at")
      .eq("employee_id", user.id),
    admin
      .from("review_reviewers")
      .select(
        "role, submitted_at, due_date, review:reviews!inner(id, cycle_id, status, released_at, employee:users!reviews_employee_id_fkey(id, full_name, preferred_name, first_name, last_name, email, hire_date, is_active))"
      )
      .eq("reviewer_id", user.id)
      .is("submitted_at", null),
  ]);

  const myReviews = mine ?? [];
  const assigned = (assignments ?? [])
    .map((a) => {
      const review = one(
        a.review as unknown as
          | {
              id: string;
              cycle_id: string;
              status: ReviewStatus;
              released_at: string | null;
              employee: Emp | Emp[] | null;
            }
          | null
      );
      const employee = review ? one(review.employee) : null;
      if (!review || !employee) return null;
      return {
        role: a.role as "primary" | "additional",
        extendedTo: (a.due_date as string | null) ?? null,
        review,
        employee,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const cycleIds = Array.from(
    new Set([...myReviews.map((r) => r.cycle_id), ...assigned.map((t) => t.review.cycle_id)])
  );
  const { data: cycleRows } =
    cycleIds.length > 0
      ? await admin.from("review_cycles").select("*").in("id", cycleIds)
      : { data: [] };
  const cyclesById = new Map<string, ReviewCycle>();
  for (const c of (cycleRows ?? []) as ReviewCycle[]) cyclesById.set(c.id, c);

  // ── 1. Pending ──────────────────────────────────────────────────────────
  type PendingItem = {
    key: string;
    href: string;
    title: string;
    detail: string;
    due: string;
    extended: boolean;
    overdue: boolean;
  };
  const pending: PendingItem[] = [];
  for (const r of myReviews) {
    const c = cyclesById.get(r.cycle_id);
    if (!c || c.status !== "open" || r.status === "signed_off" || r.self_submitted_at) continue;
    const due = effectiveDueDate(c.end_date, r.self_due_date);
    pending.push({
      key: `self-${r.id}`,
      href: `/performance/reviews/${r.id}`,
      title: "Your self review",
      detail: [c.name, reviewScopeLabel(c.scope, user.hire_date, c.start_date)]
        .filter(Boolean)
        .join(" · "),
      due,
      extended: !!r.self_due_date,
      overdue: isPastReviewDeadline(due, user.timezone),
    });
  }
  for (const t of assigned) {
    const c = cyclesById.get(t.review.cycle_id);
    // Released reviews are final on the reviewers' side: nothing to write.
    // Released reviews are final; reviewees who've left need nothing written.
    if (
      !c ||
      c.status !== "open" ||
      t.review.status === "signed_off" ||
      t.review.released_at ||
      t.employee.is_active === false
    )
      continue;
    const due = effectiveDueDate(c.end_date, t.extendedTo);
    pending.push({
      key: `rev-${t.review.id}`,
      href: `/performance/reviews/${t.review.id}`,
      title: displayName(t.employee),
      detail: [
        c.name,
        reviewScopeLabel(c.scope, t.employee.hire_date, c.start_date),
        t.role === "additional" ? "Additional reviewer" : null,
      ]
        .filter(Boolean)
        .join(" · "),
      due,
      extended: !!t.extendedTo,
      overdue: isPastReviewDeadline(due, user.timezone),
    });
  }
  pending.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));

  // ── 2. Your results ─────────────────────────────────────────────────────
  // Complete, closed, or released by HR ("ready" until the self review is in).
  const visibilityOf = new Map(
    myReviews.map((r) => {
      const c = cyclesById.get(r.cycle_id);
      return [
        r.id,
        c
          ? scoreVisibility({
              status: r.status as ReviewStatus,
              released_at: r.released_at,
              self_submitted_at: r.self_submitted_at,
              selfPastDue: isPastReviewDeadline(
                effectiveDueDate(c.end_date, r.self_due_date),
                user.timezone
              ),
              cycleStatus: c.status,
            })
          : ("hidden" as const),
      ];
    })
  );
  const finished = myReviews.filter((r) => visibilityOf.get(r.id) !== "hidden");
  const templateIds = Array.from(
    new Set(
      finished
        .map((r) => cyclesById.get(r.cycle_id)?.template_id)
        .filter((x): x is string => !!x)
    )
  );
  const [{ data: templateRows }, { data: reviewerRows }] = await Promise.all([
    templateIds.length > 0
      ? admin.from("review_form_templates").select("*").in("id", templateIds)
      : Promise.resolve({ data: [] }),
    finished.length > 0
      ? admin
          .from("review_reviewers")
          .select("review_id, responses, submitted_at")
          .in("review_id", finished.map((r) => r.id))
          .not("submitted_at", "is", null)
      : Promise.resolve({ data: [] }),
  ]);
  const templatesById = new Map(
    ((templateRows ?? []) as ReviewFormTemplate[]).map((t) => [t.id, t])
  );
  const submittedByReview = new Map<string, ReviewResponses[]>();
  for (const rr of reviewerRows ?? []) {
    const list = submittedByReview.get(rr.review_id) ?? [];
    list.push(rr.responses as ReviewResponses);
    submittedByReview.set(rr.review_id, list);
  }
  const results = finished
    .map((r) => {
      const c = cyclesById.get(r.cycle_id)!;
      const tpl = c.template_id ? templatesById.get(c.template_id) : undefined;
      const sections = tpl?.sections ?? [];
      return {
        id: r.id,
        cycle: c,
        ready: visibilityOf.get(r.id) === "ready",
        score: reviewerScore(sections, submittedByReview.get(r.id) ?? []),
        self: r.self_submitted_at
          ? writerScore(sections, "self", r.self_responses as ReviewResponses)
          : null,
      };
    })
    .sort((a, b) => b.cycle.end_date.localeCompare(a.cycle.end_date));

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Pending{pending.length > 0 && <span className="ml-1.5 text-gray-400">{pending.length}</span>}
        </h3>
        {pending.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-300 bg-white px-4 py-6 text-sm text-gray-500">
            <CheckCircle2 size={16} className="text-emerald-500" /> Nothing to write right now.
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {pending.map((p) => (
              <li key={p.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">{p.title}</p>
                  <p className="text-xs text-gray-500">{p.detail}</p>
                </div>
                <span
                  className={`text-xs ${p.overdue ? "font-medium text-red-600" : "text-gray-500"}`}
                >
                  {p.overdue
                    ? `Overdue · was due ${format(parseISO(p.due), "MMM d")}`
                    : `${p.extended ? "Extended to" : "Due"} ${format(parseISO(p.due), "MMM d, yyyy")}`}
                </span>
                <Link
                  href={p.href}
                  className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    p.overdue
                      ? "border border-gray-300 text-gray-700 hover:bg-gray-50"
                      : "bg-blue-600 text-white hover:bg-blue-700"
                  }`}
                >
                  {p.overdue ? "Request extension" : "Write"} <ArrowRight size={12} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Your results</h3>
        {results.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-6 text-sm text-gray-500">
            Your results appear here once a review is finished.
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {results.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">{r.cycle.name}</p>
                  <p className="text-xs text-gray-500">
                    {reviewScopeLabel(r.cycle.scope, user.hire_date, r.cycle.start_date) ??
                      format(parseISO(r.cycle.end_date), "MMM yyyy")}
                  </p>
                </div>
                {r.ready ? (
                  <p className="text-xs font-medium text-blue-700">
                    Your score is ready. Submit your self review to see it.
                  </p>
                ) : (
                <>
                <div className="text-right">
                  <p className="text-lg font-semibold leading-tight text-gray-900">
                    {r.score ? formatScore(r.score) : "—"}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {r.score
                      ? r.score.count > 1
                        ? `Average of ${r.score.count} reviewers`
                        : "Reviewer score"
                      : "No reviewer score"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium leading-tight text-gray-500">
                    {r.self ? formatScore(r.self) : "—"}
                  </p>
                  <p className="text-[11px] text-gray-400">Your self score</p>
                </div>
                </>
                )}
                <Link
                  href={`/performance/reviews/${r.id}`}
                  className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  {r.ready ? "Open" : "View"} <ArrowRight size={12} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
