"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronDown, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtKpiValue, fmtNum, UNIT_LABEL } from "@/lib/kpi";
import { blank, fromItem, KpiItemsEditor, rowPayload, type KpiTemplate, type Row } from "@/components/kpi/kpi-items-editor";

/**
 * The KPI library: reusable sets of KPIs managers assign from. Everyone can
 * browse it; with `canEdit` (HR, in Manage) templates can be added, edited
 * and deleted. Assigned KPIs are copies, so edits here never change them.
 */
export function KpiLibrary({
  templates,
  canEdit,
  departments,
}: {
  templates: KpiTemplate[];
  canEdit: boolean;
  departments: string[];
}) {
  const [creating, setCreating] = useState(false);
  const [dept, setDept] = useState("");
  const [q, setQ] = useState("");
  const shown = templates.filter(
    (t) =>
      (!dept || !t.department || t.department === dept) &&
      (!q ||
        [t.name, t.description, t.role, t.department, ...t.items.map((i) => i.name)]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()))
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search templates or KPIs…"
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm sm:max-w-xs"
        />
        <select
          value={dept}
          onChange={(e) => setDept(e.target.value)}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <span className="flex-1" />
      {canEdit && (
        <>
          {!creating && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Plus size={14} /> New template
            </button>
          )}
        </>
      )}
      </div>
      {creating && <TemplateEditor departments={departments} onDone={() => setCreating(false)} />}
      {templates.length > 0 && shown.length === 0 && (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-6 text-center text-sm text-gray-500">
          No templates match.
        </p>
      )}
      {templates.length === 0 && !creating ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center text-sm text-gray-500">
          {canEdit
            ? "The library is empty. Add a template so managers can assign it."
            : "The KPI library is empty. HR adds templates here for managers to assign."}
        </p>
      ) : (
        <div className="space-y-2">
          {shown.map((t) => (
            <TemplateCard key={t.id} template={t} canEdit={canEdit} departments={departments} />
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({
  template,
  canEdit,
  departments,
}: {
  template: KpiTemplate;
  canEdit: boolean;
  departments: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  if (editing) return <TemplateEditor template={template} departments={departments} onDone={() => setEditing(false)} />;

  const remove = async () => {
    if (!confirm(`Delete "${template.name}" from the library? KPIs already assigned from it stay as they are.`)) return;
    const res = await fetch(`/api/kpis/templates/${template.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else alert((await res.json().catch(() => ({}))).error ?? "Delete failed");
  };

  return (
    <div className={cn("rounded-xl border bg-white", open ? "border-blue-200" : "border-gray-200")}>
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left hover:bg-gray-50/60"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
            <BookOpen size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-gray-900">{template.name}</span>
              <span className="rounded-full bg-gray-100 px-1.5 text-[10px] font-medium text-gray-600">
                {template.department ?? "Any department"}
              </span>
              {template.role && (
                <span className="rounded-full bg-blue-100 px-1.5 text-[10px] font-medium text-blue-800">{template.role}</span>
              )}
            </span>
            <span className="block truncate text-xs text-gray-500">
              {template.items.length} KPI{template.items.length === 1 ? "" : "s"}
              {template.description ? ` · ${template.description}` : ""}
            </span>
          </span>
          <ChevronDown size={16} className={cn("shrink-0 text-gray-400 transition-transform", open && "rotate-180")} />
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="mr-4 inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Pencil size={12} /> Edit
          </button>
        )}
      </div>
      {open && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3">
          {template.description && <p className="mb-2 text-xs text-gray-600">{template.description}</p>}
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
            {template.items.map((it, i) => (
              <li key={i} className="flex flex-wrap items-start gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">{it.name}</p>
                  {it.description && <p className="text-xs text-gray-500">{it.description}</p>}
                  <p className="mt-0.5 text-xs text-gray-600">
                    {UNIT_LABEL[it.unit_type]}
                    {it.unit_type === "pass_fail"
                      ? ""
                      : ` · from ${fmtKpiValue(it, it.start_value)} to ${fmtKpiValue(it, it.target)}${
                          it.direction === "lower" ? " (lower is better)" : ""
                        }`}
                  </p>
                </div>
                <span className="text-sm font-semibold text-gray-900">{fmtNum(it.weight)}%</span>
              </li>
            ))}
          </ul>
          {canEdit && (
            <button
              type="button"
              onClick={remove}
              className="mt-3 inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 size={12} /> Delete template
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TemplateEditor({
  template,
  departments,
  onDone,
}: {
  template?: KpiTemplate;
  departments: string[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [department, setDepartment] = useState(template?.department ?? "");
  const [role, setRole] = useState(template?.role ?? "");
  const [rows, setRows] = useState<Row[]>(template ? template.items.map((i) => fromItem(i)) : [blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(template ? `/api/kpis/templates/${template.id}` : "/api/kpis/templates", {
      method: template ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, department, role, items: rows.map(rowPayload) }),
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Save failed");
      return;
    }
    onDone();
    router.refresh();
  };

  return (
    <div className="space-y-4 rounded-xl border border-blue-200 bg-white p-4">
      <p className="text-sm font-semibold text-gray-900">{template ? "Edit template" : "New template"}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Template name, e.g. Sales AM, quarterly"
          className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm font-medium"
        />
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (optional)"
          className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm"
        />
        <label className="text-xs font-medium text-gray-600">
          Department
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
          >
            <option value="">Any department</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Role <span className="font-normal text-gray-400">(optional)</span>
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="e.g. Account Manager"
            className="mt-1 block w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm"
          />
        </label>
      </div>
      <KpiItemsEditor rows={rows} setRows={setRows} />
      {template && (
        <p className="text-xs text-gray-500">
          Changes apply to future assignments only. KPIs already assigned from this template stay as they are.
        </p>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Save size={14} /> {busy ? "Saving…" : template ? "Save changes" : "Add to library"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
