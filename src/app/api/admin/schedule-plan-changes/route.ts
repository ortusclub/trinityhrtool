/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/utils";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { dayBefore, planActiveOn } from "@/lib/leave-plan-dates";

/**
 * Schedule leave plan changes for a future date (e.g. Jan 1 tenure moves).
 * For each row: the current plan's assignment gets effective_to = the day
 * before, and the new plan is assigned with effective_from = the date. Past
 * cycles keep computing with the old plan; the new one takes over on the day.
 *
 * POST { effective_date, changes: [{ email, current_plan?, new_plan }], dry_run? }
 *   current_plan / new_plan are plan names (case-insensitive). Leave
 *   current_plan blank to only add a plan from the date.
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

type Change = { email?: string; current_plan?: string; new_plan?: string };
type Outcome = {
  email: string;
  employee: string;
  current_plan: string;
  new_plan: string;
  status: "scheduled" | "would_schedule" | "same_plan" | "already_scheduled" | "error";
  message?: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const date: string = body.effective_date;
  const changes: Change[] = Array.isArray(body.changes) ? body.changes : [];
  const dryRun = body.dry_run === true;
  if (!DATE_RE.test(date ?? "")) return NextResponse.json({ error: "effective_date must be YYYY-MM-DD" }, { status: 400 });
  if (changes.length === 0) return NextResponse.json({ error: "No changes given" }, { status: 400 });
  const before = dayBefore(date);

  const admin = createAdminClient();
  const [{ data: plans }, users, assignments] = await Promise.all([
    admin.from("leave_plans").select("id, name"),
    fetchAllRows((f, t) => admin.from("users").select("id, email, full_name").order("id").range(f, t)),
    fetchAllRows((f, t) =>
      admin
        .from("employee_leave_plans")
        .select("id, employee_id, plan_id, effective_from, effective_to")
        .order("id")
        .range(f, t)
    ),
  ]);
  const planByName = new Map((plans ?? []).map((p) => [p.name.trim().toLowerCase(), p]));
  const planName = new Map((plans ?? []).map((p) => [p.id, p.name]));
  const userByEmail = new Map((users as any[]).map((u) => [String(u.email).toLowerCase(), u]));

  const outcomes: Outcome[] = [];
  for (const c of changes) {
    const email = (c.email ?? "").trim().toLowerCase();
    const curName = (c.current_plan ?? "").trim();
    const newName = (c.new_plan ?? "").trim();
    const out: Outcome = { email, employee: "", current_plan: curName, new_plan: newName, status: "error" };
    outcomes.push(out);

    const user = userByEmail.get(email);
    if (!user) { out.message = "No employee with this email"; continue; }
    out.employee = user.full_name;
    const newPlan = planByName.get(newName.toLowerCase());
    if (!newPlan) { out.message = `Unknown plan "${newName}"`; continue; }
    const mine = (assignments as any[]).filter((a) => a.employee_id === user.id);

    let curRow: any = null;
    if (curName) {
      const curPlan = planByName.get(curName.toLowerCase());
      if (!curPlan) { out.message = `Unknown plan "${curName}"`; continue; }
      if (curPlan.id === newPlan.id) { out.status = "same_plan"; continue; }
      curRow = mine.find((a) => a.plan_id === curPlan.id && planActiveOn(a, before));
      if (!curRow) {
        const onNow = mine.filter((a) => planActiveOn(a, before)).map((a) => planName.get(a.plan_id)).join(", ");
        out.message = `Not on "${curName}" on ${before}${onNow ? ` (on: ${onNow})` : ""}`;
        continue;
      }
    }
    if (mine.some((a) => a.plan_id === newPlan.id && a.effective_from === date)) {
      out.status = "already_scheduled";
      continue;
    }
    if (mine.some((a) => a.plan_id === newPlan.id && planActiveOn(a, date))) {
      out.message = `Already on "${newName}" on ${date}`;
      continue;
    }
    if (dryRun) { out.status = "would_schedule"; continue; }

    if (curRow) {
      const { error } = await admin.from("employee_leave_plans").update({ effective_to: before }).eq("id", curRow.id);
      if (error) { out.message = error.message; continue; }
    }
    const { error } = await admin.from("employee_leave_plans").insert({
      employee_id: user.id,
      plan_id: newPlan.id,
      effective_from: date,
      assigned_by: auth.authUser.id,
    });
    if (error) {
      // Roll back the end date so the person isn't left without a plan.
      if (curRow) await admin.from("employee_leave_plans").update({ effective_to: curRow.effective_to }).eq("id", curRow.id);
      out.message = /duplicate|unique/i.test(error.message)
        ? `Already has "${newName}" on record (an earlier assignment) — change it by hand`
        : error.message;
      continue;
    }
    out.status = "scheduled";
  }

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
