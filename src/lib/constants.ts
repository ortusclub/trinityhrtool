import type { UserRole } from "@/types/database";

export const ROLE_HIERARCHY: Record<UserRole, number> = {
  employee: 0,
  hr_support: 0,
  manager: 1,
  hr_admin: 2,
  super_admin: 3,
};

export const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const DEFAULT_TOLERANCE_MINUTES = 15;

export const LEAVE_TYPES = {
  anniversary: { label: "Anniversary Leave", universal: true },
  annual: { label: "Annual Leave", universal: true },
  birthday: { label: "Birthday Leave", universal: true },
  cto: { label: "CTO Leave", universal: true },
  trinity: { label: "Trinity Leave", universal: true },
  maternity_paternity: { label: "Maternity/Paternity Leave", universal: false },
  solo_parent: { label: "Solo Parent Leave", universal: false },
  bereavement: { label: "Bereavement Leave", universal: false },
} as const;

export const UNIVERSAL_LEAVE_TYPES = Object.entries(LEAVE_TYPES)
  .filter(([, v]) => v.universal)
  .map(([k]) => k);

export const ACTIVATABLE_LEAVE_TYPES = Object.entries(LEAVE_TYPES)
  .filter(([, v]) => !v.universal)
  .map(([k]) => k);

export const LEAVE_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(LEAVE_TYPES).map(([k, v]) => [k, v.label])
);

/**
 * Leave types that can't go below zero (filing/approval is refused past the
 * balance). Built-in default; HR can change it per type on the Leave page —
 * src/lib/leave-types-registry.ts keeps this and the lists above in sync with
 * the leave_types table.
 */
export const CAPPED_LEAVE_TYPES: string[] = ["anniversary", "birthday", "cto"];

/** Retired leave types: kept for labels/history, hidden from new filings. */
export const INACTIVE_LEAVE_TYPES = new Set<string>();

/** Active leave type keys, in display order. */
export function activeLeaveTypeKeys(): string[] {
  return Object.keys(LEAVE_TYPES).filter((k) => !INACTIVE_LEAVE_TYPES.has(k));
}

/** Label for a leave type key, falling back to a readable form of the key. */
export function leaveTypeLabel(key: string | null | undefined): string {
  if (!key) return "";
  return (
    LEAVE_TYPE_LABELS[key] ??
    key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) + " Leave"
  );
}

export const MANILA_TIMEZONE = "Asia/Manila";

// Single source of truth for selectable work timezones + their display labels.
export const TIMEZONE_OPTIONS: { value: string; label: string; abbrev: string }[] = [
  { value: "Asia/Manila", label: "PHT (Manila)", abbrev: "PHT" },
  { value: "Europe/Berlin", label: "CET (Berlin)", abbrev: "CET" },
  { value: "Asia/Dubai", label: "GST (Dubai)", abbrev: "GST" },
  { value: "Asia/Seoul", label: "KST (Seoul)", abbrev: "KST" },
  { value: "America/New_York", label: "ET (New York)", abbrev: "ET" },
  { value: "America/Chicago", label: "CT (Chicago)", abbrev: "CT" },
  { value: "America/Denver", label: "MT (Denver)", abbrev: "MT" },
  { value: "America/Phoenix", label: "MST (Phoenix)", abbrev: "MST" },
  { value: "America/Los_Angeles", label: "PT (Los Angeles)", abbrev: "PT" },
  { value: "America/Anchorage", label: "AKT (Anchorage)", abbrev: "AKT" },
  { value: "Pacific/Honolulu", label: "HST (Honolulu)", abbrev: "HST" },
];

export const getTzLabel = (tz: string | null | undefined): string =>
  TIMEZONE_OPTIONS.find((t) => t.value === tz)?.label ?? tz ?? "—";

export const getTzAbbrev = (tz: string | null | undefined): string =>
  TIMEZONE_OPTIONS.find((t) => t.value === tz)?.abbrev ?? tz ?? "—";


/** Sort plans by name with numbers in order (Y9 before Y10). */
export const byPlanName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
