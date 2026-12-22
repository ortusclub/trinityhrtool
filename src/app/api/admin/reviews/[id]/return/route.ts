import { NextResponse } from "next/server";
import { notifyReturned } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";
import { effectiveDueDate, isPastReviewDeadline, todayIn } from "@/lib/performance/deadline";
import { recomputeReviewStatus } from "@/lib/performance/reviewers";

/**
 * HR returns one writer's SUBMITTED answers to draft so they can change and
 * resubmit. Their answers are kept. Works after sign-off too (the review goes
 * back to in progress). Every unlock has a date: if the writer is already
 * past their deadline, `until` (a new due date, today or later on their
 * clock) is required.
 *
 * POST { part: "self", until?: "YYYY-MM-DD" }
 * POST { part: "reviewer", reviewer_id, until?: "YYYY-MM-DD" }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: caller } = await supabase
    .from("users")
    .select("role")
    .eq("id", authUser.id)
    .single();
  if (!caller || !canManagePerformance(caller.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    part?: "self" | "reviewer";
    reviewer_id?: string;
    until?: string | null;
  };
  const until = body.until || null;
  if (until !== null && !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: review } = await admin
    .from("reviews")
    .select("id, cycle_id, employee_id, self_submitted_at, self_due_date, released_at")
    .eq("id", id)
    .single();
  if (!review) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: cycle } = await admin
    .from("review_cycles")
    .select("status, end_date")
    .eq("id", review.cycle_id)
    .single();
  if (!cycle || cycle.status !== "open") {
    return NextResponse.json(
      { error: "This cycle isn't open. Reopen it first, then return the review." },
      { status: 409 }
    );
  }

  // The writer: who they are, whether they've submitted, their current due date.
  let writerId: string;
  let submitted: boolean;
  let extendedTo: string | null;
  if (body.part === "self") {
    writerId = review.employee_id;
    submitted = !!review.self_submitted_at;
    extendedTo = review.self_due_date;
  } else if (body.part === "reviewer" && body.reviewer_id) {
    if (review.released_at) {
      return NextResponse.json(
        { error: "This review's scores were released, so they're final." },
        { status: 409 }
      );
    }
    const { data: row } = await admin
      .from("review_reviewers")
      .select("submitted_at, due_date")
      .eq("review_id", id)
      .eq("reviewer_id", body.reviewer_id)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Not a reviewer on this review" }, { status: 404 });
    writerId = body.reviewer_id;
    submitted = !!row.submitted_at;
    extendedTo = row.due_date;
  } else {
    return NextResponse.json({ error: "part (and reviewer_id for reviewers) required" }, { status: 400 });
  }
  if (!submitted) {
    return NextResponse.json({ error: "They haven't submitted yet" }, { status: 409 });
  }

  const { data: writer } = await admin.from("users").select("timezone").eq("id", writerId).single();
  const pastDue = isPastReviewDeadline(effectiveDueDate(cycle.end_date, extendedTo), writer?.timezone);
  if (pastDue && !until) {
    return NextResponse.json(
      { error: "Their deadline has passed. Pick a new due date so they can make changes." },
      { status: 400 }
    );
  }
  if (until && until < todayIn(writer?.timezone)) {
    return NextResponse.json({ error: "Pick today or a later date" }, { status: 400 });
  }

  const now = new Date().toISOString();
  const { error } =
    body.part === "self"
      ? await admin
          .from("reviews")
          .update({ self_submitted_at: null, ...(until ? { self_due_date: until } : {}), updated_at: now })
          .eq("id", id)
      : await admin
          .from("review_reviewers")
          .update({ submitted_at: null, ...(until ? { due_date: until } : {}), updated_at: now })
          .eq("review_id", id)
          .eq("reviewer_id", writerId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recomputeReviewStatus(admin, id);
  await notifyReturned(admin, {
    reviewId: id,
    writerId,
    part: body.part,
    due: until ?? effectiveDueDate(cycle.end_date, extendedTo),
  });
  return NextResponse.json({ ok: true });
}
