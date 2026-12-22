import { NextResponse } from "next/server";
import { KPI_PERIODS, kpiPeriod, parseKpiPeriod } from "@/lib/kpi";
import { cleanItems, insertSet, kpiHrAuth, type ItemInput } from "@/lib/kpi/server";

type InSet = { email: string; period: string; items: ItemInput[] };
type Outcome = { email: string; period: string; name?: string; kpis: number; status: "ok" | "exists" | "error"; message?: string };

const UNIT_ALIASES: Record<string, string> = {
  number: "number",
  numeric: "number",
  count: "number",
  percent: "percent",
  percentage: "percent",
  "%": "percent",
  currency: "currency",
  money: "currency",
  pass_fail: "pass_fail",
  "pass/fail": "pass_fail",
  passfail: "pass_fail",
  "pass fail": "pass_fail",
};

/** "Q1 2027" / "H2 2027" / "Annual 2027" / "Jan 2027" → dates, or null if not one of those. */
function periodOf(label: string) {
  const clean = label.trim().replace(/\s+/g, " ");
  if (!/^(Q[1-4]|H[12]|Annual|[A-Z][a-z]{2}) \d{4}$/.test(clean)) return null;
  const p = parseKpiPeriod(clean);
  if (p.type === "Monthly" && !KPI_PERIODS.Monthly.includes(p.period)) return null;
  const out = kpiPeriod(p.type, p.period, p.year);
  return out.label === clean ? out : null;
}

/**
 * POST { sets: [{ email, period, items[] }], commit?: boolean } (HR only).
 * Checks every set (person exists, period valid, KPIs valid, weights = 100)
 * and reports each. With commit, creates the valid ones; people who already
 * have KPIs for that period are skipped, never overwritten.
 */
export async function POST(request: Request) {
  const auth = await kpiHrAuth();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { sets?: InSet[]; commit?: boolean };
  const sets = Array.isArray(body.sets) ? body.sets : [];
  if (sets.length === 0) return NextResponse.json({ error: "The file has no KPI rows" }, { status: 400 });
  if (sets.length > 2000) return NextResponse.json({ error: "Upload at most 2,000 people at a time" }, { status: 400 });

  const { admin, viewerId } = auth;
  const emails = Array.from(new Set(sets.map((s) => s.email.trim().toLowerCase())));
  const users: { id: string; email: string; full_name: string; is_active: boolean }[] = [];
  for (let i = 0; i < emails.length; i += 200) {
    const { data } = await admin
      .from("users")
      .select("id, email, full_name, is_active")
      .in("email", emails.slice(i, i + 200));
    users.push(...(data ?? []));
  }
  const userOf = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const ids = users.map((u) => u.id);
  const existing = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin.from("kpi_sets").select("employee_id, period_label").in("employee_id", ids.slice(i, i + 200));
    for (const r of data ?? []) existing.add(`${r.employee_id}|${r.period_label}`);
  }

  const outcomes: Outcome[] = [];
  const seen = new Set<string>();
  for (const s of sets) {
    const o: Outcome = { email: s.email, period: s.period, kpis: s.items?.length ?? 0, status: "ok" };
    outcomes.push(o);
    const u = userOf.get(s.email.trim().toLowerCase());
    if (!u) {
      o.status = "error";
      o.message = "No employee with this email";
      continue;
    }
    o.name = u.full_name;
    if (!u.is_active) {
      o.status = "error";
      o.message = "This person is no longer active";
      continue;
    }
    const period = periodOf(s.period);
    if (!period) {
      o.status = "error";
      o.message = `Period "${s.period}" isn't valid. Use e.g. Q1 2027, H2 2027, Annual 2027 or Jan 2027`;
      continue;
    }
    o.period = period.label;
    const key = `${u.id}|${period.label}`;
    if (seen.has(key)) {
      o.status = "error";
      o.message = "This person and period appear twice in the file";
      continue;
    }
    seen.add(key);
    const items = (s.items ?? []).map((it) => ({
      ...it,
      unit_type: UNIT_ALIASES[(it.unit_type ?? "number").toString().trim().toLowerCase()] ?? it.unit_type,
    }));
    const cleaned = cleanItems(items);
    if ("error" in cleaned) {
      o.status = "error";
      o.message = cleaned.error;
      continue;
    }
    if (existing.has(key)) {
      o.status = "exists";
      o.message = `Already has ${period.label} KPIs; will be skipped`;
      continue;
    }
    if (body.commit) {
      const res = await insertSet(admin, u.id, period, cleaned.items, viewerId);
      if ("error" in res) {
        o.status = res.duplicate ? "exists" : "error";
        o.message = res.duplicate ? `Already has ${period.label} KPIs; skipped` : res.error;
      }
    }
  }
  return NextResponse.json({
    committed: !!body.commit,
    outcomes,
    ok: outcomes.filter((o) => o.status === "ok").length,
    exists: outcomes.filter((o) => o.status === "exists").length,
    errors: outcomes.filter((o) => o.status === "error").length,
  });
}
