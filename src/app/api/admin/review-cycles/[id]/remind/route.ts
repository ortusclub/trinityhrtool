import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";
import { isPastReviewDeadline } from "@/lib/performance/deadline";
import { sendRemindNow } from "@/lib/performance/notify";

/** POST → HR emails everyone in an open cycle who still has a review to submit. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: caller } = await supabase.from("users").select("role").eq("id", authUser.id).single();
  if (!caller || !canManagePerformance(caller.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  const admin = createAdminClient();
  const { data: cycle } = await admin.from("review_cycles").select("status").eq("id", id).single();
  if (!cycle) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (cycle.status !== "open") {
    return NextResponse.json({ error: "Reminders only go out for open cycles." }, { status: 409 });
  }
  const sent = await sendRemindNow(admin, id, (due, tz) => isPastReviewDeadline(due, tz));
  if (sent === null) {
    return NextResponse.json(
      { error: "Performance review emails are switched off (Admin → Settings → Emails)." },
      { status: 409 }
    );
  }
  return NextResponse.json({ sent });
}
