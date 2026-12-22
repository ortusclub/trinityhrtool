import { NextResponse } from "next/server";
import { cleanItems, insertSet, isAboveInChain, kpiManagerAuth, orgLinks, periodFrom } from "@/lib/kpi/server";
import { canManagePerformance } from "@/lib/utils";

/**
 * POST { employee_ids[], period_type, period, year, items[] } → give the same
 * KPIs to several people for one period. People who already have KPIs for
 * that period are skipped (and listed), not overwritten.
 */
export async function POST(request: Request) {
  const auth = await kpiManagerAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.employee_ids) ? Array.from(new Set(body.employee_ids)) : [];
  if (ids.length === 0) return NextResponse.json({ error: "Pick at least one person" }, { status: 400 });
  const period = periodFrom(body);
  if (!period) return NextResponse.json({ error: "Pick a period" }, { status: 400 });
  const cleaned = cleanItems(body.items);
  if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });

  const { admin, viewerId } = auth;
  const { data: viewer } = await admin.from("users").select("id, role").eq("id", viewerId).single();
  const { data: people } = await admin.from("users").select("id, manager_id, full_name").in("id", ids);
  const links = canManagePerformance(viewer?.role ?? "") ? [] : await orgLinks(admin);
  const allowed = (people ?? []).filter(
    (p) => canManagePerformance(viewer?.role ?? "") || isAboveInChain(links, viewerId, p.id)
  );
  if (allowed.length !== ids.length) {
    return NextResponse.json({ error: "You can only assign KPIs to people in your reporting line" }, { status: 403 });
  }

  const created: string[] = [];
  const skipped: string[] = [];
  for (const p of allowed) {
    const res = await insertSet(admin, p.id, period, cleaned.items, viewerId);
    if ("error" in res) {
      if (res.duplicate) skipped.push(p.full_name);
      else return NextResponse.json({ error: res.error, created: created.length }, { status: 500 });
    } else created.push(p.full_name);
  }
  return NextResponse.json({ created: created.length, skipped, period: period.label });
}
