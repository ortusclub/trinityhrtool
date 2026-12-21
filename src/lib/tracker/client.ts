// Reads the Ortus Tracker's HR export. Read only: nothing here writes to the tracker.

export interface TrackerDayEmployee {
  employee_id: string;
  email: string;
  name: string | null;
  timezone: string | null;
  arrived: string | null; // "YYYY-MM-DD HH:mm:ss" local time
  left: string | null;
  arrived_at: string | null; // ISO UTC
  left_at: string | null;
  activeTime: number;
  productiveTime: number;
  neutralTime: number;
  unproductiveTime: number;
  idleTime: number;
  offlineTime: number;
  atWorkTime: number;
  isOnline: boolean;
  /** Last time the person's tracker app reported in; null if it was never linked. Newer trackers only. */
  lastSeenAt?: string | null;
  /** Work sessions touching the day, not cut at midnight (ISO UTC). Newer trackers only. */
  sessions?: { start: string; end: string; startLocal?: string; endLocal?: string; activeSecs?: number }[];
}

export function trackerConfigured(): boolean {
  return Boolean(process.env.TRACKER_DASHBOARD_URL && process.env.TRACKER_HR_SYNC_SECRET);
}

export async function fetchTrackerDay(date: string): Promise<TrackerDayEmployee[]> {
  const base = process.env.TRACKER_DASHBOARD_URL;
  const secret = process.env.TRACKER_HR_SYNC_SECRET;
  if (!base || !secret) throw new Error("TRACKER_DASHBOARD_URL and TRACKER_HR_SYNC_SECRET are not set");

  const url = `${base.replace(/\/+$/, "")}/api/hr/daily?date=${encodeURIComponent(date)}&sessions=1`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Tracker API error: ${response.status} ${response.statusText}`);
  }
  const data = await response.json();
  return Array.isArray(data.employees) ? (data.employees as TrackerDayEmployee[]) : [];
}
