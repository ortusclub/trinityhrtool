import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { trackerConfigured } from "@/lib/tracker/client";
import { syncTrackerDate } from "@/lib/tracker/sync";

// Lets an HR admin refresh one date of tracker numbers from the compare page.
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: currentUser } = await supabase
    .from("users")
    .select("role")
    .eq("id", authUser.id)
    .single();
  if (!currentUser || !["hr_admin", "super_admin"].includes(currentUser.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!trackerConfigured()) {
    return NextResponse.json({ error: "The tracker address and secret are not set yet" }, { status: 400 });
  }

  const { date } = await request.json();
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Date required (YYYY-MM-DD)" }, { status: 400 });
  }

  try {
    return NextResponse.json({ success: true, ...(await syncTrackerDate(date)) });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sync failed" },
      { status: 500 }
    );
  }
}
