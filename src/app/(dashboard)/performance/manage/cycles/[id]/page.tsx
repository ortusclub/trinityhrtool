import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { format, parseISO } from "date-fns";
import { CycleStatusControls } from "@/components/admin/cycle-status-controls";
import { ReviewerControls, type ReviewerChip } from "@/components/admin/reviewer-controls";
import { CycleEditor } from "@/components/admin/cycle-editor";
import {
  ParticipantDeadlines,
  type WriterDeadline,
} from "@/components/admin/participant-deadlines";
import { displayName } from "@/lib/utils";
import { isMonthlyScope, reviewScopeLabel } from "@/lib/performance/scope";
import type {
  ReviewCycle,
  ReviewFormTemplate,
  Review,
} from "@/types/database";

export default async function CycleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Review contents are confidential (reviewee + assigned reviewers only), so
  // this page shows who reviews whom and completion status, never contents.
  await requirePerformanceManager();
  const { id } = await params;
  const supabase = createAdminClient();

  const { data: cycle } = await supabase
    .from("review_cycles")
    .select("*")
    .eq("id", id)
    .single();

  if (!cycle) {
    return (
      <div className="space-y-4">
        <Link
          href="/performance/manage"
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft size={16} /> Back to all cycles
        </Link>
        <p className="text-red-600">Cycle not found.</p>
      </div>
    );
  }
  const c = cycle as ReviewCycle;

  const [{ data: template }, { data: reviews }] = await Promise.all([
    c.template_id
      ? supabase
          .from("review_form_templates")
          .select("id, name, questions")
          .eq("id", c.template_id)
          .single()
      : Promise.resolve({ data: null }),
    supabase
      .from("reviews")
      .select(
        "id, employee_id, status, self_submitted_at, self_due_date, signed_off_at, employee:users!reviews_employee_id_fkey(id, full_name, preferred_name, first_name, last_name, email, department, hire_date, manager_id)"
      )
      .eq("cycle_id", id),
  ]);

  const t = template as Pick<ReviewFormTemplate, "id" | "name" | "questions"> | null;
  type RawReview = Pick<Review, "id" | "employee_id" | "status" | "self_submitted_at" | "self_due_date" | "signed_off_at"> & {
    employee:
      | Array<{
          id: string;
          full_name: string;
          preferred_name: string | null;
          first_name: string | null;
          last_name: string | null;
          email: string;
          department: string | null;
          hire_date: string | null;
          manager_id: string | null;
        }>
      | null;
  };
  const reviewList = (reviews ?? []) as unknown as RawReview[];

  // Reviewer assignments (never their responses) + people HR can assign.
  const reviewIds = reviewList.map((r) => r.id);
  const [
    { data: reviewerRows },
    { data: activeUsers },
    { data: pendingRequests },
    { data: templateRows },
  ] = await Promise.all([
    reviewIds.length > 0
      ? supabase
          .from("review_reviewers")
          .select("review_id, reviewer_id, role, submitted_at, due_date")
          .in("review_id", reviewIds)
      : Promise.resolve({ data: [] }),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email")
      .eq("is_active", true)
      .order("full_name"),
    reviewIds.length > 0
      ? supabase
          .from("review_extension_requests")
          .select("id, review_id, requester_id, requested_until, reason")
          .in("review_id", reviewIds)
          .eq("status", "pending")
      : Promise.resolve({ data: [] }),
    supabase.from("review_form_templates").select("id, name").order("name"),
  ]);
  const people = activeUsers ?? [];
  const pendingBy = new Map(
    (pendingRequests ?? []).map((p) => [`${p.review_id}:${p.requester_id}`, p])
  );
  const nameOf = new Map(people.map((u) => [u.id, displayName(u)]));
  const chipsByReview = new Map<string, ReviewerChip[]>();
  for (const rr of reviewerRows ?? []) {
    const list = chipsByReview.get(rr.review_id) ?? [];
    list.push({
      reviewerId: rr.reviewer_id,
      role: rr.role,
      submitted: !!rr.submitted_at,
      name: nameOf.get(rr.reviewer_id) ?? "Former employee",
    });
    chipsByReview.set(rr.review_id, list);
  }

  const statusStyles: Record<string, string> = {
    not_started: "bg-gray-100 text-gray-600",
    self_done: "bg-amber-100 text-amber-800",
    manager_done: "bg-blue-100 text-blue-800",
    signed_off: "bg-emerald-100 text-emerald-800",
  };
  const statusLabel: Record<string, string> = {
    not_started: "Not started",
    self_done: "Self done",
    manager_done: "Reviewers done",
    signed_off: "Signed off",
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/performance/manage"
          className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft size={16} /> Back to all cycles
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl leading-tight text-gray-900">{c.name}</h2>
            <p className="text-gray-600">
              {t ? t.name : "(template missing)"}
            </p>
          </div>
          <CycleStatusControls cycleId={c.id} status={c.status} />
        </div>
        <div className="mt-3">
          <CycleEditor
            cycle={{
              id: c.id,
              name: c.name,
              status: c.status,
              template_id: c.template_id,
              scope: c.scope,
              start_date: c.start_date,
              end_date: c.end_date,
            }}
            templates={templateRows ?? []}
            candidates={people}
            participantIds={reviewList.map((r) => r.employee_id)}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <InfoCard
          label="Scope"
          value={isMonthlyScope(c.scope) ? "Monthly · by each person's hire date" : (c.scope ?? "—")}
        />
        <InfoCard label="Reviews open" value={format(parseISO(c.start_date), "MMM d, yyyy")} />
        <InfoCard label="Reviews due" value={`${format(parseISO(c.end_date), "MMM d, yyyy")} · 11:59 pm local`} />
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-4">
          <h2 className="text-sm font-semibold text-gray-900">Participants</h2>
        </div>
        {reviewList.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">No participants.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {reviewList.map((r) => {
              const emp =
                Array.isArray(r.employee) && r.employee.length > 0
                  ? r.employee[0]
                  : null;
              if (!emp) return null;
              const row = (
                <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">
                        {displayName(emp)}
                      </p>
                      <p className="truncate text-xs text-gray-500">
                        {emp.email}
                        {emp.department && ` · ${emp.department}`}
                      </p>
                      {isMonthlyScope(c.scope) && (
                        <p className="truncate text-xs font-medium text-blue-700">
                          {reviewScopeLabel(c.scope, emp.hire_date, c.start_date)}
                        </p>
                      )}
                      <ParticipantDeadlines
                        cycleId={c.id}
                        reviewId={r.id}
                        employeeId={emp.id}
                        employeeName={displayName(emp)}
                        cycleDue={c.end_date}
                        locked={r.status === "signed_off" || c.status === "closed"}
                        canRemove={c.status !== "closed"}
                        writers={[
                          {
                            key: "self",
                            part: "self",
                            label: "Self review",
                            extendedTo: r.self_due_date,
                            submitted: !!r.self_submitted_at,
                            pending: (() => {
                              const p = pendingBy.get(`${r.id}:${emp.id}`);
                              return p ? { id: p.id, requestedUntil: p.requested_until, reason: p.reason } : null;
                            })(),
                          },
                          ...(reviewerRows ?? [])
                            .filter((rr) => rr.review_id === r.id)
                            .map((rr): WriterDeadline => {
                              const p = pendingBy.get(`${r.id}:${rr.reviewer_id}`);
                              return {
                                key: rr.reviewer_id,
                                part: "reviewer",
                                reviewerId: rr.reviewer_id,
                                label: nameOf.get(rr.reviewer_id) ?? "Former employee",
                                extendedTo: rr.due_date,
                                submitted: !!rr.submitted_at,
                                pending: p
                                  ? { id: p.id, requestedUntil: p.requested_until, reason: p.reason }
                                  : null,
                              };
                            }),
                        ]}
                      />
                      <ReviewerControls
                        reviewId={r.id}
                        employeeId={emp.id}
                        currentManagerId={emp.manager_id}
                        reviewers={chipsByReview.get(r.id) ?? []}
                        candidates={people}
                        locked={r.status === "signed_off"}
                      />
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${statusStyles[r.status]}`}
                    >
                      {statusLabel[r.status]}
                    </span>
                </>
              );
              return (
                <li key={r.id}>
                  <div className="flex items-start gap-3 px-4 py-3">{row}</div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        {label}
      </p>
      <p className="mt-1 text-sm font-medium text-gray-900">{value}</p>
    </div>
  );
}
