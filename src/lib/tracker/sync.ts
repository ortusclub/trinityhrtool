import { createAdminClient } from "@/lib/supabase/admin";
import { fetchTrackerDay } from "./client";
import { getAttendanceSource, writeTrackerAttendance, type TrackerAttendanceResult } from "./attendance";

export interface TrackerSyncResult {
  date: string;
  fetched: number;
  saved: number;
  noActivity: number;
  unmatchedEmails: string[];
  /** Set when the tracker is the attendance source: what was written to attendance_logs. */
  attendance?: TrackerAttendanceResult;
}

/**
 * Copies one day of Ortus Tracker numbers into tracker_attendance_daily, matching
 * people by email. While DeskTime is the attendance source that is all it does.
 * Once the `attendance_source` setting is "tracker", it also writes attendance_logs
 * (see writeTrackerAttendance), which is what flags, reports and payroll read.
 */
export async function syncTrackerDate(date: string): Promise<TrackerSyncResult> {
  const supabase = createAdminClient();
  const trackerRows = await fetchTrackerDay(date);

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, email")
    .eq("is_active", true);
  if (usersError) throw new Error(`Could not read users: ${usersError.message}`);
  const userByEmail = new Map((users ?? []).map((u) => [u.email.toLowerCase(), u.id]));

  const unmatched: string[] = [];
  let noActivity = 0;
  const rows = [];
  for (const t of trackerRows) {
    const userId = userByEmail.get((t.email || "").toLowerCase());
    if (!userId) {
      unmatched.push(t.email);
      continue;
    }
    // A person who has not started yet (or has no tracker data) has nothing to compare.
    if (!t.arrived_at && !t.activeTime && !t.idleTime) {
      noActivity++;
      continue;
    }
    rows.push({
      employee_id: userId,
      date,
      tracker_employee_id: t.employee_id,
      timezone: t.timezone,
      arrived_at: t.arrived_at,
      left_at: t.left_at,
      arrived_local: t.arrived,
      left_local: t.left,
      active_secs: t.activeTime ?? 0,
      productive_secs: t.productiveTime ?? 0,
      neutral_secs: t.neutralTime ?? 0,
      unproductive_secs: t.unproductiveTime ?? 0,
      idle_secs: t.idleTime ?? 0,
      offline_secs: t.offlineTime ?? 0,
      at_work_secs: t.atWorkTime ?? 0,
      raw_response: t as unknown as Record<string, unknown>,
      synced_at: new Date().toISOString(),
    });
  }

  if (rows.length > 0) {
    const { error } = await supabase
      .from("tracker_attendance_daily")
      .upsert(rows, { onConflict: "employee_id,date" });
    if (error) throw new Error(`Could not save tracker rows: ${error.message}`);
  }

  const attendance =
    (await getAttendanceSource(supabase)) === "tracker"
      ? await writeTrackerAttendance(supabase, date, trackerRows)
      : undefined;

  return { date, fetched: trackerRows.length, saved: rows.length, noActivity, unmatchedEmails: unmatched, attendance };
}
