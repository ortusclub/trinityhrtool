import type { SupabaseClient } from "@supabase/supabase-js";
import { format, parseISO } from "date-fns";
import { sendEmail } from "@/lib/email/resend";
import { loadAndRender } from "@/lib/email/render";
import { getUniversalVars } from "@/lib/email/universal-vars";
import { resolveEffectiveRecipients } from "@/lib/email/recipients";
import { displayName } from "@/lib/utils";
import { effectiveDueDate } from "@/lib/performance/deadline";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Admin = SupabaseClient<any, any, any>;

/**
 * Performance review emails. Every function here is best-effort: it never
 * throws, so a mail failure can't break the action that triggered it. All of
 * them are off unless `performance_review_emails_enabled` is "true"
 * (Admin → Settings → Emails, Performance Reviews group).
 */
export const PERFORMANCE_EMAIL_TOGGLE = "performance_review_emails_enabled";

const USER_COLS = "id, full_name, preferred_name, first_name, last_name, email, department, job_title, timezone";
type Person = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  department: string | null;
  job_title: string | null;
  timezone: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtDate = (d: string) => format(parseISO(d), "MMM d, yyyy");

async function enabled(admin: Admin): Promise<boolean> {
  const { data } = await admin
    .from("system_settings")
    .select("value")
    .eq("key", PERFORMANCE_EMAIL_TOGGLE)
    .maybeSingle();
  return data?.value === "true";
}

async function people(admin: Admin, ids: string[]): Promise<Map<string, Person>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const { data } = await admin.from("users").select(USER_COLS).in("id", unique).eq("is_active", true);
  return new Map(((data ?? []) as Person[]).map((p) => [p.id, p]));
}

async function send(
  type: string,
  to: Person | string[],
  vars: Record<string, string>
): Promise<void> {
  const toList = Array.isArray(to) ? to : to.email ? [to.email] : [];
  if (toList.length === 0) return;
  const { subject, html } = await loadAndRender(type, {
    ...getUniversalVars(Array.isArray(to) ? null : to, null),
    ...vars,
  });
  const res = await sendEmail({ to: toList, subject, html });
  if (!res.success) console.error(`[performance email] ${type} → ${toList.join(", ")}: ${res.error}`);
}

