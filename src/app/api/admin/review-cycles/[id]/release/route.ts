import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";
import { notifyResults } from "@/lib/performance/notify";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";

/**
 * HR releases reviewer scores before reviews are complete (e.g. a manager
 * asks for their team's scores mid-cycle). Releasing locks the reviewers'
 * side of each review: their scores are final, anyone who hasn't submitted
 * can't anymore, and pending reviewer extension requests are declined. The
 * reviewee sees the score once their self review is in (lib/performance/release.ts).
 *
 * POST { review_ids: string[] }        specific people
 * POST { primary_reviewer_id: string } everyone this person is primary reviewer for
 * POST { all: true }                   the whole cycle
 * Complete (signed-off) and already-released reviews are left as they are.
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

  const { id: cycleId } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    review_ids?: string[];
    primary_reviewer_id?: string;
    all?: boolean;
  };

  const admin = createAdminClient();
  const { data: cycle } = await admin
    .from("review_cycles")
    .select("status, end_date")
    .eq("id", cycleId)
    .single();
  if (!cycle) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (cycle.status !== "open") {
    return NextResponse.json(
      {
        error:
          cycle.status === "closed"
            ? "This cycle is closed, so every score is already visible."
            : "Open the cycle first.",
      },
      { status: 409 }
    );
  }

  const { data: reviews } = await admin
    .from("reviews")
    .select("id, status, released_at, self_submitted_at, self_due_date, employee:users!reviews_employee_id_fkey(timezone)")
    .eq("cycle_id", cycleId);
  let targets = (reviews ?? []).filter((r) => r.status !== "signed_off" && !r.released_at);

  if (body.all) {
    // whole cycle
  } else if (body.review_ids?.length) {
    const wanted = new Set(body.review_ids);
    targets = targets.filter((r) => wanted.has(r.id));
  } else if (body.primary_reviewer_id) {
    const { data: rows } = await admin
      .from("review_reviewers")
      .select("review_id")
      .eq("reviewer_id", body.primary_reviewer_id)
      .eq("role", "primary")
      .in("review_id", targets.map((r) => r.id).concat(["00000000-0000-0000-0000-000000000000"]));
    const mine = new Set((rows ?? []).map((r) => r.review_id));
    targets = targets.filter((r) => mine.has(r.id));
  } else {
    return NextResponse.json({ error: "Say which reviews to release" }, { status: 400 });
  }
  if (targets.length === 0) {
    return NextResponse.json({ released: 0 });
  }

  const ids = targets.map((r) => r.id);
  const now = new Date().toISOString();
  const { error } = await admin
    .from("reviews")
    .update({ released_at: now, released_by: authUser.id, updated_at: now })
    .in("id", ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Reviewers can't write anymore, so their pending extension requests are moot.
  await admin
    .from("review_extension_requests")
    .update({ status: "declined", decided_by: authUser.id, decided_at: now })
    .in("review_id", ids)
    .eq("part", "reviewer")
    .eq("status", "pending");

  // Each reviewee: visible now if their self review is in (or their own
  // deadline passed), otherwise "ready: submit your self review to see it".
  await notifyResults(
    admin,
    targets.map((r) => {
      const emp = (Array.isArray(r.employee) ? r.employee[0] : r.employee) as { timezone: string | null } | null;
      const selfPast = isPastReviewDeadline(effectiveDueDate(cycle.end_date, r.self_due_date), emp?.timezone);
      return { reviewId: r.id, ready: !r.self_submitted_at && !selfPast };
    })
  );
  return NextResponse.json({ released: ids.length });
}
