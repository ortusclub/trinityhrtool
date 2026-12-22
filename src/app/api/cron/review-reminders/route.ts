import { NextResponse } from "next/server";
import { addDays, format, parseISO } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/performance/deadline";
import { sendDueReminders, sendOverdueDigest } from "@/lib/performance/notify";

/**
 * Daily at 9:00 AM Manila (01:00 UTC):
 *  - reminds each person of reviews due in N days or due today, on their own
 *    deadline and their own calendar (N = system setting
 *    `review_reminder_days`, default 3)
 *  - the day after a cycle's due date, sends HR who didn't submit
 * Both only send when `performance_review_emails_enabled` is "true".
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: setting } = await admin
    .from("system_settings")
    .select("value")
    .eq("key", "review_reminder_days")
    .maybeSingle();
  const days = Math.max(1, Math.round(Number(setting?.value ?? 3)) || 3);
  const shift = (d: string, n: number) => format(addDays(parseISO(d), n), "yyyy-MM-dd");

  const reminders = await sendDueReminders(admin, (tz) => todayIn(tz), shift, days);
  const digest = await sendOverdueDigest(admin, shift(todayIn("Asia/Manila"), -1));
  return NextResponse.json({
    reminderDays: days,
    remindersSent: reminders.sent,
    overdueDigestsSent: digest.sent,
  });
}
