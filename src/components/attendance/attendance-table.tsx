"use client";

import { useState, useMemo } from "react";
import { attendanceDate } from "@/lib/biometric/parse";
import { createClient } from "@/lib/supabase/client";
import { Search, Flag } from "lucide-react";

interface AttendanceLog {
  id: string;
  date: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  clock_in: string | null;
  clock_out: string | null;
  status: string;
  late_minutes: number | null;
  early_departure_minutes: number | null;
}

function formatScheduled(start: string | null, end: string | null): string {
  if (!start || !end) return "No schedule on file";
  return `${start.slice(0, 5)} - ${end.slice(0, 5)}`;
}

interface ScheduleInfo {
  day_of_week: number;
  work_location: string;
  is_rest_day: boolean;
  effective_from: string;
  effective_until: string | null;
}

interface AdjustmentInfo {
  requested_date: string;
  requested_work_location: string | null;
}

interface PunchInfo {
  punch_time: string;
}

interface Props {
  initialLogs: AttendanceLog[];
  userId: string;
  schedules: ScheduleInfo[];
  initialPunches: PunchInfo[];
  /** system_settings.shift_cutoff_hour — punches before it count as the
   *  previous day's shift. Defaults to the same 5am desktime-sync uses. */
  shiftCutoffHour?: number;
}

// Bucket each punch into the working day it belongs to. Punches before the
// shift cutoff (small hours) belong to the previous day's shift — see
// attendanceDate in lib/biometric/parse.
function bucketPunchDates(punches: PunchInfo[], cutoffHour: number): Set<string> {
  const set = new Set<string>();
  for (const p of punches) set.add(attendanceDate(p.punch_time, cutoffHour));
  return set;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatClockTime(iso: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleTimeString("en-PH", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Manila",
  });
}

