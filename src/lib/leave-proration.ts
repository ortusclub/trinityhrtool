import { addDays, differenceInDays, differenceInMonths, parseISO } from "date-fns";
import type { GrantType, ProrationMethod } from "@/types/database";

/**
 * Computes the most recent renewal start date for a given employee,
 * based on the plan's grant_type.
 *
 * - "custom": uses the plan's renewal_month/renewal_day (same for everyone)
 * - "hire_date": uses the employee's hire_date month/day
 * - "anniversary": uses the employee's hire_date month/day (same as hire_date,
 *   but allocation is 0 before first anniversary — handled by prorateLeave)
 */
export function getRenewalStart(
  grantType: GrantType,
  renewalMonth: number,
  renewalDay: number,
  hireDate: string | null,
  today: string
): { renewalStart: string; month: number; day: number } {
  const nowYear = parseInt(today.slice(0, 4));

  if ((grantType === "hire_date" || grantType === "anniversary") && hireDate) {
    const hire = parseISO(hireDate);
    const month = hire.getMonth() + 1;
    const day = hire.getDate();
    const thisYear = `${nowYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const lastYear = `${nowYear - 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return {
      renewalStart: thisYear <= today ? thisYear : lastYear,
      month,
      day,
    };
  }

  // "custom" — use the fixed renewal_month/renewal_day
  const thisYear = `${nowYear}-${String(renewalMonth).padStart(2, "0")}-${String(renewalDay).padStart(2, "0")}`;
  const lastYear = `${nowYear - 1}-${String(renewalMonth).padStart(2, "0")}-${String(renewalDay).padStart(2, "0")}`;
  return {
    renewalStart: thisYear <= today ? thisYear : lastYear,
    month: renewalMonth,
    day: renewalDay,
  };
}

/**
 * The last day of the cycle that opens on `renewalStart` — one day short of
 * the next renewal. Cycles run a year, so this is renewalStart + 1 year − 1
 * day, paired with getRenewalStart to give a closed [start, end] window for
 * charging leave days to the right cycle.
 *
 * Uses UTC component arithmetic rather than parseISO so a Feb-29 renewal
 * start (possible for a leap-day hire under a hire_date plan) normalizes to
 * Mar 1 → Feb 28 instead of throwing on an invalid date.
 */
export function getCycleEnd(renewalStart: string): string {
  const [y, m, d] = renewalStart.split("-").map(Number);
  const end = new Date(Date.UTC(y + 1, m - 1, d));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

/**
 * Prorates leave entitlement for new hires.
 *
 * - "custom" / "hire_date": prorates based on remaining days in the cycle
 *   from hire to the next renewal, divided by the cycle length.
 * - "anniversary": returns 0 if the employee hasn't reached their 1st
 *   anniversary yet, full allocation otherwise (no proration).
 *
 * Day-based proration matches the granularity admins expect from other
 * HRIS tools — a mid-month hire gets credit for the partial month they
 * actually worked, instead of losing it to month-floor rounding.
 */
export function prorateLeave(
  annualDays: number,
  hireDate: string | null,
  renewalStart: string,
  renewalMonth: number,
  renewalDay: number,
  grantType: GrantType = "custom",
  prorationMethod: ProrationMethod | null | undefined = "daily",
  endDate: string | null = null
): number {
  const leaver = exitProration(annualDays, hireDate, endDate, renewalStart, renewalMonth, renewalDay, grantType, prorationMethod);
  if (leaver !== null) return leaver;
  if (!hireDate) return annualDays;

  if (grantType === "anniversary") {
    // Check if employee has reached at least their 1st anniversary
    const hire = parseISO(hireDate);
    const now = new Date();
    const monthsSinceHire = differenceInMonths(now, hire);
    if (monthsSinceHire < 12) return 0;
    return annualDays;
  }

  // "custom" and "hire_date": prorate for first cycle
  if (hireDate <= renewalStart) return annualDays;
  if (prorationMethod === "none") return annualDays;

  const hire = parseISO(hireDate);
  const renewalStartDate = parseISO(renewalStart);
  const nextRenewalYear = renewalStartDate.getFullYear() + 1;
  const nextRenewal = new Date(nextRenewalYear, renewalMonth - 1, renewalDay);

  if (prorationMethod === "monthly") {
    // Whole months left in the cycle; the joining month counts if they start
    // on or before the 15th. 1/12 of the allocation per month.
    let months =
      (nextRenewal.getFullYear() - hire.getFullYear()) * 12 +
      (nextRenewal.getMonth() - hire.getMonth());
    if (hire.getDate() > 15) months -= 1;
    months = Math.max(0, Math.min(12, months));
    return Math.round(((months / 12) * annualDays) * 2) / 2;
  }

  const cycleLength = differenceInDays(nextRenewal, renewalStartDate);
  const daysRemaining = differenceInDays(nextRenewal, hire);
  if (daysRemaining <= 0 || cycleLength <= 0) return 0;

  // Snap to nearest half-day — the smallest leave-duration unit the system
  // supports. Standard half-up rounding: 1.25 → 1.5, 1.24 → 1.0.
  return Math.round(((daysRemaining / cycleLength) * annualDays) * 2) / 2;
}

/**
 * Leavers: end dates on or after this date are prorated automatically.
 * Earlier leavers were settled by hand with a "Last day proration" credit,
 * so they're left alone (otherwise they'd be reduced twice).
 */
export const EXIT_PRORATION_FROM = "2026-12-24";

/**
 * Last-cycle proration for someone with an end date in the cycle:
 * completed months of service in the cycle ÷ 12 × the plan's annual days,
 * rounded to the nearest half day. Service counts from the later of hire
 * date and cycle start. Replaces the joiner proration (a joiner who leaves
 * in the same cycle gets months worked ÷ 12 of the full amount).
 * Returns null when it doesn't apply.
 */
export function exitProration(
  annualDays: number,
  hireDate: string | null,
  endDate: string | null,
  renewalStart: string,
  renewalMonth: number,
  renewalDay: number,
  grantType: GrantType,
  prorationMethod: ProrationMethod | null | undefined
): number | null {
  if (!endDate || endDate < EXIT_PRORATION_FROM) return null;
  if (grantType === "anniversary" || prorationMethod === "none") return null;
  const start = parseISO(renewalStart);
  const nextRenewal = new Date(start.getFullYear() + 1, renewalMonth - 1, renewalDay);
  const end = parseISO(endDate);
  if (end >= nextRenewal) return null; // leaves after this cycle: normal rules
  if (endDate < renewalStart) return 0; // left before this cycle began
  const from = hireDate && hireDate > renewalStart ? parseISO(hireDate) : start;
  const months = Math.max(0, Math.min(12, differenceInMonths(addDays(end, 1), from)));
  return Math.round(((months / 12) * annualDays) * 2) / 2;
}
