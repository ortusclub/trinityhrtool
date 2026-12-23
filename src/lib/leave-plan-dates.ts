/**
 * Plan assignments can be dated: effective_from (first day the plan applies)
 * and effective_to (last day). NULL on either side means open-ended, so
 * undated assignments apply always. Balances use the plans that apply on the
 * day they're computed for (today, or Dec 31 for a past-year snapshot), which
 * gives a clean switch on the effective date — e.g. 2026 plans end Dec 31,
 * 2027 plans start Jan 1, and the 2026 year-end view keeps the 2026 plans.
 */
export type DatedAssignment = {
  effective_from?: string | null;
  effective_to?: string | null;
};

export const PLAN_DATE_COLUMNS = "effective_from, effective_to";

export function planActiveOn(a: DatedAssignment, date: string): boolean {
  return (!a.effective_from || a.effective_from <= date) && (!a.effective_to || a.effective_to >= date);
}

export function activeOn<T extends DatedAssignment>(rows: T[] | null | undefined, date: string): T[] {
  return (rows ?? []).filter((r) => planActiveOn(r, date));
}

/** YYYY-MM-DD of the day before `date`. */
export function dayBefore(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return t.toISOString().slice(0, 10);
}

/** Local-calendar today as YYYY-MM-DD. */
export function todayLocal(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}
