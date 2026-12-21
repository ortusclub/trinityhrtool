import { NextResponse } from "next/server";
import { trackerConfigured } from "@/lib/tracker/client";
import { syncTrackerDate, type TrackerSyncResult } from "@/lib/tracker/sync";

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

// Copies Ortus Tracker numbers into their own table so they can be compared with
// DeskTime. When the attendance_source setting is "tracker" it also writes
// attendance_logs; until then attendance_logs and flags are left to DeskTime.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Until the tracker address and secret are set, do nothing (and do not fail the cron).
  if (!trackerConfigured()) {
    return NextResponse.json({ success: true, skipped: "tracker is not configured" });
  }

  const url = new URL(request.url);
  const requested = url.searchParams.get("date");
  if (requested && !/^\d{4}-\d{2}-\d{2}$/.test(requested)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }

  // The tracker reports each person's own calendar day, so cover yesterday, today
  // and tomorrow (UTC) to reach every timezone. People who have not started their
  // day yet are skipped.
  const now = new Date();
  const dates = requested
    ? [requested]
    : [-1, 0, 1].map((offset) => isoDate(new Date(now.getTime() + offset * 86_400_000)));

  const results: (TrackerSyncResult | { date: string; error: string })[] = [];
  for (const date of dates) {
    try {
      results.push(await syncTrackerDate(date));
    } catch (error) {
      results.push({ date, error: error instanceof Error ? error.message : "Sync failed" });
    }
  }
  const failed = results.some((r) => "error" in r);
  return NextResponse.json({ success: !failed, results }, { status: failed ? 500 : 200 });
}
