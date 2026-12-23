/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { dayBefore, planActiveOn } from "@/lib/leave-plan-dates";

export type PlanChange = { email?: string; current_plan?: string; new_plan?: string; effective_date?: string };

const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const pad = (n: number) => String(n).padStart(2, "0");
/**
 * A date from a CSV cell as YYYY-MM-DD, or null. Accepts 2027-01-01,
 * 2027/01/01, 1/1/2027 (month first, as Excel saves it) and month names
 * ("Jan 1, 2027", "1 Jan 2027", "1-Jan-27").
 */
export function parseCsvDate(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  let y = 0, m = 0, d = 0, x: RegExpMatchArray | null;
  if ((x = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) [m, d, y] = [+x[1], +x[2], +x[3]];
  else if ((x = v.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{2,4})$/i))) [m, d, y] = [MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[2], +x[3]];
  else if ((x = v.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?[\s,-]+(\d{2,4})$/i))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].toLowerCase()) + 1, +x[3]];
  else return null;
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || m > 12 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
export type PlanChangeOutcome = {
  email: string;
  employee: string;
  current_plan: string;
  new_plan: string;
  status: "scheduled" | "would_schedule" | "same_plan" | "already_scheduled" | "error";
  message?: string;
  /** Plans this change ends (same leave type as the new plan). */
  replaces?: string;
  /** The date this row takes effect. */
  effective_date?: string;
};

/**
 * Schedule leave plan changes from `date`. Each new plan REPLACES the
 * person's plans that grant the same leave type(s) — those end the day
 * before — and leaves plans for other leave types alone. dryRun = preview
 * only, no writes.
 */
export async function schedulePlanChanges(
  admin: SupabaseClient,
  { date: defaultDate, changes, dryRun, assignedBy }: { date: string; changes: PlanChange[]; dryRun: boolean; assignedBy: string | null }
): Promise<PlanChangeOutcome[]> {

  const [{ data: plans }, { data: allocs }, users, assignments] = await Promise.all([
    admin.from("leave_plans").select("id, name"),
    admin.from("leave_plan_allocations").select("plan_id, leave_type"),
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
  const typesOf = (planId: string) =>
    new Set((allocs ?? []).filter((a) => a.plan_id === planId).map((a) => a.leave_type));

  const outcomes: PlanChangeOutcome[] = [];
  for (const c of changes) {
    const email = (c.email ?? "").trim().toLowerCase();
    const curName = (c.current_plan ?? "").trim();
    const newName = (c.new_plan ?? "").trim();
    const out: PlanChangeOutcome = { email, employee: "", current_plan: curName, new_plan: newName, status: "error" };
    outcomes.push(out);

    // Per-row date from the CSV, else the date chosen on the page.
    const rowDate = (c.effective_date ?? "").trim();
    const date = rowDate ? parseCsvDate(rowDate) : defaultDate;
    if (!date) { out.message = `Can't read the date "${rowDate}" (use e.g. 2027-01-01)`; continue; }
    out.effective_date = date;
    const before = dayBefore(date);

    const user = userByEmail.get(email);
    if (!user) { out.message = "No employee with this email"; continue; }
    out.employee = user.full_name;
    const newPlan = planByName.get(newName.toLowerCase());
    if (!newPlan) { out.message = `Unknown plan "${newName}"`; continue; }
    const mine = (assignments as any[]).filter((a) => a.employee_id === user.id);

    const activeBefore = mine.filter((a) => planActiveOn(a, before));
    // Plans to end: any current plan granting the same leave type(s) as the
    // new plan, plus current_plan if named.
    const newTypes = typesOf(newPlan.id);
    const toEnd = activeBefore.filter(
      (a) => a.plan_id !== newPlan.id && [...typesOf(a.plan_id)].some((t) => newTypes.has(t))
    );
    if (curName) {
      const curPlan = planByName.get(curName.toLowerCase());
      if (!curPlan) { out.message = `Unknown plan "${curName}"`; continue; }
      if (curPlan.id === newPlan.id) { out.status = "same_plan"; continue; }
      const curRow = activeBefore.find((a) => a.plan_id === curPlan.id);
      if (!curRow) {
        const onNow = activeBefore.map((a) => planName.get(a.plan_id)).join(", ");
        out.message = `Not on "${curName}" on ${before}${onNow ? ` (on: ${onNow})` : ""}`;
        continue;
      }
      if (!toEnd.includes(curRow)) toEnd.push(curRow);
    }
    out.replaces = toEnd.map((a) => planName.get(a.plan_id) ?? "?").join(", ");
    if (!curName) out.current_plan = out.replaces;

    if (mine.some((a) => a.plan_id === newPlan.id && a.effective_from === date)) {
      out.status = "already_scheduled";
      continue;
    }
    if (activeBefore.some((a) => a.plan_id === newPlan.id) && toEnd.length === 0) {
      out.status = "same_plan";
      continue;
    }
    if (mine.some((a) => a.plan_id === newPlan.id && planActiveOn(a, date))) {
      out.message = `Already on "${newName}" on ${date}`;
      continue;
    }
    if (dryRun) { out.status = "would_schedule"; continue; }

    let failed = "";
    const ended: any[] = [];
    for (const row of toEnd) {
      const { error } = await admin.from("employee_leave_plans").update({ effective_to: before }).eq("id", row.id);
      if (error) { failed = error.message; break; }
      ended.push(row);
    }
    if (!failed) {
      const { error } = await admin.from("employee_leave_plans").insert({
        employee_id: user.id,
        plan_id: newPlan.id,
        effective_from: date,
        assigned_by: assignedBy,
      });
      if (error) {
        failed = /duplicate|unique/i.test(error.message)
          ? `Already has "${newName}" on record (an earlier assignment) — change it by hand`
          : error.message;
      }
    }
    if (failed) {
      // Put the end dates back so nobody is left without a plan.
      for (const row of ended) {
        await admin.from("employee_leave_plans").update({ effective_to: row.effective_to }).eq("id", row.id);
      }
      out.message = failed;
      continue;
    }
    out.status = "scheduled";
  }

  return outcomes;
}
