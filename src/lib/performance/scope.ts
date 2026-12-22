import { addMonths, differenceInCalendarMonths, format, parseISO } from "date-fns";

/**
 * A review cycle's scope says what period it covers. Stored on
 * review_cycles.scope as text:
 *   "Annual 2027" · "H1 2027" / "H2 2027" · "Q1 2027"…"Q4 2027" · "Monthly"
 *
 * "Monthly" is per person: one cycle covers everyone on monthly reviews, and
 * each review covers the month of employment that ENDS in the month the cycle
 * opens. Hired Nov 15 → a cycle opening in December covers
 * "Month 1 · Nov 15 – Dec 15"; one opening in January covers Month 2
 * (Dec 15 – Jan 15), and so on.
 */
export const MONTHLY_SCOPE = "Monthly";

export type ScopeType = "Annual" | "Biannual" | "Quarterly" | "Monthly";

export function buildScope(type: ScopeType, period: string, year: number): string {
  switch (type) {
    case "Annual":
      return `Annual ${year}`;
    case "Biannual":
    case "Quarterly":
      return `${period} ${year}`;
    case "Monthly":
      return MONTHLY_SCOPE;
  }
}

export function isMonthlyScope(scope: string | null | undefined): boolean {
  return scope === MONTHLY_SCOPE;
}

/**
 * The month-of-employment a monthly review covers, or null if the person has
 * no hire date / hasn't completed a month by the cycle's open month.
 */
export function monthlyPeriod(
  hireDate: string | null | undefined,
  cycleStart: string
): { month: number; from: Date; to: Date } | null {
  if (!hireDate) return null;
  const hire = parseISO(hireDate);
  const n = differenceInCalendarMonths(parseISO(cycleStart), hire);
  if (n < 1) return null;
  // addMonths clamps (hired Jan 31 → Feb 28/29), matching "every month on
  // the same day" as closely as the calendar allows.
  return { month: n, from: addMonths(hire, n - 1), to: addMonths(hire, n) };
}

/** Scope as one person should see it on their review. */
export function reviewScopeLabel(
  scope: string | null | undefined,
  hireDate: string | null | undefined,
  cycleStart: string
): string | null {
  if (!scope) return null;
  if (!isMonthlyScope(scope)) return scope;
  const p = monthlyPeriod(hireDate, cycleStart);
  if (!p) {
    return hireDate
      ? `Monthly · not yet a full month in (hired ${format(parseISO(hireDate), "MMM d, yyyy")})`
      : "Monthly · no hire date on file";
  }
  const sameYear = p.from.getFullYear() === p.to.getFullYear();
  return `Month ${p.month} · ${format(p.from, sameYear ? "MMM d" : "MMM d, yyyy")} – ${format(p.to, "MMM d, yyyy")}`;
}
