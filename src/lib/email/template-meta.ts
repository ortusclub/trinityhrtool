/**
 * Per-template metadata shown in the admin editor: a human-readable
 * description of when the email is sent and who receives it, plus the
 * `system_settings` toggle key for templates that can be turned on/off.
 *
 * Most templates are transactional and always send (no toggle key).
 */

export type TemplateMeta = {
  /** When the email fires and who gets it. Plain prose, shown above the body. */
  sentWhen: string;
  /** `system_settings.key` controlling whether this template sends. */
  toggleKey?: string;
  /** Label shown next to the toggle. */
  toggleLabel?: string;
};

export const TEMPLATE_META: Record<string, TemplateMeta> = {
  // Authentication
  welcome: {
    sentWhen:
      "Sent when an admin creates a new user. To: the new user (so they can set their password).",
  },
  password_reset: {
    sentWhen:
      "Sent when an admin manually triggers a password reset for a user. To: that user.",
  },
  forgot_password_alert: {
    sentWhen:
      "Sent when a user clicks 'Forgot password' on the login page. To: all super-admins.",
  },

  // Leave
  leave_submitted: {
    sentWhen:
      "Sent when an employee submits a leave request. To: their manager.",
  },
  leave_approved: {
    sentWhen:
      "Sent when a leave request is approved. To: the employee. CC: their manager (and the reviewer if different).",
  },
  leave_rejected: {
    sentWhen:
      "Sent when a leave request is rejected. To: the employee. CC: their manager (and the reviewer if different).",
  },

  // Schedule adjustments
  adjustment_submitted: {
    sentWhen:
      "Sent when an employee submits a schedule adjustment request. To: their manager.",
  },
  adjustment_approved: {
    sentWhen:
      "Sent when a schedule adjustment is approved. To: the employee, manager, and reviewer.",
  },
  adjustment_rejected: {
    sentWhen:
      "Sent when a schedule adjustment is rejected. To: the employee, manager, and reviewer.",
  },

  // Holiday work
  holiday_work_submitted: {
    sentWhen:
      "Sent when an employee requests to work on a holiday. To: their manager.",
  },
  holiday_work_approved: {
    sentWhen:
      "Sent when a holiday-work request is approved. To: the employee, manager, and reviewer.",
  },
  holiday_work_rejected: {
    sentWhen:
      "Sent when a holiday-work request is rejected. To: the employee, manager, and reviewer.",
  },

  // Overtime
  overtime_submitted: {
    sentWhen:
      "Sent when an employee (flagged by HR as overtime-eligible) submits an overtime request. To: their manager.",
  },
  overtime_approved: {
    sentWhen:
      "Sent when an overtime request is approved. To: the employee, manager, and reviewer.",
  },
  overtime_rejected: {
    sentWhen:
      "Sent when an overtime request is rejected. To: the employee, manager, and reviewer.",
  },

  // Attendance
  attendance_flag: {
    sentWhen:
      "Sent at 11:00 PM Manila daily for any attendance violations from that day. To: the flagged employee. CC: their manager and all HR users.",
    toggleKey: "attendance_flag_emails_enabled",
    toggleLabel: "Send attendance flag emails",
  },

  // Celebrations
  birthday_greeting_regular: {
    sentWhen:
      "Sent at 9:00 AM Manila on each REGULAR employee's birthday (someone whose Regularization Date is set and on or before today). To: the celebrant. CC: their manager, plus the CC list configured below.",
    toggleKey: "birthday_emails_enabled",
    toggleLabel: "Send birthday emails",
  },
  birthday_greeting_probationary: {
    sentWhen:
      "Sent at 9:00 AM Manila on each PROBATIONARY employee's birthday (someone with no Regularization Date, or one in the future) who is NOT an intern. To: the celebrant. CC: their manager, plus the CC list configured on the regular birthday template above.",
    toggleKey: "birthday_emails_enabled",
    toggleLabel: "Send birthday emails",
  },
  birthday_greeting_intern: {
    sentWhen:
      "Sent at 9:00 AM Manila on the birthday of any employee whose job title contains 'Intern', in place of the regular/probationary greeting. Interns don't receive Birthday Leave, so this version omits the leave details. To: the celebrant. CC: their manager, plus the birthday CC list. Controlled by the same on/off toggle as the other birthday greetings.",
    toggleKey: "birthday_emails_enabled",
    toggleLabel: "Send birthday emails",
  },
  work_anniversary: {
    sentWhen:
      "Sent at 9:00 AM Manila on each user's work anniversary (year 1 onwards — skips day-of-hire). To: the celebrant. CC: their manager, plus the CC list configured below. The benefits section auto-fills from Anniversary Benefits when one is defined for the user's country + year count; otherwise the section is omitted.",
    toggleKey: "anniversary_emails_enabled",
    toggleLabel: "Send work anniversary emails",
  },
  anniversary_benefit_reminder: {
    sentWhen:
      "Sent at 9:00 AM Manila 20 days after someone's work anniversary — 10 days before the 30-day claim window closes. To: the employee. CC: the list configured below. Benefits are the same list shown in their anniversary email, taken from Anniversary Benefits for their country + year count; nobody is emailed if no benefit is defined for that milestone. There is no claim tracking, so this goes to everyone approaching the deadline whether or not they have already claimed — the copy says as much. Requires 'anniversary_claim_form_url' to be set in system_settings; without it the reminder does not send at all, since a claim reminder with no link is useless.",
    toggleKey: "anniversary_benefit_reminder_emails_enabled",
    toggleLabel: "Send anniversary benefit claim reminders",
  },
  birthday_leave_reminder: {
    sentWhen:
      "Sent at 9:00 AM Manila on the 25th of each month to every active NON-INTERN employee whose birthday falls in the FOLLOWING month, letting them know their Birthday Leave opens on the 1st. Amount is a full day, or a half day for anyone still under 6 months' tenure during their birth month (matching the auto-grant rule). To: the celebrant. CC: the list configured below — note their manager is NOT automatically CC'd here, unlike the birthday greeting, because this sends as one monthly batch.",
    toggleKey: "birthday_leave_reminder_emails_enabled",
    toggleLabel: "Send birthday-leave reminder emails",
  },

  // Document requests
  document_request_employee_copy: {
    sentWhen:
      "Sent to the employee right after they submit a document request, echoing the details they entered as a confirmation receipt.",
  },
  document_request_hr_notification: {
    sentWhen:
      "Sent to all active HR users when an employee submits a document request, with a link to the HR queue at /admin/document-requests.",
  },

  // Reminders
  reminder: {
    sentWhen:
      "Sent when an employee clicks 'Buzz Manager' on a pending request they've submitted. To: their manager.",
  },
  pending_request_reminder: {
    sentWhen:
      "Sent at 10:00 AM Manila daily to any manager with leave, schedule adjustment, overtime or holiday-work requests that have been pending longer than the staleness threshold (default 2 days, set via the 'pending_request_reminder_days' system setting). One digest per manager listing everything waiting on them, oldest first — not one email per request. To: the requester's direct manager only. Requests from an employee with no manager set are skipped and reported in the cron's response. A manager who dismisses a reminder on their dashboard drops that request from the digest until it's decided.",
    toggleKey: "pending_request_reminder_emails_enabled",
    toggleLabel: "Send pending-approval reminder emails",
  },

  // Permanent schedule changes
  schedule_weekly_change_submitted: {
    sentWhen:
      "Sent when a manager or employee submits a PERMANENT weekly schedule change (which needs admin approval). To: all active HR admins + super-admins.",
  },

  // Holidays
  holiday_import_reminder: {
    sentWhen:
      "Sent by the yearly holiday cron (early December) after staging next year's public holidays for approval. To: the holiday reviewers.",
  },

  // Workplace concerns & peer feedback
  incident_submitted: {
    sentWhen:
      "Sent when an employee files a workplace concern / incident report. To: all active HR admins.",
  },
  p2p_feedback_submitted: {
    sentWhen:
      "Sent when someone submits peer feedback that needs HR review. To: all active HR admins.",
  },

  // Performance reviews (one toggle for all)
  review_tasks_assigned: {
    sentWhen:
      "Sent when a review cycle opens (automatically on its open date, or when HR presses Open), and when someone is added to an open cycle or assigned as a reviewer. One email per person listing everything they have to write. To: each reviewee and reviewer.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  kpi_results_reminder: {
    sentWhen:
      "Sent at 9:00 AM Manila in the month after a quarter ends (on the 1st, every Monday, and the last day of the month) to managers whose direct reports still have KPI results missing for a period that ended with that quarter. One email per manager.",
    toggleKey: "kpi_reminder_emails_enabled",
    toggleLabel: "Send KPI reminder emails",
  },
  review_due_reminder: {
    sentWhen:
      "Sent at 9:00 AM Manila daily to anyone with an unsubmitted review due in 3 days or due today, using their own deadline (extensions included). One email per person. To: that person.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_manual_reminder: {
    sentWhen:
      "Sent when HR presses Remind now on a cycle page. To: everyone in that cycle who still has a review to submit and is still within their deadline (extensions included). One email per person.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_extension_requested: {
    sentWhen:
      "Sent when a reviewee or reviewer requests more time. To: the recipients below.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_extension_decided: {
    sentWhen:
      "Sent when HR approves or declines an extension request, or extends someone directly. To: that person.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_returned: {
    sentWhen:
      "Sent when HR uses Return for changes on a submitted review. To: the person whose answers were returned.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_results_available: {
    sentWhen:
      "Sent to the reviewee when their results become visible (everyone submitted, or HR closes the cycle), or when HR releases scores early (then it asks them to submit their self review first). The score itself is never in the email.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
  review_overdue_digest: {
    sentWhen:
      "Sent at 9:00 AM Manila the day after a cycle's due date, listing who didn't submit and who is still writing on an extension. To: the recipients below.",
    toggleKey: "performance_review_emails_enabled",
    toggleLabel: "Send performance review emails",
  },
};

/** Setting keys controlled by template-level toggles. */
export const TEMPLATE_TOGGLE_KEYS: string[] = Object.values(TEMPLATE_META)
  .map((m) => m.toggleKey)
  .filter((k): k is string => !!k);
