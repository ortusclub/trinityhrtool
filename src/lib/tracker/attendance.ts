import type { createAdminClient } from "@/lib/supabase/admin";
import type { TrackerDayEmployee } from "./client";
import { dayHasStarted, evaluateTrackerDay, type TrackerSession } from "./evaluate";

type Admin = ReturnType<typeof createAdminClient>;

export type AttendanceSource = "desktime" | "tracker";

/**
 * Which system writes attendance_logs (and so drives flags, reports and payroll's
 * night differential). DeskTime until the `attendance_source` setting says "tracker".
 */
export async function getAttendanceSource(supabase: Admin): Promise<AttendanceSource> {
  const { data } = await supabase
    .from("system_settings")
    .select("value")
    .eq("key", "attendance_source")
    .maybeSingle();
  return data?.value === "tracker" ? "tracker" : "desktime";
}

export interface TrackerAttendanceResult {
  written: number;
  /** Tracker people with no matching active HR user. */
  unmatched: number;
  /** People whose local day has not begun yet. */
  notStartedYet: number;
}

async function numberSetting(supabase: Admin, key: string, fallback: number): Promise<number> {
  const { data } = await supabase.from("system_settings").select("value").eq("key", key).maybeSingle();
  const n = parseFloat(data?.value ?? "");
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Writes attendance_logs for one date from Ortus Tracker rows, with the same
 * statuses and rules the DeskTime sync uses (leave, half-day leave, holidays,
 * approved holiday work, rest days, schedule adjustments, tolerances).
 * Only called when the attendance source is the tracker.
 */
export async function writeTrackerAttendance(
  supabase: Admin,
  date: string,
  trackerRows: TrackerDayEmployee[],
  now: Date = new Date()
): Promise<TrackerAttendanceResult> {
  const [lateTolerance, earlyTolerance, preShiftWindowHours] = await Promise.all([
    numberSetting(supabase, "late_tolerance_minutes", 15),
    numberSetting(supabase, "early_tolerance_minutes", 15),
    numberSetting(supabase, "pre_shift_window_hours", 5),
  ]);

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, email, holiday_country, timezone")
    .eq("is_active", true);
  if (usersError) throw new Error(`Could not read users: ${usersError.message}`);
  const userByEmail = new Map((users ?? []).map((u) => [u.email.toLowerCase(), u]));

  const { data: holidaysOnDate } = await supabase.from("holidays").select("country").eq("date", date);
  const holidayCountries = new Set((holidaysOnDate ?? []).map((h) => h.country));

  // Approved leave covering the date. A half day with explicit times narrows the
  // shift to the half that was worked; anything else is a whole day on leave.
  const { data: approvedLeaves } = await supabase
    .from("leave_requests")
    .select("employee_id, leave_duration, half_day_period, half_day_start_time, half_day_end_time")
    .eq("status", "approved")
    .lte("start_date", date)
    .gte("end_date", date);
  const onLeave = new Set<string>();
  const halfDayWindow = new Map<string, { start: string | null; end: string | null }>();
  for (const l of approvedLeaves ?? []) {
    const isHalf = l.leave_duration === "half_day";
    const hasTimes = Boolean(l.half_day_start_time && l.half_day_end_time);
    if (isHalf && hasTimes && l.half_day_period === "am") {
      halfDayWindow.set(l.employee_id, { start: l.half_day_end_time, end: null });
    } else if (isHalf && hasTimes && l.half_day_period === "pm") {
      halfDayWindow.set(l.employee_id, { start: null, end: l.half_day_start_time });
    } else {
      onLeave.add(l.employee_id);
    }
  }

  const { data: holidayWork } = await supabase
    .from("holiday_work_requests")
    .select("employee_id")
    .eq("status", "approved")
    .eq("holiday_date", date);
  const workingHoliday = new Set((holidayWork ?? []).map((h) => h.employee_id));

  // Approved one-off schedule changes for the date: the most recently created wins.
  const { data: adjustments } = await supabase
    .from("schedule_adjustments")
    .select("employee_id, requested_start_time, requested_end_time, created_at")
    .eq("requested_date", date)
    .eq("status", "approved")
    .order("created_at", { ascending: false });
  const adjustmentByUser = new Map<string, { requested_start_time: string | null; requested_end_time: string | null }>();
  for (const a of adjustments ?? []) {
    if (!adjustmentByUser.has(a.employee_id)) adjustmentByUser.set(a.employee_id, a);
  }

  // The recurring schedule in force on the date (Monday = 0).
  const dayOfWeek = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const scheduleByUser = new Map<string, { start_time: string | null; end_time: string | null; is_rest_day: boolean | null }>();
  for (let from = 0; ; from += 1000) {
    const { data: page, error } = await supabase
      .from("schedules")
      .select("employee_id, start_time, end_time, is_rest_day, effective_from")
      .eq("day_of_week", dayOfWeek)
      .lte("effective_from", date)
      .or(`effective_until.is.null,effective_until.gte.${date}`)
      .order("effective_from", { ascending: false })
      .order("employee_id")
      .range(from, from + 999);
    if (error) throw new Error(`Could not read schedules: ${error.message}`);
    for (const s of page ?? []) {
      if (!scheduleByUser.has(s.employee_id)) scheduleByUser.set(s.employee_id, s);
    }
    if (!page || page.length < 1000) break;
  }

  const rows = [];
  let unmatched = 0;
  let notStartedYet = 0;

  for (const t of trackerRows) {
    const user = userByEmail.get((t.email || "").toLowerCase());
    if (!user) {
      unmatched++;
      continue;
    }
    const timezone = user.timezone || t.timezone || "Asia/Manila";
    // Never create rows for a date the person has not reached yet.
    if (!dayHasStarted(date, timezone, now)) {
      notStartedYet++;
      continue;
    }

    const adjustment = adjustmentByUser.get(user.id);
    const schedule = scheduleByUser.get(user.id);
    let scheduledStart = adjustment?.requested_start_time ?? schedule?.start_time ?? null;
    let scheduledEnd = adjustment?.requested_end_time ?? schedule?.end_time ?? null;
    const half = halfDayWindow.get(user.id);
    if (half?.start) scheduledStart = half.start;
    if (half?.end) scheduledEnd = half.end;

    // A tracker that does not send sessions yet (older deployment) still has the
    // calendar day's first and last activity: use that as a single session.
    const sessions: TrackerSession[] = Array.isArray(t.sessions)
      ? t.sessions
      : t.arrived_at && t.left_at
        ? [{ start: t.arrived_at, end: t.left_at }]
        : [];

    const result = evaluateTrackerDay({
      date,
      timezone,
      scheduledStart,
      scheduledEnd,
      isRestDay: !adjustment && (schedule?.is_rest_day ?? false),
      onLeave: onLeave.has(user.id),
      isHoliday:
        Boolean(user.holiday_country) &&
        holidayCountries.has(user.holiday_country) &&
        !workingHoliday.has(user.id),
      sessions,
      dayArrivedAt: t.arrived_at,
      dayLeftAt: t.left_at,
      now,
      lateToleranceMinutes: lateTolerance,
      earlyToleranceMinutes: earlyTolerance,
      preShiftWindowMinutes: Math.round(preShiftWindowHours * 60),
    });

    rows.push({
      employee_id: user.id,
      date,
      clock_in: result.clockIn,
      clock_out: result.clockOut,
      scheduled_start: scheduledStart,
      scheduled_end: scheduledEnd,
      status: result.status,
      late_minutes: result.lateMinutes,
      early_departure_minutes: result.earlyMinutes,
      // Same field names the attendance pages read from a DeskTime row.
      raw_response: {
        source: "tracker",
        email: t.email,
        timezone: t.timezone,
        arrived: t.arrived,
        left: t.left,
        desktimeTime: t.activeTime ?? 0,
        productiveTime: t.productiveTime ?? 0,
        unproductiveTime: t.unproductiveTime ?? 0,
        idleTime: t.idleTime ?? 0,
        atWorkTime: t.atWorkTime ?? 0,
        isOnline: t.isOnline ?? false,
        lastSeenAt: t.lastSeenAt ?? null,
        sessions,
      },
    });
  }

  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase
      .from("attendance_logs")
      .upsert(rows.slice(i, i + 500), { onConflict: "employee_id,date" });
    if (error) throw new Error(`Could not save attendance: ${error.message}`);
  }

  return { written: rows.length, unmatched, notStartedYet };
}
