import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/resend";
import { loadAndRender } from "@/lib/email/render";
import { getUniversalVars } from "@/lib/email/universal-vars";
import { format, subDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { getAttendanceSource } from "@/lib/tracker/attendance";
import { fetchTrackerDay } from "@/lib/tracker/client";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const flagDate = format(subDays(new Date(), 1), "yyyy-MM-dd");

  try {
    // Get all attendance logs for the date that have non-compliance
    const { data: logs } = await supabase
      .from("attendance_logs")
      .select(
        "*, employee:users!attendance_logs_employee_id_fkey(id, full_name, email, preferred_name, first_name, last_name, department, job_title, location, manager_id, holiday_country, timezone)"
      )
      .eq("date", flagDate)
      .in("status", ["late_arrival", "early_departure", "late_and_early", "absent"]);

    // Check if the flag date is a holiday for any country
    const { data: holidaysOnDate } = await supabase
      .from("holidays")
      .select("country")
      .eq("date", flagDate);

    const holidayCountries = new Set(
      (holidaysOnDate ?? []).map((h) => h.country)
    );

    // Also find employees with schedules but no attendance log (absent)
    // "Tracked" people only: with DeskTime, those who have a DeskTime ID; with Ortus
    // Tracker, those the tracker knows about. If the tracker cannot be reached, nobody
    // is flagged absent for a missing log rather than everybody.
    const attendanceSource = await getAttendanceSource(supabase);
    let activeUsersQuery = supabase
      .from("users")
      .select("id, full_name, email, manager_id, desktime_employee_id, timezone, holiday_country")
      .eq("is_active", true);
    if (attendanceSource === "desktime") {
      activeUsersQuery = activeUsersQuery.not("desktime_employee_id", "is", null);
    }
    let { data: allActiveUsers } = await activeUsersQuery;
    if (attendanceSource === "tracker") {
      try {
        const tracked = new Set((await fetchTrackerDay(flagDate)).map((t) => (t.email || "").toLowerCase()));
        allActiveUsers = (allActiveUsers ?? []).filter((u) => tracked.has(u.email.toLowerCase()));
      } catch (error) {
        console.error("Could not read the tracker's employee list; skipping no-log absences:", error);
        allActiveUsers = [];
      }
    }

    // Every employee who has ANY log for this date (regardless of status) — so
    // the no-log absent path below only fires for genuinely missing logs.
    // NOTE: the `logs` query above is filtered to violation statuses only, so
    // it must NOT be used for this — doing so treated every on_time /
    // inconclusive / on_leave employee as "no log" and flagged them absent.
    const { data: allLogsForDate } = await supabase
      .from("attendance_logs")
      .select("employee_id")
      .eq("date", flagDate);
    const employeesWithAnyLog = new Set(
      (allLogsForDate ?? []).map((l) => l.employee_id)
    );

    // Employees on approved leave covering this date — never absent-flag them,
    // even if a stale log says "absent" or they have no log at all.
    const { data: approvedLeaves } = await supabase
      .from("leave_requests")
      .select("employee_id")
      .eq("status", "approved")
      .lte("start_date", flagDate)
      .gte("end_date", flagDate);
    const employeesOnLeave = new Set(
      (approvedLeaves ?? []).map((l) => l.employee_id)
    );

    // Get HR admins for notifications
    const { data: hrAdmins } = await supabase
      .from("users")
      .select("email")
      .in("role", ["hr_admin", "super_admin"])
      .eq("is_active", true);

    const hrEmails = (hrAdmins ?? []).map((a) => a.email);

    // Check if flag emails are enabled
    const { data: emailSetting } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", "attendance_flag_emails_enabled")
      .maybeSingle();

    const emailsEnabled = emailSetting?.value === "true";

    let flagsCreated = 0;

    // Process logs with violations
    for (const log of logs ?? []) {
      const employee = log.employee;
      if (!employee) continue;

      // Skip if it's a holiday for this employee's country
      if (employee.holiday_country && holidayCountries.has(employee.holiday_country)) continue;

      // Can't flag a violation against a non-existent schedule.
      if (!log.scheduled_start || !log.scheduled_end) continue;

      const flagTypes: {
        type: string;
        scheduled: string;
        actual: string | null;
        deviation: number;
      }[] = [];

      const employeeTz = employee.timezone || "Asia/Manila";

      if (
        log.status === "late_arrival" ||
        log.status === "late_and_early"
      ) {
        flagTypes.push({
          type: "late_arrival",
          scheduled: log.scheduled_start,
          actual: log.clock_in
            ? formatInTimeZone(new Date(log.clock_in), employeeTz, "HH:mm")
            : null,
          deviation: log.late_minutes ?? 0,
        });
      }

      if (
        log.status === "early_departure" ||
        log.status === "late_and_early"
      ) {
        flagTypes.push({
          type: "early_departure",
          scheduled: log.scheduled_end,
          actual: log.clock_out
            ? formatInTimeZone(new Date(log.clock_out), employeeTz, "HH:mm")
            : null,
          deviation: log.early_departure_minutes ?? 0,
        });
      }

      if (log.status === "absent" && !employeesOnLeave.has(employee.id)) {
        flagTypes.push({
          type: "absent",
          scheduled: log.scheduled_start,
          actual: null,
          deviation: 0,
        });
      }

      for (const flag of flagTypes) {
        // Check if flag already exists
        const { data: existing } = await supabase
          .from("attendance_flags")
          .select("id")
          .eq("employee_id", employee.id)
          .eq("flag_date", flagDate)
          .eq("flag_type", flag.type)
          .maybeSingle();

        if (existing) continue;

        // Create flag
        await supabase.from("attendance_flags").insert({
          attendance_log_id: log.id,
          employee_id: employee.id,
          flag_type: flag.type,
          flag_date: flagDate,
          deviation_minutes: flag.deviation,
          scheduled_time: flag.scheduled,
          actual_time: flag.actual,
        });

        flagsCreated++;

        // Send notifications (only if enabled)
        if (emailsEnabled) {
          const flagLabels: Record<string, string> = {
            late_arrival: "Late Arrival",
            early_departure: "Early Departure",
            absent: "Absent",
          };

          const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

          const recipients = [employee.email, ...hrEmails];

          // Add manager
          let manager: { email: string; full_name: string | null } | null = null;
          if (employee.manager_id) {
            const { data: m } = await supabase
              .from("users")
              .select("email, full_name")
              .eq("id", employee.manager_id)
              .single();
            if (m) {
              manager = m;
              recipients.push(m.email);
            }
          }

          const { subject: emailSubject, html: emailHtml } = await loadAndRender("attendance_flag", {
            ...getUniversalVars(employee, manager, APP_URL),
            employee_name: employee.full_name || employee.email,
            flag_date: flagDate,
            flag_type: flagLabels[flag.type] ?? flag.type,
            scheduled_time: flag.scheduled,
            actual_time: flag.actual || "",
            deviation_minutes: String(flag.deviation),
          });

          const uniqueRecipients = [...new Set(recipients)];

          const result = await sendEmail({
            to: uniqueRecipients,
            subject: emailSubject,
            html: emailHtml,
          });

          // Log notification
          for (const email of uniqueRecipients) {
            await supabase.from("notification_log").insert({
              type: "attendance_flag",
              recipient_email: email,
              subject: `Attendance Flag: ${flag.type.replace("_", " ")}`,
              related_id: log.id,
              status: result.success ? "sent" : "failed",
            });
          }
        }
      }
    }

    // Handle employees with no attendance log (potentially absent)
    const dateObj = new Date(flagDate);
    const dayOfWeek = (dateObj.getDay() + 6) % 7;

    for (const user of allActiveUsers ?? []) {
      // Skip anyone who already has a log for the day — present, late, early,
      // inconclusive, on leave, etc. are all handled above; only genuinely
      // missing logs fall through here.
      if (employeesWithAnyLog.has(user.id)) continue;

      // Skip employees on approved leave (they may have no log at all if
      // DeskTime didn't sync them that day).
      if (employeesOnLeave.has(user.id)) continue;

      // Skip if it's a holiday for this employee's country
      if (user.holiday_country && holidayCountries.has(user.holiday_country)) continue;

      // Check if it's a rest day
      const { data: schedule } = await supabase
        .from("schedules")
        .select("is_rest_day, start_time")
        .eq("employee_id", user.id)
        .eq("day_of_week", dayOfWeek)
        .lte("effective_from", flagDate)
        .or(`effective_until.is.null,effective_until.gte.${flagDate}`)
        .limit(1)
        .maybeSingle();

      if (!schedule || schedule.is_rest_day) continue;

      // Check if already flagged
      const { data: existing } = await supabase
        .from("attendance_flags")
        .select("id")
        .eq("employee_id", user.id)
        .eq("flag_date", flagDate)
        .eq("flag_type", "absent")
        .maybeSingle();

      if (existing) continue;

      // Create absent flag
      await supabase.from("attendance_flags").insert({
        employee_id: user.id,
        flag_type: "absent",
        flag_date: flagDate,
        deviation_minutes: 0,
        scheduled_time: schedule.start_time,
      });

      flagsCreated++;
    }

    return NextResponse.json({
      success: true,
      date: flagDate,
      flagsCreated,
    });
  } catch (error) {
    console.error("Flag generation error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Flag generation failed",
      },
      { status: 500 }
    );
  }
}
