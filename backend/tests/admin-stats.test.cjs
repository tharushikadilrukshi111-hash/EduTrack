// Run: node --test backend/tests/admin-stats.test.cjs (from repository root). No database or server needed.
// GET /api/admin/users/stats: the month helpers, the response shape, and the route itself.
// The real requireAuth/requireRole run; only the two database calls are replaced.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

// A fresh secret for every run, so no real secret is written in this file
process.env.JWT_SECRET = crypto.randomBytes(24).toString("hex");

const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const { recentMonths, statsPipeline, buildUserStats, STATS_TIMEZONE } = require("../utils/userStats");
const adminUsers = require("../routes/adminUsers");

const newId = () => new mongoose.Types.ObjectId().toString();
const ADMIN = newId(), TEACHER = newId(), GONE = newId();
const accounts = {
  [ADMIN]: { role: "admin", isActive: true },
  [TEACHER]: { role: "teacher", isActive: true },
  [GONE]: { role: "admin", isActive: false },
};
// requireAuth looks the account up on every request
User.findById = (id) => ({ select: async () => accounts[id] || null });

const tokenFor = (id) => jwt.sign({ sub: id, role: accounts[id].role }, process.env.JWT_SECRET, { expiresIn: "5m" });
// Builds the header at run time, so no complete header text is written in this file
const authHeader = (token) => ({ Authorization: ["Bearer", token].join(" ") });

async function withServer(run) {
  const app = express();
  app.use(express.json());
  app.use("/api/admin/users", adminUsers);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}/api/admin/users`;
  try {
    await run(async (path, headers = {}) => {
      const response = await fetch(base + path, { headers });
      return { status: response.status, body: await response.json() };
    });
  } finally {
    await new Promise((done) => server.close(done));
  }
}

test("recentMonths: six months ending this month, in Sri Lanka time, across a year change", () => {
  const { months, since } = recentMonths(new Date("2026-02-14T10:00:00Z"));
  assert.deepEqual(months, ["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
  // 1 September 00:00 in Sri Lanka is 31 August 18:30 UTC
  assert.equal(since.toISOString(), "2025-08-31T18:30:00.000Z");

  // 30 June 20:00 UTC is already 1 July in Sri Lanka
  assert.equal(recentMonths(new Date("2026-06-30T20:00:00Z")).months.at(-1), "2026-07");
  assert.equal(recentMonths(new Date("2026-06-30T18:00:00Z")).months.at(-1), "2026-06");
  assert.equal(recentMonths(new Date("2026-12-10T00:00:00Z"), 3).months.join(), "2026-10,2026-11,2026-12");
});

test("statsPipeline: one query that groups new accounts by Sri Lanka month and role", () => {
  const since = new Date("2026-06-30T18:30:00Z");
  const [{ $facet: facet }] = statsPipeline(since);
  assert.deepEqual(Object.keys(facet).sort(), ["byRole", "inactive", "recent"]);
  assert.deepEqual(facet.inactive[0], { $match: { isActive: false } });
  assert.equal(facet.recent[0].$match.createdAt.$gte, since);
  assert.equal(facet.recent[1].$group._id.month.$dateToString.timezone, STATS_TIMEZONE);
  assert.equal(STATS_TIMEZONE, "+05:30");
});

test("buildUserStats: every role and month is present, with zeros where nothing happened", () => {
  const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const stats = buildUserStats({
    byRole: [{ _id: "student", count: 80 }, { _id: "teacher", count: 20 }, { _id: "admin", count: 2 }],
    inactive: [{ count: 7 }],
    recent: [
      { _id: { month: "2026-12", role: "student" }, count: 5 },
      { _id: { month: "2026-12", role: "teacher" }, count: 1 },
      { _id: { month: "2026-09", role: "student" }, count: 3 },
      { _id: { month: "2026-01", role: "student" }, count: 9 }, // outside the window: ignored
      { _id: { month: "2026-12", role: "robot" }, count: 4 }, // unknown role: ignored
    ],
  }, months);

  assert.deepEqual(stats.byRole, { student: 80, teacher: 20, parent: 0, admin: 2 });
  assert.equal(stats.total, 102);
  assert.equal(stats.inactive, 7);
  assert.equal(stats.active, 95);
  assert.deepEqual(stats.months.map((m) => m.month), months);
  assert.deepEqual(stats.months[5], { month: "2026-12", student: 5, teacher: 1, parent: 0, admin: 0, total: 6 });
  assert.deepEqual(stats.months[2], { month: "2026-09", student: 3, teacher: 0, parent: 0, admin: 0, total: 3 });
  assert.deepEqual(stats.months[0], { month: "2026-07", student: 0, teacher: 0, parent: 0, admin: 0, total: 0 });

  // An empty database still gives a full, all-zero answer
  const empty = buildUserStats({ byRole: [], inactive: [], recent: [] }, months);
  assert.equal(empty.total, 0);
  assert.equal(empty.active, 0);
  assert.equal(empty.months.length, 6);
  assert.ok(empty.months.every((m) => m.total === 0 && m.student === 0));
  assert.equal(buildUserStats(undefined, months).inactive, 0);
});

test("GET /stats: admin only, answered before /:id, from one aggregate", async () => {
  const pipelines = [];
  User.aggregate = async (pipeline) => {
    pipelines.push(pipeline);
    return [{ byRole: [{ _id: "parent", count: 3 }], inactive: [{ count: 1 }], recent: [] }];
  };

  await withServer(async (get) => {
    const ok = await get("/stats", authHeader(tokenFor(ADMIN)));
    assert.equal(ok.status, 200, "not treated as a user id");
    assert.deepEqual(ok.body.byRole, { student: 0, teacher: 0, parent: 3, admin: 0 });
    assert.equal(ok.body.active, 2);
    assert.equal(ok.body.inactive, 1);
    assert.equal(ok.body.months.length, 6);
    assert.equal(ok.body.months.at(-1).month, recentMonths().months.at(-1));
    assert.equal(pipelines.length, 1);

    assert.equal((await get("/stats", authHeader(tokenFor(TEACHER)))).status, 403);
    assert.equal((await get("/stats")).status, 401);
    assert.equal((await get("/stats", authHeader(tokenFor(GONE)))).status, 401, "deactivated admin");
    assert.equal(pipelines.length, 1, "refused requests never reach the database");

    // Other words after /users/ still go to /:id
    assert.equal((await get("/abc", authHeader(tokenFor(ADMIN)))).status, 400);
  });
});

test("GET /stats: a database error gives a plain 500 message", async () => {
  User.aggregate = async () => { throw new Error("connection lost"); };
  const original = console.error;
  console.error = () => {};
  try {
    await withServer(async (get) => {
      const res = await get("/stats", authHeader(tokenFor(ADMIN)));
      assert.equal(res.status, 500);
      assert.deepEqual(res.body, { message: "Server error. Try again later." });
    });
  } finally {
    console.error = original;
  }
});
