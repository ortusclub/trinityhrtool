import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Building2, ChevronLeft, ChevronRight, Info, Target, Users } from "lucide-react";
import { KpiLibrary } from "@/components/kpi/kpi-library";
import { activeDepartments, canManageKpisOf, orgBelow, orgLinks } from "@/lib/kpi/server";
import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance, cn, displayName } from "@/lib/utils";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { EveryoneList, type EveryoneRow } from "@/components/kpi/everyone-list";
import { fmtNum, kpiSetScore, type KpiItem, type KpiSet } from "@/lib/kpi";
import { KpiSetCard } from "@/components/kpi/kpi-set-card";
import { AssignKpis, BulkAssignKpis } from "@/components/kpi/assign-kpis";
import type { KpiTemplate } from "@/components/kpi/kpi-items-editor";

const userCols = "id, full_name, preferred_name, first_name, last_name, email, job_title, department, manager_id";

type Admin = ReturnType<typeof createAdminClient>;

/** Every KPI set for these employees, newest period first, with components. */
async function loadSets(admin: Admin, employeeIds: string[]): Promise<KpiSet[]> {
  if (employeeIds.length === 0) return [];
  const { data: sets } = await admin
    .from("kpi_sets")
    .select("*")
    .in("employee_id", employeeIds)
    .order("period_start", { ascending: false });
  const ids = (sets ?? []).map((s) => s.id);
  const { data: items } =
    ids.length > 0
      ? await admin.from("kpi_items").select("*").in("set_id", ids).order("sort_order")
      : { data: [] };
  return (sets ?? []).map((s) => ({
    ...s,
    items: ((items ?? []) as KpiItem[]).filter((i) => i.set_id === s.id),
  })) as KpiSet[];
}

async function loadTemplates(admin: Admin): Promise<KpiTemplate[]> {
  const { data } = await admin.from("kpi_templates").select("id, name, description, department, role, created_by, items").order("name");
  return (data ?? []) as KpiTemplate[];
}

export default async function KpisPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; u?: string; p?: string; scope?: string }>;
}) {
  const { view, u, p, scope } = await searchParams;
  const user = await getCurrentUser();
  const admin = createAdminClient();

  const { data: reports } = await admin
    .from("users")
    .select(userCols)
    .eq("manager_id", user.id)
    .eq("is_active", true)
    .order("full_name");
  const hasTeam = (reports ?? []).length > 0;
  const isHr = canManagePerformance(user.role);
  const mode =
    view === "library"
      ? "library"
      : view === "all" && isHr
        ? "all"
        : view === "team" && hasTeam
          ? "team"
          : "mine";
  const cols = 2 + (hasTeam ? 1 : 0) + (isHr ? 1 : 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-[20px] text-gray-900">KPIs</h2>
        <p className="text-sm text-gray-600">
          Targets set for each period, and how they were scored.
        </p>
      </div>

        <div className={cn("grid gap-3 sm:grid-cols-2", cols === 3 && "lg:grid-cols-3", cols === 4 && "lg:grid-cols-4")}>
          <ModeCard
            href="/performance/kpis"
            active={mode === "mine"}
            icon={<Target size={18} />}
            title="My KPIs"
            description="Your KPIs for each period and your scores."
          />
          {hasTeam && (
          <ModeCard
            href="/performance/kpis?view=team"
            active={mode === "team"}
            icon={<Users size={18} />}
            title="My team's KPIs"
            description="Assign, edit and score KPIs for your direct reports and their teams."
          />
          )}
          {isHr && (
            <ModeCard
              href="/performance/kpis?view=all"
              active={mode === "all"}
              icon={<Building2 size={18} />}
              title="Everyone"
              description="HR: anyone's KPIs and scores, by period."
            />
          )}
          <ModeCard
            href="/performance/kpis?view=library"
            active={mode === "library"}
            icon={<BookOpen size={18} />}
            title="KPI library"
            description="Standard KPI templates managers assign from."
          />
        </div>

      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4">
        {mode === "all" ? (
          u ? (
            <ReportKpis
              admin={admin}
              viewer={user}
              employeeId={u}
              templates={await loadTemplates(admin)}
              backHref={`/performance/kpis?view=all${p ? `&p=${encodeURIComponent(p)}` : ""}`}
              backLabel="Everyone"
            />
          ) : (
            <Everyone admin={admin} period={p} />
          )
        ) : mode === "library" ? (
          <KpiLibrary templates={await loadTemplates(admin)} canEdit={false} departments={await activeDepartments(admin)} />
        ) : mode === "mine" ? (
          <MyKpis admin={admin} userId={user.id} />
        ) : u ? (
          <ReportKpis admin={admin} viewer={user} employeeId={u} templates={await loadTemplates(admin)} />
        ) : (
          <TeamList admin={admin} viewerId={user.id} templates={await loadTemplates(admin)} wholeTeam={scope === "all"} />
        )}
      </div>
    </div>
  );
}

