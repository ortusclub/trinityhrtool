import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { ReviewTemplatesManager } from "@/components/admin/review-templates-manager";
import type { ReviewFormTemplate } from "@/types/database";

export default async function ReviewTemplatesPage() {
  await requirePerformanceManager();
  const supabase = createAdminClient();
  const [{ data }, { data: usedBy }] = await Promise.all([
    supabase.from("review_form_templates").select("*").order("created_at", { ascending: false }),
    // Templates used by an open/closed cycle are locked.
    supabase.from("review_cycles").select("template_id").neq("status", "draft"),
  ]);
  const lockedIds = Array.from(
    new Set((usedBy ?? []).map((c) => c.template_id).filter((x): x is string => !!x))
  );
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl leading-tight text-gray-900">Review Form Templates</h2>
        <p className="text-gray-600">
          Build reviews like a form: split them into sections, choose who answers
          each section, and pick a question type for each question.
        </p>
      </div>
      <ReviewTemplatesManager
        initialTemplates={(data ?? []) as ReviewFormTemplate[]}
        lockedIds={lockedIds}
      />
    </div>
  );
}
