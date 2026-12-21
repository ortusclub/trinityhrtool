import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ReviewTemplatesManager } from "@/components/admin/review-templates-manager";
import type { ReviewFormTemplate } from "@/types/database";

export default async function ReviewTemplatesPage() {
  await requirePerformanceManager();
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("review_form_templates")
    .select("*")
    .order("created_at", { ascending: false });
  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/performance/manage"
          className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft size={16} /> Back to Manage
        </Link>
        <h2 className="font-display text-xl leading-tight text-gray-900">Review Form Templates</h2>
        <p className="text-gray-600">
          Build reusable question sets. Each question can be answered by any
          combination of self and manager.
        </p>
      </div>
      <ReviewTemplatesManager initialTemplates={(data ?? []) as ReviewFormTemplate[]} />
    </div>
  );
}
