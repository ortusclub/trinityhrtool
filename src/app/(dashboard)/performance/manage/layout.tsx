import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/utils";
import { ManageNav, type ManageLink } from "./manage-nav";

/**
 * Performance → Manage is the HR back office; every other Performance tab is
 * staff-facing. Anything admin-only belongs under here.
 */
export default async function ManageLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePerformanceManager();

  const links: ManageLink[] = [
    { label: "Review cycles", href: "/performance/manage" },
  ];

  // The peer feedback queue shows authors' names, so it stays hr_admin+
  // (as before the move); hr_support runs review cycles only.
  if (hasRole(user.role, "hr_admin")) {
    const { count } = await createAdminClient()
      .from("p2p_feedback")
      .select("id", { count: "exact", head: true })
      .eq("status", "new");
    links.push({
      label: "Peer feedback queue",
      href: "/performance/manage/feedback",
      count: count ?? 0,
    });
  }

  return (
    <div className="space-y-6">
      <ManageNav links={links} />
      {children}
    </div>
  );
}
