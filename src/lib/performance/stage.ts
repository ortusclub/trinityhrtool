import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReviewCycleStatus } from "@/types/database";
import { isPastReviewDeadline } from "@/lib/performance/deadline";
import { fetchAllRows } from "@/lib/supabase/paginate";

/**
 * The stage HR sees for a cycle. "locked" isn't stored: it's an open cycle
 * whose due date has passed for everyone in it. Each person's own review
 * locks at 23:59 on the due date in THEIR timezone (see deadline.ts); the
 * cycle shows Locked once that moment has passed in every participant's
 * timezone. Only people on an extension can still write; HR closes it.
 */
export type CycleStage = ReviewCycleStatus | "locked";

export function cycleStage(
  cycle: { status: ReviewCycleStatus; end_date: string },
  timezones: (string | null | undefined)[],
  now: Date = new Date()
): CycleStage {
  if (cycle.status !== "open") return cycle.status;
  const tzs = timezones.length > 0 ? timezones : [null];
  return tzs.every((tz) => isPastReviewDeadline(cycle.end_date, tz, now)) ? "locked" : "open";
}

export const STAGE_LABEL: Record<CycleStage, string> = {
  draft: "Draft",
  open: "Open",
  locked: "Locked",
  closed: "Closed",
};

export const STAGE_STYLE: Record<CycleStage, string> = {
  draft: "bg-gray-100 text-gray-600",
  open: "bg-amber-100 text-amber-800",
  locked: "bg-violet-100 text-violet-800",
  closed: "bg-emerald-100 text-emerald-800",
};

/** Distinct timezones of everyone (reviewees + reviewers) in each cycle. */
export async function participantTimezones(
  admin: SupabaseClient,
  cycleIds: string[]
): Promise<Map<string, string[]>> {
  const out = new Map<string, Set<string>>();
  if (cycleIds.length === 0) return new Map();
  const add = (cycleId: string, tz: string | null | undefined) => {
    const set = out.get(cycleId) ?? new Set<string>();
    set.add(tz || "Asia/Manila");
    out.set(cycleId, set);
  };
  type Tz = { timezone: string | null } | { timezone: string | null }[] | null;
  const tzOf = (u: Tz) => (Array.isArray(u) ? u[0]?.timezone : u?.timezone);

  const reviews = await fetchAllRows<{ id: string; cycle_id: string; employee: Tz }>((from, to) =>
    admin
      .from("reviews")
      .select("id, cycle_id, employee:users!reviews_employee_id_fkey(timezone)")
      .in("cycle_id", cycleIds)
      .order("id")
      .range(from, to)
  );
  const cycleOfReview = new Map<string, string>();
  for (const r of reviews) {
    cycleOfReview.set(r.id, r.cycle_id);
    add(r.cycle_id, tzOf(r.employee));
  }
  const reviewIds = reviews.map((r) => r.id);
  for (let i = 0; i < reviewIds.length; i += 200) {
    const { data } = await admin
      .from("review_reviewers")
      .select("review_id, reviewer:users!review_reviewers_reviewer_id_fkey(timezone)")
      .in("review_id", reviewIds.slice(i, i + 200));
    for (const rr of (data ?? []) as unknown as { review_id: string; reviewer: Tz }[]) {
      const cid = cycleOfReview.get(rr.review_id);
      if (cid) add(cid, tzOf(rr.reviewer));
    }
  }
  return new Map(Array.from(out, ([k, v]) => [k, Array.from(v)]));
}
