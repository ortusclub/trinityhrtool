import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/helpers";
import { hasRole } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { SyncTrackerButton } from "@/components/admin/sync-tracker-button";

// Minutes between the tracker and DeskTime before a difference is flagged.
const TIME_TOLERANCE_MIN = 15;
const PRODUCTIVE_TOLERANCE_MIN = 30;

function addDays(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Minutes after midnight from "YYYY-MM-DD HH:mm:ss" (local clock time as sent by both systems). */
function minutesOf(ts: unknown): number | null {
  if (typeof ts !== "string") return null;
  const m = ts.match(/(\d{2}):(\d{2})(?::\d{2})?$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function clock(ts: unknown): string {
  const mins = minutesOf(ts);
  if (mins === null) return "-";
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function duration(secs: number | null | undefined): string {
  if (secs === null || secs === undefined) return "-";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function diffMinutes(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a - b;
}

function signed(n: number | null): string {
  if (n === null) return "-";
  return `${n > 0 ? "+" : ""}${n}m`;
}

export default async function TrackerComparePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const user = await getCurrentUser();
  if (user.role !== "hr_support" && !hasRole(user.role, "hr_admin")) {
    redirect("/");
  }
  const canSync = user.role !== "hr_support";

  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;

  // The role gate above is the access check, so read everything with the admin client.
  const supabase = createAdminClient();
  const [{ data: users }, { data: logs }, { data: tracker }] = await Promise.all([
    supabase
      .from("users")
      .select("id, full_name, email, desktime_employee_id")
      .eq("is_active", true)
      .order("full_name"),
    supabase.from("attendance_logs").select("employee_id, raw_response").eq("date", date),
    supabase.from("tracker_attendance_daily").select("*").eq("date", date),
  ]);

  const logByUser = new Map((logs ?? []).map((l) => [l.employee_id, l.raw_response as Record<string, unknown> | null]));
  const trackerByUser = new Map((tracker ?? []).map((t) => [t.employee_id, t]));

  const rows = (users ?? [])
    .filter((u) => u.desktime_employee_id !== null || trackerByUser.has(u.id))
    .map((u) => {
      const dt = logByUser.get(u.id) ?? null;
      const tr = trackerByUser.get(u.id) ?? null;
      const dtIn = minutesOf(dt?.arrived);
      const dtOut = minutesOf(dt?.left);
      const trIn = minutesOf(tr?.arrived_local);
      const trOut = minutesOf(tr?.left_local);
      const inDiff = diffMinutes(trIn, dtIn);
      const outDiff = diffMinutes(trOut, dtOut);
      const dtProductive = typeof dt?.productiveTime === "number" ? (dt.productiveTime as number) : null;
      const dtActive = typeof dt?.desktimeTime === "number" ? (dt.desktimeTime as number) : null;
      const prodDiff =
        dtProductive !== null && tr ? Math.round((tr.productive_secs - dtProductive) / 60) : null;

      let state: "ok" | "different" | "no_tracker" | "no_desktime";
      if (!tr) state = dt ? "no_tracker" : "no_desktime";
      else if (!dt) state = "no_desktime";
      else if (
        (inDiff !== null && Math.abs(inDiff) > TIME_TOLERANCE_MIN) ||
        (outDiff !== null && Math.abs(outDiff) > TIME_TOLERANCE_MIN) ||
        (prodDiff !== null && Math.abs(prodDiff) > PRODUCTIVE_TOLERANCE_MIN)
      ) {
        state = "different";
      } else state = "ok";

      return { u, dt, tr, dtIn, dtOut, trIn, trOut, inDiff, outDiff, dtProductive, dtActive, prodDiff, state };
    });

  const count = (s: string) => rows.filter((r) => r.state === s).length;
  const badge: Record<string, string> = {
    ok: "bg-green-50 text-green-700",
    different: "bg-amber-50 text-amber-800",
    no_tracker: "bg-gray-100 text-gray-600",
    no_desktime: "bg-gray-100 text-gray-600",
  };
  const label: Record<string, string> = {
    ok: "Close",
    different: "Different",
    no_tracker: "No tracker data",
    no_desktime: "No DeskTime data",
  };
  const order = { different: 0, no_tracker: 1, no_desktime: 2, ok: 3 } as const;
  rows.sort((a, b) => order[a.state] - order[b.state] || a.u.full_name.localeCompare(b.u.full_name));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[26px] leading-tight text-gray-900">Tracker vs DeskTime</h1>
        <p className="text-gray-600">
          Ortus Tracker numbers next to DeskTime, for comparison only. DeskTime is still what drives attendance,
          flags and reports.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={`/attendance/compare?date=${addDays(date, -1)}`}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50"
        >
          Previous day
        </Link>
        <form className="flex items-center gap-2" action="/attendance/compare">
          <input
            type="date"
            name="date"
            defaultValue={date}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50">
            Go
          </button>
        </form>
        <Link
          href={`/attendance/compare?date=${addDays(date, 1)}`}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50"
        >
          Next day
        </Link>
        {canSync && <SyncTrackerButton date={date} />}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(
          [
            ["Close", count("ok")],
            ["Different", count("different")],
            ["No tracker data", count("no_tracker")],
            ["No DeskTime data", count("no_desktime")],
          ] as const
        ).map(([name, n]) => (
          <div key={name} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-sm text-gray-500">{name}</p>
            <p className="mt-1 text-2xl font-semibold text-gray-900">{n}</p>
          </div>
        ))}
      </div>

      <p className="text-xs text-gray-500">
        Flagged as different when arrival or left is more than {TIME_TOLERANCE_MIN} minutes apart, or productive time
        is more than {PRODUCTIVE_TOLERANCE_MIN} minutes apart. Times are each person&apos;s local time.
      </p>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Person</th>
              <th className="px-4 py-3">Result</th>
              <th className="px-4 py-3">Arrived DT / Tracker</th>
              <th className="px-4 py-3">Diff</th>
              <th className="px-4 py-3">Left DT / Tracker</th>
              <th className="px-4 py-3">Diff</th>
              <th className="px-4 py-3">Productive DT / Tracker</th>
              <th className="px-4 py-3">Diff</th>
              <th className="px-4 py-3">Active DT / Tracker</th>
              <th className="px-4 py-3">At work (tracker)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-4 py-6 text-center text-gray-500">
                  Nothing to compare for this date yet.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.u.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-900">
                  {r.u.full_name}
                  <div className="text-xs font-normal text-gray-500">{r.u.email}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-1 text-xs font-medium ${badge[r.state]}`}>{label[r.state]}</span>
                </td>
                <td className="px-4 py-3 text-gray-700">
                  {clock(r.dt?.arrived)} / {clock(r.tr?.arrived_local)}
                </td>
                <td className="px-4 py-3 text-gray-700">{signed(r.inDiff)}</td>
                <td className="px-4 py-3 text-gray-700">
                  {clock(r.dt?.left)} / {clock(r.tr?.left_local)}
                </td>
                <td className="px-4 py-3 text-gray-700">{signed(r.outDiff)}</td>
                <td className="px-4 py-3 text-gray-700">
                  {duration(r.dtProductive)} / {duration(r.tr?.productive_secs)}
                </td>
                <td className="px-4 py-3 text-gray-700">{signed(r.prodDiff)}</td>
                <td className="px-4 py-3 text-gray-700">
                  {duration(r.dtActive)} / {duration(r.tr?.active_secs)}
                </td>
                <td className="px-4 py-3 text-gray-700">{duration(r.tr?.at_work_secs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
