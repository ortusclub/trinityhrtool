import type { SupabaseClient } from "@supabase/supabase-js";
import { computeLeaveBalances } from "@/lib/reports/leave-balances";
import { buildHolidaySet, countLeaveDays, countLeaveDaysInCycle } from "@/lib/leave-days";
import { getCycleEnd } from "@/lib/leave-proration";
import { LEAVE_TYPE_LABELS } from "@/lib/constants";

// Leave types that can never go below zero. Going over on these means the
// wrong type was picked (usually it should be Annual), not unpaid leave.
export { CAPPED_LEAVE_TYPES } from "@/lib/constants";
import { CAPPED_LEAVE_TYPES } from "@/lib/constants";
import { syncLeaveTypes } from "@/lib/leave-types-registry";

export type CapCheck =
  | { ok: true }
  | { ok: false; remaining: number; requestDays: number; label: string; message: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Would this request take a capped leave type below zero? Uses the same
 * balance as the company report (approved leave only), so call it before
 * filing or approving — a pending request isn't counted yet.
 */
export async function checkCappedLeave(
  admin: SupabaseClient,
  req: { employee_id: string; leave_type: string; start_date: string; end_date: string | null; leave_duration: string | null },
  // Set when checking an existing PENDING request (i.e. approving it): it's
  // already among the held days, so don't count it twice.
  { isPendingItself = false }: { isPendingItself?: boolean } = {}
): Promise<CapCheck> {
  await syncLeaveTypes(admin);
  if (!CAPPED_LEAVE_TYPES.includes(req.leave_type)) return { ok: true };
  const half = req.leave_duration === "half_day";
  const end = half ? req.start_date : req.end_date || req.start_date;

  const [rows, { data: emp }] = await Promise.all([
    computeLeaveBalances(admin),
    admin.from("users").select("holiday_country").eq("id", req.employee_id).maybeSingle(),
  ]);
  const row = rows.find((x) => x.employee_id === req.employee_id && x.leave_type === req.leave_type);
  const balance = row ? r2(row.allocated_days - row.used_days) : 0;
  const held = row?.pending_days ?? 0;

  const { data: hol } = emp?.holiday_country
    ? await admin.from("holidays").select("date, is_recurring").eq("country", emp.holiday_country)
    : { data: [] };
  const y = Number(req.start_date.slice(0, 4));
  const holidays = buildHolidaySet(hol ?? [], `${y - 1}-01-01`, `${y + 2}-12-31`);
  // Anniversary renews each cycle, so only this cycle's part draws on today's
  // balance. CTO and Birthday are credits with no renewal: every day counts.
  const leave = { start_date: req.start_date, end_date: end, leave_duration: req.leave_duration };
  const cycleStart = row?.renewal_start ?? `${y}-01-01`;
  const requestDays = r2(
    req.leave_type === "anniversary"
      ? countLeaveDaysInCycle(leave, holidays, cycleStart, getCycleEnd(cycleStart))
      : half
        ? 0.5
        : countLeaveDays(req.start_date, end, holidays)
  );
  // Other pending requests are held against the balance, like a bank's
  // pending transactions.
  const otherHeld = isPendingItself ? Math.max(0, held - requestDays) : held;
  const remaining = r2(balance - otherHeld);
  if (requestDays <= remaining + 1e-9) return { ok: true };

  const label = LEAVE_TYPE_LABELS[req.leave_type] ?? req.leave_type;
  const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
  const holdNote = otherHeld > 0 ? ` (${days(r2(otherHeld))} already on hold for other pending requests)` : "";
  const message =
    remaining > 0
      ? `Only ${days(remaining)} of ${label} left, but this request is ${days(requestDays)}. ${label} can't go negative: file ${days(remaining)} as ${label} and the rest as Annual Leave.${holdNote}`
      : `No ${label} left, and ${label} can't go negative. File this as Annual Leave instead.${holdNote}`;
  return { ok: false, remaining, requestDays, label, message };
}
