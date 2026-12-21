import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NewCycleForm } from "@/components/admin/new-cycle-form";

export default async function NewCyclePage() {
  await requirePerformanceManager();
  const supabase = createAdminClient();
  const [{ data: templates }, { data: users }] = await Promise.all([
    supabase
      .from("review_form_templates")
      .select("id, name")
      .order("name"),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, department, is_active")
      .eq("is_active", true)
      .order("full_name"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/performance/manage"
          className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft size={16} /> Back to Manage
        </Link>
        <h2 className="font-display text-xl leading-tight text-gray-900">New Review Cycle</h2>
        <p className="text-gray-600">
          Create a cycle, pick a form template, set due dates and participants.
        </p>
      </div>
      <NewCycleForm
        templates={(templates ?? []) as { id: string; name: string }[]}
        users={(users ?? []) as {
          id: string;
          full_name: string;
          preferred_name: string | null;
          first_name: string | null;
          last_name: string | null;
          email: string;
          department: string | null;
        }[]}
      />
    </div>
  );
}
