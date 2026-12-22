"use client";

import { useState } from "react";
import { Plus, Users } from "lucide-react";
import { KpiSetEditor, type BulkPerson, type KpiTemplate } from "@/components/kpi/kpi-set-editor";

/** "Assign KPIs" button that opens a blank editor for a new period. */
export function AssignKpis({
  employeeId,
  templates,
  department,
}: {
  employeeId: string;
  templates: KpiTemplate[];
  department?: string | null;
}) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="w-full">
        <KpiSetEditor employeeId={employeeId} templates={templates} department={department} onDone={() => setOpen(false)} />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
    >
      <Plus size={14} /> Assign KPIs
    </button>
  );
}

/** "Bulk assign" on the team list: one set of KPIs to many direct reports. */
export function BulkAssignKpis({ people, templates }: { people: BulkPerson[]; templates: KpiTemplate[] }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="w-full basis-full">
        <KpiSetEditor people={people} templates={templates} onDone={() => setOpen(false)} />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
    >
      <Users size={14} /> Bulk assign
    </button>
  );
}
