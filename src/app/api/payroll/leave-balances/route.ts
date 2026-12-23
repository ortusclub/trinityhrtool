import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeLeaveBalances } from "@/lib/reports/leave-balances";
import { failed, payrollAdmin } from "../auth";

// GET → { balances: [{ email, allocated, used, remaining, cycleStart }] }
// Each employee's Annual Leave (leavers included, for final pay) for the current cycle, from the same
// ledger as their dashboard (approved leave only; pending is not counted).
export async function GET() {
  const admin = await payrollAdmin();
  if (admin instanceof NextResponse) return admin;
  try {
    const rows = await computeLeaveBalances(createAdminClient(), { includeInactive: true });
    const balances = rows
      .filter((r) => r.leave_type === "annual" && r.employee_email)
      .map((r) => ({
        email: r.employee_email.trim().toLowerCase(),
        allocated: r.allocated_days,
        used: r.used_days,
        // Floored at 0 as before, so the payroll app's feed is unchanged.
        remaining: Math.max(0, r.remaining_days),
        cycleStart: r.renewal_start,
      }));
    return NextResponse.json({ balances });
  } catch (e) {
    return failed(e);
  }
}
