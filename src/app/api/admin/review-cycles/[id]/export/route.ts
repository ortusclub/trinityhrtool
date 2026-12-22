import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance, displayName } from "@/lib/utils";
import { reviewScopeLabel } from "@/lib/performance/scope";
import { averageAnswer, reviewerScore, writerScore } from "@/lib/performance/score";
import { isScored } from "@/lib/performance/template";
import type { ReviewFormTemplate, ReviewQuestion, ReviewResponses } from "@/types/database";

/**
 * GET → one CSV of a cycle's results, one row per person (HR only; Brad,
 * 2026-12-22: HR can export answers as well as scores):
 *   - who they are, status, reviewers
 *   - reviewer total (average of submitted reviewers), self total, out of
 *   - then every question in template order, for each writer who answers it
 *     (Self, Reviewer, Additional reviewer 1, 2…): the answer (or score) and
 *     the comment; rated questions answered by several reviewers also get a
 *     reviewer-average column.
 * Only SUBMITTED answers count; drafts are ignored.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: caller } = await supabase.from("users").select("role").eq("id", authUser.id).single();
  if (!caller || !canManagePerformance(caller.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const admin = createAdminClient();
  const { data: cycle } = await admin.from("review_cycles").select("*").eq("id", id).single();
  if (!cycle?.template_id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: tpl } = await admin
    .from("review_form_templates")
    .select("*")
    .eq("id", cycle.template_id)
    .single();
  const sections = (tpl as ReviewFormTemplate | null)?.sections ?? [];

  const { data: reviews } = await admin
    .from("reviews")
    .select(
      "id, status, released_at, self_submitted_at, self_responses, employee:users!reviews_employee_id_fkey(full_name, preferred_name, first_name, last_name, email, department, hire_date, is_active)"
    )
    .eq("cycle_id", id);
  const reviewIds = (reviews ?? []).map((r) => r.id);
  const { data: reviewerRows } =
    reviewIds.length > 0
      ? await admin
          .from("review_reviewers")
          .select("review_id, reviewer_id, role, submitted_at, responses, created_at")
          .in("review_id", reviewIds)
          .order("created_at")
      : { data: [] };
  const reviewerIds = Array.from(new Set((reviewerRows ?? []).map((r) => r.reviewer_id)));
  const { data: reviewerUsers } =
    reviewerIds.length > 0
      ? await admin
          .from("users")
          .select("id, full_name, preferred_name, first_name, last_name, email")
          .in("id", reviewerIds)
      : { data: [] };
  const nameOf = new Map((reviewerUsers ?? []).map((u) => [u.id, displayName(u)]));

  type Emp = {
    full_name: string;
    preferred_name: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string;
    department: string | null;
    hire_date: string | null;
    is_active: boolean;
  };
  const empOf = (r: { employee: unknown }) =>
    (Array.isArray(r.employee) ? r.employee[0] : r.employee) as Emp | null;
  const empName = (emp: Emp | null) =>
    emp ? displayName(emp) + (emp.is_active ? "" : " (left)") : "Former employee";
  const num = (n: number | null | undefined) =>
    n === null || n === undefined ? "" : Number.isInteger(n) ? String(n) : n.toFixed(2);
  const answerText = (q: ReviewQuestion, v: unknown): string => {
    if (v === null || v === undefined) return "";
    if (Array.isArray(v)) return v.join("; ");
    if (q.type === "likert" && typeof v === "number") return `${v} (${q.labels?.[v - 1] ?? ""})`;
    return String(v);
  };

  // Writer columns: Self, Reviewer (primary), Additional reviewer 1..N where
  // N is the most additional reviewers anyone in the cycle has.
  const maxAdditional = Math.max(
    0,
    ...reviewIds.map(
      (rid) => (reviewerRows ?? []).filter((rr) => rr.review_id === rid && rr.role === "additional").length
    )
  );
  const reviewerSlots = ["Reviewer", ...Array.from({ length: maxAdditional }, (_, i) => `Additional reviewer ${i + 1}`)];

  const header = [
    "Employee",
    "Email",
    "Department",
    "Period",
    "Status",
    "Reviewer",
    "Additional reviewers",
    "Reviewers submitted",
    "Self review submitted",
    "Reviewer total",
    "Self total",
    "Out of",
  ];
  const questionCols: { header: string; value: (ctx: RowCtx) => string }[] = [];
  type RowCtx = { self: ReviewResponses | null; slots: (ReviewResponses | null)[]; submitted: ReviewResponses[] };
  for (const sec of sections) {
    const bySelf = sec.audience === "self" || sec.audience === "both";
    const byReviewers = sec.audience === "reviewer" || sec.audience === "both";
    for (const q of sec.questions) {
      const scored = isScored(q);
      const top = q.type === "likert" ? (q.labels ?? []).length : (q.max ?? 5);
      const label = `${sec.title}: ${q.text}${scored ? ` (out of ${top})` : ""}`;
      const writerCols = (who: string, get: (c: RowCtx) => ReviewResponses | null) => {
        questionCols.push({ header: `${label} [${who}]`, value: (c) => answerText(q, get(c)?.[q.id]?.value) });
        if (q.allowComment) {
          questionCols.push({ header: `${label} [${who} comment]`, value: (c) => get(c)?.[q.id]?.comment ?? "" });
        }
      };
      if (bySelf) writerCols("Self", (c) => c.self);
      if (byReviewers) {
        if (scored && reviewerSlots.length > 1) {
          questionCols.push({
            header: `${label} [Reviewer average]`,
            value: (c) => num(averageAnswer(q.id, c.submitted)),
          });
        }
        reviewerSlots.forEach((slot, i) => writerCols(slot, (c) => c.slots[i]));
      }
    }
  }

  const STATUS: Record<string, string> = {
    not_started: "Not started",
    self_done: "Self done",
    manager_done: "Reviewers done",
    signed_off: "Complete",
  };
  const rows = (reviews ?? []).map((r) => {
    const emp = empOf(r);
    const mine = (reviewerRows ?? []).filter((rr) => rr.review_id === r.id);
    const primary = mine.find((rr) => rr.role === "primary");
    const additional = mine.filter((rr) => rr.role === "additional");
    const responsesOf = (rr: (typeof mine)[number] | undefined) =>
      rr?.submitted_at ? (rr.responses as ReviewResponses) : null;
    const submitted = mine.filter((rr) => rr.submitted_at).map((rr) => rr.responses as ReviewResponses);
    const self = r.self_submitted_at ? (r.self_responses as ReviewResponses) : null;
    const ctx: RowCtx = {
      self,
      slots: [responsesOf(primary), ...Array.from({ length: maxAdditional }, (_, i) => responsesOf(additional[i]))],
      submitted,
    };
    const rTotal = reviewerScore(sections, submitted);
    const sTotal = self ? writerScore(sections, "self", self) : null;
    return [
      empName(emp),
      emp?.email ?? "",
      emp?.department ?? "",
      reviewScopeLabel(cycle.scope, emp?.hire_date ?? null, cycle.start_date) ?? "",
      (STATUS[r.status] ?? r.status) + (r.released_at && r.status !== "signed_off" ? " (released early)" : ""),
      primary ? (nameOf.get(primary.reviewer_id) ?? "Former employee") : "",
      additional.map((rr) => nameOf.get(rr.reviewer_id) ?? "Former employee").join("; "),
      `${submitted.length} of ${mine.length}`,
      r.self_submitted_at ? "Yes" : "No",
      num(rTotal?.value),
      num(sTotal?.value),
      String(rTotal?.total ?? sTotal?.total ?? ""),
      ...questionCols.map((col) => col.value(ctx)),
    ];
  });
  rows.sort((a, b) => a[0].localeCompare(b[0]));

  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv =
    "\uFEFF" +
    [[...header, ...questionCols.map((c) => c.header)], ...rows]
      .map((row) => row.map(cell).join(","))
      .join("\r\n");
  const baseName = cycle.name.replace(/[^\w\- ]+/g, "").trim() || "review-cycle";
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${baseName} - results.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
