import { requirePerformanceManager } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/utils";
import { ManageNav, type ManageLink } from "./manage-nav";
import { CyclesSubnav } from "./cycles-subnav";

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
    {
      label: "Review cycles",
      description: "Set up form templates, run review cycles, and track who's done.",
      href: "/performance/manage",
      icon: "cycles",
    },
    {
      label: "KPIs",
      description: "Build the KPI library managers assign from, and bulk upload KPIs by CSV.",
      href: "/performance/manage/kpi-library",
      icon: "kpis",
    },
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
      description: "Send peer feedback on to the right manager, or close it. Only you see who wrote it.",
      href: "/performance/manage/feedback",
      icon: "feedback",
      count: count ?? 0,
    });
  }

  return (
    <div className="space-y-6">
      {links.length > 1 && <ManageNav links={links} />}
      {/* The selected section lives in this shaded panel, so its own tabs
          (third level) read as nested under the cards above. */}
      <div className="space-y-4 rounded-2xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-700 dark:bg-gray-900/40">
        <CyclesSubnav />
        {children}
      </div>
    </div>
  );
}
