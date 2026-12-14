// Run: node --test backend/tests/attendance-reports.test.cjs (from repository root). No database or server needed.
// EDU-97 Part 3: a student's own attendance (/api/attendance/me) and a parent's view of a
// linked child (/api/parent/children/:studentId/attendance). The real auth, the real routers
// (mounted in the same order as server.js) and the shared report helper run; the database
// calls are replaced with a small in-memory store.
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
const Class = require("../models/Class");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const { sriLankaDay } = require("../utils/attendanceDates");
const { summarize, readRange } = require("../utils/attendanceReport");
const attendance = require("../routes/attendance");
const parentAttendance = require("../routes/parentAttendance");
const parent = require("../routes/parent");

const newId = () => new mongoose.Types.ObjectId().toString();
const ADMIN = newId(), TEACHER = newId(), PARENT = newId(), OTHER_PARENT = newId();
const AMAYA_USER = newId(), KASUN_USER = newId(), NO_PROFILE = newId();
const accounts = {
  [ADMIN]: { role: "admin", isActive: true },
  [TEACHER]: { role: "teacher", isActive: true },
  [PARENT]: { role: "parent", isActive: true },
  [OTHER_PARENT]: { role: "parent", isActive: true },
  [AMAYA_USER]: { role: "student", isActive: true },
  [KASUN_USER]: { role: "student", isActive: true },
  [NO_PROFILE]: { role: "student", isActive: true },
};

const DAY = 86400000;
const TODAY = sriLankaDay();
const ago = (n) => sriLankaDay(new Date(Date.now() - n * DAY));

// ---------- In-memory store ----------
const AMAYA = newId(), KASUN = newId();
const MATHS = newId(), SCIENCE = newId(), ART = newId();
const students = [
  { _id: AMAYA, id: AMAYA, userId: AMAYA_USER, parentId: PARENT, registrationNumber: "EDU-2026-0001" },
  { _id: KASUN, id: KASUN, userId: KASUN_USER, parentId: OTHER_PARENT, registrationNumber: "EDU-2026-0002" },
];
const classes = {
  [MATHS]: { name: "Grade 10 Maths", subject: "Maths" },
  [SCIENCE]: { name: "Grade 10 Science", subject: "Science" },
  [ART]: { name: "Art club", subject: "Art" },
};
let records, failNext, lookups;
const mark = (studentId, classId, date, status, extra = {}) =>
  records.push({ _id: newId(), studentId, classId, date, status, method: "manual", ...extra });
function reset() {
  records = [];
  failNext = false;
  lookups = 0;
}

// A tiny query object: chain select/sort/populate/limit, then await it
function query(run) {
  let order = null;
  const q = {
    select: () => q, populate: () => q, limit: () => q,
    sort: (spec) => { order = spec; return q; },
    then: (done, fail) => Promise.resolve().then(() => {
      let result = run();
      if (order && Array.isArray(result)) {
        const [[field, way]] = Object.entries(order);
        result = [...result].sort((a, b) => (a[field] < b[field] ? -way : a[field] > b[field] ? way : 0));
      }
      return result;
    }).then(done, fail),
  };
  return q;
}
const matches = (doc, filter) => Object.entries(filter).every(([key, want]) => {
  const have = doc[key];
  if (want && typeof want === "object" && ("$gte" in want)) return have >= want.$gte && have <= want.$lte;
  return String(have) === String(want);
});

// requireAuth looks the account up on every request
User.findById = (id) => ({ select: async () => accounts[id] || null });
Student.findOne = (filter) => query(() => {
  lookups += 1;
  if (failNext) throw new Error("database down");
  const found = students.find((s) => matches(s, filter));
  return found ? { ...found } : null;
});
// Used by GET /api/parent/children (routes/parent.js), to show it still answers
Student.find = (filter) => query(() => students.filter((s) => matches(s, filter)).map((s) => ({ ...s, userId: { name: "Child" } })));
Attendance.find = (filter) => query(() => records.filter((r) => matches(r, filter)).map((r) => ({ ...r })));
Class.find = (filter) => query(() => filter._id.$in.filter((id) => classes[id]).map((id) => ({ _id: id, ...classes[id] })));

