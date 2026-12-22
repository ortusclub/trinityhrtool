import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole, displayName } from "@/lib/utils";
import { redirect } from "next/navigation";
import { KudosPanel } from "@/components/performance/kudos-panel";
import { ReviewForm } from "@/components/performance/review-form";
import { effectiveDueDate, isPastReviewDeadline } from "@/lib/performance/deadline";
import { reviewScopeLabel } from "@/lib/performance/scope";
import { scoreVisibility } from "@/lib/performance/release";
import type {
  KudosWithUsers,
  Review,
  ReviewCycle,
  ReviewFormTemplate,
  ReviewReviewer,
} from "@/types/database";
import type { ResponseBlock } from "@/components/performance/review-form";

export default async function TeamMemberPerformanceTab({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const currentUser = await getCurrentUser();
  const { userId } = await params;
  const isOwnProfile = currentUser.id === userId;
  const isAdmin = hasRole(currentUser.role, "hr_admin");
  const supabase = createAdminClient();

  const { data: user } = await supabase
    .from("users")
    .select("id, full_name, preferred_name, first_name, last_name, email, manager_id, hire_date, timezone")
    .eq("id", userId)
    .single();
  if (!user) return null;

  const isDirectManager = user.manager_id === currentUser.id;
  let isSkipLevel = false;
  if (user.manager_id) {
    const { data: mgr } = await supabase
      .from("users")
      .select("manager_id")
      .eq("id", user.manager_id)
      .single();
    if (mgr?.manager_id === currentUser.id) isSkipLevel = true;
  }
  // Reviews are confidential to the reviewee + reviewers currently assigned to
  // each review. An assigned reviewer (e.g. an additional reviewer from
  // another team) can open this tab even if they don't manage the person.
  const { data: reviewsData } = await supabase
    .from("reviews")
    .select("*")
    .eq("employee_id", userId);
  const allReviews = (reviewsData ?? []) as Review[];
  const { data: reviewerData } =
    allReviews.length > 0
      ? await supabase
          .from("review_reviewers")
          .select("*")
          .in("review_id", allReviews.map((r) => r.id))
      : { data: [] };
  const reviewersByReview = new Map<string, ReviewReviewer[]>();
  for (const rr of (reviewerData ?? []) as ReviewReviewer[]) {
    const list = reviewersByReview.get(rr.review_id) ?? [];
    list.push(rr);
    reviewersByReview.set(rr.review_id, list);
  }
  const isReviewerOn = (reviewId: string) =>
    (reviewersByReview.get(reviewId) ?? []).some((rr) => rr.reviewer_id === currentUser.id);
  const reviewsList = allReviews.filter((r) => isOwnProfile || isReviewerOn(r.id));

  const canSee =
    isAdmin || isOwnProfile || isDirectManager || isSkipLevel || reviewsList.length > 0;
  if (!canSee) redirect(`/team/${userId}`);

  const employeeLabel = displayName(user);


  // Kudos for this employee — filter on the server based on viewer role.
  const { data: rawKudos } = await supabase
    .from("kudos")
    .select(
      "*, sender:users!kudos_sender_id_fkey(full_name, preferred_name, first_name, last_name, email), recipient:users!kudos_recipient_id_fkey(full_name, preferred_name, first_name, last_name, email)"
    )
    .eq("recipient_id", userId)
    .order("created_at", { ascending: false });

  type RawKudosRow = Omit<KudosWithUsers, "sender" | "recipient"> & {
    sender:
      | Array<{ full_name: string; preferred_name: string | null; first_name: string | null; last_name: string | null; email: string }>
      | null;
    recipient:
      | Array<{ full_name: string; preferred_name: string | null; first_name: string | null; last_name: string | null; email: string }>
      | null;
  };
  const normalize = <T extends { full_name: string; preferred_name: string | null; email: string }>(
    v: T[] | T | null | undefined
  ): T | null => (Array.isArray(v) ? v[0] ?? null : (v ?? null));
  const kudosAll: KudosWithUsers[] = ((rawKudos ?? []) as unknown as RawKudosRow[]).map(
    (k) => ({
      ...k,
      sender: normalize(k.sender),
      recipient: normalize(k.recipient),
    })
  );
  const kudos = kudosAll.filter((k) => {
    if (k.visibility === "public") return true;
    if (isAdmin) return true;
    if (isOwnProfile) return true; // recipient
    if (k.sender_id === currentUser.id) return true;
    return false;
  });


  // ─── Reviews + cycle context ────────────────────────────────────────────
  const canGiveKudos = currentUser.id !== userId;

  const cycleIds = reviewsList.map((r) => r.cycle_id);

  const [{ data: cyclesData }, { data: templatesData }] = await Promise.all([
    cycleIds.length > 0
      ? supabase.from("review_cycles").select("*").in("id", cycleIds)
      : Promise.resolve({ data: [] }),
    supabase.from("review_form_templates").select("*"),
  ]);
  const reviewerIds = Array.from(
    new Set(((reviewerData ?? []) as ReviewReviewer[]).map((rr) => rr.reviewer_id))
  );
  const { data: reviewerUsers } =
    reviewerIds.length > 0
      ? await supabase
          .from("users")
          .select("id, full_name, preferred_name, first_name, last_name, email")
          .in("id", reviewerIds)
      : { data: [] };
  const reviewerName = new Map((reviewerUsers ?? []).map((u) => [u.id, displayName(u)]));

  // The viewer's own most recent extension request on each review.
  const { data: myRequests } =
    reviewsList.length > 0
      ? await supabase
          .from("review_extension_requests")
          .select("review_id, status, requested_until, approved_until, created_at")
          .eq("requester_id", currentUser.id)
          .in("review_id", reviewsList.map((r) => r.id))
          .order("created_at", { ascending: false })
      : { data: [] };
  const myLatestRequest = new Map<string, NonNullable<typeof myRequests>[number]>();
  for (const req of myRequests ?? []) {
    if (!myLatestRequest.has(req.review_id)) myLatestRequest.set(req.review_id, req);
  }

  const cyclesById = new Map<string, ReviewCycle>();
  for (const c of (cyclesData ?? []) as ReviewCycle[]) cyclesById.set(c.id, c);
  const templatesById = new Map<string, ReviewFormTemplate>();
  for (const t of (templatesData ?? []) as ReviewFormTemplate[]) {
    templatesById.set(t.id, t);
  }

  const reviewBlocks = reviewsList
    .map((r) => {
      const cycle = cyclesById.get(r.cycle_id);
      const template = cycle?.template_id
        ? templatesById.get(cycle.template_id)
        : null;
      if (!cycle || !template) return null;
      // Viewer's mode: reviewee → "self"; assigned reviewer → "reviewer";
      // read-only once signed off, the cycle isn't open, or the due date has
      // passed on the viewer's own clock.
      const reviewers = reviewersByReview.get(r.id) ?? [];
      const mineRow = reviewers.find((rr) => rr.reviewer_id === currentUser.id);
      // The viewer's OWN due date: their extension if granted, else the cycle's.
      const myExtension = isOwnProfile ? r.self_due_date : (mineRow?.due_date ?? null);
      const myDue = effectiveDueDate(cycle.end_date, myExtension);
      const pastDue = isPastReviewDeadline(myDue, currentUser.timezone);
      const iSubmitted = isOwnProfile ? !!r.self_submitted_at : !!mineRow?.submitted_at;
      // Released: the reviewers' side is final, so reviewers can't write.
      const sideOpen =
        cycle.status === "open" && r.status !== "signed_off" && (isOwnProfile || !r.released_at);
      const canRequestExtension = (isOwnProfile || !!mineRow) && !iSubmitted && sideOpen;
      const writable = sideOpen && !pastDue && !iSubmitted;
      // The reviewee sees reviewers' answers only once the score is visible.
      const visibility = scoreVisibility({
        status: r.status,
        released_at: r.released_at,
        self_submitted_at: r.self_submitted_at,
        selfPastDue: isPastReviewDeadline(
          effectiveDueDate(cycle.end_date, r.self_due_date),
          user.timezone
        ),
        cycleStatus: cycle.status,
      });
      const mode: "self" | "reviewer" | "view" = !writable
        ? "view"
        : isOwnProfile
          ? "self"
          : mineRow
            ? "reviewer"
            : "view";

      // What the viewer can see besides their own answers: only SUBMITTED
      // answers. Reviewers see the self review; the reviewee and every
      // reviewer see the other reviewers' answers.
      const reference: ResponseBlock[] = [];
      if (!isOwnProfile && r.self_submitted_at) {
        reference.push({ label: `Self review · ${employeeLabel}`, responses: r.self_responses });
      }
      for (const rr of reviewers) {
        if (rr.reviewer_id === currentUser.id || !rr.submitted_at) continue;
        if (isOwnProfile && visibility !== "visible") continue;
        reference.push({
          label: `${rr.role === "primary" ? "Reviewer" : "Additional reviewer"} · ${
            reviewerName.get(rr.reviewer_id) ?? "Former employee"
          }`,
          responses: rr.responses,
        });
      }

      return {
        review: r,
        cycle,
        template,
        mode,
        pastDue,
        mine: isOwnProfile ? r.self_responses : (mineRow?.responses ?? null),
        myLabel: isOwnProfile ? "Your self review" : "Your review",
        writerRole: (isOwnProfile ? "self" : mineRow ? "reviewer" : null) as "self" | "reviewer" | null,
        reference,
        myDue,
        extended: !!myExtension,
        canRequestExtension,
        lastRequest: myLatestRequest.get(r.id) ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <div className="space-y-6">
      <KudosPanel
        employeeId={userId}
        employeeLabel={employeeLabel}
        initialKudos={kudos}
        canGive={canGiveKudos}
        currentUserId={currentUser.id}
        canModerate={isAdmin}
      />
      {reviewBlocks.map((block) => (
        <div key={block.review.id} className="space-y-3">
          <ReviewForm
            reviewId={block.review.id}
            status={block.review.status}
            template={block.template}
            mode={block.mode}
            mine={block.mine}
            myLabel={block.myLabel}
            writerRole={block.writerRole}
            reference={block.reference}
            cycleName={block.cycle.name}
            cycleScope={reviewScopeLabel(block.cycle.scope, user.hire_date, block.cycle.start_date)}
            cycleDue={block.myDue}
            extended={block.extended}
            canRequestExtension={block.canRequestExtension}
            lastRequest={block.lastRequest}
            pastDue={block.pastDue}
            cycleClosed={block.cycle.status === "closed"}
          />
        </div>
      ))}
    </div>
  );
}
