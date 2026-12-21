import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole, displayName } from "@/lib/utils";
import { redirect } from "next/navigation";
import { KudosPanel } from "@/components/performance/kudos-panel";
import { ReviewForm } from "@/components/performance/review-form";
import type {
  KudosWithUsers,
  Review,
  ReviewCycle,
  ReviewFormTemplate,
} from "@/types/database";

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
    .select("id, full_name, preferred_name, first_name, last_name, email, manager_id")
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
  const canSee = isAdmin || isOwnProfile || isDirectManager || isSkipLevel;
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

  // Review contents are confidential: only the reviewee and their manager
  // (current direct manager, or whoever submitted the manager review) may
  // see them. HR, skip-levels and admins get kudos here but no reviews.
  const { data: reviewsData } = await supabase
    .from("reviews")
    .select("*")
    .eq("employee_id", userId);
  const reviewsList = ((reviewsData ?? []) as Review[]).filter(
    (r) =>
      isOwnProfile ||
      isDirectManager ||
      r.manager_reviewer_id === currentUser.id
  );
  const cycleIds = reviewsList.map((r) => r.cycle_id);

  const [{ data: cyclesData }, { data: templatesData }] = await Promise.all([
    cycleIds.length > 0
      ? supabase.from("review_cycles").select("*").in("id", cycleIds)
      : Promise.resolve({ data: [] }),
    supabase.from("review_form_templates").select("*"),
  ]);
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
      // Determine viewer's mode:
      // - own profile + cycle open → "self" (or "view" if already signed off)
      // - direct manager + cycle open → "manager"
      // - cycle closed → "view"
      let mode: "self" | "manager" | "view" = "view";
      if (cycle.status === "open" && r.status !== "signed_off") {
        if (isOwnProfile) mode = "self";
        else if (isDirectManager) mode = "manager";
      }
      return {
        review: r,
        cycle,
        template,
        mode,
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
            review={block.review}
            template={block.template}
            mode={block.mode}
            cycleName={block.cycle.name}
            cycleSelfDue={block.cycle.self_due}
            cycleManagerDue={block.cycle.manager_due}
          />
        </div>
      ))}
    </div>
  );
}