// ---------- HTTP helpers ----------
const tokenFor = (id) => jwt.sign({ sub: id, role: accounts[id].role }, process.env.JWT_SECRET, { expiresIn: "5m" });
// Builds the header at run time, so no complete header text is written in this file
const authHeader = (token) => ({ Authorization: ["Bearer", token].join(" ") });
const as = (id) => authHeader(tokenFor(id));

async function withServer(run) {
  reset();
  const app = express();
  app.use(express.json());
  app.use("/api/attendance", attendance);
  // Same order as server.js: the attendance route first, then the rest of the parent API
  app.use("/api/parent", parentAttendance);
  app.use("/api/parent", parent);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, headers = {}) => {
    const response = await fetch(base + path, { headers });
    return { status: response.status, body: await response.json() };
  };
  try {
    await run(get);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

const ME = "/api/attendance/me";
const CHILD = `/api/parent/children/${AMAYA}/attendance`;

// Amaya: Maths 3 days (present, late, absent), Science 2 days (present, excused); Kasun: one Maths day
function seed() {
  mark(AMAYA, MATHS, ago(1), "present");
  mark(AMAYA, SCIENCE, ago(1), "excused", { note: "Doctor visit" });
  mark(AMAYA, MATHS, ago(3), "late", { method: "qr" });
  mark(AMAYA, SCIENCE, ago(5), "present");
  mark(AMAYA, MATHS, ago(8), "absent");
  mark(KASUN, MATHS, ago(1), "absent");
}

// ---------- Helpers ----------

test("summarize: late counts as attended; percentage has one decimal and is null with no records", () => {
  const list = (...statuses) => statuses.map((status) => ({ status }));
  assert.deepEqual(summarize(list("present", "late", "absent", "excused")),
    { present: 1, absent: 1, late: 1, excused: 1, total: 4, percentage: 50 });
  assert.equal(summarize(list("present", "late", "absent")).percentage, 66.7);
  assert.equal(summarize(list("late")).percentage, 100);
  assert.equal(summarize(list("absent", "excused")).percentage, 0);
  assert.deepEqual(summarize([]), { present: 0, absent: 0, late: 0, excused: 0, total: 0, percentage: null });
});

test("readRange: last 30 days by default, both days included, at most 92", () => {
  const now = new Date("2026-12-10T20:00:00Z"); // 11 December, 01:30 in Sri Lanka
  assert.deepEqual(readRange({}, { required: false, now }), { from: "2026-11-12", to: "2026-12-11" });
  assert.equal(readRange({}, { now }).error, "Provide from and to as real days in YYYY-MM-DD format.", "required by default");
  assert.deepEqual(readRange({ from: " 2026-01-01 ", to: "2026-04-02" }), { from: "2026-01-01", to: "2026-04-02" });
  assert.equal(readRange({ from: "2026-01-01", to: "2026-04-03" }).error, "Choose a range of at most 92 days.");
  assert.equal(readRange({ from: "2026-02-02", to: "2026-02-01" }).error, "The from date must not be after the to date.");
  assert.ok(readRange({ from: "2026-02-01" }, { required: false }).error, "only one of the two is not enough");
  assert.ok(readRange({ from: "2026-02-30", to: "2026-03-01" }).error);
});

// ---------- Access ----------

test("access: /me is for students only; the child view is for the child's own parent only", async () => {
  await withServer(async (get) => {
    for (const id of [PARENT, TEACHER, ADMIN]) {
      const res = await get(ME, as(id));
      assert.equal(res.status, 403, `${accounts[id].role} on /me`);
      assert.equal(res.body.message, "Access denied");
    }
    for (const id of [AMAYA_USER, TEACHER, ADMIN]) {
      assert.equal((await get(CHILD, as(id))).status, 403, `${accounts[id].role} on the child view`);
    }
    assert.equal(lookups, 0, "wrong roles are refused before any student is looked up");
    assert.equal((await get(ME)).status, 401);
    assert.equal((await get(CHILD)).status, 401);

    const notMine = await get(CHILD, as(OTHER_PARENT));
    assert.equal(notMine.status, 403, "a parent cannot open another family's child");
    assert.equal(notMine.body.message, "Access denied");
    assert.equal((await get("/api/parent/children/abc/attendance", as(PARENT))).status, 400);

    const noProfile = await get(ME, as(NO_PROFILE));
    assert.equal(noProfile.status, 404);
    assert.equal(noProfile.body.message, "Student profile not found.");

    // The rest of the parent API still answers behind the new router
    const children = await get("/api/parent/children", as(PARENT));
    assert.equal(children.status, 200);
    assert.equal(children.body.count, 1);
  });
});

test("database errors give a 500 with a plain message", async () => {
  await withServer(async (get) => {
    failNext = true;
    const res = await get(ME, as(AMAYA_USER));
    assert.equal(res.status, 500);
    assert.equal(res.body.message, "Server error. Try again later.");
  });
});

// ---------- Reports ----------

test("student /me: own records newest first, a summary and one per class", async () => {
  await withServer(async (get) => {
    seed();
    const res = await get(ME, as(AMAYA_USER));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.student, { id: AMAYA, registrationNumber: "EDU-2026-0001" });
    assert.equal(res.body.from, ago(29));
    assert.equal(res.body.to, TODAY);

    assert.deepEqual(res.body.records.map((r) => [r.date, r.className, r.status]), [
      [ago(1), "Grade 10 Maths", "present"], [ago(1), "Grade 10 Science", "excused"],
      [ago(3), "Grade 10 Maths", "late"], [ago(5), "Grade 10 Science", "present"], [ago(8), "Grade 10 Maths", "absent"],
    ].sort((a, b) => b[0].localeCompare(a[0])));
    const excused = res.body.records.find((r) => r.status === "excused");
    assert.deepEqual(excused, { date: ago(1), classId: SCIENCE, className: "Grade 10 Science", subject: "Science",
      status: "excused", method: "manual", note: "Doctor visit" });
    assert.equal(res.body.records.find((r) => r.status === "late").method, "qr");
    assert.equal(res.body.records.some((r) => r.status === "absent" && r.date === ago(1)), false, "never another student's");

    // 2 present + 1 late of 5 = 60%
    assert.deepEqual(res.body.summary, { present: 2, absent: 1, late: 1, excused: 1, total: 5, percentage: 60 });
    assert.deepEqual(res.body.classes, [
      { classId: MATHS, className: "Grade 10 Maths", subject: "Maths", present: 1, absent: 1, late: 1, excused: 0, total: 3, percentage: 66.7 },
      { classId: SCIENCE, className: "Grade 10 Science", subject: "Science", present: 1, absent: 0, late: 0, excused: 1, total: 2, percentage: 50 },
    ]);
  });
});

