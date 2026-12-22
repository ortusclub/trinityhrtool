import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ArrowRight, Lock } from "lucide-react";
import type { ReviewCycle, ReviewStatus } from "@/types/database";
import { displayName } from "@/lib/utils";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import { reviewScopeLabel } from "@/lib/performance/scope";

const STATUS_LABEL: Record<ReviewStatus, string> = {
  not_started: "Not started",
  self_done: "Self done",
  manager_done: "Reviewers done",
  signed_off: "Signed off",
};
const STATUS_STYLE: Record<ReviewStatus, string> = {
  not_started: "bg-gray-100 text-gray-600",
  self_done: "bg-amber-100 text-amber-800",
  manager_done: "bg-blue-100 text-blue-800",
  signed_off: "bg-emerald-100 text-emerald-800",
};

type Emp = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  hire_date: string | null;
};

const one = <T,>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

export default async function PerformanceReviewsPage() {
  const user = await getCurrentUser();
  const admin = createAdminClient();

  const [{ data: mine }, { data: assignments }] = await Promise.all([
    // 1) My own reviews (I'm the reviewee).
    admin
      .from("reviews")
      .select("id, cycle_id, status, self_submitted_at, self_due_date")
      .eq("employee_id", user.id)
      .order("created_at", { ascending: false }),
    // 2) Reviews I'm assigned to write (primary or additional reviewer).
    admin
      .from("review_reviewers")
      .select(
        "role, submitted_at, due_date, review:reviews!inner(id, cycle_id, status, employee:users!reviews_employee_id_fkey(id, full_name, preferred_name, first_name, last_name, email, hire_date))"
      )
      .eq("reviewer_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const toWrite = (assignments ?? [])
    .map((a) => {
      const review = one(
        a.review as unknown as
          | { id: string; cycle_id: string; status: ReviewStatus; employee: Emp | Emp[] | null }
          | null
      );
      const employee = review ? one(review.employee) : null;
      if (!review || !employee) return null;
      return {
        role: a.role as "primary" | "additional",
        submitted: !!a.submitted_at,
        extendedTo: (a.due_date as string | null) ?? null,
        review,
        employee,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const myReviews = mine ?? [];
  const cycleIds = Array.from(
    new Set([...myReviews.map((r) => r.cycle_id), ...toWrite.map((t) => t.review.cycle_id)])
  );
  const { data: cycleRows } =
    cycleIds.length > 0
      ? await admin.from("review_cycles").select("*").in("id", cycleIds)
      : { data: [] };
  const cyclesById = new Map<string, ReviewCycle>();
  for (const c of (cycleRows ?? []) as ReviewCycle[]) cyclesById.set(c.id, c);

  // Each writer's own due date: their extension, or the cycle's.
  const writable = (c: ReviewCycle | undefined, status: ReviewStatus, extendedTo: string | null) =>
    !!c &&
    c.status === "open" &&
    status !== "signed_off" &&
    !isPastReviewDeadline(effectiveDueDate(c.end_date, extendedTo), user.timezone);
  const dueText = (c: ReviewCycle, extendedTo: string | null) =>
    `${extendedTo ? "Extended to" : "Due"} ${format(parseISO(effectiveDueDate(c.end_date, extendedTo)), "MMM d, yyyy")}`;

  if (myReviews.length === 0 && toWrite.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-500">
        You&apos;re not in any review cycle right now.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {toWrite.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Reviews you&apos;re writing
          </h3>
          <div className="rounded-xl border border-gray-200 bg-white">
            <ul className="divide-y divide-gray-100">
              {toWrite.map((t) => {
                const c = cyclesById.get(t.review.cycle_id);
                const todo = !t.submitted && writable(c, t.review.status, t.extendedTo);
                return (
                  <Row
                    key={t.review.id}
                    title={displayName(t.employee)}
                    subtitle={
                      <>
                        {c?.name ?? "(cycle missing)"}
                        {c?.scope && (
                          <> · {reviewScopeLabel(c.scope, t.employee.hire_date, c.start_date)}</>
                        )}
                        {c && <> · {dueText(c, t.extendedTo)}</>}
                        {t.role === "additional" && <> · Additional reviewer</>}
                      </>
                    }
                    badge={
                      t.submitted ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-emerald-800">
                          You submitted
                        </span>
                      ) : (
                        <StatusBadge status={t.review.status} />
                      )
                    }
                    href={`/team/${t.employee.id}/performance`}
                    cta={todo ? "Write review" : "View"}
                    primary={todo}
                  />
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {myReviews.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Your reviews
          </h3>
          <div className="rounded-xl border border-gray-200 bg-white">
            <ul className="divide-y divide-gray-100">
              {myReviews.map((r) => {
                const c = cyclesById.get(r.cycle_id);
                const status = r.status as ReviewStatus;
                const todo = !r.self_submitted_at && writable(c, status, r.self_due_date);
                return (
                  <Row
                    key={r.id}
                    title={c?.name ?? "(cycle missing)"}
                    subtitle={
                      <>
                        {c?.scope && <>{reviewScopeLabel(c.scope, user.hire_date, c.start_date)} · </>}
                        {c && <>{dueText(c, r.self_due_date)}</>}
                      </>
                    }
                    badge={<StatusBadge status={status} />}
                    href={`/team/${user.id}/performance`}
                    cta={todo ? "Fill self review" : "View"}
                    primary={todo}
                  />
                );
              })}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${STATUS_STYLE[status]}`}
    >
      {status === "signed_off" && <Lock size={10} className="mr-1 inline" />}
      {STATUS_LABEL[status]}
    </span>
  );
}

function Row({
  title,
  subtitle,
  badge,
  href,
  cta,
  primary,
}: {
  title: string;
  subtitle: React.ReactNode;
  badge: React.ReactNode;
  href: string;
  cta: string;
  primary: boolean;
}) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-900">{title}</p>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>
        {badge}
        <Link
          href={href}
          className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
            primary
              ? "bg-blue-600 text-white hover:bg-blue-700"
              : "border border-gray-300 text-gray-700 hover:bg-gray-50"
          }`}
        >
          {cta} <ArrowRight size={12} />
        </Link>
      </div>
    </li>
  );
}
