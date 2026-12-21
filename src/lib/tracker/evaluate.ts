// Works out one employee's attendance for one scheduled day from Ortus Tracker data.
// Pure on purpose (no database, no network) so the rules can be tested directly:
// see tests/tracker-evaluate.test.mjs.
//
// The rules mirror the DeskTime sync (same statuses, tolerances and precedence), with
// one difference: the tracker sends whole work sessions with their real start and end,
// so times are compared as instants. That makes shifts that cross midnight work, and
// there is no need for the "inconclusive" guess DeskTime's day-bookend times forced.
import { fromZonedTime } from "date-fns-tz";

export interface TrackerSession {
  /** ISO UTC */
  start: string;
  end: string;
}

export type TrackerAttendanceStatus =
  | "on_time"
  | "working"
  | "late_arrival"
  | "early_departure"
  | "late_and_early"
  | "absent"
  | "not_started"
  | "on_leave"
  | "holiday"
  | "rest_day"
  | "no_schedule";

export interface EvaluateInput {
  /** The working date, YYYY-MM-DD. A shift belongs to the date it starts on. */
  date: string;
  /** IANA timezone the schedule is written in. */
  timezone: string;
  /** "HH:mm" or "HH:mm:ss"; null when there is no schedule for the day. */
  scheduledStart: string | null;
  scheduledEnd: string | null;
  isRestDay: boolean;
  onLeave: boolean;
  isHoliday: boolean;
  /** Work sessions around the day, not cut at midnight. */
  sessions: TrackerSession[];
  /** First and last activity of the calendar day (cut at midnight), for days with no shift to match. */
  dayArrivedAt: string | null;
  dayLeftAt: string | null;
  now: Date;
  lateToleranceMinutes: number;
  earlyToleranceMinutes: number;
  /** Activity this long before the shift start still counts as arriving for it. */
  preShiftWindowMinutes: number;
  /** Activity that starts this long after the shift end still counts as part of it. */
  postShiftWindowMinutes?: number;
}

export interface EvaluateResult {
  status: TrackerAttendanceStatus;
  /** ISO UTC */
  clockIn: string | null;
  clockOut: string | null;
  lateMinutes: number | null;
  earlyMinutes: number | null;
}

export const DEFAULT_POST_SHIFT_WINDOW_MINUTES = 4 * 60;

const MINUTE = 60_000;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The instant a local wall-clock time on a date happens in a timezone. */
export function zonedInstant(date: string, time: string, timezone: string): Date {
  const [h = "00", m = "00", s = "00"] = time.split(":");
  return fromZonedTime(`${date}T${h.padStart(2, "0")}:${m.padStart(2, "0")}:${s.padStart(2, "0")}`, timezone);
}

/** Start and end instants of a shift. An end at or before the start means it ends the next day. */
export function shiftBounds(
  date: string,
  scheduledStart: string,
  scheduledEnd: string,
  timezone: string
): { start: Date; end: Date } {
  const start = zonedInstant(date, scheduledStart, timezone);
  let end = zonedInstant(date, scheduledEnd, timezone);
  if (end.getTime() <= start.getTime()) end = zonedInstant(addDays(date, 1), scheduledEnd, timezone);
  return { start, end };
}

/** True once the local calendar day has begun in the timezone. */
export function dayHasStarted(date: string, timezone: string, now: Date): boolean {
  return now.getTime() >= zonedInstant(date, "00:00:00", timezone).getTime();
}

export function evaluateTrackerDay(input: EvaluateInput): EvaluateResult {
  const hasSchedule = input.scheduledStart !== null && input.scheduledEnd !== null;

  // Same order as the DeskTime sync: leave, then holiday, then rest day, then no schedule.
  const offStatus: TrackerAttendanceStatus | null = input.onLeave
    ? "on_leave"
    : input.isHoliday
      ? "holiday"
      : input.isRestDay
        ? "rest_day"
        : !hasSchedule
          ? "no_schedule"
          : null;
  if (offStatus) {
    return {
      status: offStatus,
      clockIn: input.dayArrivedAt,
      clockOut: input.dayLeftAt,
      lateMinutes: null,
      earlyMinutes: null,
    };
  }

  const { start, end } = shiftBounds(input.date, input.scheduledStart!, input.scheduledEnd!, input.timezone);
  const startMs = start.getTime();
  const endMs = end.getTime();
  const nowMs = input.now.getTime();
  const windowStart = startMs - input.preShiftWindowMinutes * MINUTE;
  const windowEnd = endMs + (input.postShiftWindowMinutes ?? DEFAULT_POST_SHIFT_WINDOW_MINUTES) * MINUTE;

  // Sessions that belong to this shift: they reach into the pre-shift window or later,
  // and begin before the post-shift window closes.
  const mine = input.sessions
    .map((s) => ({ s: Date.parse(s.start), e: Date.parse(s.end) }))
    .filter((s) => Number.isFinite(s.s) && Number.isFinite(s.e) && s.e > windowStart && s.s < windowEnd)
    .sort((a, b) => a.s - b.s);

  if (mine.length === 0) {
    return {
      status: nowMs >= startMs ? "absent" : "not_started",
      clockIn: null,
      clockOut: null,
      lateMinutes: null,
      earlyMinutes: null,
    };
  }

  const arrivedMs = mine[0].s;
  const leftMs = mine.reduce((max, s) => Math.max(max, s.e), -Infinity);

  let status: TrackerAttendanceStatus = "on_time";
  let lateMinutes: number | null = null;
  let earlyMinutes: number | null = null;

  // Whole minutes, as the DeskTime sync counts them (seconds are dropped from the actual time).
  const lateBy = Math.floor(arrivedMs / MINUTE) - Math.floor(startMs / MINUTE);
  if (lateBy > input.lateToleranceMinutes) {
    lateMinutes = lateBy;
    status = "late_arrival";
  }

  if (nowMs >= endMs) {
    const earlyBy = Math.floor(endMs / MINUTE) - Math.floor(leftMs / MINUTE);
    if (earlyBy > input.earlyToleranceMinutes) {
      earlyMinutes = earlyBy;
      status = status === "late_arrival" ? "late_and_early" : "early_departure";
    }
  } else if (status === "on_time") {
    // The shift is still running: leaving early cannot be judged yet.
    status = "working";
  }

  return {
    status,
    clockIn: new Date(arrivedMs).toISOString(),
    clockOut: new Date(leftMs).toISOString(),
    lateMinutes,
    earlyMinutes,
  };
}
