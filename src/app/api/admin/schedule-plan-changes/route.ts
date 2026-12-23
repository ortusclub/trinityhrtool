import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/utils";
import { dayBefore } from "@/lib/leave-plan-dates";
import { schedulePlanChanges, type PlanChange, type PlanChangeOutcome } from "@/lib/schedule-plan-changes";

/**
 * Schedule leave plan changes for a future date (e.g. Jan 1 tenure moves).
 * For each row the new plan is assigned with effective_from = the date, and
 * it REPLACES any plan the person is on that grants the same leave type(s)
 * (e.g. a new annual plan ends their current annual plan the day before).
 * Plans for other leave types are left alone. Past cycles keep computing with
 * the old plan; the new one takes over on the day.
 *
 * POST { effective_date, changes: [{ email, current_plan?, new_plan }], dry_run? }
 *   Plan names, case-insensitive. current_plan is optional: if given, it must
 *   be one of the person's plans and is ended too.
 * DELETE { employee_id, effective_date } — undo one person's scheduled change.
 */

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return { error: "Unauthorized", status: 401 } as const;
  const { data: caller } = await supabase.from("users").select("role").eq("id", authUser.id).single();
  if (!caller || !hasRole(caller.role, "hr_admin")) return { error: "Forbidden", status: 403 } as const;
  return { authUser } as const;
}

type Outcome = PlanChangeOutcome;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const date: string = body.effective_date;
  const changes: PlanChange[] = Array.isArray(body.changes) ? body.changes : [];
  const dryRun = body.dry_run === true;
  if (!DATE_RE.test(date ?? "")) return NextResponse.json({ error: "effective_date must be YYYY-MM-DD" }, { status: 400 });
  if (changes.length === 0) return NextResponse.json({ error: "No changes given" }, { status: 400 });
  const admin = createAdminClient();
  const outcomes = await schedulePlanChanges(admin, { date, changes, dryRun, assignedBy: auth.authUser.id });

  const count = (s: Outcome["status"]) => outcomes.filter((o) => o.status === s).length;
  return NextResponse.json({
    effective_date: date,
    dry_run: dryRun,
    scheduled: count("scheduled"),
    would_schedule: count("would_schedule"),
    same_plan: count("same_plan"),
    already_scheduled: count("already_scheduled"),
    errors: count("error"),
    outcomes,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => ({}));
  const { employee_id, effective_date } = body;
  if (!employee_id || !DATE_RE.test(effective_date ?? "")) {
    return NextResponse.json({ error: "employee_id and effective_date are required" }, { status: 400 });
  }
  const admin = createAdminClient();
  const { error: e1 } = await admin
    .from("employee_leave_plans")
    .delete()
    .eq("employee_id", employee_id)
    .eq("effective_from", effective_date);
  if (e1) return NextResponse.json({ error: e1.message }, { status: 500 });
  const { error: e2 } = await admin
    .from("employee_leave_plans")
    .update({ effective_to: null })
    .eq("employee_id", employee_id)
    .eq("effective_to", dayBefore(effective_date));
  if (e2) return NextResponse.json({ error: e2.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
