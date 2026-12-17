/**
 * Staff assigned to APEX Strategy get neither Birthday nor Anniversary leave
 * (their leave comes from the "Annual Leave - APEX" plan). Brad set this rule
 * on 2026-12-17.
 *
 * Keyed on users.company, the canonical stored value ("APEX Strategy"; the
 * profile import normalises "apex"/"apex strategy" to it). Matched loosely so
 * a stray variant like "APEX Strategy Inc." still counts.
 *
 * Birthday leave is granted by the grant-birthday-credits cron, so that cron
 * and the birthday-leave reminder check this. Anniversary leave is not a cron:
 * it comes from the "Anniversary Leave" plan, so APEX staff simply must not be
 * assigned that plan.
 */
export function excludedFromBirthdayAndAnniversaryLeave(
  company: string | null | undefined
): boolean {
  return /\bapex\b/i.test(company ?? "");
}
