import type { SupabaseClient } from "@supabase/supabase-js";
import { format, parseISO, subDays, startOfMonth } from "date-fns";
import { sendEmail } from "@/lib/email/resend";
import { loadAndRender } from "@/lib/email/render";
import { getUniversalVars } from "@/lib/email/universal-vars";
import { displayName } from "@/lib/utils";
import { kpiSetScore, type KpiItem } from "@/lib/kpi";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Admin = SupabaseClient<any, any, any>;

export const KPI_EMAIL_TOGGLE = "kpi_reminder_emails_enabled";
const USER_COLS = "id, full_name, preferred_name, first_name, last_name, email, manager_id, is_active";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Reminder days in the month after a quarter ends (Jan, Apr, Jul, Oct):
 * the 1st, every Monday, and the last day of the month.
 */
export function isKpiReminderDay(todayIso: string): boolean {
  const d = parseISO(todayIso);
  if (![0, 3, 6, 9].includes(d.getMonth())) return false;
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return d.getDate() === 1 || d.getDay() === 1 || d.getDate() === lastDay;
}

/**
 * Emails each manager whose direct reports have KPI sets that ended with the
 * quarter just gone (quarter, half, year or that month) and still have
 * results missing. Off unless `kpi_reminder_emails_enabled` is "true".
 */
export async function sendKpiReminders(admin: Admin, todayIso: string, force = false) {
  const { data: toggle } = await admin.from("system_settings").select("value").eq("key", KPI_EMAIL_TOGGLE).maybeSingle();
  if (toggle?.value !== "true") return { sent: 0, skipped: "emails off" };
  if (!force && !isKpiReminderDay(todayIso)) return { sent: 0, skipped: "not a reminder day" };

  const periodEnd = format(subDays(startOfMonth(parseISO(todayIso)), 1), "yyyy-MM-dd");
  const { data: sets } = await admin
    .from("kpi_sets")
    .select("id, employee_id, period_label, period_end")
    .eq("period_end", periodEnd);
  if (!sets?.length) return { sent: 0, periodEnd };
  const { data: items } = await admin
    .from("kpi_items")
    .select("set_id, unit_type, start_value, target, actual, weight")
    .in("set_id", sets.map((s) => s.id));
  const { data: emps } = await admin.from("users").select(USER_COLS).in("id", sets.map((s) => s.employee_id));
  const empOf = new Map((emps ?? []).map((e) => [e.id, e]));

  // manager → [{ name, period, recorded, total }]
  const todo = new Map<string, { name: string; period: string; recorded: number; total: number }[]>();
  for (const s of sets) {
    const e = empOf.get(s.employee_id);
    if (!e?.is_active || !e.manager_id) continue;
    const sc = kpiSetScore(((items ?? []) as KpiItem[]).filter((i) => i.set_id === s.id));
    if (sc.complete) continue;
    const list = todo.get(e.manager_id) ?? [];
    list.push({ name: displayName(e), period: s.period_label, recorded: sc.recorded, total: sc.total });
    todo.set(e.manager_id, list);
  }
  if (todo.size === 0) return { sent: 0, periodEnd };

  const { data: managers } = await admin.from("users").select(USER_COLS).in("id", Array.from(todo.keys()));
  let sent = 0;
  for (const m of managers ?? []) {
    if (!m.is_active || !m.email) continue;
    const list = todo.get(m.id)!.sort((a, b) => a.name.localeCompare(b.name));
    const periods = Array.from(new Set(list.map((x) => x.period)));
    const html =
      `<ul>` +
      list
        .map(
          (x) =>
            `<li><strong>${esc(x.name)}</strong>, ${esc(x.period)}: ${x.recorded} of ${x.total} results recorded</li>`
        )
        .join("") +
      `</ul>`;
    try {
      const { subject, html: body } = await loadAndRender("kpi_results_reminder", {
        ...getUniversalVars(m, null),
        period: periods.join(" / "),
        people_count: String(list.length),
        people_word: list.length === 1 ? "person" : "people",
        people_html: html,
      });
      const res = await sendEmail({ to: [m.email], subject, html: body });
      if (res.success) sent++;
      else console.error(`[kpi email] reminder → ${m.email}: ${res.error}`);
    } catch (err) {
      console.error(`[kpi email] reminder → ${m.email} failed:`, err);
    }
  }
  return { sent, periodEnd };
}
