import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";
import { cleanNumber, KPI_PERIODS, kpiPeriod, type KpiDirection, type KpiPeriodType, type KpiUnitType } from "@/lib/kpi";

/** The signed-in user, and whether they may manage this employee's KPIs. */
export async function kpiAuth(employeeId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized", status: 401 } as const;
  const admin = createAdminClient();
  const [{ data: viewer }, { data: employee }] = await Promise.all([
    admin.from("users").select("id, role").eq("id", user.id).single(),
    admin.from("users").select("id, manager_id").eq("id", employeeId).single(),
  ]);
  if (!viewer) return { error: "Unauthorized", status: 401 } as const;
  if (!employee) return { error: "Employee not found", status: 404 } as const;
  if (!(await canManageKpisOf(admin, viewer, employee.id))) {
    return { error: "Only their managers or HR can change these KPIs", status: 403 } as const;
  }
  return { admin, viewerId: viewer.id } as const;
}

export type ItemInput = {
  id?: string;
  name?: string;
  description?: string | null;
  unit_type?: string;
  unit?: string | null;
  currency?: string | null;
  direction?: string;
  start_value?: number | string | null;
  target?: number | string | null;
  weight?: number | string | null;
};

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const cleaned = cleanNumber(String(v));
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
};

export type CleanItem = {
  id?: string;
  name: string;
  description: string | null;
  unit_type: KpiUnitType;
  unit: string | null;
  currency: string | null;
  direction: KpiDirection;
  start_value: number;
  target: number | null;
  weight: number;
};

const UNIT_TYPES: KpiUnitType[] = ["number", "percent", "currency", "pass_fail"];

/** Validates the components of a set. Weights must add up to 100. */
export function cleanItems(input: unknown): { items: CleanItem[] } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) return { error: "Add at least one KPI" };
  const items: CleanItem[] = [];
  for (const [i, raw] of (input as ItemInput[]).entries()) {
    const name = (raw.name ?? "").trim();
    if (!name) return { error: `KPI ${i + 1} needs a name` };
    const unit_type = (raw.unit_type ?? "number") as KpiUnitType;
    if (!UNIT_TYPES.includes(unit_type)) return { error: `"${name}": pick a unit type` };
    const weight = toNum(raw.weight);
    if (weight === null || Number.isNaN(weight) || weight <= 0) return { error: `"${name}": give it a weight` };
    let direction: KpiDirection = "higher";
    let start = 0;
    let target: number | null = 1; // pass/fail: pass = 1
    if (unit_type !== "pass_fail") {
      const s = toNum(raw.start_value);
      const t = toNum(raw.target);
      if (Number.isNaN(s)) return { error: `"${name}": the starting point must be a number` };
      if (t === null || Number.isNaN(t)) return { error: `"${name}": give it a target` };
      start = s ?? 0;
      target = t;
      // Direction follows the numbers: a target below the start = lower is better.
      if (target === start) return { error: `"${name}": the target can't be the same as the starting point` };
      direction = target < start ? "lower" : "higher";
    }
    items.push({
      id: raw.id,
      name,
      description: (raw.description ?? "").toString().trim() || null,
      unit_type,
      unit: unit_type === "number" ? (raw.unit ?? "").toString().trim() || null : null,
      currency: unit_type === "currency" ? (raw.currency ?? "").toString().trim().toUpperCase() || null : null,
      direction: unit_type === "pass_fail" ? "higher" : direction,
      start_value: unit_type === "pass_fail" ? 0 : start,
      target,
      weight,
    });
  }
  const total = items.reduce((a, x) => a + x.weight, 0);
  if (Math.abs(total - 100) > 0.01) return { error: `Weights add up to ${total}%; they need to add up to 100%` };
  return { items };
}

export function periodFrom(body: { period_type?: string; period?: string; year?: number | string }) {
  const type = body.period_type as KpiPeriodType;
  if (!(type in KPI_PERIODS)) return null;
  const period = type === "Annual" ? "" : (body.period ?? "");
  if (type !== "Annual" && !KPI_PERIODS[type].includes(period)) return null;
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return kpiPeriod(type, period, year);
}

/** Signed-in user who can manage KPIs for at least someone: HR, or anyone with an active direct report. */
export async function kpiManagerAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized", status: 401 } as const;
  const admin = createAdminClient();
  const { data: viewer } = await admin.from("users").select("id, role").eq("id", user.id).single();
  if (!viewer) return { error: "Unauthorized", status: 401 } as const;
  const isHr = canManagePerformance(viewer.role);
  if (!isHr) {
    const { count } = await admin
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("manager_id", viewer.id)
      .eq("is_active", true);
    if (!count) return { error: "Only managers and HR can do this", status: 403 } as const;
  }
  return { admin, viewerId: viewer.id as string, isHr } as const;
}