test("parent child view: exactly the same reply as the student's own", async () => {
  await withServer(async (get) => {
    seed();
    for (const query of ["", `?classId=${MATHS}`, `?from=${ago(4)}&to=${ago(1)}`]) {
      const own = await get(ME + query, as(AMAYA_USER));
      const child = await get(CHILD + query, as(PARENT));
      assert.equal(child.status, 200, query);
      assert.deepEqual(child.body, own.body, query || "default range");
    }
  });
});

test("range: last 30 days by default, from/to when given, at most 92 days", async () => {
  await withServer(async (get) => {
    mark(AMAYA, ART, ago(29), "present");
    mark(AMAYA, ART, ago(30), "absent");
    mark(AMAYA, ART, ago(60), "late");

    const recent = await get(ME, as(AMAYA_USER));
    assert.deepEqual(recent.body.records.map((r) => r.date), [ago(29)], "day 30 back is outside the default");

    const wide = await get(`${CHILD}?from=${ago(60)}&to=${ago(30)}`, as(PARENT));
    assert.deepEqual(wide.body.records.map((r) => [r.date, r.status]), [[ago(30), "absent"], [ago(60), "late"]]);
    assert.equal(wide.body.from, ago(60));

    for (const [query, message] of [
      ["?from=2026-01-01&to=2026-04-03", "Choose a range of at most 92 days."],
      [`?from=${ago(1)}&to=${ago(5)}`, "The from date must not be after the to date."],
      [`?from=${ago(5)}`, "Provide from and to as real days in YYYY-MM-DD format."],
      ["?from=2026-02-30&to=2026-03-01", "Provide from and to as real days in YYYY-MM-DD format."],
      ["?classId=abc", "Invalid class id."],
    ]) {
      for (const [path, who] of [[ME, AMAYA_USER], [CHILD, PARENT]]) {
        const res = await get(path + query, as(who));
        assert.equal(res.status, 400, `${path}${query}`);
        assert.equal(res.body.message, message);
      }
    }
    assert.equal((await get(`${ME}?from=2026-01-01&to=2026-04-02`, as(AMAYA_USER))).status, 200, "92 days");
  });
});

