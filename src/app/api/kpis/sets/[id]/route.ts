import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanItems, kpiAuth, periodFrom } from "@/lib/kpi/server";

async function load(id: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("kpi_sets").select("id, employee_id").eq("id", id).maybeSingle();
  return data;
}

/**
 * PATCH { period_type?, period?, year?, items[] } → edit a set. Components
 * keep their id (and their actual/score) when kept; new ones are added and
 * missing ones removed.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = await load(id);
  if (!set) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const auth = await kpiAuth(set.employee_id);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { admin } = auth;
  const body = await request.json().catch(() => ({}));
  const cleaned = cleanItems(body.items);
  if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });

  const now = new Date().toISOString();
  if (body.period_type) {
    const period = periodFrom(body);
    if (!period) return NextResponse.json({ error: "Pick a period" }, { status: 400 });
    const { error } = await admin
      .from("kpi_sets")
      .update({ period_label: period.label, period_start: period.start, period_end: period.end, updated_at: now })
      .eq("id", id);
    if (error) {
      const dup = error.code === "23505";
      return NextResponse.json(
        { error: dup ? `They already have KPIs for ${period.label}.` : error.message },
        { status: dup ? 409 : 500 }
      );
    }
  }

  const { data: existing } = await admin.from("kpi_items").select("id").eq("set_id", id);
  const keep = new Set(cleaned.items.map((i) => i.id).filter(Boolean));
  const remove = (existing ?? []).map((e) => e.id).filter((eid) => !keep.has(eid));
  if (remove.length) await admin.from("kpi_items").delete().in("id", remove);
  for (const [i, it] of cleaned.items.entries()) {
    const fields = {
      name: it.name,
      description: it.description,
      unit_type: it.unit_type,
      unit: it.unit,
      currency: it.currency,
      direction: it.direction,
      start_value: it.start_value,
      target: it.target,
      weight: it.weight,
      sort_order: i,
      updated_at: now,
    };
    const { error } =
      it.id && (existing ?? []).some((e) => e.id === it.id)
        ? await admin.from("kpi_items").update(fields).eq("id", it.id).eq("set_id", id)
        : await admin.from("kpi_items").insert({ ...fields, set_id: id });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  await admin.from("kpi_sets").update({ updated_at: now }).eq("id", id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = await load(id);
  if (!set) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const auth = await kpiAuth(set.employee_id);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { error } = await auth.admin.from("kpi_sets").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
