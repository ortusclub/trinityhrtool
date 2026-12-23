import Link from "next/link";
import { requireRole } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { LeaveTypesManager } from "@/components/admin/leave-types-manager";
import { LeavePlansManager } from "@/components/admin/leave-plans-manager";
import { LeaveCreditsManager } from "@/components/admin/leave-credits-manager";
import { SchedulePlanChanges } from "@/components/admin/schedule-plan-changes";
import { BulkPlanAssign } from "@/components/admin/bulk-plan-assign";
import { activeOn, todayLocal } from "@/lib/leave-plan-dates";
import { LEAVE_TYPE_COLUMNS, syncLeaveTypes, type LeaveTypeRow } from "@/lib/leave-types-registry";
import { LEAVE_TYPES, CAPPED_LEAVE_TYPES } from "@/lib/constants";
import type { LeaveCredit } from "@/types/database";

const TABS = [
  { id: "types", label: "Leave Types" },
  { id: "plans", label: "Plans" },
  { id: "assign", label: "Assign & Schedule" },
  { id: "credits", label: "Credits" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default async function LeaveSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireRole("hr_admin");
  const sp = await searchParams;
  const tab: TabId = (TABS.find((t) => t.id === sp.tab)?.id ?? "plans") as TabId;
  const supabase = await createClient();
  await syncLeaveTypes(supabase);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[26px] leading-tight text-gray-900">Leave Settings</h1>
        <p className="text-gray-600">Leave types, the plans that grant them, who&apos;s on which plan, and one-off credits.</p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/admin/leave?tab=${t.id}`}
            className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.id ? "border-blue-600 text-blue-700" : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "types" && <TypesTab />}
      {tab === "plans" && <PlansTab />}
      {tab === "assign" && <AssignTab />}
      {tab === "credits" && <CreditsTab />}
    </div>
  );
}

async function TypesTab() {
  const admin = createAdminClient();
  const [{ data: rows }, requests] = await Promise.all([
    admin.from("leave_types").select(LEAVE_TYPE_COLUMNS).order("sort_order"),
    fetchAllRows((f, t) => admin.from("leave_requests").select("leave_type").order("id").range(f, t)),
  ]);
  const usage: Record<string, number> = {};
  for (const r of requests as { leave_type: string }[]) usage[r.leave_type] = (usage[r.leave_type] ?? 0) + 1;

  if (!rows || rows.length === 0) {
    // Table not set up yet: show the built-ins read-only.
    const builtIn: LeaveTypeRow[] = Object.entries(LEAVE_TYPES).map(([key, v], i) => ({
      key,
      label: v.label,
      universal: v.universal,
      no_negative: CAPPED_LEAVE_TYPES.includes(key),
      active: true,
      sort_order: (i + 1) * 10,
    }));
    return (
      <div className="space-y-3">
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Leave types can&apos;t be edited yet: the leave types table hasn&apos;t been set up in the database.
        </div>
        <LeaveTypesManager initialTypes={builtIn} usage={usage} />
      </div>
    );
  }
  return <LeaveTypesManager initialTypes={rows as LeaveTypeRow[]} usage={usage} />;
}

async function PlansTab() {
  const supabase = await createClient();
  const [{ data: plans }, { data: allocations }, { data: assignments }] = await Promise.all([
    supabase.from("leave_plans").select("*").order("name"),
    supabase.from("leave_plan_allocations").select("*"),
    supabase.from("employee_leave_plans").select("plan_id, effective_from, effective_to"),
  ]);
  // Count only assignments in effect today (scheduled/ended ones excluded).
  const counts: Record<string, number> = {};
  for (const a of activeOn(assignments, todayLocal())) counts[a.plan_id] = (counts[a.plan_id] ?? 0) + 1;
  return (
    <LeavePlansManager initialPlans={plans ?? []} initialAllocations={allocations ?? []} assignmentCounts={counts} />
  );
}

async function AssignTab() {
  const supabase = await createClient();
  const [{ data: plans }, { data: users }] = await Promise.all([
    supabase.from("leave_plans").select("*").order("name"),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, department")
      .eq("is_active", true)
      .order("full_name"),
  ]);
  return (
    <div className="space-y-6">
      <SchedulePlanChanges />
      <BulkPlanAssign plans={plans ?? []} users={users ?? []} />
    </div>
  );
}

async function CreditsTab() {
  const supabase = await createClient();
  const [{ data: credits }, { data: users }] = await Promise.all([
    supabase.from("leave_credits").select("*").order("created_at", { ascending: false }),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, department")
      .eq("is_active", true)
      .order("full_name"),
  ]);
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        One-off per-employee leave credits. Each credit adds to the employee&apos;s balance for that leave type and
        stops counting once it expires.
      </p>
      <LeaveCreditsManager initialCredits={(credits ?? []) as LeaveCredit[]} users={users ?? []} />
    </div>
  );
}