test("classId filter and an empty result", async () => {
  await withServer(async (get) => {
    seed();
    const maths = await get(`${ME}?classId=${MATHS}`, as(AMAYA_USER));
    assert.deepEqual([...new Set(maths.body.records.map((r) => r.className))], ["Grade 10 Maths"]);
    assert.deepEqual(maths.body.summary, { present: 1, absent: 1, late: 1, excused: 0, total: 3, percentage: 66.7 });
    assert.deepEqual(maths.body.classes.map((c) => c.classId), [MATHS]);

    const none = await get(`${CHILD}?classId=${ART}`, as(PARENT));
    assert.equal(none.status, 200);
    assert.deepEqual(none.body.records, []);
    assert.deepEqual(none.body.classes, []);
    assert.deepEqual(none.body.summary, { present: 0, absent: 0, late: 0, excused: 0, total: 0, percentage: null });
  });
});

// ---------- EDU-105: statistics for the parent charts ----------

const STATS = `${CHILD}/stats`;
const { readMonths, monthsUpTo, studentStats } = require("../utils/attendanceReport");
const THIS_MONTH = TODAY.slice(0, 7);
const ZERO = { present: 0, absent: 0, late: 0, excused: 0, total: 0, percentage: null };

test("stats helpers: months 1 to 6 (default 3); calendar months up to this one, across years", () => {
  assert.deepEqual(readMonths(undefined), { months: 3 });
  for (const ok of ["1", "6", " 4 "]) assert.deepEqual(readMonths(ok), { months: Number(ok) });
  for (const bad of ["0", "7", "-1", "2.5", "abc", "", "1e1", ["1", "2"]]) {
    assert.equal(readMonths(bad).error, "Choose months from 1 to 6.", JSON.stringify(bad));
  }
  assert.deepEqual(monthsUpTo("2026-12-14", 3), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(monthsUpTo("2026-02-28", 6), ["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(monthsUpTo("2026-03-31", 1), ["2026-03"]);
});

test("stats: months and today follow Sri Lanka time, not UTC", async () => {
  reset();
  mark(AMAYA, MATHS, "2026-12-01", "present");
  mark(AMAYA, MATHS, "2026-11-30", "absent");
  mark(AMAYA, MATHS, "2026-09-30", "late"); // before the 3-month range
  // 30 November 19:00 UTC is 1 December 00:30 in Colombo
  const stats = await studentStats(AMAYA, {}, { now: new Date("2026-11-30T19:00:00Z") });
  assert.equal(stats.from, "2026-10-01");
  assert.equal(stats.to, "2026-12-01");
  assert.deepEqual(stats.monthly.map((m) => [m.month, m.total]), [["2026-10", 0], ["2026-11", 1], ["2026-12", 1]]);
  assert.deepEqual(stats.summary, { present: 1, absent: 1, late: 0, excused: 0, total: 2, percentage: 50 });

  const utcDay = await studentStats(AMAYA, { months: "1" }, { now: new Date("2026-11-30T18:00:00Z") }); // 23:30 in Colombo
  assert.equal(utcDay.to, "2026-11-30");
  assert.deepEqual(utcDay.monthly.map((m) => m.month), ["2026-11"]);
});

test("stats access: the linked parent only; checks run before any work", async () => {
  await withServer(async (get) => {
    for (const id of [AMAYA_USER, TEACHER, ADMIN]) {
      const res = await get(STATS, as(id));
      assert.equal(res.status, 403, `${accounts[id].role} on stats`);
      assert.equal(res.body.message, "Access denied");
    }
    assert.equal(lookups, 0, "wrong roles are refused before any student is looked up");
    assert.equal((await get(STATS)).status, 401);
    const notMine = await get(STATS, as(OTHER_PARENT));
    assert.equal(notMine.status, 403, "a parent cannot open another family's child");
    assert.equal(notMine.body.message, "Access denied");
    const badId = await get("/api/parent/children/abc/attendance/stats", as(PARENT));
    assert.equal(badId.status, 400);
    assert.equal(badId.body.message, "Invalid student id.");

    failNext = true;
    const down = await get(STATS, as(PARENT));
    assert.equal(down.status, 500);
    assert.equal(down.body.message, "Server error. Try again later.");
  });
});

test("stats: overall, per month (every month, oldest first) and per class, default 3 months", async () => {
  await withServer(async (get) => {
    const [m1, m2, m3] = monthsUpTo(TODAY, 3);
    const [before] = monthsUpTo(TODAY, 4);
    mark(AMAYA, MATHS, `${m3}-01`, "present");
    mark(AMAYA, SCIENCE, `${m3}-01`, "late");
    mark(AMAYA, MATHS, `${m1}-01`, "absent");
    mark(AMAYA, SCIENCE, `${m1}-15`, "excused");
    mark(AMAYA, MATHS, `${m1}-20`, "present");
    mark(AMAYA, MATHS, `${before}-28`, "present"); // just before the range
    mark(KASUN, MATHS, `${m3}-01`, "absent"); // another family's child

    const res = await get(STATS, as(PARENT));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.student, { id: AMAYA, registrationNumber: "EDU-2026-0001" });
    assert.equal(res.body.months, 3);
    assert.equal(res.body.from, `${m1}-01`);
    assert.equal(res.body.to, TODAY);
    assert.equal(m3, THIS_MONTH);

    // 2 present + 1 late of 5 = 60%
    assert.deepEqual(res.body.summary, { present: 2, absent: 1, late: 1, excused: 1, total: 5, percentage: 60 });
    assert.deepEqual(res.body.monthly, [
      { month: m1, present: 1, absent: 1, late: 0, excused: 1, total: 3, percentage: 33.3 },
      { month: m2, ...ZERO },
      { month: m3, present: 1, absent: 0, late: 1, excused: 0, total: 2, percentage: 100 },
    ]);
    assert.deepEqual(res.body.classes, [
      { classId: MATHS, className: "Grade 10 Maths", subject: "Maths", present: 2, absent: 1, late: 0, excused: 0, total: 3, percentage: 66.7 },
      { classId: SCIENCE, className: "Grade 10 Science", subject: "Science", present: 0, absent: 0, late: 1, excused: 1, total: 2, percentage: 50 },
    ]);
  });
});

test("stats: ?months= picks 1 to 6 calendar months; anything else is a 400", async () => {
  await withServer(async (get) => {
    const six = monthsUpTo(TODAY, 6);
    six.forEach((month) => mark(AMAYA, ART, `${month}-01`, "present"));

    for (const months of [1, 2, 6]) {
      const res = await get(`${STATS}?months=${months}`, as(PARENT));
      assert.equal(res.status, 200, `months=${months}`);
      assert.equal(res.body.months, months);
      assert.deepEqual(res.body.monthly.map((m) => m.month), six.slice(6 - months));
      assert.equal(res.body.summary.total, months, "one record in each month of the range");
      assert.deepEqual(res.body.classes.map((c) => [c.className, c.total]), [["Art club", months]]);
    }
    for (const bad of ["0", "7", "abc", "2.5", "1&months=2"]) {
      const res = await get(`${STATS}?months=${bad}`, as(PARENT));
      assert.equal(res.status, 400, `months=${bad}`);
      assert.equal(res.body.message, "Choose months from 1 to 6.");
    }
  });
});

test("stats: no records gives zero counts, null percentages and every month listed", async () => {
  await withServer(async (get) => {
    mark(KASUN, MATHS, TODAY, "present");
    const res = await get(STATS, as(PARENT));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.summary, ZERO);
    assert.deepEqual(res.body.monthly, monthsUpTo(TODAY, 3).map((month) => ({ month, ...ZERO })));
    assert.deepEqual(res.body.classes, []);
  });
});

test("stats does not change the existing child list reply", async () => {
  await withServer(async (get) => {
    seed();
    const list = await get(CHILD, as(PARENT));
    assert.equal(list.status, 200);
    assert.deepEqual(Object.keys(list.body), ["student", "from", "to", "summary", "classes", "records"]);
  });
});
