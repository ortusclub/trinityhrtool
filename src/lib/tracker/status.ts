// Who is and is not sending data from Ortus Tracker. Pure, so it can be tested
// directly: see tests/tracker-status.test.mjs.

export type TrackerState = "reporting" | "on_leave" | "not_reporting" | "never_linked" | "no_account";

export interface StatusUser {
  id: string;
  full_name: string | null;
  email: string;
  timezone?: string | null;
  holiday_country?: string | null;
}

export interface StatusTrackerRow {
  email: string;
  name?: string | null;
  /** undefined = the tracker is an older version that does not send this yet. */
  lastSeenAt?: string | null;
  isOnline?: boolean;
}

export interface TrackerStatusRow {
  user: StatusUser;
  state: TrackerState;
  lastSeenAt: string | null;
  /** Whole hours since the app last reported in; null when it never has. */
  hoursSilent: number | null;
  /** Full working days with no contact from the app (rest days, holidays and leave are not counted). */
  missedWorkDays: number;
  isOnline: boolean;
}

export interface TrackerStatusReport {
  rows: TrackerStatusRow[];
  /** People in the tracker with no active HR user under the same email. */
  unmatchedTrackerEmails: string[];
  /** False when the tracker does not send lastSeenAt yet, so states cannot be told apart. */
  hasLastSeen: boolean;
}

/** The app has stopped reporting once this many of the person's working days passed without contact. */
export const NOT_REPORTING_AFTER_WORK_DAYS = 2;
/** How far back missed working days are counted. */
export const LOOKBACK_DAYS = 30;

const ORDER: Record<TrackerState, number> = {
  no_account: 0,
  never_linked: 1,
  not_reporting: 2,
  on_leave: 3,
  reporting: 4,
};

export interface WorkCalendar {
  /** True when the person was due to work on that date (YYYY-MM-DD): scheduled, not a holiday, not on leave. */
  isWorkDay: (user: StatusUser, date: string) => boolean;
  /** True when the person is on approved leave on that date. */
  isOnLeave: (user: StatusUser, date: string) => boolean;
}

/** Without schedules to go by: Monday to Friday are working days and nobody is on leave. */
export const WEEKDAYS_ONLY: WorkCalendar = {
  isWorkDay: (_user, date) => {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    return day !== 0 && day !== 6;
  },
  isOnLeave: () => false,
};

function localDate(instant: Date, timezone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Full working days strictly between the day the app last reported and today, in the
 * person's own timezone. A weekend, a holiday or approved leave in between adds nothing,
 * so coming back from a long break does not look like a broken app.
 */
export function countMissedWorkDays(user: StatusUser, lastSeen: Date, now: Date, calendar: WorkCalendar): number {
  const today = localDate(now, user.timezone);
  const earliest = addDays(today, -LOOKBACK_DAYS);
  let date = addDays(localDate(lastSeen, user.timezone), 1);
  if (date < earliest) date = earliest;
  let missed = 0;
  for (; date < today; date = addDays(date, 1)) {
    if (calendar.isWorkDay(user, date)) missed++;
  }
  return missed;
}

export function buildTrackerStatus(
  users: StatusUser[],
  trackerRows: StatusTrackerRow[],
  now: Date,
  calendar: WorkCalendar = WEEKDAYS_ONLY
): TrackerStatusReport {
  const byEmail = new Map(trackerRows.map((t) => [(t.email || "").trim().toLowerCase(), t]));
  const hasLastSeen = trackerRows.some((t) => t.lastSeenAt !== undefined);
  const seen = new Set<string>();

  const rows: TrackerStatusRow[] = users.map((user) => {
    const key = user.email.trim().toLowerCase();
    const t = byEmail.get(key);
    const blank = { lastSeenAt: null, hoursSilent: null, missedWorkDays: 0, isOnline: false };
    if (!t) return { user, state: "no_account", ...blank };
    seen.add(key);

    const lastSeenMs = t.lastSeenAt ? Date.parse(t.lastSeenAt) : NaN;
    if (!Number.isFinite(lastSeenMs)) return { user, state: "never_linked", ...blank };

    const hoursSilent = Math.max(0, Math.floor((now.getTime() - lastSeenMs) / 3_600_000));
    const missedWorkDays = countMissedWorkDays(user, new Date(lastSeenMs), now, calendar);
    const state: TrackerState =
      missedWorkDays >= NOT_REPORTING_AFTER_WORK_DAYS
        ? "not_reporting"
        : calendar.isOnLeave(user, localDate(now, user.timezone))
          ? "on_leave"
          : "reporting";
    return {
      user,
      state,
      lastSeenAt: new Date(lastSeenMs).toISOString(),
      hoursSilent,
      missedWorkDays,
      isOnline: Boolean(t.isOnline),
    };
  });

  rows.sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] ||
      b.missedWorkDays - a.missedWorkDays ||
      (b.hoursSilent ?? 0) - (a.hoursSilent ?? 0) ||
      (a.user.full_name || a.user.email).localeCompare(b.user.full_name || b.user.email)
  );

  const unmatchedTrackerEmails = [...byEmail.keys()].filter((email) => email && !seen.has(email)).sort();
  return { rows, unmatchedTrackerEmails, hasLastSeen };
}

export interface ScheduleRow {
  employee_id: string;
  day_of_week: number; // Monday = 0
  is_rest_day: boolean | null;
  effective_from: string;
  effective_until: string | null;
}
export interface HolidayRow {
  date: string;
  country: string;
}
export interface LeaveRow {
  employee_id: string;
  start_date: string;
  end_date: string;
  leave_duration?: string | null;
}

/**
 * A work calendar from HR data. A day is a working day when the person's schedule in
 * force that day is not a rest day (people with no schedule at all: Monday to Friday),
 * it is not a holiday in their country, and they are not on approved full-day leave.
 */
export function makeWorkCalendar(schedules: ScheduleRow[], holidays: HolidayRow[], leaves: LeaveRow[]): WorkCalendar {
  const schedulesByUser = new Map<string, ScheduleRow[]>();
  for (const s of schedules) {
    const list = schedulesByUser.get(s.employee_id);
    if (list) list.push(s);
    else schedulesByUser.set(s.employee_id, [s]);
  }
  const holidayKeys = new Set(holidays.map((h) => `${h.country}|${h.date}`));
  const leavesByUser = new Map<string, LeaveRow[]>();
  for (const l of leaves) {
    if (l.leave_duration === "half_day") continue; // still a working day
    const list = leavesByUser.get(l.employee_id);
    if (list) list.push(l);
    else leavesByUser.set(l.employee_id, [l]);
  }

  const isOnLeave = (user: StatusUser, date: string) =>
    (leavesByUser.get(user.id) || []).some((l) => l.start_date <= date && l.end_date >= date);

  const isWorkDay = (user: StatusUser, date: string) => {
    if (isOnLeave(user, date)) return false;
    if (user.holiday_country && holidayKeys.has(`${user.holiday_country}|${date}`)) return false;
    const mine = schedulesByUser.get(user.id);
    if (!mine || mine.length === 0) return WEEKDAYS_ONLY.isWorkDay(user, date);
    const dayOfWeek = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const inForce = mine
      .filter(
        (s) =>
          s.day_of_week === dayOfWeek &&
          s.effective_from <= date &&
          (s.effective_until === null || s.effective_until >= date)
      )
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0];
    return inForce ? !inForce.is_rest_day : false;
  };

  return { isWorkDay, isOnLeave };
}

/** "3 hours ago", "5 days ago". */
export function silentFor(hours: number | null): string {
  if (hours === null) return "Never";
  if (hours < 1) return "Less than an hour ago";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
