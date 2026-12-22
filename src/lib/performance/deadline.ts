import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

/**
 * Review cycles have one due date (review_cycles.end_date). Each person gets
 * the WHOLE due date on their own clock: a review stays editable until
 * 23:59:59 on the due date in the writer's timezone (users.timezone), and
 * closes for them at their midnight. So Manila staff aren't cut off seven
 * hours before Kosovo staff.
 */
export function reviewDeadline(dueDate: string, timezone: string | null | undefined): Date {
  return fromZonedTime(`${dueDate}T23:59:59.999`, timezone || "Asia/Manila");
}

export function isPastReviewDeadline(
  dueDate: string,
  timezone: string | null | undefined,
  now: Date = new Date()
): boolean {
  return now.getTime() > reviewDeadline(dueDate, timezone).getTime();
}

/**
 * A writer's due date: their own extension if HR granted one, otherwise the
 * cycle's. The reviewee's lives on reviews.self_due_date, each reviewer's on
 * review_reviewers.due_date.
 */
export function effectiveDueDate(
  cycleDueDate: string,
  extendedTo: string | null | undefined
): string {
  return extendedTo || cycleDueDate;
}

/** Today's date (YYYY-MM-DD) on a person's own clock. */
export function todayIn(timezone: string | null | undefined, now: Date = new Date()): string {
  return formatInTimeZone(now, timezone || "Asia/Manila", "yyyy-MM-dd");
}
