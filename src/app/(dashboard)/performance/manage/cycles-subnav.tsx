"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, FileText, ListChecks, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Options inside Performance → Manage → Review cycles. Same card size as the
 * section cards above, but they sit inside the section's shaded panel under a
 * "Review cycles ›" label, which is what marks them as nested. Order = how
 * often HR uses each (main action first, rarely-used templates last).
 */
const ITEMS = [
  {
    key: "new",
    title: "Create a new cycle",
    text: "Pick a template, scope, dates, people and reviewers.",
    href: "/performance/manage/cycles/new",
    icon: Plus,
  },
  {
    key: "list",
    title: "View existing cycles",
    text: "Track progress, edit cycles, and manage reviewers.",
    href: "/performance/manage",
    icon: ListChecks,
  },
  {
    key: "templates",
    title: "Edit templates",
    text: "Build and update the question sets reviews use.",
    href: "/performance/manage/templates",
    icon: FileText,
  },
] as const;

export function CyclesSubnav() {
  const pathname = usePathname();
  // The peer feedback queue is its own section, with no sub-options.
  if (pathname.startsWith("/performance/manage/feedback") || pathname.startsWith("/performance/manage/kpi-library")) return null;

  const active = pathname.startsWith("/performance/manage/cycles/new")
    ? "new"
    : pathname.startsWith("/performance/manage/templates")
      ? "templates"
      : "list"; // the list itself + an individual cycle's page

  return (
    <div className="space-y-2 border-b border-gray-200 pb-4 dark:border-gray-700">
      <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Review cycles <ChevronRight size={12} />
      </p>
      <nav aria-label="Review cycles" className="grid gap-3 sm:grid-cols-3">
        {ITEMS.map(({ key, title, text, href, icon: Icon }) => {
          const isActive = active === key;
          return (
            <Link
              key={key}
              href={href}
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
                <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {title}
                </span>
                <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">{text}</span>
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
