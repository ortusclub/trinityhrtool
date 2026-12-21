import test from "node:test";
import assert from "node:assert/strict";
import { buildTrackerStatus, countMissedWorkDays, makeWorkCalendar, silentFor } from "../src/lib/tracker/status.ts";

// Monday 21 Dec 2026, 16:00 in Manila.
const now = new Date("2026-12-21T08:00:00Z");
const at = (date, time = "10:00:00") => new Date(`${date}T${time}+08:00`).toISOString();
const user = (id, extra = {}) => ({ id, full_name: id, email: `${id}@x.com`, timezone: "Asia/Manila", holiday_country: "PH", ...extra });

test("each person lands in the right group, worst first", () => {
  const users = [user("fine"), user("weekend"), user("stopped"), user("never"), user("missing")];
  users[2].email = "Stopped@x.com";
  const tracker = [
    { email: "fine@x.com", lastSeenAt: at("2026-12-21", "15:50:00"), isOnline: true },
    { email: "weekend@x.com", lastSeenAt: at("2026-12-18", "18:00:00") }, // Friday evening, now Monday
    { email: "stopped@x.com", lastSeenAt: at("2026-12-14") }, // a week ago
    { email: "never@x.com", lastSeenAt: null },
    { email: "ghost@x.com", lastSeenAt: at("2026-12-21") },
  ];
  const report = buildTrackerStatus(users, tracker, now);
  assert.deepEqual(
    report.rows.map((r) => [r.user.id, r.state]),
    [
      ["missing", "no_account"],
      ["never", "never_linked"],
      ["stopped", "not_reporting"],
      ["weekend", "reporting"],
      ["fine", "reporting"],
    ]
  );
  assert.equal(report.rows[2].missedWorkDays, 4); // Tue to Fri
  assert.equal(report.rows[3].missedWorkDays, 0); // the weekend is not missed work
  assert.deepEqual(report.unmatchedTrackerEmails, ["ghost@x.com"]);
  assert.equal(report.hasLastSeen, true);
});

test("leave, holidays and rest days are not counted as the app being silent", () => {
  const schedules = [];
  for (const id of ["leave", "holiday", "shift", "broken"]) {
    for (let d = 0; d < 7; d++) {
      // "shift" works Wednesday to Sunday; everyone else Monday to Friday.
      const rest = id === "shift" ? d <= 1 : d >= 5;
      schedules.push({ employee_id: id, day_of_week: d, is_rest_day: rest, effective_from: "2026-01-01", effective_until: null });
    }
  }
  const holidays = [
    { date: "2026-12-16", country: "PH" },
    { date: "2026-12-17", country: "PH" },
    { date: "2026-12-18", country: "PH" },
  ];
  const leaves = [
    { employee_id: "leave", start_date: "2026-12-07", end_date: "2026-12-22", leave_duration: "full_day" },
    { employee_id: "broken", start_date: "2026-12-16", end_date: "2026-12-16", leave_duration: "half_day" },
  ];
  const calendar = makeWorkCalendar(schedules, holidays, leaves);
  const users = [
    user("leave"), // two weeks of leave, still away today
    user("holiday"), // last seen before a three-day holiday and the weekend
    user("shift", { holiday_country: null }), // rest days Monday and Tuesday
    user("broken", { holiday_country: "US" }), // really silent on working days
  ];
  const tracker = [
    { email: "leave@x.com", lastSeenAt: at("2026-12-04", "18:00:00") },
    { email: "holiday@x.com", lastSeenAt: at("2026-12-15", "18:00:00") },
    { email: "shift@x.com", lastSeenAt: at("2026-12-20", "18:00:00") },
    { email: "broken@x.com", lastSeenAt: at("2026-12-15", "18:00:00") },
  ];
  const report = buildTrackerStatus(users, tracker, now, calendar);
  const byId = Object.fromEntries(report.rows.map((r) => [r.user.id, r]));
  assert.equal(byId.leave.state, "on_leave");
  assert.equal(byId.leave.missedWorkDays, 0);
  assert.equal(byId.holiday.state, "reporting");
  assert.equal(byId.holiday.missedWorkDays, 0);
  assert.equal(byId.shift.state, "reporting");
  assert.equal(byId.broken.state, "not_reporting");
  assert.equal(byId.broken.missedWorkDays, 3); // Wed (half-day leave still counts), Thu, Fri
});

test("someone back from leave who has not opened the app for two working days is flagged", () => {
  const calendar = makeWorkCalendar([], [], [{ employee_id: "back", start_date: "2026-12-07", end_date: "2026-12-16", leave_duration: "full_day" }]);
  const u = user("back", { holiday_country: null });
  // Leave ended Wed 16th; Thu 17th and Fri 18th were working days with no contact.
  assert.equal(countMissedWorkDays(u, new Date(at("2026-12-04")), now, calendar), 2);
  const report = buildTrackerStatus([u], [{ email: "back@x.com", lastSeenAt: at("2026-12-04") }], now, calendar);
  assert.equal(report.rows[0].state, "not_reporting");
});

test("an older tracker that sends no lastSeenAt is reported as such", () => {
  const report = buildTrackerStatus([user("a")], [{ email: "a@x.com" }], now);
  assert.equal(report.hasLastSeen, false);
});

test("silentFor wording", () => {
  assert.equal(silentFor(null), "Never");
  assert.equal(silentFor(0), "Less than an hour ago");
  assert.equal(silentFor(1), "1 hour ago");
  assert.equal(silentFor(47), "47 hours ago");
  assert.equal(silentFor(200), "8 days ago");
});
