import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { KpiLibrary } from "@/components/kpi/kpi-library";
import { KpiImport } from "@/components/kpi/kpi-import";
import { TemplateImport } from "@/components/kpi/template-import";
import { activeDepartments } from "@/lib/kpi/server";
import type { KpiTemplate } from "@/components/kpi/kpi-items-editor";

/** HR edits the KPI library here; everyone else browses it from the KPIs tab. */
export default async function ManageKpiLibraryPage() {
  await requirePerformanceManager();
  const admin = createAdminClient();
  const [{ data }, departments] = await Promise.all([
    admin.from("kpi_templates").select("id, name, description, department, role, created_by, items").order("name"),
    activeDepartments(admin),
  ]);
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Bulk upload</h2>
          <p className="text-sm text-gray-600">
            Assign KPIs to many people at once from a CSV. To see everyone&apos;s KPIs and scores, use Performance →
            KPIs → Everyone.
          </p>
        </div>
        <KpiImport />
      </section>
      <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold text-gray-900">KPI library</h2>
        <p className="text-sm text-gray-600">
          Reusable sets of KPIs. Managers pick one when assigning KPIs and can adjust it per person. Everyone can
          view the library from Performance → KPIs.
        </p>
      </div>
      <TemplateImport />
      <KpiLibrary templates={(data ?? []) as KpiTemplate[]} canEdit departments={departments} />
      </section>
    </div>
  );
}
