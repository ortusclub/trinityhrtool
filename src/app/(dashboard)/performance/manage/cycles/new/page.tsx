import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { NewCycleForm } from "@/components/admin/new-cycle-form";
import { getSubdepartmentMap } from "@/lib/subdepartment";

export default async function NewCyclePage() {
  await requirePerformanceManager();
  const supabase = createAdminClient();
  const [{ data: templates }, { data: users }, subdepartments] = await Promise.all([
    supabase
      .from("review_form_templates")
      .select("id, name")
      .order("name"),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, department, hire_date, manager_id, is_active")
      .eq("is_active", true)
      .order("full_name"),
    getSubdepartmentMap(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl leading-tight text-gray-900">New Review Cycle</h2>
        <p className="text-gray-600">
          Name the cycle, pick a template and scope, set the dates, and choose who&apos;s in it.
        </p>
      </div>
      <NewCycleForm
        templates={(templates ?? []) as { id: string; name: string }[]}
        users={(users ?? []).map((u) => ({ ...u, subdepartment: subdepartments.get(u.id) ?? null })) as {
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
        }[]}
      />
    </div>
  );
}
