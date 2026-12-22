import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPastReviewDeadline, todayIn } from "@/lib/performance/deadline";
import { participantTimezones } from "@/lib/performance/stage";
import { notifyCycleOpened } from "@/lib/performance/notify";

/**
 * Cron every 4 hours (00/04/08/12/16/20 UTC = 8am, 12pm, 4pm, 8pm, 12am,
 * 4am Manila): opens draft review cycles on their "Reviews open" date.
 *
 * A cycle opens at 00:00 on its open date in the EARLIEST participant
 * timezone (Manila before Berlin), so nobody starts their open date unable
 * to write. Each person's deadline is still 23:59 on the due date in their
 * own timezone (lib/performance/deadline.ts).
 *
 * Skipped, and left as drafts for HR: cycles with no template, no
 * participants, or whose due date has already passed for everyone.
 * HR can still press "Open cycle" any time to start early.
 *
 * Pass ?dry=1 to preview without changing anything.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const dryRun = new URL(request.url).searchParams.get("dry") === "1";
  const admin = createAdminClient();

  const { data: drafts, error } = await admin
    .from("review_cycles")
    .select("id, name, template_id, start_date, end_date")
    .eq("status", "draft");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const tzByCycle = await participantTimezones(
    admin,
    (drafts ?? []).map((c) => c.id)
  );

  const opened: string[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const c of drafts ?? []) {
    const tzs = tzByCycle.get(c.id) ?? [];
    // Not yet the open date anywhere a participant is.
    const dateTzs = tzs.length > 0 ? tzs : ["Asia/Manila"];
    if (!dateTzs.some((tz) => todayIn(tz) >= c.start_date)) continue;
    if (!c.template_id) {
      skipped.push({ name: c.name, reason: "no template" });
      continue;
    }
    if (tzs.length === 0) {
      skipped.push({ name: c.name, reason: "no participants" });
      continue;
    }
    if (tzs.every((tz) => isPastReviewDeadline(c.end_date, tz))) {
      skipped.push({ name: c.name, reason: "due date already passed" });
      continue;
    }
    if (!dryRun) {
      const { error: upErr } = await admin
        .from("review_cycles")
        .update({ status: "open", updated_at: new Date().toISOString() })
        .eq("id", c.id)
        .eq("status", "draft");
      if (upErr) {
        skipped.push({ name: c.name, reason: upErr.message });
        continue;
      }
      await notifyCycleOpened(admin, c.id);
    }
    opened.push(c.name);
  }

  return NextResponse.json({ dryRun, opened, skipped });
}
