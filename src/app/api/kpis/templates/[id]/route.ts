import { NextResponse } from "next/server";
import { cleanTemplate, kpiHrAuth } from "@/lib/kpi/server";

/**
 * KPI library template (HR). Editing or deleting a template never changes
 * KPIs already assigned from it: those are copies.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await kpiHrAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const t = cleanTemplate(await request.json().catch(() => ({})));
  if ("error" in t) return NextResponse.json({ error: t.error }, { status: 400 });
  const { error, count } = await auth.admin
    .from("kpi_templates")
    .update({ ...t.row, updated_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!count) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await kpiHrAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const { error } = await auth.admin.from("kpi_templates").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
