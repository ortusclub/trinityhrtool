// Run: npm test   (Node 22.18+ strips the TypeScript types itself)
import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTrackerDay, shiftBounds, dayHasStarted } from "../src/lib/tracker/evaluate.ts";

const MNL = "Asia/Manila"; // UTC+8, no DST
// Manila wall-clock time on a date as ISO UTC.
const mnl = (date, time) => new Date(`${date}T${time}+08:00`).toISOString();
const base = {
  date: "2026-12-02",
  timezone: MNL,
  scheduledStart: "09:00:00",
  scheduledEnd: "18:00:00",
  isRestDay: false,
  onLeave: false,
  isHoliday: false,
  sessions: [],
  dayArrivedAt: null,
  dayLeftAt: null,
  now: new Date(mnl("2026-12-03", "12:00:00")),
  lateToleranceMinutes: 15,
  earlyToleranceMinutes: 15,
  preShiftWindowMinutes: 300,
};
const session = (d1, t1, d2, t2) => ({ start: mnl(d1, t1), end: mnl(d2, t2) });
const run = (over) => evaluateTrackerDay({ ...base, ...over });

test("on time, and the tolerance boundary for late arrival", () => {
  let r = run({ sessions: [session("2026-12-02", "08:55:10", "2026-12-02", "18:05:00")] });
  assert.equal(r.status, "on_time");
  assert.equal(r.clockIn, mnl("2026-12-02", "08:55:10"));
  assert.equal(r.clockOut, mnl("2026-12-02", "18:05:00"));
  assert.equal(r.lateMinutes, null);

  r = run({ sessions: [session("2026-12-02", "09:15:59", "2026-12-02", "18:00:00")] });
  assert.equal(r.status, "on_time"); // 15 minutes is still within tolerance

  r = run({ sessions: [session("2026-12-02", "09:16:00", "2026-12-02", "18:00:00")] });
  assert.equal(r.status, "late_arrival");
  assert.equal(r.lateMinutes, 16);
});

test("early departure, and late plus early", () => {
  let r = run({ sessions: [session("2026-12-02", "09:00:00", "2026-12-02", "17:44:30")] });
  assert.equal(r.status, "early_departure");
  assert.equal(r.earlyMinutes, 16);

  r = run({ sessions: [session("2026-12-02", "09:00:00", "2026-12-02", "17:45:00")] });
  assert.equal(r.status, "on_time");

  r = run({ sessions: [session("2026-12-02", "10:00:00", "2026-12-02", "16:00:00")] });
  assert.equal(r.status, "late_and_early");
  assert.equal(r.lateMinutes, 60);
  assert.equal(r.earlyMinutes, 120);
});

test("several sessions: first start and last end count, a lunch gap does not matter", () => {
  const r = run({
    sessions: [
      session("2026-12-02", "09:05:00", "2026-12-02", "12:00:00"),
      session("2026-12-02", "13:10:00", "2026-12-02", "18:20:00"),
    ],
  });
  assert.equal(r.status, "on_time");
  assert.equal(r.clockOut, mnl("2026-12-02", "18:20:00"));
});

test("a short check in the small hours does not hide a late start", () => {
  const r = run({
    sessions: [
      session("2026-12-02", "02:00:00", "2026-12-02", "02:05:00"), // before the 5h pre-shift window
      session("2026-12-02", "09:40:00", "2026-12-02", "18:00:00"),
    ],
  });
  assert.equal(r.status, "late_arrival");
  assert.equal(r.lateMinutes, 40);
  assert.equal(r.clockIn, mnl("2026-12-02", "09:40:00"));
});

test("starting early inside the pre-shift window is on time", () => {
  const r = run({ sessions: [session("2026-12-02", "06:30:00", "2026-12-02", "18:00:00")] });
  assert.equal(r.status, "on_time");
  assert.equal(r.clockIn, mnl("2026-12-02", "06:30:00"));
});

test("while the shift is running: working, late stays late, nobody is early yet", () => {
  const now = new Date(mnl("2026-12-02", "11:00:00"));
  let r = run({ now, sessions: [session("2026-12-02", "09:00:00", "2026-12-02", "10:59:00")] });
  assert.equal(r.status, "working");
  assert.equal(r.earlyMinutes, null);

  r = run({ now, sessions: [session("2026-12-02", "10:00:00", "2026-12-02", "10:59:00")] });
  assert.equal(r.status, "late_arrival");
});

