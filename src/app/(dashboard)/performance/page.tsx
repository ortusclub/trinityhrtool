import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ArrowRight, Heart, Lock } from "lucide-react";
import { displayName } from "@/lib/utils";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import type {
  Review,
  ReviewCycle,
  KudosWithUsers,
} from "@/types/database";

export default async function PerformanceOverviewPage() {
  const user = await getCurrentUser();
  const admin = createAdminClient();

  // Reviews + kudos can run in parallel. Cycles depend on
  // reviews so it's a second round-trip.
  const [
    { data: reviewsData },
    { data: kudosRows },
  ] = await Promise.all([
    admin
      .from("reviews")
      .select("id, cycle_id, status, self_submitted_at, self_due_date")
      .eq("employee_id", user.id),
    admin
      .from("kudos")
      .select(
        "*, sender:users!kudos_sender_id_fkey(full_name, preferred_name, first_name, last_name, email)"
      )
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(3),
  ]);

  const myReviews = (reviewsData ?? []) as Pick<
    Review,
    "id" | "cycle_id" | "status" | "self_submitted_at" | "self_due_date"
  >[];
  const { data: cycleRows } =
    myReviews.length > 0
      ? await admin
          .from("review_cycles")
          .select("id, name, status, end_date")
          .in(
            "id",
            myReviews.map((r) => r.cycle_id)
          )
      : { data: [] };
  const cyclesById = new Map<
    string,
    Pick<ReviewCycle, "id" | "name" | "status" | "end_date">
  >();
  for (const c of (cycleRows ?? []) as Pick<
    ReviewCycle,
    "id" | "name" | "status" | "end_date"
  >[]) {
    cyclesById.set(c.id, c);
  }

  type RawKudosRow = Omit<KudosWithUsers, "sender" | "recipient"> & {
    sender: Array<{ full_name: string; preferred_name: string | null; first_name: string | null; last_name: string | null; email: string }> | null;
  };
  const kudos = ((kudosRows ?? []) as unknown as RawKudosRow[]).map((k) => ({
    ...k,
    sender: Array.isArray(k.sender) && k.sender.length > 0 ? k.sender[0] : null,
  }));

  const reviewBlocks = myReviews.map((r) => {
    const c = cyclesById.get(r.cycle_id);
    return { review: r, cycle: c };
  });
  const openReviews = reviewBlocks.filter(
    (b) =>
      b.cycle?.status === "open" &&
      b.review.status !== "signed_off" &&
      !b.review.self_submitted_at &&
      !isPastReviewDeadline(effectiveDueDate(b.cycle.end_date, b.review.self_due_date), user.timezone)
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SummaryCard
        icon={<ArrowRight size={14} />}
        title="Reviews"
        href="/performance/reviews"
      >
        {myReviews.length === 0 ? (
          <p className="text-sm text-gray-500">You&apos;re not in any cycle.</p>
        ) : openReviews.length > 0 ? (
          <p className="text-sm text-gray-700">
            <strong>{openReviews.length}</strong> open review
            {openReviews.length === 1 ? "" : "s"} need your attention
            {openReviews[0].cycle?.end_date &&
              ` · due ${format(parseISO(openReviews[0].cycle.end_date), "MMM d")}`}
          </p>
        ) : (
          <p className="text-sm text-gray-500">
            {myReviews.length} total · all up to date
          </p>
        )}
      </SummaryCard>

      <SummaryCard
        icon={<Heart size={14} />}
        title="Kudos"
        href="/performance/kudos"
      >
        {kudos.length === 0 ? (
          <p className="text-sm text-gray-500">No kudos yet.</p>
        ) : (
          <p className="text-sm text-gray-700">
            Latest from{" "}
            <strong>{displayName(kudos[0].sender ?? null)}</strong>:{" "}
            <em className="text-gray-600">
              &ldquo;{kudos[0].message.slice(0, 60)}
              {kudos[0].message.length > 60 ? "…" : ""}&rdquo;
            </em>
          </p>
        )}
      </SummaryCard>

      {openReviews.length === 0 && myReviews.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-500 lg:col-span-2">
          <Lock size={14} className="inline" /> All your reviews are signed off.
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  icon,
  title,
  href,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-gray-200 bg-white p-5 transition-colors hover:bg-gray-50"
    >
      <h2 className="mb-1 flex items-center gap-2 font-display text-sm uppercase tracking-wide text-gray-500">
        {icon} {title}
      </h2>
      {children}
    </Link>
  );
}