export function AttendanceTable({ initialLogs, userId, schedules, initialPunches, shiftCutoffHour = 5 }: Props) {
  const [logs, setLogs] = useState(initialLogs);
  const [adjustments, setAdjustments] = useState<AdjustmentInfo[]>([]);
  const [biometricDates, setBiometricDates] = useState<Set<string>>(() =>
    bucketPunchDates(initialPunches, shiftCutoffHour)
  );
  const [loading, setLoading] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [filtered, setFiltered] = useState(false);

  // Build schedule lookup: day_of_week -> work_location
  const scheduleByDay = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of schedules) {
      if (!s.is_rest_day) {
        map.set(s.day_of_week, s.work_location);
      }
    }
    return map;
  }, [schedules]);

  // Build adjustment lookup: date -> requested_work_location
  const adjByDate = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const a of adjustments) {
      map.set(a.requested_date, a.requested_work_location);
    }
    return map;
  }, [adjustments]);

  function getLocation(log: AttendanceLog): string | null {
    // Skip non-working statuses
    if (["rest_day", "on_leave", "holiday", "absent", "no_schedule"].includes(log.status)) {
      return null;
    }

    // Check if there's an adjustment with a location for this date
    const adjLocation = adjByDate.get(log.date);
    if (adjLocation) return adjLocation;

    // Fall back to base schedule
    const dateObj = new Date(log.date + "T00:00:00");
    const dayOfWeek = (dateObj.getDay() + 6) % 7; // Monday=0
    return scheduleByDay.get(dayOfWeek) ?? null;
  }

  // Actual location based on biometric scanner (Office) or DeskTime activity
  // alone (Online). Returns null for non-working days or when neither source
  // recorded anything.
  function getActualLocation(log: AttendanceLog): "office" | "online" | null {
    if (["rest_day", "on_leave", "holiday", "absent", "no_schedule"].includes(log.status)) {
      return null;
    }
    if (biometricDates.has(log.date)) return "office";
    if (log.clock_in || log.clock_out) return "online";
    return null;
  }

  const fetchAuxData = async (from: string, to: string) => {
    const supabase = createClient();
    const punchFrom = `${from}T00:00:00+08:00`;
    const punchTo = `${to}T23:59:59.999+08:00`;
    const [{ data: adj }, { data: punches }] = await Promise.all([
      supabase
        .from("schedule_adjustments")
        .select("requested_date, requested_work_location")
        .eq("employee_id", userId)
        .eq("status", "approved")
        .gte("requested_date", from)
        .lte("requested_date", to)
        // Oldest first so the most recent approved adjustment wins when a date
        // has more than one (the date→value map keeps the last write).
        .order("created_at", { ascending: true }),
      supabase
        .from("biometric_punches")
        .select("punch_time")
        .eq("employee_id", userId)
        .gte("punch_time", punchFrom)
        .lte("punch_time", punchTo),
    ]);
    setAdjustments(adj ?? []);
    setBiometricDates(bucketPunchDates(punches ?? [], shiftCutoffHour));
  };

  // Re-fetch adjustments for the initial logs range. Biometric punches are
  // seeded from initialPunches above, so we only refetch them if the user
  // changes the date filter.
  useMemo(() => {
    if (initialLogs.length > 0) {
      const dates = initialLogs.map((l) => l.date).sort();
      fetchAuxData(dates[0], dates[dates.length - 1]);
    }
  }, []);

  const handleFilter = async () => {
    if (!startDate || !endDate) return;

    setLoading(true);
    const supabase = createClient();

    const [{ data }] = await Promise.all([
      supabase
        .from("attendance_logs")
        .select("*")
        .eq("employee_id", userId)
        .gte("date", startDate)
        .lte("date", endDate)
        .order("date", { ascending: false }),
      fetchAuxData(startDate, endDate),
    ]);

    setLogs(data ?? []);
    setFiltered(true);
    setLoading(false);
  };

  const handleReset = async () => {
    setLoading(true);
    const supabase = createClient();

    const { data } = await supabase
      .from("attendance_logs")
      .select("*")
      .eq("employee_id", userId)
      .order("date", { ascending: false })
      .limit(30);

    const newLogs = data ?? [];
    setLogs(newLogs);
    setStartDate("");
    setEndDate("");
    setFiltered(false);

    if (newLogs.length > 0) {
      const dates = newLogs.map((l) => l.date).sort();
      await fetchAuxData(dates[0], dates[dates.length - 1]);
    }

    setLoading(false);
  };

  return (
    <div className="space-y-4">
      {/* Date range filter */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600">From</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600">To</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
        <button
          onClick={handleFilter}
          disabled={loading || !startDate || !endDate}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Search size={16} />
          {loading ? "Loading..." : "Filter"}
        </button>
        {filtered && (
          <button
            onClick={handleReset}
            disabled={loading}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Reset
          </button>
        )}
        <span className="text-xs text-gray-500">
          {filtered
            ? `Showing ${logs.length} record(s)`
            : `Showing last 30 days`}
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        {logs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left">
                  <th className="px-6 py-3 font-medium text-gray-600">Date</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Scheduled</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Working Location</th>
                  <th
                    className="px-6 py-3 font-medium text-gray-600"
                    title="Actual location based on biometric punches (Office) or tracked computer activity (Online)"
                  >
                    Actual Location
                  </th>
                  <th className="px-6 py-3 font-medium text-gray-600">Clock In</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Clock Out</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Status</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Late (min)</th>
                  <th className="px-6 py-3 font-medium text-gray-600">Early Out (min)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.map((log) => {
                  const location = getLocation(log);
                  const actual = getActualLocation(log);
                  return (
                    <tr key={log.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4">{formatDate(log.date)}</td>
                      <td className="px-6 py-4">
                        {log.scheduled_start && log.scheduled_end ? (
                          formatScheduled(log.scheduled_start, log.scheduled_end)
                        ) : (
                          <span className="text-xs italic text-gray-400">
                            No schedule on file
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {location ? (
                          <span
                            className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                              location === "office"
                                ? "bg-blue-100 text-blue-700"
                                : "bg-green-100 text-green-700"
                            }`}
                          >
                            {location === "office" ? "Office" : "Online"}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {actual ? (
                          (() => {
                            const mismatch = location != null && location !== actual;
                            return (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${
                                  actual === "office"
                                    ? "bg-indigo-50 text-indigo-700"
                                    : "bg-teal-50 text-teal-700"
                                } ${mismatch ? "ring-1 ring-red-500" : ""}`}
                                title={
                                  mismatch
                                    ? actual === "office"
                                      ? "Different from planned location"
                                      : "Planned to be in office"
                                    : undefined
                                }
                              >
                                {mismatch && (
                                  <Flag size={12} className="fill-red-500 text-red-500" />
                                )}
                                {actual === "office" ? "Office" : "Online"}
                              </span>
                            );
                          })()
                        ) : (
                          <span className="text-xs text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-6 py-4">{formatClockTime(log.clock_in)}</td>
                      <td className="px-6 py-4">{formatClockTime(log.clock_out)}</td>
                      <td className="px-6 py-4">
                        <StatusBadge status={log.status} />
                      </td>
                      <td className="px-6 py-4">{log.late_minutes ?? "-"}</td>
                      <td className="px-6 py-4">{log.early_departure_minutes ?? "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-center text-gray-500">
            No attendance records found{filtered ? " for this date range" : ""}.
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    on_time: "bg-green-100 text-green-700",
    late_arrival: "bg-yellow-100 text-yellow-700",
    early_departure: "bg-orange-100 text-orange-700",
    late_and_early: "bg-red-100 text-red-700",
    absent: "bg-red-100 text-red-700",
    rest_day: "bg-gray-100 text-gray-600",
    on_leave: "bg-blue-100 text-blue-700",
    holiday: "bg-orange-200 text-orange-900",
    working: "bg-green-50 text-green-600",
    no_schedule: "bg-gray-100 text-gray-500",
  };

  const labels: Record<string, string> = {
    on_time: "On Time",
    late_arrival: "Late",
    early_departure: "Early Out",
    late_and_early: "Late & Early",
    absent: "Absent",
    rest_day: "Rest Day",
    on_leave: "On Leave",
    holiday: "Holiday",
    working: "Working",
    no_schedule: "No Schedule",
  };

  return (
    <span
      className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${styles[status] ?? "bg-gray-100"}`}
    >
      {labels[status] ?? status}
    </span>
  );
}
