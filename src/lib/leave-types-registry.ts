/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Leave types are managed by HR on the Leave settings page (leave_types
 * table). The app still reads them through the shared lists in
 * src/lib/constants.ts (LEAVE_TYPES, LEAVE_TYPE_LABELS, UNIVERSAL_LEAVE_TYPES,
 * ACTIVATABLE_LEAVE_TYPES, CAPPED_LEAVE_TYPES, INACTIVE_LEAVE_TYPES), so this
 * module rewrites those lists in place from the table:
 *  - server: `await syncLeaveTypes(client)` before using them (cached ~15s)
 *  - browser: the dashboard layout renders <LeaveTypesHydrator> with the rows
 * If the table can't be read, the built-in defaults stay in effect.
 */
import {
  ACTIVATABLE_LEAVE_TYPES,
  CAPPED_LEAVE_TYPES,
  INACTIVE_LEAVE_TYPES,
  LEAVE_TYPE_LABELS,
  LEAVE_TYPES,
  UNIVERSAL_LEAVE_TYPES,
} from "@/lib/constants";

export type LeaveTypeRow = {
  key: string;
  label: string;
  universal: boolean;
  no_negative: boolean;
  active: boolean;
  sort_order: number;
};

export const LEAVE_TYPE_COLUMNS = "key, label, universal, no_negative, active, sort_order";

function replaceAll(arr: string[], next: string[]) {
  arr.splice(0, arr.length, ...next);
}

export function applyLeaveTypes(rows: LeaveTypeRow[] | null | undefined) {
  if (!rows || rows.length === 0) return;
  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label));
  const types = LEAVE_TYPES as any;
  for (const k of Object.keys(types)) delete types[k];
  for (const k of Object.keys(LEAVE_TYPE_LABELS)) delete LEAVE_TYPE_LABELS[k];
  INACTIVE_LEAVE_TYPES.clear();
  for (const r of sorted) {
    types[r.key] = { label: r.label, universal: r.universal };
    LEAVE_TYPE_LABELS[r.key] = r.label;
    if (!r.active) INACTIVE_LEAVE_TYPES.add(r.key);
  }
  const active = sorted.filter((r) => r.active);
  replaceAll(UNIVERSAL_LEAVE_TYPES, active.filter((r) => r.universal).map((r) => r.key));
  replaceAll(ACTIVATABLE_LEAVE_TYPES, active.filter((r) => !r.universal).map((r) => r.key));
  replaceAll(CAPPED_LEAVE_TYPES, sorted.filter((r) => r.no_negative).map((r) => r.key));
}

let lastSync = 0;
let lastRows: LeaveTypeRow[] | null = null;

/** Load leave types from the table into the shared lists (server side). */
export async function syncLeaveTypes(client: any, { force = false } = {}): Promise<LeaveTypeRow[] | null> {
  if (!force && lastRows && Date.now() - lastSync < 15_000) return lastRows;
  try {
    const { data, error } = await client.from("leave_types").select(LEAVE_TYPE_COLUMNS).order("sort_order");
    if (!error && data && data.length > 0) {
      applyLeaveTypes(data as LeaveTypeRow[]);
      lastRows = data as LeaveTypeRow[];
      lastSync = Date.now();
    }
  } catch {
    // Keep the built-in defaults.
  }
  return lastRows;
}
