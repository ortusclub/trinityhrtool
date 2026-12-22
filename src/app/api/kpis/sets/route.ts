import { NextResponse } from "next/server";
import { cleanItems, insertSet, kpiAuth, periodFrom } from "@/lib/kpi/server";

/** POST { employee_id, period_type, period, year, items[] } → assign a KPI set for a period. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!body.employee_id) return NextResponse.json({ error: "employee_id is required" }, { status: 400 });
  const auth = await kpiAuth(body.employee_id);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const period = periodFrom(body);
  if (!period) return NextResponse.json({ error: "Pick a period" }, { status: 400 });
  const cleaned = cleanItems(body.items);
  if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });

  const res = await insertSet(auth.admin, body.employee_id, period, cleaned.items, auth.viewerId);
  if ("error" in res) {
    return NextResponse.json(
      { error: res.duplicate ? `They already have KPIs for ${period.label}. Edit those instead.` : res.error },
      { status: res.duplicate ? 409 : 500 }
    );
  }
  return NextResponse.json({ id: res.id });
}
