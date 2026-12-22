import { NextResponse } from "next/server";
import { notifyExtensionDecided } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";

/**
 * HR decides an extension request (cycle page in Performance → Manage).
 * PATCH { action: "approve", until?: "YYYY-MM-DD" }  approve (optionally a different date)
 * PATCH { action: "decline" }
 * Approving sets that writer's own due date: reviews.self_due_date for the
 * reviewee, review_reviewers.due_date for a reviewer.
 */
export async function PATCH(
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
  const admin = createAdminClient();
  const { data: req } = await admin
    .from("review_extension_requests")
    .select("id, review_id, requester_id, part, requested_until, status")
    .eq("id", id)
    .single();
  if (!req) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (req.status !== "pending") {
    return NextResponse.json({ error: "This request has already been decided" }, { status: 409 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: "approve" | "decline";
    until?: string;
  };
  const now = new Date().toISOString();

  if (body.action === "decline") {
    await admin
      .from("review_extension_requests")
      .update({ status: "declined", decided_by: authUser.id, decided_at: now })
      .eq("id", id);
    await notifyExtensionDecided(admin, {
      reviewId: req.review_id,
      writerId: req.requester_id,
      part: req.part,
      approvedUntil: null,
    });
    return NextResponse.json({ ok: true });
  }
  if (body.action !== "approve") {
    return NextResponse.json({ error: "action must be approve or decline" }, { status: 400 });
  }

  const until = body.until || req.requested_until;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  const { data: rv } = await admin
    .from("reviews")
    .select("released_at, cycle:review_cycles(status)")
    .eq("id", req.review_id)
    .single();
  const cyc = rv?.cycle as unknown as { status: string } | { status: string }[] | null;
  if ((Array.isArray(cyc) ? cyc[0]?.status : cyc?.status) === "closed") {
    return NextResponse.json(
      { error: "This cycle is closed, so an extension wouldn't unlock anything. Reopen the cycle first." },
      { status: 409 }
    );
  }
  if (req.part === "reviewer") {
    if (rv?.released_at) {
      return NextResponse.json(
        { error: "This review's scores were released, so reviewers can't write anymore." },
        { status: 409 }
      );
    }
  }

  const { error: setErr } =
    req.part === "self"
      ? await admin.from("reviews").update({ self_due_date: until }).eq("id", req.review_id)
      : await admin
          .from("review_reviewers")
          .update({ due_date: until })
          .eq("review_id", req.review_id)
          .eq("reviewer_id", req.requester_id);
  if (setErr) return NextResponse.json({ error: setErr.message }, { status: 500 });

  await admin
    .from("review_extension_requests")
    .update({ status: "approved", approved_until: until, decided_by: authUser.id, decided_at: now })
    .eq("id", id);
  await notifyExtensionDecided(admin, {
    reviewId: req.review_id,
    writerId: req.requester_id,
    part: req.part,
    approvedUntil: until,
  });
  return NextResponse.json({ ok: true });
}
