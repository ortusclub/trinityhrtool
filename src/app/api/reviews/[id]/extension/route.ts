import { NextResponse } from "next/server";
import { notifyExtensionRequested } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { effectiveDueDate, todayIn } from "@/lib/performance/deadline";

/**
 * POST { requested_until: "YYYY-MM-DD", reason?: string }
 * The reviewee (self review) or an assigned reviewer (their review) asks HR
 * for more time. Each writer requests separately; one pending request each.
 * HR decides on the cycle page (/api/admin/extension-requests/[id]).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: review } = await admin
    .from("reviews")
    .select("id, cycle_id, employee_id, status, self_due_date, self_submitted_at, released_at")
    .eq("id", id)
    .single();
  if (!review) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: cycle } = await admin
    .from("review_cycles")
    .select("status, end_date")
    .eq("id", review.cycle_id)
    .single();
  if (!cycle || cycle.status !== "open" || review.status === "signed_off") {
    return NextResponse.json({ error: "This review isn't open" }, { status: 409 });
  }

  // Which part is the caller writing?
  let part: "self" | "reviewer";
  let currentDue: string;
  if (review.employee_id === authUser.id) {
    if (review.self_submitted_at) {
      return NextResponse.json({ error: "You've already submitted your self review" }, { status: 409 });
    }
    part = "self";
    currentDue = effectiveDueDate(cycle.end_date, review.self_due_date);
  } else {
    const { data: row } = await admin
      .from("review_reviewers")
      .select("due_date, submitted_at")
      .eq("review_id", id)
      .eq("reviewer_id", authUser.id)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (review.released_at) {
      return NextResponse.json(
        { error: "HR has released this review, so the reviewer scores are final." },
        { status: 409 }
      );
    }
    if (row.submitted_at) {
      return NextResponse.json({ error: "You've already submitted your review" }, { status: 409 });
    }
    part = "reviewer";
    currentDue = effectiveDueDate(cycle.end_date, row.due_date);
  }

  const body = (await request.json().catch(() => ({}))) as {
    requested_until?: string;
    reason?: string;
  };
  const until = body.requested_until ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    return NextResponse.json({ error: "Pick the date you need until" }, { status: 400 });
  }
  // No dates already over on the requester's own clock: approving one would
  // unlock nothing.
  const { data: me } = await admin
    .from("users")
    .select("timezone")
    .eq("id", authUser.id)
    .single();
  if (until < todayIn(me?.timezone)) {
    return NextResponse.json(
      { error: "Pick today or a later date" },
      { status: 400 }
    );
  }
  if (until <= currentDue) {
    return NextResponse.json(
      { error: "The new date has to be after your current due date" },
      { status: 400 }
    );
  }

  const { error } = await admin.from("review_extension_requests").insert({
    review_id: id,
    requester_id: authUser.id,
    part,
    requested_until: until,
    reason: body.reason?.trim() || null,
  });
  if (error) {
    const pending = error.code === "23505";
    return NextResponse.json(
      { error: pending ? "You already have an extension request waiting for HR" : error.message },
      { status: pending ? 409 : 500 }
    );
  }
  await notifyExtensionRequested(admin, {
    reviewId: id,
    requesterId: authUser.id,
    part,
    until,
    reason: body.reason?.trim() || null,
  });
  return NextResponse.json({ ok: true });
}
