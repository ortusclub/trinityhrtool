"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardCheck, MessageSquareText, Target } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  cycles: ClipboardCheck,
  feedback: MessageSquareText,
  kpis: Target,
} as const;

export type ManageLink = {
  label: string;
  description: string;
  href: string;
  icon: keyof typeof ICONS;
  count?: number;
};

/**
 * Selector cards for Performance → Manage (the HR back office), styled like
 * the Send/View cards on Peer Feedback.
 */
export function ManageNav({ links }: { links: ManageLink[] }) {
  const pathname = usePathname();
  // Most specific match wins, so /performance/manage/feedback doesn't also
  // light up "Review cycles" (/performance/manage), while cycle and template
  // sub-pages keep "Review cycles" selected.
  const active = links
    .filter((l) => pathname === l.href || pathname.startsWith(l.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {links.map((l) => {
        const isActive = active === l.href;
        const Icon = ICONS[l.icon];
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex gap-3 rounded-xl border p-4 transition-colors",
              isActive
                ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600 dark:border-blue-400 dark:bg-blue-950/30 dark:ring-blue-400"
                : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700/60"
            )}
          >
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                isActive
                  ? "bg-blue-600 text-white"
                  : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
              )}
            >
              <Icon size={18} />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                {l.label}
                {!!l.count && (
                  <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">
                    {l.count}
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">
                {l.description}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
