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
import { formatScore, reviewerScore, writerScore } from "@/lib/performance/score";
import { Download } from "lucide-react";
import { RemindNow } from "@/components/admin/remind-now";
import type { ReviewResponses } from "@/types/database";
import { ReleaseBulk, ReleaseOne, type ReleaseTarget } from "@/components/admin/release-scores";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import { isMonthlyScope, reviewScopeLabel } from "@/lib/performance/scope";
import { STAGE_LABEL, STAGE_STYLE, cycleStage, participantTimezones } from "@/lib/performance/stage";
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
          .select("id, name, sections")
          .eq("id", c.template_id)
          .single()
      : Promise.resolve({ data: null }),
    supabase
      .from("reviews")
      .select(
        "id, employee_id, status, self_submitted_at, self_due_date, signed_off_at, released_at, self_responses, employee:users!reviews_employee_id_fkey(id, full_name, preferred_name, first_name, last_name, email, department, hire_date, manager_id, timezone, is_active)"
      )
      .eq("cycle_id", id),
  ]);

  const t = template as Pick<ReviewFormTemplate, "id" | "name" | "sections"> | null;
  type RawReview = Pick<Review, "id" | "employee_id" | "status" | "self_submitted_at" | "self_due_date" | "signed_off_at" | "released_at" | "self_responses"> & {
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
          timezone: string | null;
          is_active: boolean;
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
          .select("review_id, reviewer_id, role, submitted_at, due_date, responses")
          .in("review_id", reviewIds)
      : Promise.resolve({ data: [] }),
    supabase
      .from("users")
      .select("id, full_name, preferred_name, first_name, last_name, email, timezone")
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
  const tzOf = new Map(people.map((u) => [u.id, u.timezone as string | null]));
  const isPast = (extendedTo: string | null, tz: string | null | undefined) =>
    isPastReviewDeadline(effectiveDueDate(c.end_date, extendedTo), tz);

  // Early release: per review, who'd be cut off (unsubmitted reviewers with time left).
  const releaseTargets = new Map<string, ReleaseTarget>();
  const primaryIds = new Set<string>();
  for (const r of reviewList) {
    const emp = Array.isArray(r.employee) ? r.employee[0] : null;
    const rows = (reviewerRows ?? []).filter((rr) => rr.review_id === r.id);
    const primary = rows.find((rr) => rr.role === "primary")?.reviewer_id ?? null;
    if (primary) primaryIds.add(primary);
    releaseTargets.set(r.id, {
      reviewId: r.id,
      employeeName: emp ? displayName(emp) : "Former employee",
      primaryReviewerId: primary,
      done: r.status === "signed_off" || !!r.released_at,
      cutOff: rows
        .filter((rr) => !rr.submitted_at && !isPast(rr.due_date, tzOf.get(rr.reviewer_id)))
        .map((rr) => nameOf.get(rr.reviewer_id) ?? "Former employee"),
    });
  }
  // Anyone who could still write right now: closing locks them out.
  const stillWriting: string[] = [];
  // Distinct people "Remind now" would email (active, still within deadline).
  const pendingWriters = new Set<string>();
  for (const r of reviewList) {
    if (r.status === "signed_off") continue;
    const emp = Array.isArray(r.employee) ? r.employee[0] : null;
    const empName = emp ? displayName(emp) : "Former employee";
    if (!r.self_submitted_at && !isPast(r.self_due_date, emp?.timezone)) {
      if (emp?.is_active) pendingWriters.add(r.employee_id);
      stillWriting.push(
        `${empName}, self review (until ${format(parseISO(effectiveDueDate(c.end_date, r.self_due_date)), "MMM d")})`
      );
    }
    if (r.released_at) continue;
    for (const rr of (reviewerRows ?? []).filter((x) => x.review_id === r.id)) {
      if (rr.submitted_at || isPast(rr.due_date, tzOf.get(rr.reviewer_id))) continue;
      // `tzOf` only holds active users, so this skips reviewers who've left.
      if (emp?.is_active && tzOf.has(rr.reviewer_id)) pendingWriters.add(rr.reviewer_id);
      stillWriting.push(
        `${nameOf.get(rr.reviewer_id) ?? "Former employee"}, reviewing ${empName} (until ${format(
          parseISO(effectiveDueDate(c.end_date, rr.due_date)),
          "MMM d"
        )})`
      );
    }
  }

  const releaseManagers = Array.from(primaryIds)
    .map((id) => ({ id, name: nameOf.get(id) ?? "Former employee" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Reviewers who've left (deactivated): not in `people`, so look them up.
  const inactiveIds = Array.from(
    new Set((reviewerRows ?? []).map((rr) => rr.reviewer_id).filter((rid) => !nameOf.has(rid)))
  );
  const { data: leftUsers } =
    inactiveIds.length > 0
      ? await supabase
          .from("users")
          .select("id, full_name, preferred_name, first_name, last_name, email")
          .in("id", inactiveIds)
      : { data: [] };
  const leftIds = new Set((leftUsers ?? []).map((u) => u.id));
  for (const u of leftUsers ?? []) nameOf.set(u.id, displayName(u));

  // What HR needs to sort out because someone left mid-cycle.
  const departures: string[] = [];
  if (c.status !== "closed") {
    for (const r of reviewList) {
      if (r.status === "signed_off") continue;
      const emp = Array.isArray(r.employee) ? r.employee[0] : null;
      if (emp && !emp.is_active) {
        departures.push(`${displayName(emp)} has left. Remove them from the cycle, or keep their review for the record.`);
        continue;
      }
      for (const rr of (reviewerRows ?? []).filter((x) => x.review_id === r.id)) {
        if (leftIds.has(rr.reviewer_id) && !rr.submitted_at && !r.released_at) {
          departures.push(
            `${nameOf.get(rr.reviewer_id)} has left and hadn't submitted their review of ${
              emp ? displayName(emp) : "a former employee"
            }. ${rr.role === "primary" ? "Change the reviewer" : "Remove them or change the reviewer"}.`
          );
        }
      }
    }
  }

  const chipsByReview = new Map<string, ReviewerChip[]>();
  for (const rr of reviewerRows ?? []) {
    const list = chipsByReview.get(rr.review_id) ?? [];
    list.push({
      reviewerId: rr.reviewer_id,
      role: rr.role,
      submitted: !!rr.submitted_at,
      name: nameOf.get(rr.reviewer_id) ?? "Former employee",
      left: leftIds.has(rr.reviewer_id),
    });
    chipsByReview.set(rr.review_id, list);
  }

  const stage =
    c.status === "open"
      ? cycleStage(c, (await participantTimezones(supabase, [c.id])).get(c.id) ?? [])
      : c.status;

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
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl leading-tight text-gray-900">{c.name}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${STAGE_STYLE[stage]}`}
              >
                {STAGE_LABEL[stage]}
              </span>
            </div>
            {stage === "draft" && (
              <p className="mt-1 text-xs text-gray-500">
                Opens automatically on {format(parseISO(c.start_date), "MMM d, yyyy")}. Press Open
                cycle to start it now.
              </p>
            )}
            {stage === "locked" && (
              <p className="mt-1 text-xs text-violet-700">
                The due date has passed for everyone. Only people on an extension can still write.
              </p>
            )}
            <p className="text-gray-600">
              {t ? t.name : "(template missing)"}
            </p>
          </div>
          <CycleStatusControls cycleId={c.id} status={c.status} stillWriting={stillWriting} />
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

      {departures.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">
            {departures.length} {departures.length === 1 ? "review needs" : "reviews need"} attention:
            someone left the company
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
            {departures.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-gray-900">Participants</h2>
            <div className="flex flex-wrap items-center gap-2">
            {c.status === "open" && <RemindNow cycleId={c.id} pending={pendingWriters.size} />}
            {c.status !== "draft" && reviewList.length > 0 && (
              <>
                <a
                  href={`/api/admin/review-cycles/${c.id}/export`}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  <Download size={12} /> Export results
                </a>
              </>
            )}
            {c.status === "open" && (
              <ReleaseBulk
                cycleId={c.id}
                targets={Array.from(releaseTargets.values())}
                managers={releaseManagers}
              />
            )}
            </div>
          </div>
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
                        {!emp.is_active && (
                          <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-red-700">
                            Left company
                          </span>
                        )}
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
                        cycleOpen={c.status === "open"}
                        released={!!r.released_at}
                        canRemove={c.status !== "closed"}
                        writers={[
                          {
                            key: "self",
                            part: "self",
                            label: "Self review",
                            extendedTo: r.self_due_date,
                            submitted: !!r.self_submitted_at,
                            pastDue: isPast(r.self_due_date, emp.timezone),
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
                                pastDue: isPast(rr.due_date, tzOf.get(rr.reviewer_id)),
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
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {(() => {
                        const sections = t?.sections ?? [];
                        const subs = (reviewerRows ?? [])
                          .filter((rr) => rr.review_id === r.id && rr.submitted_at)
                          .map((rr) => rr.responses as ReviewResponses);
                        const rs = reviewerScore(sections, subs);
                        const ss = r.self_submitted_at
                          ? writerScore(sections, "self", r.self_responses as ReviewResponses)
                          : null;
                        if (!rs && !ss) return null;
                        return (
                          <p className="text-right text-xs text-gray-600">
                            <span className="font-semibold text-gray-900">
                              {rs ? formatScore(rs) : "—"}
                            </span>
                            {rs && rs.count > 1 && <span className="text-gray-400"> (avg of {rs.count})</span>}
                            <br />
                            <span className="text-gray-400">Self {ss ? formatScore(ss) : "—"}</span>
                          </p>
                        );
                      })()}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${statusStyles[r.status]}`}
                      >
                        {statusLabel[r.status]}
                      </span>
                      {r.released_at && r.status !== "signed_off" && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-blue-700">
                          Score released
                        </span>
                      )}
                      {c.status === "open" && releaseTargets.get(r.id) && (
                        <ReleaseOne cycleId={c.id} target={releaseTargets.get(r.id)!} />
                      )}
                    </div>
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
