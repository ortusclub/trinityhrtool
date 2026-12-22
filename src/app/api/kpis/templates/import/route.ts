import { NextResponse } from "next/server";
import { cleanTemplate, kpiHrAuth, type ItemInput } from "@/lib/kpi/server";

type InTemplate = { name: string; department?: string; role?: string; description?: string; items: ItemInput[] };
type Outcome = { name: string; kpis: number; status: "ok" | "exists" | "error"; message?: string };

const UNIT_ALIASES: Record<string, string> = {
  number: "number", numeric: "number", count: "number",
  percent: "percent", percentage: "percent", "%": "percent",
  currency: "currency", money: "currency",
  pass_fail: "pass_fail", "pass/fail": "pass_fail", passfail: "pass_fail", "pass fail": "pass_fail",
};

/**
 * POST { templates: [...], commit?: boolean } (HR). Checks each template
 * (name, department, KPIs, weights = 100) and reports it; with commit, adds
 * the valid ones to the library. A name already in the library is skipped,
 * never overwritten.
 */
export async function POST(request: Request) {
  const auth = await kpiHrAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { templates?: InTemplate[]; commit?: boolean };
  const list = Array.isArray(body.templates) ? body.templates : [];
  if (list.length === 0) return NextResponse.json({ error: "The file has no templates" }, { status: 400 });
  if (list.length > 500) return NextResponse.json({ error: "Upload at most 500 templates at a time" }, { status: 400 });

  const { admin, viewerId } = auth;
  const [{ data: existing }, { data: depts }] = await Promise.all([
    admin.from("kpi_templates").select("name"),
    admin.from("users").select("department").eq("is_active", true).not("department", "is", null),
  ]);
  const taken = new Set((existing ?? []).map((t) => t.name.trim().toLowerCase()));
  const deptOf = new Map((depts ?? []).map((d) => [String(d.department).toLowerCase(), String(d.department)]));

  const outcomes: Outcome[] = [];
  const seen = new Set<string>();
  for (const t of list) {
    const o: Outcome = { name: t.name, kpis: t.items?.length ?? 0, status: "ok" };
    outcomes.push(o);
    const key = (t.name ?? "").trim().toLowerCase();
    if (key && seen.has(key)) {
      o.status = "error";
      o.message = "This name appears twice in the file with different details";
      continue;
    }
    seen.add(key);
    let department: string | null = null;
    if (t.department?.trim() && !["any", "all", "any department"].includes(t.department.trim().toLowerCase())) {
      department = deptOf.get(t.department.trim().toLowerCase()) ?? null;
      if (!department) {
        o.status = "error";
        o.message = `Department "${t.department}" doesn't match any department`;
        continue;
      }
    }
    const items = (t.items ?? []).map((it) => ({
      ...it,
      unit_type: UNIT_ALIASES[(it.unit_type ?? "number").toString().trim().toLowerCase()] ?? it.unit_type,
    }));
    const clean = cleanTemplate({ name: t.name, description: t.description, department, role: t.role, items });
    if ("error" in clean) {
      o.status = "error";
      o.message = clean.error;
      continue;
    }
    if (taken.has(key)) {
      o.status = "exists";
      o.message = "A template with this name is already in the library; will be skipped";
      continue;
    }
    if (body.commit) {
      const { error } = await admin.from("kpi_templates").insert({ ...clean.row, created_by: viewerId });
      if (error) {
        o.status = "error";
        o.message = error.message;
      } else taken.add(key);
    }
  }
  return NextResponse.json({
    committed: !!body.commit,
    outcomes,
    ok: outcomes.filter((x) => x.status === "ok").length,
    exists: outcomes.filter((x) => x.status === "exists").length,
    errors: outcomes.filter((x) => x.status === "error").length,
  });
}
