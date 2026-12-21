// Who is and is not sending data from Ortus Tracker. Pure, so it can be tested
// directly: see tests/tracker-status.test.mjs.

export type TrackerState = "reporting" | "not_reporting" | "never_linked" | "no_account";

export interface StatusUser {
  id: string;
  full_name: string | null;
  email: string;
}

export interface StatusTrackerRow {
  email: string;
  name?: string | null;
  /** undefined = the tracker is an older version that does not send this yet. */
  lastSeenAt?: string | null;
  isOnline?: boolean;
}

export interface TrackerStatusRow {
  user: StatusUser;
  state: TrackerState;
  lastSeenAt: string | null;
  /** Whole hours since the app last reported in; null when it never has. */
  hoursSilent: number | null;
  isOnline: boolean;
}

export interface TrackerStatusReport {
  rows: TrackerStatusRow[];
  /** People in the tracker with no active HR user under the same email. */
  unmatchedTrackerEmails: string[];
  /** False when the tracker does not send lastSeenAt yet, so states cannot be told apart. */
  hasLastSeen: boolean;
}

/** The app has stopped reporting when it has been silent this long (covers a weekend). */
export const NOT_REPORTING_AFTER_HOURS = 72;

const ORDER: Record<TrackerState, number> = { no_account: 0, never_linked: 1, not_reporting: 2, reporting: 3 };

export function buildTrackerStatus(
  users: StatusUser[],
  trackerRows: StatusTrackerRow[],
  now: Date,
  notReportingAfterHours: number = NOT_REPORTING_AFTER_HOURS
): TrackerStatusReport {
  const byEmail = new Map(trackerRows.map((t) => [(t.email || "").trim().toLowerCase(), t]));
  const hasLastSeen = trackerRows.some((t) => t.lastSeenAt !== undefined);
  const seen = new Set<string>();

  const rows: TrackerStatusRow[] = users.map((user) => {
    const key = user.email.trim().toLowerCase();
    const t = byEmail.get(key);
    if (!t) return { user, state: "no_account", lastSeenAt: null, hoursSilent: null, isOnline: false };
    seen.add(key);

    const lastSeenMs = t.lastSeenAt ? Date.parse(t.lastSeenAt) : NaN;
    if (!Number.isFinite(lastSeenMs)) {
      return { user, state: "never_linked", lastSeenAt: null, hoursSilent: null, isOnline: false };
    }
    const hoursSilent = Math.max(0, Math.floor((now.getTime() - lastSeenMs) / 3_600_000));
    return {
      user,
      state: hoursSilent >= notReportingAfterHours ? "not_reporting" : "reporting",
      lastSeenAt: new Date(lastSeenMs).toISOString(),
      hoursSilent,
      isOnline: Boolean(t.isOnline),
    };
  });

  rows.sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] ||
      (b.hoursSilent ?? 0) - (a.hoursSilent ?? 0) ||
      (a.user.full_name || a.user.email).localeCompare(b.user.full_name || b.user.email)
  );

  const unmatchedTrackerEmails = [...byEmail.keys()].filter((email) => email && !seen.has(email)).sort();
  return { rows, unmatchedTrackerEmails, hasLastSeen };
}

/** "3 hours ago", "5 days ago". */
export function silentFor(hours: number | null): string {
  if (hours === null) return "Never";
  if (hours < 1) return "Less than an hour ago";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
