import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { CycleList, type CycleRow } from "@/components/admin/cycle-list";
import type { ReviewCycle } from "@/types/database";
import { cycleStage, participantTimezones } from "@/lib/performance/stage";

export default async function ManageCyclesPage() {
  await requirePerformanceManager();
  const supabase = createAdminClient();

  const [{ data: cycles }, { data: templates }, reviews] = await Promise.all([
    supabase.from("review_cycles").select("*").order("start_date", { ascending: false }),
    supabase.from("review_form_templates").select("id, name"),
    // Company-wide and growing: page past the 1000-row cap.
    fetchAllRows<{
      id: string;
      cycle_id: string;
      status: string;
      released_at: string | null;
      employee: { is_active: boolean } | { is_active: boolean }[] | null;
    }>((from, to) =>
      supabase
        .from("reviews")
        .select("id, cycle_id, status, released_at, employee:users!reviews_employee_id_fkey(is_active)")
        .order("id")
        .range(from, to)
    ),
  ]);

  // Reviews stuck because someone left: a departed reviewee, or a departed
  // reviewer who hadn't submitted. Only in cycles that aren't closed.
  const liveCycle = new Set(
    ((cycles ?? []) as ReviewCycle[]).filter((c) => c.status !== "closed").map((c) => c.id)
  );
  const attention = new Map<string, number>();
  const bump = (cid: string) => attention.set(cid, (attention.get(cid) ?? 0) + 1);
  const unsigned = reviews.filter((r) => liveCycle.has(r.cycle_id) && r.status !== "signed_off");
  const flagged = new Set<string>();
  for (const r of unsigned) {
    const emp = Array.isArray(r.employee) ? r.employee[0] : r.employee;
    if (emp && !emp.is_active) {
      flagged.add(r.id);
      bump(r.cycle_id);
    }
  }
  const checkIds = unsigned.filter((r) => !flagged.has(r.id) && !r.released_at);
  const cycleOfReview = new Map(checkIds.map((r) => [r.id, r.cycle_id]));
  for (let i = 0; i < checkIds.length; i += 200) {
    const { data } = await supabase
      .from("review_reviewers")
      .select("review_id, reviewer:users!review_reviewers_reviewer_id_fkey(is_active)")
      .in("review_id", checkIds.slice(i, i + 200).map((r) => r.id))
      .is("submitted_at", null);
    const seen = new Set<string>();
    for (const rr of (data ?? []) as unknown as {
      review_id: string;
      reviewer: { is_active: boolean } | { is_active: boolean }[] | null;
    }[]) {
      const u = Array.isArray(rr.reviewer) ? rr.reviewer[0] : rr.reviewer;
      if (u && !u.is_active && !seen.has(rr.review_id)) {
        seen.add(rr.review_id);
        bump(cycleOfReview.get(rr.review_id)!);
      }
    }
  }

  const templateName = new Map((templates ?? []).map((t) => [t.id, t.name]));
  const counts = new Map<string, { total: number; signed: number }>();
  for (const r of reviews) {
    const c = counts.get(r.cycle_id) ?? { total: 0, signed: 0 };
    c.total++;
    if (r.status === "signed_off") c.signed++;
    counts.set(r.cycle_id, c);
  }

  // Locked = open but past the due date for everyone; only open cycles need timezones.
  const openIds = ((cycles ?? []) as ReviewCycle[]).filter((c) => c.status === "open").map((c) => c.id);
  const tzByCycle = await participantTimezones(supabase, openIds);

  const rows: CycleRow[] = ((cycles ?? []) as ReviewCycle[]).map((c) => ({
    id: c.id,
    name: c.name,
    stage: cycleStage(c, tzByCycle.get(c.id) ?? []),
    scope: c.scope,
    start_date: c.start_date,
    end_date: c.end_date,
    templateName: c.template_id ? (templateName.get(c.template_id) ?? null) : null,
    total: counts.get(c.id)?.total ?? 0,
    signed: counts.get(c.id)?.signed ?? 0,
    attention: attention.get(c.id) ?? 0,
  }));

  return (
    <div className="space-y-6">

      <section id="cycles" className="scroll-mt-4 space-y-3">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-500">
            No review cycles yet. Start with{" "}
            <Link href="/performance/manage/templates" className="text-blue-600 hover:underline">
              a template
            </Link>
            , then{" "}
            <Link href="/performance/manage/cycles/new" className="text-blue-600 hover:underline">
              create a cycle
            </Link>
            .
          </div>
        ) : (
          <CycleList cycles={rows} />
        )}
      </section>
    </div>
  );
}
