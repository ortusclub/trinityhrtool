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
    fetchAllRows<{ id: string; cycle_id: string; status: string }>((from, to) =>
      supabase.from("reviews").select("id, cycle_id, status").order("id").range(from, to)
    ),
  ]);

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
