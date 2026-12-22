import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReviewStatus } from "@/types/database";
import { notifyResults } from "@/lib/performance/notify";

/**
 * A review's status follows its parts: the self review, and every assigned
 * reviewer (primary + additional). It's signed off once the self review AND
 * all assigned reviewers have submitted. Call after any submit, or after HR
 * adds/removes/changes a reviewer.
 *
 * Status meanings (unchanged labels):
 *   not_started  – nothing submitted
 *   self_done    – self submitted, reviewers still pending
 *   manager_done – all reviewers submitted, self still pending
 *   signed_off   – everything submitted (locked)
 */
export async function recomputeReviewStatus(
  admin: SupabaseClient,
  reviewId: string
): Promise<ReviewStatus> {
  const [{ data: review }, { data: reviewers }] = await Promise.all([
    admin
      .from("reviews")
      .select("status, self_submitted_at, signed_off_at, released_at, cycle:review_cycles(status)")
      .eq("id", reviewId)
      .single(),
    admin
      .from("review_reviewers")
      .select("submitted_at")
      .eq("review_id", reviewId),
  ]);
  const selfDone = !!review?.self_submitted_at;
  const list = reviewers ?? [];
  const reviewersDone = list.length > 0 && list.every((r) => !!r.submitted_at);

  const status: ReviewStatus =
    selfDone && reviewersDone
      ? "signed_off"
      : selfDone
        ? "self_done"
        : reviewersDone
          ? "manager_done"
          : "not_started";

  await admin
    .from("reviews")
    .update({
      status,
      signed_off_at:
        status === "signed_off"
          ? (review?.signed_off_at ?? new Date().toISOString())
          : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", reviewId);

  // Just finished (and not already visible via an early release): the
  // reviewee can now see their results. A closed cycle already showed them.
  const cyc = review?.cycle as unknown as { status: string } | { status: string }[] | null;
  const cycleStatus = Array.isArray(cyc) ? cyc[0]?.status : cyc?.status;
  if (
    status === "signed_off" &&
    review?.status !== "signed_off" &&
    !review?.released_at &&
    cycleStatus === "open"
  ) {
    await notifyResults(admin, [{ reviewId, ready: false }]);
  }

  return status;
}
