"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Save, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { PeoplePicker } from "@/components/performance/people-picker";
import { Plus, RefreshCw, X } from "lucide-react";
import { displayName } from "@/lib/utils";
import {
  buildScope,
  reviewScopeLabel,
  type ScopeType,
} from "@/lib/performance/scope";

type Template = { id: string; name: string };
type User = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  department: string | null;
  hire_date: string | null;
  manager_id: string | null;
  subdepartment: string | null;
};

const SCOPE_TYPES: ScopeType[] = ["Annual", "Biannual", "Quarterly", "Monthly"];
const SCOPE_PERIODS: Partial<Record<ScopeType, string[]>> = {
  Biannual: ["H1", "H2"],
  Quarterly: ["Q1", "Q2", "Q3", "Q4"],
};

// Lists are grouped Department → Team (subdepartment) → name. People with
// no department/team sort last.
const groupLabel = (u: Pick<User, "department" | "subdepartment">) =>
  [u.department || "No department", u.subdepartment || "No team"].join(" · ");
const byOrg = (a: User, b: User) => {
  const k = (v: string | null) => (v ? `0${v.toLowerCase()}` : "1");
  return (
    k(a.department).localeCompare(k(b.department)) ||
    k(a.subdepartment).localeCompare(k(b.subdepartment)) ||
    displayName(a).localeCompare(displayName(b))
  );
};