/** Runs a notifier without ever throwing into the caller. */
async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[performance email] ${label} failed:`, err);
  }
}

type Task = { label: string; due: string };

/**
 * What each writer has to do on the given reviews: the reviewee's self review
 * and each assigned reviewer's review, unsubmitted only. Reviewer parts of
 * released reviews are skipped (their scores are final).
 */
async function tasksFor(
  admin: Admin,
  reviewIds: string[],
  onlyWriters?: Set<string>
): Promise<{ byWriter: Map<string, Task[]>; cycleName: string; people: Map<string, Person> }> {
  const byWriter = new Map<string, Task[]>();
  if (reviewIds.length === 0) return { byWriter, cycleName: "", people: new Map() };
  const [{ data: reviews }, { data: reviewers }] = await Promise.all([
    admin
      .from("reviews")
      .select("id, employee_id, status, self_submitted_at, self_due_date, released_at, cycle:review_cycles(name, end_date)")
      .in("id", reviewIds),
    admin
      .from("review_reviewers")
      .select("review_id, reviewer_id, submitted_at, due_date")
      .in("review_id", reviewIds),
  ]);
  const ppl = await people(admin, [
    ...(reviews ?? []).map((r) => r.employee_id as string),
    ...(reviewers ?? []).map((r) => r.reviewer_id as string),
  ]);
  let cycleName = "";
  const add = (writer: string, t: Task) => {
    if (onlyWriters && !onlyWriters.has(writer)) return;
    if (!ppl.has(writer)) return;
    const list = byWriter.get(writer) ?? [];
    list.push(t);
    byWriter.set(writer, list);
  };
  for (const r of reviews ?? []) {
    const cycle = (Array.isArray(r.cycle) ? r.cycle[0] : r.cycle) as { name: string; end_date: string } | null;
    if (!cycle || r.status === "signed_off") continue;
    cycleName = cycle.name;
    const emp = ppl.get(r.employee_id);
    if (!r.self_submitted_at) {
      add(r.employee_id, { label: "Your self review", due: effectiveDueDate(cycle.end_date, r.self_due_date) });
    }
    // Nothing to write for someone who's left (people() is active-only).
    if (r.released_at || !emp) continue;
    for (const rr of (reviewers ?? []).filter((x) => x.review_id === r.id && !x.submitted_at)) {
      add(rr.reviewer_id, {
        label: `Review of ${emp ? displayName(emp) : "a former employee"}`,
        due: effectiveDueDate(cycle.end_date, rr.due_date),
      });
    }
  }
  return { byWriter, cycleName, people: ppl };
}

function tasksHtml(tasks: Task[]): string {
  const rows = [...tasks]
    .sort((a, b) => a.due.localeCompare(b.due) || a.label.localeCompare(b.label))
    .map((t) => `  <li><strong>${esc(t.label)}</strong>, due ${fmtDate(t.due)}</li>`);
  return `<ul>\n${rows.join("\n")}\n</ul>`;
}

/**
 * "You have reviews to write": to everyone with something to write on these
 * reviews. Used when a cycle opens (all its reviews), when people are added
 * to an open cycle, and when a reviewer is assigned on an open cycle
 * (`onlyWriters` limits it to the new people).
 */
export function notifyTasksAssigned(
  admin: Admin,
  reviewIds: string[],
  onlyWriters?: string[]
): Promise<void> {
  return safely("tasks assigned", async () => {
    if (!(await enabled(admin))) return;
    const { byWriter, cycleName, people: ppl } = await tasksFor(
      admin,
      reviewIds,
      onlyWriters ? new Set(onlyWriters) : undefined
    );
    for (const [writer, tasks] of byWriter) {
      await send("review_tasks_assigned", ppl.get(writer)!, {
        cycle_name: cycleName,
        task_count: String(tasks.length),
        review_word: tasks.length === 1 ? "review" : "reviews",
        tasks_html: tasksHtml(tasks),
      });
    }
  });
}

/** A cycle just opened: everyone in it gets their to-do list. */
export async function notifyCycleOpened(admin: Admin, cycleId: string): Promise<void> {
  await safely("cycle opened", async () => {
    const { data } = await admin.from("reviews").select("id").eq("cycle_id", cycleId);
    await notifyTasksAssigned(admin, (data ?? []).map((r) => r.id));
  });
}

/**
 * HR pressed "Remind now": everyone in the cycle with something still to
 * submit who's still within their deadline. Returns how many were emailed,
 * or null when performance emails are switched off.
 */
export async function sendRemindNow(
  admin: Admin,
  cycleId: string,
  isPast: (due: string, tz: string | null) => boolean
): Promise<number | null> {
  if (!(await enabled(admin))) return null;
  let sent = 0;
  await safely("remind now", async () => {
    const { data } = await admin.from("reviews").select("id").eq("cycle_id", cycleId);
    const { byWriter, cycleName, people: ppl } = await tasksFor(admin, (data ?? []).map((r) => r.id));
    for (const [writer, all] of byWriter) {
      const p = ppl.get(writer)!;
      const tasks = all.filter((t) => !isPast(t.due, p.timezone));
      if (tasks.length === 0) continue;
      await send("review_manual_reminder", p, {
        cycle_name: cycleName,
        task_count: String(tasks.length),
        review_word: tasks.length === 1 ? "review" : "reviews",
        tasks_html: tasksHtml(tasks),
      });
      sent++;
    }
  });
  return sent;
}

/** Someone asked for more time: tell HR. */
export function notifyExtensionRequested(
  admin: Admin,
  args: { reviewId: string; requesterId: string; part: "self" | "reviewer"; until: string; reason: string | null }
): Promise<void> {
  return safely("extension requested", async () => {
    if (!(await enabled(admin))) return;
    const { data: r } = await admin
      .from("reviews")
      .select("employee_id, cycle_id, cycle:review_cycles(name)")
      .eq("id", args.reviewId)
      .single();
    if (!r) return;
    const ppl = await people(admin, [args.requesterId, r.employee_id]);
    const requester = ppl.get(args.requesterId);
    const emp = ppl.get(r.employee_id);
    const cycle = (Array.isArray(r.cycle) ? r.cycle[0] : r.cycle) as { name: string } | null;
    const to = await resolveEffectiveRecipients(admin, "review_extension_requested");
    await send("review_extension_requested", to, {
      requester_name: requester ? displayName(requester) : "Someone",
      part_label:
        args.part === "self"
          ? "their self review"
          : `their review of ${emp ? displayName(emp) : "a former employee"}`,
      cycle_name: cycle?.name ?? "",
      requested_until: fmtDate(args.until),
      reason: args.reason ? esc(args.reason) : "",
      cycle_url: `/performance/manage/cycles/${r.cycle_id}`,
    });
  });
}

async function writerContext(admin: Admin, reviewId: string, writerId: string, part: "self" | "reviewer") {
  const { data: r } = await admin
    .from("reviews")
    .select("employee_id, cycle:review_cycles(name)")
    .eq("id", reviewId)
    .single();
  if (!r) return null;
  const ppl = await people(admin, [writerId, r.employee_id]);
  const writer = ppl.get(writerId);
  if (!writer) return null;
  const emp = ppl.get(r.employee_id);
  const cycle = (Array.isArray(r.cycle) ? r.cycle[0] : r.cycle) as { name: string } | null;
  return {
    writer,
    cycleName: cycle?.name ?? "",
    partLabel:
      part === "self" ? "your self review" : `your review of ${emp ? displayName(emp) : "a former employee"}`,
  };
}

/** HR approved, declined, or directly extended someone's deadline: tell them. */
export function notifyExtensionDecided(
  admin: Admin,
  args: { reviewId: string; writerId: string; part: "self" | "reviewer"; approvedUntil: string | null }
): Promise<void> {
  return safely("extension decided", async () => {
    if (!(await enabled(admin))) return;
    const ctx = await writerContext(admin, args.reviewId, args.writerId, args.part);
    if (!ctx) return;
    await send("review_extension_decided", ctx.writer, {
      cycle_name: ctx.cycleName,
      part_label: ctx.partLabel,
      approved: args.approvedUntil ? "yes" : "",
      declined: args.approvedUntil ? "" : "yes",
      new_due_date: args.approvedUntil ? fmtDate(args.approvedUntil) : "",
      review_url: `/performance/reviews/${args.reviewId}`,
    });
  });
}

/** HR sent someone's submitted answers back to draft. */
export function notifyReturned(
  admin: Admin,
  args: { reviewId: string; writerId: string; part: "self" | "reviewer"; due: string }
): Promise<void> {
  return safely("returned", async () => {
    if (!(await enabled(admin))) return;
    const ctx = await writerContext(admin, args.reviewId, args.writerId, args.part);
    if (!ctx) return;
    await send("review_returned", ctx.writer, {
      cycle_name: ctx.cycleName,
      part_label: ctx.partLabel,
      due_date: fmtDate(args.due),
      review_url: `/performance/reviews/${args.reviewId}`,
    });
  });
}

/**
 * A reviewee's results became available (`ready` = released, but they must
 * submit their self review to see them). The score itself is never emailed.
 */
export function notifyResults(
  admin: Admin,
  items: { reviewId: string; ready: boolean }[]
): Promise<void> {
  return safely("results", async () => {
    if (items.length === 0 || !(await enabled(admin))) return;
    const { data: reviews } = await admin
      .from("reviews")
      .select("id, employee_id, cycle:review_cycles(name)")
      .in("id", items.map((i) => i.reviewId));
    const ppl = await people(admin, (reviews ?? []).map((r) => r.employee_id));
    const readyOf = new Map(items.map((i) => [i.reviewId, i.ready]));
    for (const r of reviews ?? []) {
      const emp = ppl.get(r.employee_id);
      if (!emp) continue;
      const cycle = (Array.isArray(r.cycle) ? r.cycle[0] : r.cycle) as { name: string } | null;
      const ready = readyOf.get(r.id) ?? false;
      await send("review_results_available", emp, {
        cycle_name: cycle?.name ?? "",
        ready: ready ? "yes" : "",
        available: ready ? "" : "yes",
        review_url: `/performance/reviews/${r.id}`,
      });
    }
  });
}

/** Daily: remind each writer of anything due in `days` days or today. */
export async function sendDueReminders(
  admin: Admin,
  todayFor: (tz: string | null) => string,
  addDaysTo: (date: string, days: number) => string,
  days: number
): Promise<{ sent: number }> {
  let sent = 0;
  await safely("due reminders", async () => {
    if (!(await enabled(admin))) return;
    const { data: cycles } = await admin.from("review_cycles").select("id").eq("status", "open");
    const cycleIds = (cycles ?? []).map((c) => c.id);
    if (cycleIds.length === 0) return;
    const { data: reviews } = await admin.from("reviews").select("id").in("cycle_id", cycleIds);
    const { byWriter, people: ppl } = await tasksFor(admin, (reviews ?? []).map((r) => r.id));
    for (const [writer, tasks] of byWriter) {
      const p = ppl.get(writer)!;
      const today = todayFor(p.timezone);
      const soon = addDaysTo(today, days);
      const due = tasks.filter((t) => t.due === today || t.due === soon);
      if (due.length === 0) continue;
      const dueToday = due.some((t) => t.due === today);
      await send("review_due_reminder", p, {
        task_count: String(due.length),
        review_word: due.length === 1 ? "review" : "reviews",
        when: dueToday ? "today" : `in ${days} day${days === 1 ? "" : "s"}`,
        due_today: dueToday ? "yes" : "",
        tasks_html: tasksHtml(due),
      });
      sent++;
    }
  });
  return { sent };
}

/**
 * Daily: the day after a cycle's due date, tell HR who didn't submit (and
 * who's still writing on an extension).
 */
export async function sendOverdueDigest(admin: Admin, yesterdayManila: string): Promise<{ sent: number }> {
  let sent = 0;
  await safely("overdue digest", async () => {
    if (!(await enabled(admin))) return;
    const { data: cycles } = await admin
      .from("review_cycles")
      .select("id, name, end_date")
      .eq("status", "open")
      .eq("end_date", yesterdayManila);
    const to = await resolveEffectiveRecipients(admin, "review_overdue_digest");
    for (const c of cycles ?? []) {
      const { data: reviews } = await admin.from("reviews").select("id").eq("cycle_id", c.id);
      const { byWriter, people: ppl } = await tasksFor(admin, (reviews ?? []).map((r) => r.id));
      const late: string[] = [];
      const extended: string[] = [];
      for (const [writer, tasks] of byWriter) {
        const name = esc(displayName(ppl.get(writer)!));
        for (const t of tasks) {
          const line = `  <li><strong>${name}</strong>: ${esc(t.label.replace(/^Your self review$/, "self review"))}${
            t.due > c.end_date ? ` (extended to ${fmtDate(t.due)})` : ""
          }</li>`;
          (t.due > c.end_date ? extended : late).push(line);
        }
      }
      if (late.length + extended.length === 0) continue;
      await send("review_overdue_digest", to, {
        cycle_name: c.name,
        due_date: fmtDate(c.end_date),
        overdue_count: String(late.length),
        overdue_html: late.length ? `<ul>\n${late.join("\n")}\n</ul>` : "<p>None.</p>",
        extended_html: extended.length ? `<ul>\n${extended.join("\n")}\n</ul>` : "",
        cycle_url: `/performance/manage/cycles/${c.id}`,
      });
      sent++;
    }
  });
  return { sent };
}
