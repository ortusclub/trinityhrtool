import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { kpiAuth } from "@/lib/kpi/server";
import { cleanNumber } from "@/lib/kpi";

/**
 * PATCH { actual, note } → record a component's result (null clears it).
 * The score is worked out from the result; nobody types it in.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = createAdminClient();
  const { data: item } = await admin
    .from("kpi_items")
    .select("id, unit_type, set:kpi_sets(employee_id)")
    .eq("id", id)
    .maybeSingle();
  const set = (Array.isArray(item?.set) ? item?.set[0] : item?.set) as { employee_id: string } | null | undefined;
  if (!item || !set) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const auth = await kpiAuth(set.employee_id);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = (await request.json().catch(() => ({}))) as { actual?: number | string | null; note?: string | null };
  const raw = body.actual === null || body.actual === undefined ? "" : cleanNumber(String(body.actual));
  let actual = raw === "" ? null : Number(raw);
  if (actual !== null && !Number.isFinite(actual)) {
    return NextResponse.json({ error: "The result must be a number" }, { status: 400 });
  }
  if (actual !== null && item.unit_type === "pass_fail") actual = actual >= 1 ? 1 : 0;
  const now = new Date().toISOString();
  const { error } = await admin
    .from("kpi_items")
    .update({
      actual,
      note: body.note?.trim() || null,
      recorded_by: actual === null ? null : auth.viewerId,
      recorded_at: actual === null ? null : now,
      updated_at: now,
    })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