export function NewCycleForm({
  templates,
  users,
}: {
  templates: Template[];
  users: User[];
}) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  // Scope = the period the review covers, stored as text like "Q1 2027".
  const thisYear = new Date().getFullYear();
  const [scopeType, setScopeType] = useState<ScopeType>("Quarterly");
  const [scopePeriod, setScopePeriod] = useState<string>("Q1");
  const [scopeYear, setScopeYear] = useState<number>(thisYear);
  const scope = buildScope(scopeType, scopePeriod, scopeYear);
  const isMonthly = scopeType === "Monthly";
  const changeScopeType = (t: ScopeType) => {
    setScopeType(t);
    setScopePeriod(SCOPE_PERIODS[t]?.[0] ?? "");
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  // Two ways to pick: one person at a time, or by manager (ticks all their
  // direct reports at once). Same `selected` set underneath.
  const [pickBy, setPickBy] = useState<"person" | "manager">("person");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const nameById = useMemo(
    () => new Map(users.map((u) => [u.id, displayName(u)] as const)),
    [users]
  );
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u] as const)), [users]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reviewer choices per person. Primary defaults to their manager; HR can
  // swap it or add additional reviewers before creating the cycle.
  const [reviewerPick, setReviewerPick] = useState<
    Record<string, { primary?: string | null; additional: string[] }>
  >({});
  const [editingReviewer, setEditingReviewer] = useState<
    null | { employeeId: string; kind: "primary" | "additional" }
  >(null);
  const primaryOf = (u: User) =>
    reviewerPick[u.id]?.primary !== undefined ? reviewerPick[u.id].primary : u.manager_id;
  const additionalOf = (u: User) => reviewerPick[u.id]?.additional ?? [];
  const setPrimary = (u: User, id: string) =>
    setReviewerPick((p) => ({
      ...p,
      [u.id]: {
        primary: id,
        additional: (p[u.id]?.additional ?? []).filter((a) => a !== id),
      },
    }));
  const addAdditional = (u: User, id: string) =>
    setReviewerPick((p) => ({
      ...p,
      [u.id]: {
        primary: p[u.id]?.primary,
        additional: Array.from(new Set([...(p[u.id]?.additional ?? []), id])),
      },
    }));
  const removeAdditional = (u: User, id: string) =>
    setReviewerPick((p) => ({
      ...p,
      [u.id]: {
        primary: p[u.id]?.primary,
        additional: (p[u.id]?.additional ?? []).filter((a) => a !== id),
      },
    }));

  const departments = useMemo(
    () => Array.from(new Set(users.map((u) => u.department).filter(Boolean))) as string[],
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = filter.toLowerCase().trim();
    return users.filter((u) => {
      if (deptFilter && u.department !== deptFilter) return false;
      if (!q) return true;
      return (
        displayName(u).toLowerCase().includes(q) ||
        (u.full_name?.toLowerCase().includes(q) ?? false) ||
        u.email.toLowerCase().includes(q)
      );
    }).sort(byOrg);
  }, [users, filter, deptFilter]);

  // Managers = anyone listed as someone's manager_id, with their reports.
  // Grouped/sorted by the MANAGER's department → team → name. Searching a
  // manager's name keeps all their reports; otherwise reports are filtered.
  const managerGroups = useMemo(() => {
    const q = filter.toLowerCase().trim();
    const byManager = new Map<string, User[]>();
    for (const u of users) {
      if (!u.manager_id) continue;
      const list = byManager.get(u.manager_id) ?? [];
      list.push(u);
      byManager.set(u.manager_id, list);
    }
    const matches = (u: User) =>
      displayName(u).toLowerCase().includes(q) ||
      (u.full_name?.toLowerCase().includes(q) ?? false) ||
      u.email.toLowerCase().includes(q);
    return Array.from(byManager.entries())
      .map(([managerId, allReports]) => {
        const manager = userById.get(managerId) ?? null;
        const managerHit = !q || (manager ? matches(manager) : false);
        const reports = (managerHit ? allReports : allReports.filter(matches)).sort((a, b) =>
          displayName(a).localeCompare(displayName(b))
        );
        return {
          managerId,
          manager,
          name: nameById.get(managerId) ?? "Former employee",
          reports,
        };
      })
      .filter((g) => g.reports.length > 0)
      .filter((g) => !deptFilter || (g.manager?.department ?? g.reports[0]?.department) === deptFilter)
      .sort((a, b) => {
        const fallback = { department: null, subdepartment: null } as Pick<User, "department" | "subdepartment">;
        const ma = (a.manager ?? fallback) as User;
        const mb = (b.manager ?? fallback) as User;
        const k = (v: string | null) => (v ? `0${v.toLowerCase()}` : "1");
        return (
          k(ma.department).localeCompare(k(mb.department)) ||
          k(ma.subdepartment).localeCompare(k(mb.subdepartment)) ||
          a.name.localeCompare(b.name)
        );
      });
  }, [users, userById, nameById, filter, deptFilter]);

  const setMany = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Reviewer summary + (for selected people) Change / Add controls.
  const reviewerLine = (u: User, editable: boolean) => {
    const primary = primaryOf(u);
    const additional = additionalOf(u);
    const open = editingReviewer?.employeeId === u.id ? editingReviewer.kind : null;
    const linkBtn =
      "inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50";
    return (
      <div className="space-y-1">
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          {primary ? (
            <span className="text-gray-500">
              Reviewer: {nameById.get(primary) ?? "Former employee"}
            </span>
          ) : (
            <span className="font-medium text-amber-700">No reviewer yet</span>
          )}
          {editable && (
            <button
              type="button"
              className={linkBtn}
              onClick={() =>
                setEditingReviewer(open === "primary" ? null : { employeeId: u.id, kind: "primary" })
              }
            >
              <RefreshCw size={11} /> {primary ? "Change reviewer" : "Assign reviewer"}
            </button>
          )}
          {additional.map((a) => (
            <span
              key={a}
              className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 text-gray-700"
            >
              + {nameById.get(a) ?? "Former employee"}
              {editable && (
                <button
                  type="button"
                  onClick={() => removeAdditional(u, a)}
                  className="text-gray-400 hover:text-red-600"
                  title="Remove"
                >
                  <X size={10} />
                </button>
              )}
            </span>
          ))}
          {editable && (
            <button
              type="button"
              className={linkBtn}
              onClick={() =>
                setEditingReviewer(
                  open === "additional" ? null : { employeeId: u.id, kind: "additional" }
                )
              }
            >
              <Plus size={11} /> Add reviewer
            </button>
          )}
        </p>
        {editable && open && (
          <div className="max-w-sm">
            <PeoplePicker
              candidates={users}
              selectedIds={[]}
              onChange={(ids) => {
                if (!ids[0]) return;
                if (open === "primary") setPrimary(u, ids[0]);
                else addAdditional(u, ids[0]);
                setEditingReviewer(null);
              }}
              placeholder={open === "primary" ? "Choose the reviewer…" : "Add a reviewer…"}
              excludeIds={[u.id, ...(primary ? [primary] : []), ...additional]}
              singleSelect
            />
          </div>
        )}
      </div>
    );
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectAllFiltered = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const u of filteredUsers) next.add(u.id);
      return next;
    });

  const clearAllFiltered = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const u of filteredUsers) next.delete(u.id);
      return next;
    });

  const submit = async () => {
    if (!name.trim() || !templateId || !scope || selected.size === 0) return;
    if (endDate < startDate) {
      setError("The due date can't be before the open date.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/review-cycles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        template_id: templateId,
        scope,
        start_date: startDate,
        end_date: endDate,
        participant_ids: Array.from(selected),
        reviewers: Object.fromEntries(
          users
            .filter((u) => selected.has(u.id))
            .map((u) => [u.id, { primary: primaryOf(u) ?? null, additional: additionalOf(u) }])
        ),
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Create failed");
      return;
    }
    router.push(`/performance/manage/cycles/${data.cycle.id}`);
  };

  return (
    <div className="space-y-6 rounded-xl border border-gray-200 bg-white p-6">
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cycle name">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Q1 2027 Reviews"
            className={inputClass}
          />
        </Field>
        <Field label="Form template">
          <select
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className={inputClass}
          >
            {templates.length === 0 && <option value="">(no templates)</option>}
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Scope (period this review covers)">
          <div className="flex gap-2">
            <select
              value={scopeType}
              onChange={(e) => changeScopeType(e.target.value as ScopeType)}
              className={inputClass}
            >
              {SCOPE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {SCOPE_PERIODS[scopeType] && (
              <select
                value={scopePeriod}
                onChange={(e) => setScopePeriod(e.target.value)}
                className={inputClass}
              >
                {SCOPE_PERIODS[scopeType]!.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            )}
            {!isMonthly && (
              <select
                value={scopeYear}
                onChange={(e) => setScopeYear(Number(e.target.value))}
                className={inputClass}
              >
                {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </div>
          {isMonthly && (
            <p className="mt-1 text-xs text-gray-500">
              Each person is reviewed on the month of employment that ends in
              the month this cycle opens, based on their hire date. Their month
              is shown next to their name below.
            </p>
          )}
        </Field>
        <div className="hidden sm:block" />
        <Field label="Reviews open">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Reviews due">
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-gray-500">
            Everyone has until 11:59 pm on this day in their own timezone.
          </p>
        </Field>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-gray-900">
            Participants ({selected.size})
          </p>
          <div className="inline-flex rounded-lg border border-gray-300 p-0.5 text-xs">
            {(
              [
                { key: "person", label: "By person", icon: <UserRound size={12} /> },
                { key: "manager", label: "By manager", icon: <Users size={12} /> },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setPickBy(m.key)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium",
                  pickBy === m.key ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100"
                )}
              >
                {m.icon} {m.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            placeholder="Filter by name or email…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          />
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={selectAllFiltered}
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={clearAllFiltered}
            className="text-xs font-medium text-gray-500 hover:underline"
          >
            Clear
          </button>
        </div>
        {pickBy === "manager" ? (
          <div className="max-h-96 overflow-y-auto rounded-lg border border-gray-200">
            <ul className="divide-y divide-gray-100">
              {managerGroups.map((g, gi) => {
                const ids = g.reports.map((r) => r.id);
                const label = g.manager ? groupLabel(g.manager) : "Former employees";
                const prev = managerGroups[gi - 1];
                const prevLabel = prev ? (prev.manager ? groupLabel(prev.manager) : "Former employees") : null;
                const picked = ids.filter((id) => selected.has(id)).length;
                const all = picked === ids.length;
                const open = expanded.has(g.managerId);
                return (
                  <li key={g.managerId}>
                    {label !== prevLabel && <GroupHeader label={label} />}
                    <div className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50">
                      <input
                        type="checkbox"
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = picked > 0 && !all;
                        }}
                        onChange={() => setMany(ids, !all)}
                        className="h-4 w-4 rounded border-gray-300 text-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => toggleExpanded(g.managerId)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {open ? (
                          <ChevronDown size={14} className="shrink-0 text-gray-400" />
                        ) : (
                          <ChevronRight size={14} className="shrink-0 text-gray-400" />
                        )}
                        <span className="truncate text-sm font-medium text-gray-900">
                          {g.name}
                        </span>
                        <span className="shrink-0 text-xs text-gray-500">
                          {picked > 0 ? `${picked} of ${ids.length}` : ids.length}{" "}
                          {ids.length === 1 ? "report" : "reports"}
                        </span>
                      </button>
                    </div>
                    {open && (
                      <ul className="border-t border-gray-100 bg-gray-50/60">
                        {g.reports.map((u) => (
                          <li key={u.id}>
                            <label className="flex cursor-pointer items-center gap-3 py-1.5 pl-10 pr-3 hover:bg-gray-100">
                              <input
                                type="checkbox"
                                checked={selected.has(u.id)}
                                onChange={() => toggle(u.id)}
                                className="h-4 w-4 rounded border-gray-300 text-blue-600"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm text-gray-900">{displayName(u)}</p>
                                {isMonthly && (
                                  <p className="truncate text-xs font-medium text-blue-700">
                                    {reviewScopeLabel(scope, u.hire_date, startDate)}
                                  </p>
                                )}
                              </div>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {managerGroups.length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-gray-500">No matches.</li>
              )}
            </ul>
          </div>
        ) : (
        <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-200">
          <ul className="divide-y divide-gray-100">
            {filteredUsers.map((u, i) => (
              <li key={u.id}>
                {(i === 0 || groupLabel(filteredUsers[i - 1]) !== groupLabel(u)) && (
                  <GroupHeader label={groupLabel(u)} />
                )}
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={selected.has(u.id)}
                    onChange={() => toggle(u.id)}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">
                      {displayName(u)}
                    </p>
                    <p className="truncate text-xs text-gray-500">
                      {u.email}
                      {u.department && ` · ${u.department}`}
                    </p>
                    {isMonthly && (
                      <p className="truncate text-xs font-medium text-blue-700">
                        {reviewScopeLabel(scope, u.hire_date, startDate)}
                      </p>
                    )}
                  </div>
                </label>
                <div className="pb-2 pl-10 pr-3">{reviewerLine(u, selected.has(u.id))}</div>
              </li>
            ))}
            {filteredUsers.length === 0 && (
              <li className="px-3 py-4 text-center text-sm text-gray-500">
                No matches.
              </li>
            )}
          </ul>
        </div>
        )}
        {pickBy === "manager" && (
          <p className="mt-1 text-xs text-gray-500">
            Tick a manager to include all their direct reports, or expand to pick
            individuals. Each person&apos;s manager becomes their reviewer.
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={
          busy || !name.trim() || !templateId || selected.size === 0
        }
        className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        <Save size={14} /> {busy ? "Creating..." : "Create cycle (draft)"}
      </button>
    </div>
  );
}

const inputClass =
  "w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-gray-600">
        {label}
      </label>
      {children}
    </div>
  );
}

function GroupHeader({ label }: { label: string }) {
  return (
    <div className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
      {label}
    </div>
  );
}
