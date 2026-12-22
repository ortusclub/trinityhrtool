import { NextResponse } from "next/server";
import { cleanTemplate, kpiHrAuth } from "@/lib/kpi/server";

/** POST { name, description, items[] } → add a template to the KPI library (HR). */
export async function POST(request: Request) {
  const auth = await kpiHrAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const t = cleanTemplate(await request.json().catch(() => ({})));
  if ("error" in t) return NextResponse.json({ error: t.error }, { status: 400 });
  const { data, error } = await auth.admin
    .from("kpi_templates")
    .insert({ ...t.row, created_by: auth.viewerId })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: data.id });
}
