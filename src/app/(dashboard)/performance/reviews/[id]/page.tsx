import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { displayName } from "@/lib/utils";
import { ReviewForm, type ResponseBlock } from "@/components/performance/review-form";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import { reviewScopeLabel } from "@/lib/performance/scope";
import { scoreVisibility } from "@/lib/performance/release";
import type { Review, ReviewCycle, ReviewFormTemplate, ReviewReviewer } from "@/types/database";

/**
 * One review, on its own page. Only the reviewee and the reviewers assigned to
 * it can open it (review contents are confidential).
 */
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getCurrentUser();
  const { id } = await params;
  const admin = createAdminClient();

  const { data: reviewRow } = await admin.from("reviews").select("*").eq("id", id).maybeSingle();
  const review = reviewRow as Review | null;
  if (!review) redirect("/performance/reviews");

  const { data: reviewerRows } = await admin
    .from("review_reviewers")
    .select("*")
    .eq("review_id", id);
  const reviewers = (reviewerRows ?? []) as ReviewReviewer[];
  const isSelf = review.employee_id === viewer.id;
  const mineRow = reviewers.find((rr) => rr.reviewer_id === viewer.id);
  if (!isSelf && !mineRow) redirect("/performance/reviews");

  const { data: cycleRow } = await admin
    .from("review_cycles")
    .select("*")
    .eq("id", review.cycle_id)
    .maybeSingle();
  const cycle = cycleRow as ReviewCycle | null;
  if (!cycle?.template_id) redirect("/performance/reviews");
  const { data: templateRow } = await admin
    .from("review_form_templates")
    .select("*")
    .eq("id", cycle.template_id)
    .maybeSingle();
  const template = templateRow as ReviewFormTemplate | null;
  if (!template) redirect("/performance/reviews");

  const peopleIds = Array.from(new Set([review.employee_id, ...reviewers.map((r) => r.reviewer_id)]));
  const [{ data: people }, { data: myRequests }] = await Promise.all([
    admin
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, hire_date, timezone")
      .in("id", peopleIds),
    admin
      .from("review_extension_requests")
      .select("status, requested_until, approved_until, created_at")
      .eq("requester_id", viewer.id)
      .eq("review_id", id)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  const byId = new Map((people ?? []).map((u) => [u.id, u]));
  const employee = byId.get(review.employee_id);
  const employeeLabel = employee ? displayName(employee) : "Former employee";

  // The viewer's OWN due date: their extension if granted, else the cycle's.
  const myExtension = isSelf ? review.self_due_date : (mineRow?.due_date ?? null);
  const myDue = effectiveDueDate(cycle.end_date, myExtension);
  const pastDue = isPastReviewDeadline(myDue, viewer.timezone);
  const iSubmitted = isSelf ? !!review.self_submitted_at : !!mineRow?.submitted_at;
  // Released: the reviewers' side is final, so reviewers can't write.
  const open =
    cycle.status === "open" && review.status !== "signed_off" && (isSelf || !review.released_at);
  const writable = open && !pastDue && !iSubmitted;

  // The reviewee sees reviewers' answers only once the score is visible to
  // them (complete, closed, or released after their self review is in).
  const selfPastDue = isPastReviewDeadline(
    effectiveDueDate(cycle.end_date, review.self_due_date),
    employee?.timezone
  );
  const visibility = scoreVisibility({
    status: review.status,
    released_at: review.released_at,
    self_submitted_at: review.self_submitted_at,
    selfPastDue,
    cycleStatus: cycle.status,
  });
  const mode: "self" | "reviewer" | "view" = !writable ? "view" : isSelf ? "self" : "reviewer";

  // Besides their own answers, the viewer sees only SUBMITTED answers:
  // reviewers see the self review; everyone sees the other reviewers'.
  const reference: ResponseBlock[] = [];
  if (!isSelf && review.self_submitted_at) {
    reference.push({ label: `Self review · ${employeeLabel}`, responses: review.self_responses });
  }
  for (const rr of reviewers) {
    if (rr.reviewer_id === viewer.id || !rr.submitted_at) continue;
    if (isSelf && visibility !== "visible") continue;
    const u = byId.get(rr.reviewer_id);
    reference.push({
      label: `${rr.role === "primary" ? "Reviewer" : "Additional reviewer"} · ${
        u ? displayName(u) : "Former employee"
      }`,
      responses: rr.responses,
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/performance/reviews"
          className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
        >
          <ArrowLeft size={12} /> Reviews
        </Link>
        <h2 className="mt-1 text-lg font-semibold text-gray-900 dark:text-gray-100">
          {isSelf ? "Your review" : employeeLabel} · {cycle.name}
        </h2>
      </div>
      {isSelf && visibility === "ready" && (
        <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
          Your score is ready. Submit your self review to see it.
        </p>
      )}
      {isSelf && visibility === "hidden" && review.self_submitted_at && (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
          Your reviewers&apos; answers and score appear here once everyone has submitted.
        </p>
      )}
      <ReviewForm
        reviewId={review.id}
        status={review.status}
        template={template}
        mode={mode}
        mine={isSelf ? review.self_responses : (mineRow?.responses ?? null)}
        myLabel={isSelf ? "Your self review" : "Your review"}
        writerRole={isSelf ? "self" : "reviewer"}
        reference={reference}
        cycleName={cycle.name}
        cycleScope={reviewScopeLabel(cycle.scope, employee?.hire_date ?? null, cycle.start_date)}
        cycleDue={myDue}
        extended={!!myExtension}
        canRequestExtension={!iSubmitted && open}
        lastRequest={myRequests?.[0] ?? null}
        pastDue={pastDue}
        cycleClosed={cycle.status === "closed"}
      />
    </div>
  );
}
