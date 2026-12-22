import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/performance/deadline";
import { sendKpiReminders } from "@/lib/kpi/notify";

/**
 * 9:00 AM Manila (01:00 UTC) daily in Jan, Apr, Jul and Oct. Sends on the
 * 1st, every Monday and the last day of the month: managers with direct
 * reports whose KPIs for the period that just ended still lack results.
 * ?force=1 → skip the reminder-day check (still respects the email toggle).
 */
export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const today = todayIn("Asia/Manila");
  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await sendKpiReminders(createAdminClient(), today, force);
  return NextResponse.json({ today, ...result });
}
