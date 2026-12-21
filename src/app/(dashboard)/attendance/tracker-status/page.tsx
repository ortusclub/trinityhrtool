import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/helpers";
import { hasRole } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchTrackerDay, trackerConfigured } from "@/lib/tracker/client";
import {
  buildTrackerStatus,
  makeWorkCalendar,
  silentFor,
  LOOKBACK_DAYS,
  NOT_REPORTING_AFTER_WORK_DAYS,
  type ScheduleRow,
  type TrackerState,
  type TrackerStatusReport,
} from "@/lib/tracker/status";

export const dynamic = "force-dynamic";

const BADGE: Record<TrackerState, string> = {
  no_account: "bg-red-100 text-red-700",
  never_linked: "bg-red-100 text-red-700",
  not_reporting: "bg-amber-100 text-amber-700",
  on_leave: "bg-blue-100 text-blue-700",
  reporting: "bg-green-100 text-green-700",
};
const LABEL: Record<TrackerState, string> = {
  no_account: "Not in the tracker",
  never_linked: "App never signed in",
  not_reporting: "Not reporting",
  on_leave: "On leave",
  reporting: "Reporting",
};
const WHAT_TO_DO: Record<TrackerState, string> = {
  no_account: "Add them in Ortus Tracker with the same email as here.",
  never_linked: "They need to install the app and sign in.",
  not_reporting: "The app is closed, signed out or removed. Ask them to open it.",
  on_leave: "",
  reporting: "",
};

export default async function TrackerStatusPage() {
  const user = await getCurrentUser();
  if (user.role !== "hr_support" && !hasRole(user.role, "hr_admin")) {
    redirect("/");
  }

  const supabase = createAdminClient();
  const { data: users } = await supabase
    .from("users")
    .select("id, full_name, email, timezone, holiday_country")
    .eq("is_active", true)
    .order("full_name");

  const now = new Date();

  // What each person's working days were, so weekends, holidays and leave are not
  // mistaken for a silent app.
  const since = new Date(now.getTime() - (LOOKBACK_DAYS + 2) * 86_400_000).toISOString().slice(0, 10);
  const until = new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
  const schedules: ScheduleRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page } = await supabase
      .from("schedules")
      .select("employee_id, day_of_week, is_rest_day, effective_from, effective_until")
      .or(`effective_until.is.null,effective_until.gte.${since}`)
      .order("employee_id")
      .order("effective_from")
      .range(from, from + 999);
    schedules.push(...((page ?? []) as ScheduleRow[]));
    if (!page || page.length < 1000) break;
  }
  const [{ data: holidays }, { data: leaves }] = await Promise.all([
    supabase.from("holidays").select("date, country").gte("date", since).lte("date", until),
    supabase
      .from("leave_requests")
      .select("employee_id, start_date, end_date, leave_duration")
      .eq("status", "approved")
      .lte("start_date", until)
      .gte("end_date", since),
  ]);
  const calendar = makeWorkCalendar(schedules, holidays ?? [], leaves ?? []);
  let report: TrackerStatusReport | null = null;
  let problem: string | null = null;
  if (!trackerConfigured()) {
    problem = "The tracker address and secret are not set yet, so there is nothing to show.";
  } else {
    try {
      report = buildTrackerStatus(users ?? [], await fetchTrackerDay(now.toISOString().slice(0, 10)), now, calendar);
    } catch (error) {
      problem = `Could not reach Ortus Tracker: ${error instanceof Error ? error.message : "unknown error"}`;
    }
  }

  const count = (state: TrackerState) => report?.rows.filter((r) => r.state === state).length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[26px] leading-tight text-gray-900">Tracker status</h1>
        <p className="text-gray-600">
          Who is sending data from Ortus Tracker right now. Someone whose app is not reporting has no attendance
          data, which is different from being absent.{" "}
          <Link href="/attendance/compare" className="text-blue-600 hover:underline">
            Compare with DeskTime
          </Link>
        </p>
      </div>

      {problem && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{problem}</div>}

      {report && !report.hasLastSeen && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          This version of Ortus Tracker does not say when each app last reported in, so everyone it knows shows as
          &quot;App never signed in&quot;. Update the tracker dashboard to see the real status.
        </div>
      )}

      {report && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {(["no_account", "never_linked", "not_reporting", "on_leave", "reporting"] as const).map((state) => (
              <span key={state} className={`rounded-full px-3 py-1 font-medium ${BADGE[state]}`}>
                {count(state)} {LABEL[state]}
              </span>
            ))}
            <span className="text-xs text-gray-500">
              Not reporting means the app made no contact on {NOT_REPORTING_AFTER_WORK_DAYS} or more of the
              person&apos;s working days. Rest days, holidays and approved leave are not counted.
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">App last reported</th>
                  <th className="px-4 py-3">What to do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.rows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-gray-500">
                      No active people to show.
                    </td>
                  </tr>
                )}
                {report.rows.map((r) => (
                  <tr key={r.user.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {r.user.full_name || r.user.email}
                      <div className="text-xs font-normal text-gray-500">{r.user.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${BADGE[r.state]}`}>
                        {LABEL[r.state]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {r.state === "no_account" ? "-" : r.isOnline ? "Online now" : silentFor(r.hoursSilent)}
                      {r.missedWorkDays > 0 && (
                        <div className="text-xs text-gray-500">
                          {r.missedWorkDays} working day{r.missedWorkDays === 1 ? "" : "s"} missed
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{WHAT_TO_DO[r.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {report.unmatchedTrackerEmails.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
              <p className="font-medium text-gray-900">
                In the tracker but not matched to anyone here ({report.unmatchedTrackerEmails.length})
              </p>
              <p className="mt-1 text-gray-600">
                People are matched by email. These tracker emails have no active person here, so their attendance
                is not picked up: fix the email on one side, or deactivate them in the tracker if they have left.
              </p>
              <p className="mt-2 break-words text-gray-700">{report.unmatchedTrackerEmails.join(", ")}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
