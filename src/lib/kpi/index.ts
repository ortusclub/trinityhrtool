import { endOfMonth, format } from "date-fns";
import { canManagePerformance } from "@/lib/utils";
import type { UserRole } from "@/types/database";

export type KpiUnitType = "number" | "percent" | "currency" | "pass_fail";
export type KpiDirection = "higher" | "lower";

export interface KpiItem {
  id: string;
  set_id: string;
  name: string;
  description: string | null;
  unit_type: KpiUnitType;
  unit: string | null; // label for "number" KPIs, e.g. "meetings"
  currency: string | null; // ISO code for "currency" KPIs, e.g. "PHP"
  direction: KpiDirection;
  start_value: number;
  target: number | null;
  weight: number;
  actual: number | null; // pass/fail: 1 = pass, 0 = fail
  note: string | null;
  recorded_by: string | null;
  recorded_at: string | null;
  sort_order: number;
}

export interface KpiSet {
  id: string;
  employee_id: string;
  period_label: string;
  period_start: string;
  period_end: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  items: KpiItem[];
}

export type KpiPeriodType = "Quarterly" | "Biannual" | "Annual" | "Monthly";
export const KPI_PERIODS: Record<KpiPeriodType, string[]> = {
  Quarterly: ["Q1", "Q2", "Q3", "Q4"],
  Biannual: ["H1", "H2"],
  Annual: [""],
  Monthly: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** Label + date range for a period, e.g. ("Quarterly","Q2",2027) → "Q2 2027", Apr 1 – Jun 30. */
export function kpiPeriod(type: KpiPeriodType, period: string, year: number) {
  const iso = (d: Date) => format(d, "yyyy-MM-dd");
  let startMonth = 0;
  let months = 12;
  let label = `Annual ${year}`;
  if (type === "Quarterly") {
    startMonth = (Number(period.slice(1)) - 1) * 3;
    months = 3;
    label = `${period} ${year}`;
  } else if (type === "Biannual") {
    startMonth = period === "H2" ? 6 : 0;
    months = 6;
    label = `${period} ${year}`;
  } else if (type === "Monthly") {
    startMonth = KPI_PERIODS.Monthly.indexOf(period);
    months = 1;
    label = `${period} ${year}`;
  }
  const start = new Date(year, startMonth, 1);
  const end = endOfMonth(new Date(year, startMonth + months - 1, 1));
  return { label, start: iso(start), end: iso(end) };
}

/** Parse a stored label back into picker parts. */
export function parseKpiPeriod(label: string | null | undefined): { type: KpiPeriodType; period: string; year: number } {
  const year = new Date().getFullYear();
  if (!label) return { type: "Quarterly", period: "Q1", year };
  const m = label.match(/^(Q[1-4]|H[12]|Annual|[A-Z][a-z]{2}) (\d{4})$/);
  if (!m) return { type: "Quarterly", period: "Q1", year };
  const [, p, y] = m;
  const type: KpiPeriodType = p.startsWith("Q") ? "Quarterly" : p.startsWith("H") ? "Biannual" : p === "Annual" ? "Annual" : "Monthly";
  return { type, period: p === "Annual" ? "" : p, year: Number(y) };
}

export const UNIT_LABEL: Record<KpiUnitType, string> = {
  number: "Number",
  percent: "Percentage",
  currency: "Currency",
  pass_fail: "Pass / fail",
};

type Scorable = Pick<KpiItem, "unit_type" | "start_value" | "target" | "actual" | "weight">;

/**
 * How far a component got from its starting point to its target:
 *   (actual − start) ÷ (target − start)
 * The same formula covers lower-is-better KPIs, whose start sits above the
 * target (start 10 errors, target 2, actual 4 → 75%). Floored at 0; may go
 * past 100% so over-achievement shows. Pass/fail is 100% or 0%.
 * Points = achievement capped at 100%, times the weight, so a component never
 * earns more than its weight. Null until a result is recorded.
 */
export function kpiAchievement(item: Scorable): { pct: number; points: number; exceeded: boolean } | null {
  if (item.actual === null || item.actual === undefined) return null;
  const actual = Number(item.actual);
  let pct: number;
  if (item.unit_type === "pass_fail") {
    pct = actual >= 1 ? 100 : 0;
  } else {
    const start = Number(item.start_value ?? 0);
    const target = Number(item.target);
    if (!Number.isFinite(target) || target === start) return null;
    pct = Math.max(0, ((actual - start) / (target - start)) * 100);
  }
  const weight = Number(item.weight || 0);
  return { pct, points: (Math.min(pct, 100) / 100) * weight, exceeded: pct > 100 };
}

/**
 * A set's score: the sum of its components' points (out of 100 when the
 * weights add to 100). `complete` is false while any result is missing.
 */
export function kpiSetScore(items: Scorable[]): {
  value: number | null;
  recorded: number;
  total: number;
  complete: boolean;
  exceeded: number;
} {
  const results = items.map(kpiAchievement);
  const got = results.filter((r): r is NonNullable<typeof r> => r !== null);
  return {
    value: got.length === 0 ? null : got.reduce((a, r) => a + r.points, 0),
    recorded: got.length,
    total: items.length,
    complete: items.length > 0 && got.length === items.length,
    exceeded: got.filter((r) => r.exceeded).length,
  };
}

/** A value in the component's unit: "40 meetings", "80%", "PHP 1,200,000", "Pass". */
export function fmtKpiValue(
  item: Pick<KpiItem, "unit_type" | "unit" | "currency">,
  v: number | null | undefined
): string {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  const num = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  switch (item.unit_type) {
    case "percent":
      return `${num}%`;
    case "currency":
      return `${item.currency ? item.currency + " " : ""}${num}`;
    case "pass_fail":
      return n >= 1 ? "Pass" : "Fail";
    default:
      return item.unit ? `${num} ${item.unit}` : num;
  }
}

/** Who can assign, edit and score someone's KPIs: their direct manager, or HR. */
export function canManageKpisFor(
  viewer: { id: string; role: UserRole },
  employee: { manager_id: string | null }
): boolean {
  return employee.manager_id === viewer.id || canManagePerformance(viewer.role);
}

export const fmtNum = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1);

/** "80%", "1,200,000", "PHP 1,000" → a plain number string ("" if empty). */
export function cleanNumber(v: string): string {
  return v.replace(/[%,\s]/g, "").replace(/^[A-Za-z₱$€£]+(?=[-\d.])/, "");
}
