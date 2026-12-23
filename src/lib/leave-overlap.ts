// One leave per day: a full day can't sit on top of any other leave, and two
// half days on the same date must be opposite halves. Mirrors the database
// trigger prevent_overlapping_leave (20261223_prevent_overlapping_leave.sql),
// which is the real guard; this only lets the form explain it before submit.
// Weekends are ignored (nothing is charged there); every other date counts.

export type OverlapLeave = {
  id?: string;
  leave_type: string;
  status: string;
  start_date: string;
  end_date: string;
  leave_duration: "full_day" | "half_day" | string;
  half_day_period: "am" | "pm" | string | null;
};

export type OverlapResult =
  | { kind: "ok" }
  // Some date already has a full day, or both halves, so nothing more fits.
  | { kind: "blocked"; date: string; existing: OverlapLeave }
  // A date already has one half; only the other half can be filed for it.
  | { kind: "half_only"; date: string; existing: OverlapLeave; allowed: "am" | "pm"; singleDay: boolean };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const lastDay = (l: { start_date: string; end_date: string; leave_duration: string }) =>
  l.leave_duration === "half_day" ? l.start_date : l.end_date;

function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); iso(d) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(iso(d));
    if (out.length > 400) break;
  }
  return out;
}

export function checkLeaveOverlap(
  req: { start_date: string; end_date: string; leave_duration: string; half_day_period: string | null },
  existing: OverlapLeave[]
): OverlapResult {
  if (!req.start_date) return { kind: "ok" };
  const end = lastDay(req);
  if (!end || end < req.start_date) return { kind: "ok" };
  const active = existing.filter((l) => l.status === "pending" || l.status === "approved");
  const days = weekdays(req.start_date, end);
  let half: OverlapResult | null = null;

  for (const day of days) {
    const onDay = active.filter((l) => l.start_date <= day && lastDay(l) >= day);
    if (onDay.length === 0) continue;
    const full = onDay.find((l) => l.leave_duration !== "half_day");
    if (full) return { kind: "blocked", date: day, existing: full };
    const taken = new Set(onDay.map((l) => l.half_day_period ?? "both"));
    if (taken.has("both") || (taken.has("am") && taken.has("pm"))) {
      return { kind: "blocked", date: day, existing: onDay[0] };
    }
    const allowed = taken.has("am") ? "pm" : "am";
    const fits = req.leave_duration === "half_day" && req.half_day_period === allowed;
    if (!fits && !half) {
      half = { kind: "half_only", date: day, existing: onDay[0], allowed, singleDay: days.length === 1 };
    }
  }
  return half ?? { kind: "ok" };
}
