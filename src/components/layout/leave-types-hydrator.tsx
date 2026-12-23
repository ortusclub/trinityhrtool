"use client";

import { applyLeaveTypes, type LeaveTypeRow } from "@/lib/leave-types-registry";

/**
 * Loads HR-managed leave types into the shared lists in the browser. Rendered
 * by the dashboard layout before the page, so every component sees them.
 */
export function LeaveTypesHydrator({ rows }: { rows: LeaveTypeRow[] | null }) {
  applyLeaveTypes(rows);
  return null;
}
