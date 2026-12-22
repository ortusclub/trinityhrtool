import { NextResponse } from "next/server";
import { notifyTasksAssigned } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";
import { recomputeReviewStatus } from "@/lib/performance/reviewers";

/**
 * HR manages who reviews someone (Performance → Manage → cycle page):
 *   POST   { reviewer_id, role: "primary" }    set / replace the primary reviewer
 *   POST   { reviewer_id, role: "additional" } add an additional reviewer
 *   DELETE ?reviewer_id=…                      remove a reviewer
 *
 * A reviewer who is replaced or removed loses access to the review entirely,
 * including anything they wrote (their row is deleted). HR never sees review
 * contents through this route: it only moves assignments.
 */
async function requireManager() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return { error: "Unauthorized", status: 401 } as const;
  const { data: caller } = await supabase
    .from("users")
    .select("role")
    .eq("id", authUser.id)
    .single();
  if (!caller || !canManagePerformance(caller.role)) {
    return { error: "Forbidden", status: 403 } as const;
  }
  return { authUser } as const;
}

async function loadEditableReview(
  admin: ReturnType<typeof createAdminClient>,
  id: string
) {
  const { data: review } = await admin
    .from("reviews")
    .select("id, employee_id, status")
    .eq("id", id)
    .single();
  if (!review) return { error: "Review not found", status: 404 } as const;
  if (review.status === "signed_off") {
    return { error: "This review is signed off, so its reviewers can't change", status: 409 } as const;
  }
  return { review } as const;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const admin = createAdminClient();
  const loaded = await loadEditableReview(admin, id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const body = (await request.json().catch(() => ({}))) as {
    reviewer_id?: string;
    role?: "primary" | "additional";
  };
  if (!body.reviewer_id || (body.role !== "primary" && body.role !== "additional")) {
    return NextResponse.json({ error: "reviewer_id and role are required" }, { status: 400 });
  }
  if (body.reviewer_id === loaded.review.employee_id) {
    return NextResponse.json({ error: "Someone can't review themselves" }, { status: 400 });
  }

  const { data: existing } = await admin
    .from("review_reviewers")
    .select("id, reviewer_id, role")
    .eq("review_id", id);
  const rows = existing ?? [];
  const already = rows.find((r) => r.reviewer_id === body.reviewer_id);

  if (body.role === "additional") {
    if (already) {
      return NextResponse.json({ error: "They're already reviewing this person" }, { status: 409 });
    }
    const { error } = await admin
      .from("review_reviewers")
      .insert({ review_id: id, reviewer_id: body.reviewer_id, role: "additional" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const currentPrimary = rows.find((r) => r.role === "primary");
    if (currentPrimary?.reviewer_id === body.reviewer_id) {
      return NextResponse.json({ ok: true });
    }
    // Old primary loses access entirely.
    if (currentPrimary) {
      await admin.from("review_reviewers").delete().eq("id", currentPrimary.id);
    }
    if (already) {
      // Promote an existing additional reviewer, keeping what they've written.
      const { error } = await admin
        .from("review_reviewers")
        .update({ role: "primary", updated_at: new Date().toISOString() })
        .eq("id", already.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else {
      const { error } = await admin
        .from("review_reviewers")
        .insert({ review_id: id, reviewer_id: body.reviewer_id, role: "primary" });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  await recomputeReviewStatus(admin, id);
  const { data: cyc } = await admin
    .from("reviews")
    .select("cycle:review_cycles(status)")
    .eq("id", id)
    .single();
  const cs = cyc?.cycle as unknown as { status: string } | { status: string }[] | null;
  if ((Array.isArray(cs) ? cs[0]?.status : cs?.status) === "open") {
    await notifyTasksAssigned(admin, [id], [body.reviewer_id]);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const admin = createAdminClient();
  const loaded = await loadEditableReview(admin, id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const reviewerId = new URL(request.url).searchParams.get("reviewer_id");
  if (!reviewerId) return NextResponse.json({ error: "reviewer_id is required" }, { status: 400 });

  const { error } = await admin
    .from("review_reviewers")
    .delete()
    .eq("review_id", id)
    .eq("reviewer_id", reviewerId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recomputeReviewStatus(admin, id);
  return NextResponse.json({ ok: true });
}