/** Insert a set and its components; rolls the set back if the components fail. */
export async function insertSet(
  admin: ReturnType<typeof createAdminClient>,
  employeeId: string,
  period: { label: string; start: string; end: string },
  items: CleanItem[],
  createdBy: string
): Promise<{ id: string } | { error: string; duplicate?: boolean }> {
  const { data: set, error } = await admin
    .from("kpi_sets")
    .insert({
      employee_id: employeeId,
      period_label: period.label,
      period_start: period.start,
      period_end: period.end,
      created_by: createdBy,
    })
    .select("id")
    .single();
  if (error) return { error: error.message, duplicate: error.code === "23505" };
  const { error: itemErr } = await admin.from("kpi_items").insert(
    items.map((it, i) => ({
      set_id: set.id,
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
    }))
  );
  if (itemErr) {
    await admin.from("kpi_sets").delete().eq("id", set.id);
    return { error: itemErr.message };
  }
  return { id: set.id };
}

/** HR only (hr_support, hr_admin, super_admin): the KPI library is theirs to edit. */
export async function kpiHrAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized", status: 401 } as const;
  const admin = createAdminClient();
  const { data: viewer } = await admin.from("users").select("id, role").eq("id", user.id).single();
  if (!viewer || !canManagePerformance(viewer.role)) {
    return { error: "Only HR can change the KPI library", status: 403 } as const;
  }
  return { admin, viewerId: viewer.id as string } as const;
}

/** Validates a library template: name, optional description, KPIs. */
export function cleanTemplate(body: {
  name?: unknown;
  description?: unknown;
  department?: unknown;
  role?: unknown;
  items?: unknown;
}) {
  const name = (body.name ?? "").toString().trim();
  if (!name) return { error: "Give the template a name" } as const;
  const cleaned = cleanItems(body.items);
  if ("error" in cleaned) return { error: cleaned.error } as const;
  return {
    row: {
      name,
      description: (body.description ?? "").toString().trim() || null,
      department: (body.department ?? "").toString().trim() || null,
      role: (body.role ?? "").toString().trim() || null,
      items: cleaned.items.map((it) => ({ ...it, id: undefined })),
    },
  } as const;
}

/** Distinct departments of active staff, for library tags and filters. */
export async function activeDepartments(admin: ReturnType<typeof createAdminClient>): Promise<string[]> {
  const { data } = await admin.from("users").select("department").eq("is_active", true).not("department", "is", null);
  return Array.from(new Set((data ?? []).map((u) => u.department as string).filter(Boolean))).sort();
}

type OrgUser = { id: string; manager_id: string | null; is_active: boolean };

/** Everyone's manager link, for walking reporting lines. */
export async function orgLinks(admin: ReturnType<typeof createAdminClient>): Promise<OrgUser[]> {
  const { data } = await admin.from("users").select("id, manager_id, is_active");
  return (data ?? []) as OrgUser[];
}

/**
 * Is `viewerId` anywhere above `employeeId` in the reporting line (their
 * manager, their manager's manager, …)? Stops after 20 steps or on a loop.
 */
export function isAboveInChain(links: OrgUser[], viewerId: string, employeeId: string): boolean {
  const managerOf = new Map(links.map((u) => [u.id, u.manager_id]));
  const seen = new Set<string>();
  let cur = managerOf.get(employeeId) ?? null;
  for (let i = 0; cur && i < 20 && !seen.has(cur); i++) {
    if (cur === viewerId) return true;
    seen.add(cur);
    cur = managerOf.get(cur) ?? null;
  }
  return false;
}

/** Active people anywhere below `viewerId`, each with the direct report they sit under. */
export function orgBelow(links: OrgUser[], viewerId: string): { id: string; via: string; depth: number }[] {
  const kids = new Map<string, string[]>();
  for (const u of links) {
    if (!u.is_active || !u.manager_id) continue;
    kids.set(u.manager_id, [...(kids.get(u.manager_id) ?? []), u.id]);
  }
  const out: { id: string; via: string; depth: number }[] = [];
  const seen = new Set<string>([viewerId]);
  const walk = (id: string, via: string, depth: number) => {
    for (const k of kids.get(id) ?? []) {
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ id: k, via: depth === 1 ? k : via, depth });
      walk(k, depth === 1 ? k : via, depth + 1);
    }
  };
  walk(viewerId, viewerId, 1);
  return out;
}

/** HR, or anyone above the employee in their reporting line. */
export async function canManageKpisOf(
  admin: ReturnType<typeof createAdminClient>,
  viewer: { id: string; role: string },
  employeeId: string
): Promise<boolean> {
  if (canManagePerformance(viewer.role)) return true;
  return isAboveInChain(await orgLinks(admin), viewer.id, employeeId);
}
