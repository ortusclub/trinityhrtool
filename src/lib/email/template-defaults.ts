/**
 * Default email templates used to seed the database.
 *
 * Bodies are stored as clean semantic HTML so they edit cleanly in the
 * visual editor. The render pipeline (see `applyEmailStyles` in styles.ts)
 * wraps the body in a container and converts class hooks like `button` and
 * `banner-success` into inline styles at send time.
 */

export interface EmailTemplateDefault {
  type: string;
  name: string;
  subject: string;
  body: string;
  variables: string;
}

function fields(rows: [string, string][]): string {
  return (
    `<ul>\n` +
    rows.map(([k, v]) => `  <li><strong>${k}:</strong> ${v}</li>`).join("\n") +
    `\n</ul>`
  );
}

function button(label: string, url: string, variant?: "purple" | "teal"): string {
  const cls = variant ? `button-${variant}` : "button";
  return `<p><a class="${cls}" href="${url}">${label}</a></p>`;
}

export const EMAIL_TEMPLATE_DEFAULTS: EmailTemplateDefault[] = [
  // ── Authentication ──
  {
    type: "welcome",
    name: "Welcome / Account Setup",
    subject: "Welcome to Ortus Club HR — Set Up Your Password",
    body: [
      `<h2>Welcome to Ortus Club HR</h2>`,
      `<p>Hi {{employee_name}},</p>`,
      `<p>Your account has been created. Please click the button below to set your password and get started:</p>`,
      button("Set Up Your Password", "{{reset_link}}"),
      `<p class="muted">You can also sign in with Google using the same email address.</p>`,
    ].join("\n"),
    variables: "employee_name, reset_link",
  },
  {
    type: "password_reset",
    name: "Password Reset (Admin)",
    subject: "Reset Your Password — Ortus Club HR",
    body: [
      `<h2>Reset Your Password</h2>`,
      `<p>An administrator has initiated a password reset for your account.</p>`,
      `<p>Click the button below to set a new password:</p>`,
      button("Reset Password", "{{reset_link}}"),
      `<p class="muted">If you did not request this, you can ignore this email.</p>`,
    ].join("\n"),
    variables: "reset_link",
  },
  {
    type: "forgot_password_alert",
    name: "Forgot Password Alert (to Admins)",
    subject: "Password Reset Request: {{employee_name}}",
    body: [
      `<h2>Password Reset Request</h2>`,
      `<p class="banner-warning"><strong>{{employee_name}}</strong> ({{employee_email}}) is requesting a password reset.</p>`,
      `<p>Please go to the Users page to send them a password reset email.</p>`,
      button("Go to Users", "{{app_url}}/admin/users"),
    ].join("\n"),
    variables: "employee_name, employee_email, app_url",
  },

  // ── Leave ──
  {
    type: "leave_submitted",
    name: "Leave Request Submitted",
    subject: "Leave Request from {{employee_name}}",
    body: [
      `<h2>Leave Request</h2>`,
      `<p>{{employee_name}} has submitted a leave request.</p>`,
      fields([
        ["Type", "{{leave_type}}"],
        ["From", "{{start_date}}"],
        ["To", "{{end_date}}"],
        ["Reason", "{{reason}}"],
      ]),
      button("Review Request", "{{app_url}}/requests", "purple"),
    ].join("\n"),
    variables: "employee_name, leave_type, start_date, end_date, reason, app_url",
  },
  {
    type: "leave_approved",
    name: "Leave Approved",
    subject: "Leave Approved: {{employee_name}} — {{leave_type}}",
    body: [
      `<h2>Leave Request Approved</h2>`,
      `<p class="banner-success">{{employee_name}}'s {{leave_type}} request has been approved.</p>`,
      fields([
        ["Employee", "{{employee_name}}"],
        ["Type", "{{leave_type}}"],
        ["Dates", "{{start_date}} to {{end_date}}"],
        ["Reason", "{{reason}}"],
      ]),
      `{{#if notes}}<p><strong>Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View in App", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, leave_type, start_date, end_date, reason, notes, app_url",
  },
  {
    type: "leave_rejected",
    name: "Leave Rejected",
    subject: "Leave Rejected: {{employee_name}} — {{leave_type}}",
    body: [
      `<h2>Leave Request Rejected</h2>`,
      `<p class="banner-danger">{{employee_name}}'s {{leave_type}} request has been rejected.</p>`,
      fields([
        ["Employee", "{{employee_name}}"],
        ["Type", "{{leave_type}}"],
        ["Dates", "{{start_date}} to {{end_date}}"],
        ["Reason", "{{reason}}"],
      ]),
      `{{#if notes}}<p><strong>Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View in App", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, leave_type, start_date, end_date, reason, notes, app_url",
  },

  // ── Schedule Adjustments ──
  {
    type: "adjustment_submitted",
    name: "Schedule Adjustment Submitted",
    subject: "Schedule Adjustment Request from {{employee_name}}",
    body: [
      `<h2>Schedule Adjustment Request</h2>`,
      `<p>{{employee_name}} has requested a schedule adjustment.</p>`,
      fields([
        ["Date", "{{requested_date}}"],
        ["Original Schedule", "{{original_time}}"],
        ["Requested Schedule", "{{requested_time}}"],
        ["Reason", "{{reason}}"],
      ]),
      button("Review Request", "{{app_url}}/adjustments"),
    ].join("\n"),
    variables: "employee_name, requested_date, original_time, requested_time, reason, app_url",
  },
  {
    type: "adjustment_approved",
    name: "Schedule Adjustment Approved",
    subject: "Schedule Adjustment Approved — {{employee_name}}",
    body: [
      `<h2>Schedule Adjustment Approved</h2>`,
      `<p class="banner-success">Your schedule adjustment request for {{requested_date}} has been approved.</p>`,
      `<p><strong>Requested Schedule:</strong> {{requested_time}}</p>`,
      `{{#if notes}}<p><strong>Manager Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View Details", "{{app_url}}/adjustments"),
    ].join("\n"),
    variables: "employee_name, requested_date, requested_time, notes, app_url",
  },
  {
    type: "adjustment_rejected",
    name: "Schedule Adjustment Rejected",
    subject: "Schedule Adjustment Rejected — {{employee_name}}",
    body: [
      `<h2>Schedule Adjustment Rejected</h2>`,
      `<p class="banner-danger">Your schedule adjustment request for {{requested_date}} has been rejected.</p>`,
      `<p><strong>Requested Schedule:</strong> {{requested_time}}</p>`,
      `{{#if notes}}<p><strong>Manager Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View Details", "{{app_url}}/adjustments"),
    ].join("\n"),
    variables: "employee_name, requested_date, requested_time, notes, app_url",
  },

  // ── Holiday Work ──
  {
    type: "holiday_work_submitted",
    name: "Holiday Work Request Submitted",
    subject: "Holiday Work Request from {{employee_name}}",
    body: [
      `<h2>Work on Holiday Request</h2>`,
      `<p>{{employee_name}} is requesting to work on a holiday.</p>`,
      fields([
        ["Holiday", "{{holiday_name}}"],
        ["Date", "{{holiday_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
        ["Location", "{{location}}"],
        ["Reason", "{{reason}}"],
      ]),
      button("Review Request", "{{app_url}}/requests", "teal"),
    ].join("\n"),
    variables: "employee_name, holiday_name, holiday_date, start_time, end_time, location, reason, app_url",
  },
  {
    type: "holiday_work_approved",
    name: "Holiday Work Approved",
    subject: "Holiday Work Approved: {{employee_name}} — {{holiday_name}}",
    body: [
      `<h2>Holiday Work Request Approved</h2>`,
      `<p class="banner-success">{{employee_name}}'s request to work on {{holiday_name}} has been approved.</p>`,
      fields([
        ["Employee", "{{employee_name}}"],
        ["Holiday", "{{holiday_name}}"],
        ["Date", "{{holiday_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
        ["Location", "{{location}}"],
      ]),
      `{{#if notes}}<p><strong>Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View in App", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, holiday_name, holiday_date, start_time, end_time, location, notes, app_url",
  },
  {
    type: "holiday_work_rejected",
    name: "Holiday Work Rejected",
    subject: "Holiday Work Rejected: {{employee_name}} — {{holiday_name}}",
    body: [
      `<h2>Holiday Work Request Rejected</h2>`,
      `<p class="banner-danger">{{employee_name}}'s request to work on {{holiday_name}} has been rejected.</p>`,
      fields([
        ["Employee", "{{employee_name}}"],
        ["Holiday", "{{holiday_name}}"],
        ["Date", "{{holiday_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
        ["Location", "{{location}}"],
      ]),
      `{{#if notes}}<p><strong>Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View in App", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, holiday_name, holiday_date, start_time, end_time, location, notes, app_url",
  },

  // ── Overtime ──
  {
    type: "overtime_submitted",
    name: "Overtime Submitted",
    subject: "Overtime Request from {{employee_name}}",
    body: [
      `<h2>Overtime Request</h2>`,
      `<p>{{employee_name}} has requested approval to work overtime.</p>`,
      fields([
        ["Date", "{{requested_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
        ["Reason", "{{reason}}"],
      ]),
      button("Review Request", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, requested_date, start_time, end_time, reason, app_url",
  },
  {
    type: "overtime_approved",
    name: "Overtime Approved",
    subject: "Overtime Approved — {{employee_name}}",
    body: [
      `<h2>Overtime Request Approved</h2>`,
      `<p class="banner-success">Your overtime request for {{requested_date}} has been approved.</p>`,
      fields([
        ["Date", "{{requested_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
      ]),
      `{{#if notes}}<p><strong>Manager Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View Details", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, requested_date, start_time, end_time, notes, app_url",
  },
  {
    type: "overtime_rejected",
    name: "Overtime Rejected",
    subject: "Overtime Rejected — {{employee_name}}",
    body: [
      `<h2>Overtime Request Rejected</h2>`,
      `<p class="banner-danger">Your overtime request for {{requested_date}} has been rejected.</p>`,
      fields([
        ["Date", "{{requested_date}}"],
        ["Hours", "{{start_time}} - {{end_time}}"],
      ]),
      `{{#if notes}}<p><strong>Manager Notes:</strong> {{notes}}</p>{{/if}}`,
      button("View Details", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, requested_date, start_time, end_time, notes, app_url",
  },

  // ── Attendance ──
  {
    type: "attendance_flag",
    name: "Attendance Flag",
    subject: "Attendance Flag: {{employee_name}} - {{flag_type}}",
    body: [
      `<h2>Attendance Flag</h2>`,
      `<p class="banner-danger">{{flag_type}}</p>`,
      fields([
        ["Employee", "{{employee_name}}"],
        ["Date", "{{flag_date}}"],
        ["Scheduled Time", "{{scheduled_time}}"],
        ["Deviation", "{{deviation_minutes}} minutes"],
      ]),
      `{{#if actual_time}}<p><strong>Actual Time:</strong> {{actual_time}}</p>{{/if}}`,
      button("View in App", "{{app_url}}/flags"),
    ].join("\n"),
    variables: "employee_name, flag_date, flag_type, scheduled_time, actual_time, deviation_minutes, app_url",
  },

  // ── Celebrations ──
  {
    type: "birthday_greeting_regular",
    name: "Birthday Greeting (Regular Employee)",
    subject: "Happy Birthday, {{preferred_name}}!",
    body: [
      `<h2>Happy Birthday, {{preferred_name}}!</h2>`,
      `<p>The whole Ortus Club team is wishing you a wonderful birthday today.</p>`,
      `<p>Thank you for being part of what makes this team great. Enjoy your day!</p>`,
      `<p>— The Ortus Club Team</p>`,
    ].join("\n"),
    variables: "",
  },
  {
    type: "birthday_greeting_probationary",
    name: "Birthday Greeting (Probationary Employee)",
    subject: "Happy Birthday, {{preferred_name}}!",
    body: [
      `<h2>Happy Birthday, {{preferred_name}}!</h2>`,
      `<p>Wishing you a wonderful birthday from everyone at Ortus Club.</p>`,
      `<p>We're glad to have you on board, and we hope you have a great day!</p>`,
      `<p>— The Ortus Club Team</p>`,
    ].join("\n"),
    variables: "",
  },
  {
    type: "birthday_greeting_intern",
    name: "Birthday Greeting (Intern)",
    subject: "Happy Birthday, {{preferred_name}}!",
    body: [
      `<h2>Happy Birthday, {{preferred_name}}!</h2>`,
      `<p>We know company birthday emails can sometimes feel a bit… automated. So even though this one technically is, the sentiment behind it isn't. We're really happy you're here, and today's a good excuse to say it out loud.</p>`,
      `<p>📣 <strong>Share the moment if you'd like.</strong> A LinkedIn post, a quick note in our team channel, however you like to celebrate. We'd love to cheer you on! Tag us if you post, and we'll be the first to drop a 🎉.</p>`,
      `<p>Wishing you a year ahead full of good things — the big wins, the small wins, and everything in between.</p>`,
      `<p>Go enjoy yourself today! We're glad you're here.<br><br>Cheers,<br>The Ortus Club Team</p>`,
    ].join("\n"),
    variables: "",
  },
  {
    type: "work_anniversary",
    name: "Work Anniversary",
    subject: "Happy {{years_count}}-Year Work Anniversary, {{preferred_name}}!",
    body: [
      `<h2>Happy Work Anniversary, {{preferred_name}}!</h2>`,
      `<p>Today marks <strong>{{years_count}} year(s)</strong> with Ortus Club — what a milestone.</p>`,
      `<p>Thank you for the energy, care, and craft you bring to the team. Here's to many more.</p>`,
      `{{#if benefits_html}}<h2>Your {{years_count}}-Year Benefits</h2>{{benefits_html}}{{/if}}`,
      `<p>— The Ortus Club Team</p>`,
    ].join("\n"),
    variables: "years_count, benefits_html",
  },
  {
    type: "birthday_leave_reminder",
    name: "Birthday Leave Reminder (month ahead)",
    subject: "Your Birthday Leave for {{birth_month}} 🎂",
    body: [
      `<h2>Hi {{preferred_name}},</h2>`,
      `<p>Your birthday is coming up in <strong>{{birth_month}}</strong> — happy early birthday from the Ortus Club team!</p>`,
      `<p>As a birthday treat, you'll have <strong>{{leave_amount}}</strong> of Birthday Leave to use any time during {{birth_month}}, available from <strong>{{available_from}}</strong> and expiring on <strong>{{expires_on}}</strong>.</p>`,
      `{{#if is_half_day}}<p>Because you'll have been with us for less than 6 months during {{birth_month}}, your Birthday Leave this year is a half day (½ day). It becomes a full day once you pass your 6-month mark.</p>{{/if}}`,
      `<p>To use it, just file a Birthday Leave request in the HR tool once it opens on the 1st. Enjoy your day!</p>`,
      `<p>— The Ortus Club Team</p>`,
    ].join("\n"),
    variables: "birth_month, leave_amount, available_from, expires_on, days_count, is_half_day",
  },

  {
    type: "anniversary_benefit_reminder",
    name: "Anniversary Benefits — 10 Days Left to Claim",
    subject: "10 days left to claim your {{years_count}}-year anniversary benefits",
    body: [
      `<h2>Hi {{preferred_name}},</h2>`,
      `<p>A quick reminder that your <strong>{{years_count}}-year</strong> milestone benefits are still available to claim — the window closes on <strong>{{claim_deadline}}</strong>, which is <strong>10 days</strong> from today.</p>`,
      `<p>Here's what you're entitled to for {{years_count}} years with us:</p>`,
      `{{benefits_html}}`,
      button("Claim your benefits", "{{claim_url}}"),
      `<p>Anything unclaimed after <strong>{{claim_deadline}}</strong> expires, so please don't leave it late.</p>`,
      `<p class="muted">This reminder is automated and goes to everyone approaching the deadline — please disregard it if you've already claimed.</p>`,
      `<p>Congratulations again on {{years_count}} years with The Ortus Club!</p>`,
      `<p>— The Ortus Club Team</p>`,
    ].join("\n"),
    variables:
      "years_count, claim_deadline, benefits_html, claim_url, anniversary_date, app_url",
  },

  // ── Document Requests ──
  {
    type: "document_request_employee_copy",
    name: "Document Request — Confirmation (to employee)",
    subject: "We received your document request",
    body: [
      `<h2>Hi {{preferred_name}},</h2>`,
      `<p>We&apos;ve received your request for a <strong>{{document_type}}</strong> addressed to <strong>{{addressee}}</strong>. HR will be in touch once it&apos;s ready.</p>`,
      `<p>Here&apos;s a copy of what you submitted:</p>`,
      `{{request_details_html}}`,
      button("View My Requests", "{{app_url}}/documents"),
      `<p class="muted">No action needed from you — this is just a confirmation.</p>`,
    ].join("\n"),
    variables:
      "employee_name, document_type, addressee, request_details_html",
  },
  {
    type: "document_request_hr_notification",
    name: "Document Request — Notification (to HR)",
    subject: "New document request from {{employee_name}}",
    body: [
      `<h2>New Document Request</h2>`,
      `<p><strong>{{employee_name}}</strong> has requested a <strong>{{document_type}}</strong> addressed to <strong>{{addressee}}</strong>.</p>`,
      `{{request_details_html}}`,
      button("Review in HR Queue", "{{app_url}}/admin/document-requests"),
    ].join("\n"),
    variables:
      "employee_name, document_type, addressee, request_details_html",
  },

  // ── Incident reports ──
  {
    type: "incident_submitted",
    name: "Incident Report — Notification (to HR)",
    subject: "New incident report from {{employee_name}}",
    body: [
      `<h2>New Incident Report</h2>`,
      `<p><strong>{{employee_name}}</strong> has filed an incident report. It is confidential to HR and the reporter.</p>`,
      `{{incident_details_html}}`,
      button("Review in HR Queue", "{{app_url}}/concerns/admin"),
    ].join("\n"),
    variables: "employee_name, incident_details_html",
  },

  // ── P2P (peer) feedback ──
  {
    type: "p2p_feedback_submitted",
    name: "Peer Feedback — Notification (to HR)",
    subject: "New peer feedback from {{author_name}}",
    body: [
      `<h2>New Peer Feedback</h2>`,
      `<p><strong>{{author_name}}</strong> submitted peer feedback for your review.</p>`,
      `{{feedback_details_html}}`,
      `<p>{{feedback_message}}</p>`,
      button("Review in HR Queue", "{{app_url}}/performance/manage/feedback"),
    ].join("\n"),
    variables: "author_name, feedback_details_html, feedback_message",
  },

  // ── Performance reviews ──
  {
    type: "review_tasks_assigned",
    name: "Performance Review — Reviews to Write",
    subject: "{{cycle_name}}: you have {{task_count}} {{review_word}} to write",
    body: [
      `<h2>{{cycle_name}} is open</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `<p>Here's what you need to write:</p>`,
      `{{tasks_html}}`,
      `<p class="muted">Each due date ends at 11:59 pm in your own timezone. You can save a draft and come back to it before submitting.</p>`,
      button("Go to my reviews", "{{app_url}}/performance/reviews"),
    ].join("\n"),
    variables: "cycle_name, task_count, review_word, tasks_html",
  },
  {
    type: "review_due_reminder",
    name: "Performance Review — Due Reminder",
    subject: "Reminder: {{review_word}} due {{when}}",
    body: [
      `<h2>Due {{when}}</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `<p>You still have {{task_count}} {{review_word}} to submit:</p>`,
      `{{tasks_html}}`,
      `{{#if due_today}}<p><strong>Today is the last day.</strong> Reviews lock at 11:59 pm your time. If you need more time, request an extension from the review page.</p>{{/if}}`,
      button("Go to my reviews", "{{app_url}}/performance/reviews"),
    ].join("\n"),
    variables: "task_count, review_word, when, due_today, tasks_html",
  },
  {
    type: "kpi_results_reminder",
    name: "KPIs — Record Results Reminder",
    subject: "Record KPI results for {{period}}: {{people_count}} {{people_word}} still to do",
    body: [
      `<h2>{{period}} has ended</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `<p>Please record the KPI results for your team. These still have results missing:</p>`,
      `{{people_html}}`,
      `<p class="muted">Results feed each person's KPI score. Reminders go out through the month after a quarter ends until every result is in.</p>`,
      button("Record results", "{{app_url}}/performance/kpis?view=team"),
    ].join("\n"),
    variables: "period, people_count, people_word, people_html",
  },
  {
    type: "review_manual_reminder",
    name: "Performance Review — Reminder from HR",
    subject: "Reminder: {{cycle_name}}, {{task_count}} {{review_word}} to submit",
    body: [
      `<h2>Reminder: {{cycle_name}}</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `<p>HR is reminding you that you still have {{task_count}} {{review_word}} to submit:</p>`,
      `{{tasks_html}}`,
      `<p class="muted">Each due date ends at 11:59 pm in your own timezone. If you need more time, request an extension from the review page.</p>`,
      button("Go to my reviews", "{{app_url}}/performance/reviews"),
    ].join("\n"),
    variables: "cycle_name, task_count, review_word, tasks_html",
  },
  {
    type: "review_extension_requested",
    name: "Performance Review — Extension Request (to HR)",
    subject: "{{requester_name}} asked for more time on {{cycle_name}}",
    body: [
      `<h2>Extension request</h2>`,
      `<p><strong>{{requester_name}}</strong> asked for an extension on {{part_label}} in <strong>{{cycle_name}}</strong>, until <strong>{{requested_until}}</strong>.</p>`,
      `{{#if reason}}<p>Reason: <em>{{reason}}</em></p>{{/if}}`,
      button("Approve or decline", "{{app_url}}{{cycle_url}}"),
    ].join("\n"),
    variables: "requester_name, part_label, cycle_name, requested_until, reason, cycle_url",
  },
  {
    type: "review_extension_decided",
    name: "Performance Review — Extension Decision",
    subject: "Your extension on {{cycle_name}}",
    body: [
      `<h2>Your extension</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `{{#if approved}}<p>You now have until <strong>{{new_due_date}}</strong> (11:59 pm your time) to submit {{part_label}} in {{cycle_name}}.</p>{{/if}}`,
      `{{#if declined}}<p>HR declined your extension request for {{part_label}} in {{cycle_name}}. Your due date hasn't changed.</p>{{/if}}`,
      button("Open the review", "{{app_url}}{{review_url}}"),
    ].join("\n"),
    variables: "cycle_name, part_label, approved, declined, new_due_date, review_url",
  },
  {
    type: "review_returned",
    name: "Performance Review — Returned for Changes",
    subject: "{{cycle_name}}: your review was returned for changes",
    body: [
      `<h2>Returned for changes</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `<p>HR has sent {{part_label}} in {{cycle_name}} back to you so you can make changes. Your answers are still there. Submit it again by <strong>{{due_date}}</strong> (11:59 pm your time).</p>`,
      button("Open the review", "{{app_url}}{{review_url}}"),
    ].join("\n"),
    variables: "cycle_name, part_label, due_date, review_url",
  },
  {
    type: "review_results_available",
    name: "Performance Review — Results Available",
    subject: "{{cycle_name}}: your results are ready",
    body: [
      `<h2>Your results are ready</h2>`,
      `<p>Hi {{preferred_name}},</p>`,
      `{{#if available}}<p>Your {{cycle_name}} review is finished. You can now see your score and your reviewers' answers.</p>{{/if}}`,
      `{{#if ready}}<p>Your reviewers' scores for {{cycle_name}} are in. Submit your self review to see them.</p>{{/if}}`,
      button("Open the review", "{{app_url}}{{review_url}}"),
    ].join("\n"),
    variables: "cycle_name, available, ready, review_url",
  },
  {
    type: "review_overdue_digest",
    name: "Performance Review — Overdue Summary (to HR)",
    subject: "{{cycle_name}}: {{overdue_count}} not submitted",
    body: [
      `<h2>{{cycle_name}} was due {{due_date}}</h2>`,
      `<p>Not submitted by the due date:</p>`,
      `{{overdue_html}}`,
      `{{#if extended_html}}<p>Still writing on an extension:</p>{{extended_html}}{{/if}}`,
      button("Open the cycle", "{{app_url}}{{cycle_url}}"),
    ].join("\n"),
    variables: "cycle_name, due_date, overdue_count, overdue_html, extended_html, cycle_url",
  },

  // ── Reminders ──
  {
    type: "reminder",
    name: "Pending Approval Reminder",
    subject: "Reminder: {{request_type}} Request from {{employee_name}}",
    body: [
      `<h2>Pending Approval Reminder</h2>`,
      `<p>{{employee_name}} is waiting for your approval on a pending request.</p>`,
      `{{details}}`,
      button("Review Request", "{{app_url}}/requests"),
    ].join("\n"),
    variables: "employee_name, request_type, details, app_url",
  },

  {
    type: "pending_request_reminder",
    name: "Stale Pending Requests — Daily Digest (to Approver)",
    subject:
      "{{pending_count}} {{request_word}} waiting for your approval",
    body: [
      `<h2>Requests Waiting On You</h2>`,
      `<p>Hi {{preferred_name}}, you have <strong>{{pending_count}}</strong> {{request_word}} from your team still waiting for a decision — the oldest has been pending <strong>{{oldest_days}} {{oldest_days_word}}</strong>.</p>`,
      `{{requests_html}}`,
      button("Review Requests", "{{app_url}}/requests"),
      `<p class="muted">You'll get this once a day until each request is approved or rejected. Dismissing a reminder on your dashboard stops the email for that request.</p>`,
    ].join("\n"),
    variables:
      "pending_count, request_word, oldest_days, oldest_days_word, requests_html, app_url",
  },

  // ── Permanent Schedule Changes ──
  {
    type: "schedule_weekly_change_submitted",
    name: "Permanent Schedule Change — Notification (to Admins)",
    subject: "Schedule change request for {{employee_name}}",
    body: [
      `<h2>Permanent Schedule Change Request</h2>`,
      `<p><strong>{{requester_name}}</strong> submitted a permanent weekly schedule change for <strong>{{employee_name}}</strong>.</p>`,
      `<p>Review and approve or reject it in the app.</p>`,
      button("Review Request", "{{app_url}}/admin/pending-changes"),
    ].join("\n"),
    variables: "requester_name, employee_name, app_url",
  },

  // ── Holidays ──
  {
    type: "holiday_import_reminder",
    name: "Holiday Import Reminder (yearly, to HR)",
    subject: "Review {{year}} holidays — {{count}} pulled for approval",
    body: [
      `<p>Hi team,</p>`,
      `<p>It's the start of December — I've pulled <strong>{{year}}</strong> public holidays from a public holiday source and staged <strong>{{count}}</strong> for your review. They are <strong>not live yet</strong> and won't affect leave balances, schedules, or calendar feeds until you approve them.</p>`,
      `<p><strong>Auto-pulled (pending your approval)</strong></p>`,
      `<ul>{{breakdown_html}}</ul>`,
      `<p><strong>Not covered by the source — add manually</strong></p>`,
      `<ul>{{manual_html}}</ul>`,
      `<p>Open Manage Holidays to review the staged suggestions (Approve to make them live, or Dismiss), and to add any uncovered countries via CSV import (columns: name, date, country, recurring).</p>`,
      button("Manage Holidays", "{{app_url}}/admin/holidays"),
    ].join("\n"),
    variables: "year, count, breakdown_html, manual_html, app_url",
  },
];
