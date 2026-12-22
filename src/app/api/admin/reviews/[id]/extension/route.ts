import { NextResponse } from "next/server";
import { notifyExtensionDecided } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";

/**
 * HR extends (or clears) one writer's due date directly, no request needed.
 * POST { part: "self", until: "YYYY-MM-DD" | null }
 * POST { part: "reviewer", reviewer_id, until: "YYYY-MM-DD" | null }
 * until = null puts them back on the cycle's due date.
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
  const until = body.until ?? null;
  if (until !== null && !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: review } = await admin
    .from("reviews")
    .select("id, cycle_id, status, released_at")
    .eq("id", id)
    .single();
  if (!review) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (review.status === "signed_off") {
    return NextResponse.json({ error: "This review is signed off" }, { status: 409 });
  }

  if (until) {
    const { data: cyc } = await admin
      .from("review_cycles")
      .select("status")
      .eq("id", review.cycle_id)
      .single();
    if (cyc?.status === "closed") {
      return NextResponse.json(
      { error: "This cycle is closed, so an extension wouldn't unlock anything. Reopen the cycle first." },
      { status: 409 }
      );
    }
  }

  if (body.part === "reviewer" && review.released_at && until) {
    return NextResponse.json(
      { error: "This review's scores were released, so reviewers can't write anymore." },
      { status: 409 }
    );
  }

  let error;
  let requesterId: string | null = null;
  if (body.part === "self") {
    ({ error } = await admin.from("reviews").update({ self_due_date: until }).eq("id", id));
    const { data: r } = await admin.from("reviews").select("employee_id").eq("id", id).single();
    requesterId = r?.employee_id ?? null;
  } else if (body.part === "reviewer" && body.reviewer_id) {
    ({ error } = await admin
      .from("review_reviewers")
      .update({ due_date: until })
      .eq("review_id", id)
      .eq("reviewer_id", body.reviewer_id));
    requesterId = body.reviewer_id;
  } else {
    return NextResponse.json({ error: "part (and reviewer_id for reviewers) required" }, { status: 400 });
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // A direct extension settles any pending request from that writer.
  if (requesterId && until) {
    await admin
      .from("review_extension_requests")
      .update({
        status: "approved",
        approved_until: until,
        decided_by: authUser.id,
        decided_at: new Date().toISOString(),
      })
      .eq("review_id", id)
      .eq("requester_id", requesterId)
      .eq("status", "pending");
  }
  if (requesterId && until && (body.part === "self" || body.part === "reviewer")) {
    await notifyExtensionDecided(admin, {
      reviewId: id,
      writerId: requesterId,
      part: body.part,
      approvedUntil: until,
    });
  }
  return NextResponse.json({ ok: true });
}