async function MyKpis({ admin, userId }: { admin: Admin; userId: string }) {
  const sets = await loadSets(admin, [userId]);
  if (sets.length === 0) {
    return <Empty text="No KPIs have been set for you yet. Your manager assigns them for each period." />;
  }
  return (
    <div className="space-y-2">
      {sets.map((s, i) => (
        <KpiSetCard key={s.id} set={s} canManage={false} defaultOpen={i === 0} />
      ))}
    </div>
  );
}

type Person = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  job_title: string | null;
  department: string | null;
  manager_id: string | null;
};

async function TeamList({
  admin,
  viewerId,
  templates,
  wholeTeam,
}: {
  admin: Admin;
  viewerId: string;
  templates: KpiTemplate[];
  /** false (default): direct reports only; true: their teams too. */
  wholeTeam: boolean;
}) {
  // Direct reports, plus everyone further down the reporting line grouped
  // under the direct report they sit beneath. Managers can edit all of them.
  const below = orgBelow(await orgLinks(admin), viewerId);
  const persons: Person[] = [];
  for (let i = 0; i < below.length; i += 200) {
    const { data } = await admin.from("users").select(userCols).in("id", below.slice(i, i + 200).map((b) => b.id));
    persons.push(...((data ?? []) as Person[]));
  }
  const byId = new Map(persons.map((x) => [x.id, x]));
  const sets = await loadSets(admin, persons.map((x) => x.id));
  const direct = below.filter((b) => b.depth === 1).map((b) => byId.get(b.id)!).filter(Boolean);
  direct.sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const teamOf = (id: string) =>
    below
      .filter((b) => b.depth > 1 && b.via === id)
      .map((b) => byId.get(b.id)!)
      .filter(Boolean)
      .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const people = [
    ...direct.map((r) => ({ r, via: null as string | null })),
    ...(wholeTeam ? direct.flatMap((d) => teamOf(d.id).map((r) => ({ r, via: displayName(d) }))) : []),
  ].map(({ r, via }) => ({
    id: r.id,
    name: via ? `${displayName(r)} (${via}'s team)` : displayName(r),
    periods: sets.filter((s) => s.employee_id === r.id).map((s) => s.period_label),
  }));

  const row = (r: Person, showManager: boolean) => {
    const latest = sets.find((s) => s.employee_id === r.id);
    const score = latest ? kpiSetScore(latest.items) : null;
    const mgr = showManager && r.manager_id ? byId.get(r.manager_id) : null;
    return (
      <li key={r.id}>
        <Link href={`/performance/kpis?view=team&u=${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-700">
            {displayName(r).charAt(0)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-gray-900">{displayName(r)}</span>
            <span className="block truncate text-xs text-gray-500">
              {[r.job_title, mgr ? `reports to ${displayName(mgr)}` : null].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span className="text-right text-xs text-gray-500">
            {latest ? (
              <>
                <span className="block font-medium text-gray-700">{latest.period_label}</span>
                <span className="block">
                  {score?.value === null || !score ? "Not scored" : `${fmtNum(score.value)} / 100`}
                </span>
              </>
            ) : (
              <span className="text-amber-700">No KPIs yet</span>
            )}
          </span>
          <ChevronRight size={16} className="shrink-0 text-gray-300" />
        </Link>
      </li>
    );
  };

  const groups = direct.map((d) => ({ lead: d, team: teamOf(d.id) })).filter((g) => g.team.length > 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
        <Info size={16} className="shrink-0 text-blue-700" />
        <p className="min-w-0 flex-1 text-sm text-gray-700">
          Click a person to assign KPIs to them, manually or from a template. Or use <strong>Bulk assign</strong> to
          give the same KPIs to several people at once.
          {groups.length > 0 &&
            (wholeTeam
              ? " Your direct reports' teams are listed below them, and you can manage their KPIs too."
              : " Switch to Whole team to include your direct reports' teams.")}
        </p>
        <BulkAssignKpis people={people} templates={templates} />
      </div>
      {groups.length > 0 && (
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm font-medium">
          {[
            { all: false, label: `Direct reports (${direct.length})` },
            { all: true, label: `Whole team (${below.length})` },
          ].map((o) => (
            <Link
              key={String(o.all)}
              href={o.all ? "/performance/kpis?view=team&scope=all" : "/performance/kpis?view=team"}
              aria-current={wholeTeam === o.all ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1",
                wholeTeam === o.all ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"
              )}
            >
              {o.label}
            </Link>
          ))}
        </div>
      )}
      <div className="space-y-1">
        <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Direct reports</p>
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {direct.map((r) => row(r, false))}
        </ul>
      </div>
      {wholeTeam && groups.map((g) => (
        <details key={g.lead.id} className="group overflow-hidden rounded-xl border border-gray-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50">
            <ChevronRight size={14} className="text-gray-400 transition-transform group-open:rotate-90" />
            {displayName(g.lead)}&apos;s team
            <span className="rounded-full bg-gray-100 px-1.5 text-[11px] font-medium text-gray-600">{g.team.length}</span>
          </summary>
          <ul className="divide-y divide-gray-100 border-t border-gray-100">{g.team.map((r) => row(r, true))}</ul>
        </details>
      ))}
    </div>
  );
}


async function ReportKpis({
  admin,
  viewer,
  employeeId,
  templates,
  backHref = "/performance/kpis?view=team",
  backLabel = "My team",
}: {
  admin: Admin;
  viewer: Awaited<ReturnType<typeof getCurrentUser>>;
  employeeId: string;
  templates: KpiTemplate[];
  backHref?: string;
  backLabel?: string;
}) {
  const { data: person } = await admin.from("users").select(userCols).eq("id", employeeId).maybeSingle();
  if (!person || !(await canManageKpisOf(admin, viewer, person.id))) notFound();
  const sets = await loadSets(admin, [employeeId]);
  return (
    <div className="space-y-3">
      <Link href={backHref} className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900">
        <ChevronLeft size={14} /> {backLabel}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-base font-semibold text-gray-900">{displayName(person)}</p>
          <p className="text-xs text-gray-500">{person.job_title ?? ""}</p>
        </div>
        <AssignKpis employeeId={employeeId} templates={templates} department={person.department} />
      </div>
      {sets.length === 0 ? (
        <Empty text="No KPIs yet. Use Assign KPIs to set targets for a period." />
      ) : (
        <div className="space-y-2">
          {sets.map((s, i) => (
            <KpiSetCard key={s.id} set={s} canManage defaultOpen={i === 0} />
          ))}
        </div>
      )}
    </div>
  );
}

/** HR: every active employee with their score for one period (default: the latest period with KPIs). */
async function Everyone({ admin, period }: { admin: Admin; period?: string }) {
  const [people, sets, departments] = await Promise.all([
    fetchAllRows<Person>((from, to) =>
      admin.from("users").select(userCols).eq("is_active", true).order("full_name").range(from, to)
    ),
    fetchAllRows<{ id: string; employee_id: string; period_label: string; period_start: string }>((from, to) =>
      admin.from("kpi_sets").select("id, employee_id, period_label, period_start").order("id").range(from, to)
    ),
    activeDepartments(admin),
  ]);
  const periods = Array.from(
    new Map(
      [...sets].sort((a, b) => b.period_start.localeCompare(a.period_start)).map((s) => [s.period_label, s])
    ).keys()
  );
  const chosen = period && periods.includes(period) ? period : periods[0];
  const inPeriod = sets.filter((s) => s.period_label === chosen);
  const items: Pick<KpiItem, "set_id" | "unit_type" | "start_value" | "target" | "actual" | "weight">[] = [];
  for (let i = 0; i < inPeriod.length; i += 200) {
    const { data } = await admin
      .from("kpi_items")
      .select("set_id, unit_type, start_value, target, actual, weight")
      .in("set_id", inPeriod.slice(i, i + 200).map((s) => s.id));
    items.push(...((data ?? []) as typeof items));
  }
  const setOf = new Map(inPeriod.map((s) => [s.employee_id, s.id]));
  const nameOf = new Map(people.map((x) => [x.id, displayName(x)]));
  const rows: EveryoneRow[] = people.map((x) => {
    const sid = setOf.get(x.id);
    const base = {
      id: x.id,
      name: displayName(x),
      job_title: x.job_title,
      department: x.department,
      manager: x.manager_id ? (nameOf.get(x.manager_id) ?? null) : null,
    };
    if (!sid) return base;
    const sc = kpiSetScore(items.filter((i) => i.set_id === sid));
    return { ...base, score: sc.value, recorded: sc.recorded, total: sc.total };
  });

  return (
    <div className="space-y-3">
      {chosen ? (
        <EveryoneList rows={rows} departments={departments} periods={periods} period={chosen} />
      ) : (
        <Empty text="Nobody has KPIs yet. Managers assign them from My team's KPIs, or HR can upload a CSV in Manage → KPIs." />
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center text-sm text-gray-500">{text}</p>;
}

function ModeCard({
  href,
  active,
  icon,
  title,
  description,
}: {
  href: string;
  active: boolean;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex gap-3 rounded-xl border p-4 transition-colors",
        active
          ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600"
          : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          active ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-gray-900">{title}</span>
        <span className="mt-0.5 block text-xs text-gray-600">{description}</span>
      </span>
    </Link>
  );
}
