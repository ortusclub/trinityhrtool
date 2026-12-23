import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkCappedLeave, CAPPED_LEAVE_TYPES } from "@/lib/leave-cap";
import { orgLinks, isAboveInChain } from "@/lib/kpi/server";
import { syncLeaveTypes } from "@/lib/leave-types-registry";

const HR = ["hr_support", "hr_admin", "super_admin"];

// Would this leave take Birthday / Anniversary / CTO below zero?
// Body: { id } for an existing (pending) request, or the request fields.
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  await syncLeaveTypes(admin);
  const body = await request.json().catch(() => ({}));
  let req: { employee_id: string; leave_type: string; start_date: string; end_date: string | null; leave_duration: string | null; status?: string };
  if (body.id) {
    const { data } = await admin
      .from("leave_requests")
      .select("employee_id, leave_type, start_date, end_date, leave_duration, status")
      .eq("id", body.id)
      .maybeSingle();
    if (!data) return NextResponse.json({ error: "Leave not found" }, { status: 404 });
    req = data;
  } else {
    if (!body.employee_id || !body.leave_type || !body.start_date) {
      return NextResponse.json({ error: "employee_id, leave_type and start_date are required" }, { status: 400 });
    }
    req = body;
  }
  if (!CAPPED_LEAVE_TYPES.includes(req.leave_type)) return NextResponse.json({ ok: true });

  if (req.employee_id !== user.id) {
    const { data: me } = await admin.from("users").select("role").eq("id", user.id).single();
    if (!HR.includes(me?.role ?? "") && !isAboveInChain(await orgLinks(admin), user.id, req.employee_id)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }
  return NextResponse.json(await checkCappedLeave(admin, req, { isPendingItself: req.status === "pending" }));
}
