import test from "node:test";
import assert from "node:assert/strict";
import { buildTrackerStatus, silentFor } from "../src/lib/tracker/status.ts";

const now = new Date("2026-12-21T08:00:00Z");
const hoursAgo = (h) => new Date(now.getTime() - h * 3_600_000).toISOString();
const user = (id, email) => ({ id, full_name: id, email });

test("each person lands in the right group, worst first", () => {
  const users = [
    user("fine", "fine@x.com"),
    user("weekend", "weekend@x.com"),
    user("stopped", "Stopped@x.com"),
    user("never", "never@x.com"),
    user("missing", "missing@x.com"),
  ];
  const tracker = [
    { email: "fine@x.com", lastSeenAt: hoursAgo(0.2), isOnline: true },
    { email: "weekend@x.com", lastSeenAt: hoursAgo(62) }, // Friday evening to Monday morning
    { email: "stopped@x.com", lastSeenAt: hoursAgo(200) },
    { email: "never@x.com", lastSeenAt: null },
    { email: "ghost@x.com", lastSeenAt: hoursAgo(1) },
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
  assert.equal(report.rows[2].hoursSilent, 200);
  assert.equal(report.rows[4].isOnline, true);
  assert.deepEqual(report.unmatchedTrackerEmails, ["ghost@x.com"]);
  assert.equal(report.hasLastSeen, true);
});

test("an older tracker that sends no lastSeenAt is reported as such", () => {
  const report = buildTrackerStatus([user("a", "a@x.com")], [{ email: "a@x.com" }], now);
  assert.equal(report.hasLastSeen, false);
});

test("silentFor wording", () => {
  assert.equal(silentFor(null), "Never");
  assert.equal(silentFor(0), "Less than an hour ago");
  assert.equal(silentFor(1), "1 hour ago");
  assert.equal(silentFor(47), "47 hours ago");
  assert.equal(silentFor(200), "8 days ago");
});