test("no activity: not started before the shift, absent after it starts", () => {
  assert.equal(run({ now: new Date(mnl("2026-12-02", "08:00:00")) }).status, "not_started");
  assert.equal(run({ now: new Date(mnl("2026-12-02", "09:00:00")) }).status, "absent");
  const r = run({});
  assert.equal(r.status, "absent");
  assert.equal(r.clockIn, null);
  // Activity on another day does not count.
  assert.equal(run({ sessions: [session("2026-12-03", "09:00:00", "2026-12-03", "18:00:00")] }).status, "absent");
});

test("night shift across midnight is one shift on the date it starts", () => {
  const night = { scheduledStart: "22:00:00", scheduledEnd: "06:00:00" };
  const b = shiftBounds("2026-12-02", "22:00:00", "06:00:00", MNL);
  assert.equal(b.start.toISOString(), mnl("2026-12-02", "22:00:00"));
  assert.equal(b.end.toISOString(), mnl("2026-12-03", "06:00:00"));

  let r = run({ ...night, sessions: [session("2026-12-02", "21:58:00", "2026-12-03", "06:02:00")] });
  assert.equal(r.status, "on_time");
  assert.equal(r.clockIn, mnl("2026-12-02", "21:58:00"));
  assert.equal(r.clockOut, mnl("2026-12-03", "06:02:00"));

  r = run({ ...night, sessions: [session("2026-12-02", "22:30:00", "2026-12-03", "05:00:00")] });
  assert.equal(r.status, "late_and_early");
  assert.equal(r.lateMinutes, 30);
  assert.equal(r.earlyMinutes, 60);

  // Still on shift at 1am: working, not early.
  r = run({ ...night, now: new Date(mnl("2026-12-03", "01:00:00")), sessions: [session("2026-12-02", "22:00:00", "2026-12-03", "00:59:00")] });
  assert.equal(r.status, "working");

  // The previous night's shift ending this morning is not this date's arrival.
  r = run({ ...night, sessions: [session("2026-12-01", "22:00:00", "2026-12-02", "06:00:00")] });
  assert.equal(r.status, "absent");
});

test("leave, holiday, rest day and no schedule keep the day's own times and come first", () => {
  const day = { dayArrivedAt: mnl("2026-12-02", "10:00:00"), dayLeftAt: mnl("2026-12-02", "11:00:00") };
  assert.equal(run({ ...day, onLeave: true, isHoliday: true, isRestDay: true }).status, "on_leave");
  assert.equal(run({ ...day, isHoliday: true, isRestDay: true }).status, "holiday");
  assert.equal(run({ ...day, isRestDay: true }).status, "rest_day");
  const r = run({ ...day, scheduledStart: null, scheduledEnd: null });
  assert.equal(r.status, "no_schedule");
  assert.equal(r.clockIn, day.dayArrivedAt);
  assert.equal(r.clockOut, day.dayLeftAt);
  assert.equal(r.lateMinutes, null);
});

test("half-day leave: the narrowed shift is what is checked", () => {
  // AM leave until 14:00, so the working half is 14:00 to 18:00.
  let r = run({ scheduledStart: "14:00:00", sessions: [session("2026-12-02", "14:05:00", "2026-12-02", "18:00:00")] });
  assert.equal(r.status, "on_time");
  r = run({ scheduledStart: "14:00:00", sessions: [session("2026-12-02", "14:30:00", "2026-12-02", "18:00:00")] });
  assert.equal(r.status, "late_arrival");
});

test("other timezones and daylight saving", () => {
  // 09:00 in New York on the day clocks go forward (8 Mar 2026) is 13:00 UTC.
  const b = shiftBounds("2026-03-08", "09:00", "18:00", "America/New_York");
  assert.equal(b.start.toISOString(), "2026-03-08T13:00:00.000Z");
  assert.equal(b.end.toISOString(), "2026-03-08T22:00:00.000Z");
  assert.equal(dayHasStarted("2026-12-03", MNL, new Date("2026-12-02T15:59:00Z")), false);
  assert.equal(dayHasStarted("2026-12-03", MNL, new Date("2026-12-02T16:00:00Z")), true);
});
