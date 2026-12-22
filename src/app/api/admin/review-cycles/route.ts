import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";

async function requireAdmin() {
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
  return { authUser, caller } as const;
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const body = await request.json().catch(() => ({}));
  const {
    name,
    template_id,
    start_date,
    end_date,
    scope,
    participant_ids,
  } = body;
  if (!name || !template_id || !scope || !start_date || !end_date) {
    return NextResponse.json(
      { error: "name, template_id, scope, start_date, end_date are required" },
      { status: 400 }
    );
  }
  const admin = createAdminClient();
  const { data: cycle, error } = await admin
    .from("review_cycles")
    .insert({
      name,
      template_id,
      start_date,
      end_date,
      scope,
      status: "draft",
      created_by: auth.authUser.id,
    })
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (Array.isArray(participant_ids) && participant_ids.length > 0) {
    const rows = participant_ids.map((employee_id: string) => ({
      cycle_id: cycle.id,
      employee_id,
    }));
    await admin.from("review_cycle_participants").insert(rows);
    // Pre-create the review rows so participants can navigate to them.
    const reviewRows = participant_ids.map((employee_id: string) => ({
      cycle_id: cycle.id,
      employee_id,
    }));
    const { data: reviews } = await admin
      .from("reviews")
      .insert(reviewRows)
      .select("id, employee_id");

    // Each review starts with its PRIMARY reviewer = the person's direct
    // manager right now. Saved on the review, so a later manager change
    // doesn't silently move it; HR changes reviewers on the cycle page.
    const { data: people } = await admin
      .from("users")
      .select("id, manager_id")
      .in("id", participant_ids);
    const managerOf = new Map(
      (people ?? []).map((u) => [u.id, u.manager_id as string | null])
    );
    // HR may have picked different/extra reviewers on the create form.
    const picks = (body.reviewers ?? {}) as Record<
      string,
      { primary?: string | null; additional?: string[] }
    >;
    const reviewerRows: { review_id: string; reviewer_id: string; role: string }[] = [];
    for (const r of reviews ?? []) {
      const pick = picks[r.employee_id];
      const primary =
        pick && pick.primary !== undefined ? pick.primary : managerOf.get(r.employee_id);
      const seen = new Set<string>([r.employee_id]);
      if (primary && !seen.has(primary)) {
        reviewerRows.push({ review_id: r.id, reviewer_id: primary, role: "primary" });
        seen.add(primary);
      }
      for (const a of pick?.additional ?? []) {
        if (seen.has(a)) continue;
        reviewerRows.push({ review_id: r.id, reviewer_id: a, role: "additional" });
        seen.add(a);
      }
    }
    if (reviewerRows.length > 0) {
      const { error: revErr } = await admin.from("review_reviewers").insert(reviewerRows);
      if (revErr) {
        return NextResponse.json({ error: revErr.message }, { status: 500 });
      }
    }
  }

  return NextResponse.json({ ok: true, cycle });
}
