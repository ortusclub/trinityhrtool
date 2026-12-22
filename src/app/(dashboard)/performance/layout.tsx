import { Trophy } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/helpers";
import { canManagePerformance } from "@/lib/utils";
import { PerformanceTabs, type PerfTab } from "./tab-nav";

export default async function PerformanceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Filter out tabs that have been toggled "Coming Soon" so they don't
  // appear in the tab bar for non-super-admin users.
  const supabase = await createClient();
  const user = await getCurrentUser();
  const { data: comingSoon } = await supabase
    .from("system_settings")
    .select("key")
    .like("key", "coming_soon:%")
    .eq("value", "true");
  const hidden = new Set(
    (comingSoon ?? []).map((s) => s.key.replace("coming_soon:", ""))
  );

  const allTabs: PerfTab[] = [
    { label: "Overview", href: "/performance" },
    { label: "Reviews", href: "/performance/reviews" },
    { label: "KPIs", href: "/performance/kpis" },
    { label: "Peer Feedback", href: "/performance/feedback" },
    { label: "Kudos", href: "/performance/kudos" },
    // Cycle/template admin. Pages under /performance/manage also enforce
    // requirePerformanceManager() server-side; this just hides the tab.
    ...(canManagePerformance(user.role)
      ? [{ label: "Manage", href: "/performance/manage" }]
      : []),
  ];
  const tabs = allTabs.filter((t) => !hidden.has(t.href));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-[26px] leading-tight text-gray-900">
          <Trophy size={22} /> Performance
        </h1>
        <p className="text-gray-600">
          Your reviews, feedback, and recognition in one place.
        </p>
      </div>
      <PerformanceTabs tabs={tabs} />
      {children}
    </div>
  );
}
