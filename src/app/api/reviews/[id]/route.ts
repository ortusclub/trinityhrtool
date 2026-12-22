import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ReviewResponses } from "@/types/database";
import { recomputeReviewStatus } from "@/lib/performance/reviewers";
import { missingRequired } from "@/lib/performance/template";
import type { ReviewSection } from "@/types/database";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";

type Body = {
  /** "self" = the reviewee; "reviewer" = an assigned (primary/additional) reviewer. */
  kind: "self" | "reviewer";
  responses: ReviewResponses;
  submit?: boolean;
};

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { data: caller } = await supabase
    .from("users")
    .select("role, timezone")
    .eq("id", authUser.id)
    .single();
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: review } = await admin
    .from("reviews")
    .select("id, cycle_id, employee_id, status, self_due_date, self_submitted_at, released_at")
    .eq("id", id)
    .single();
  if (!review) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // Writable only while the cycle is open and before the due date has ended
  // on the WRITER's clock (each person gets the whole due date locally).
  const { data: cycle } = await admin
    .from("review_cycles")
    .select("status, end_date, template_id")
    .eq("id", review.cycle_id)
    .single();
  if (!cycle || cycle.status !== "open") {
    return NextResponse.json({ error: "This review cycle isn't open" }, { status: 409 });
  }
  if (review.status === "signed_off") {
    return NextResponse.json(
      { error: "Review is signed off and locked" },
      { status: 409 }
    );
  }

  const isSelf = review.employee_id === authUser.id;

  // Only reviewers currently ASSIGNED to this review write the reviewer side.
  // Reviews are confidential to the reviewee + assigned reviewers.
  const { data: myReviewerRow } = await admin
    .from("review_reviewers")
    .select("id, due_date, submitted_at")
    .eq("review_id", id)
    .eq("reviewer_id", authUser.id)
    .maybeSingle();

  const body = (await request.json().catch(() => ({}))) as Body;
  if (!body.kind || !body.responses) {
    return NextResponse.json(
      { error: "kind and responses are required" },
      { status: 400 }
    );
  }
  if (body.kind === "self" && !isSelf) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (body.kind === "reviewer" && !myReviewerRow) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (body.kind === "reviewer" && review.released_at) {
    return NextResponse.json(
      { error: "HR has released this review, so the reviewer scores are final." },
      { status: 409 }
    );
  }

  // Submitting locks the writer's own answers; HR can return them for changes.
  if (body.kind === "self" ? review.self_submitted_at : myReviewerRow?.submitted_at) {
    return NextResponse.json(
      { error: "You've already submitted this. Ask HR to return it if you need to make changes." },
      { status: 409 }
    );
  }

  // Each writer has their own deadline (extension or the cycle's), ending at
  // 23:59 on that date in the WRITER's timezone.
  const due = effectiveDueDate(
    cycle.end_date,
    body.kind === "self" ? review.self_due_date : myReviewerRow?.due_date
  );
  if (isPastReviewDeadline(due, caller.timezone)) {
    return NextResponse.json(
      { error: "The due date for this review has passed. You can request an extension." },
      { status: 409 }
    );
  }

  // Submitting requires every required question in this writer's sections.
  if (body.submit && cycle.template_id) {
    const { data: tpl } = await admin
      .from("review_form_templates")
      .select("sections")
      .eq("id", cycle.template_id)
      .single();
    const missing = missingRequired(
      ((tpl?.sections ?? []) as ReviewSection[]),
      body.kind,
      body.responses
    );
    if (missing.length > 0) {
      return NextResponse.json(
        { error: `Answer the required questions first (${missing.length} left)` },
        { status: 400 }
      );
    }
  }

  const now = new Date().toISOString();
  if (body.kind === "self") {
    const { error } = await admin
      .from("reviews")
      .update({
        self_responses: body.responses,
        ...(body.submit ? { self_submitted_at: now } : {}),
        updated_at: now,
      })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await admin
      .from("review_reviewers")
      .update({
        responses: body.responses,
        ...(body.submit ? { submitted_at: now } : {}),
        updated_at: now,
      })
      .eq("id", myReviewerRow!.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (body.submit) await recomputeReviewStatus(admin, id);
  return NextResponse.json({ ok: true });
}
