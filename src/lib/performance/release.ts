import type { ReviewCycleStatus, ReviewStatus } from "@/types/database";

/**
 * When the REVIEWEE can see the reviewers' scores and answers:
 *  - "visible": the review is complete (self + every reviewer submitted),
 *    or HR closed the cycle, or HR released it and the reviewee has
 *    submitted their self review (or their own deadline has passed).
 *  - "ready":   HR released it but the self review isn't in yet. The score
 *    is locked in and shows the moment they submit.
 *  - "hidden":  otherwise.
 * The self review always comes first, so the reviewee never sees a score
 * before writing their own assessment.
 */
export type ScoreVisibility = "visible" | "ready" | "hidden";

export function scoreVisibility(r: {
  status: ReviewStatus;
  released_at: string | null;
  self_submitted_at: string | null;
  selfPastDue: boolean;
  cycleStatus: ReviewCycleStatus;
}): ScoreVisibility {
  if (r.status === "signed_off" || r.cycleStatus === "closed") return "visible";
  if (r.released_at) return r.self_submitted_at || r.selfPastDue ? "visible" : "ready";
  return "hidden";
}

/** Reviewers can't write once HR has released the review (their scores are final). */
export const reviewerSideLocked = (r: { status: ReviewStatus; released_at: string | null }) =>
  r.status === "signed_off" || !!r.released_at;
