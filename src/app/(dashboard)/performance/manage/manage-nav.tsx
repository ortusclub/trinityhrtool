"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type ManageLink = { label: string; href: string; count?: number };

/** Sub-navigation inside Performance → Manage (the HR back office). */
export function ManageNav({ links }: { links: ManageLink[] }) {
  const pathname = usePathname();
  // Most specific match wins, so /performance/manage/feedback doesn't also
  // light up "Review cycles" (/performance/manage).
  const active = links
    .filter((l) => pathname === l.href || pathname.startsWith(l.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="flex flex-wrap gap-2">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            active === l.href
              ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
              : "border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          )}
        >
          {l.label}
          {!!l.count && (
            <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">
              {l.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
