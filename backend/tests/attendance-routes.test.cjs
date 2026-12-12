// Run: node --test backend/tests/attendance-routes.test.cjs (from repository root). No database or server needed.
// EDU-97 Part 2: teacher and admin attendance APIs (/api/attendance), and /api/qr/identify,
// which now uses the shared utils/qrIdentify.js. The real requireAuth/requireRole and the
// real routers run; the database calls are replaced with a small in-memory store.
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
const { buildPayload } = require("../utils/qrIdentify");
const attendance = require("../routes/attendance");
const qr = require("../routes/qr");

const newId = () => new mongoose.Types.ObjectId().toString();
const ADMIN = newId(), TEACHER = newId(), OTHER_TEACHER = newId(), PARENT = newId(), STUDENT_USER = newId();
const accounts = {
  [ADMIN]: { role: "admin", isActive: true },
  [TEACHER]: { role: "teacher", isActive: true },
  [OTHER_TEACHER]: { role: "teacher", isActive: true },
  [PARENT]: { role: "parent", isActive: true },
  [STUDENT_USER]: { role: "student", isActive: true },
};

// ---------- Days ----------
const DAY = 86400000;
const TODAY = sriLankaDay();
const dayFrom = (offset) => sriLankaDay(new Date(Date.now() + offset * DAY));

// ---------- In-memory store ----------
const S1 = newId(), S2 = newId(), S3 = newId(), S4 = newId(), LEFT = newId();
const CLASS_A = newId(), CLASS_B = newId(), CLASS_OFF = newId();
const STUDENTS = {
  [S1]: { registrationNumber: "EDU-2026-0001", name: "Amaya Silva" },
  [S2]: { registrationNumber: "EDU-2026-0002", name: "Kasun Perera" },
  [S3]: { registrationNumber: "EDU-2026-0003", name: "Binu Fernando" },
  [S4]: { registrationNumber: "EDU-2026-0004", name: "Other Class" },
  [LEFT]: { registrationNumber: "EDU-2026-0005", name: "Left Class" },
};
let classes, records, writes, failNext;
function reset() {
  classes = {
    [CLASS_A]: { teacherId: TEACHER, studentIds: [S1, S2, S3], isActive: true, name: "Grade 10 Maths", subject: "Maths" },
    [CLASS_B]: { teacherId: OTHER_TEACHER, studentIds: [S4], isActive: true, name: "Grade 9 Science", subject: "Science" },
    [CLASS_OFF]: { teacherId: TEACHER, studentIds: [S1], isActive: false, name: "Old class", subject: "Maths" },
  };
  records = [];
  writes = [];
  failNext = false;
}

// A tiny query object: chain select/sort/populate, then await it
function query(run) {
  let order = null;
  const q = {
    select: () => q,
    populate: () => q,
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
const matches = (record, filter) => Object.entries(filter).every(([key, want]) => {
  const have = record[key];
  if (want && typeof want === "object" && ("$gte" in want || "$lte" in want)) return have >= want.$gte && have <= want.$lte;
  return String(have) === String(want);
});
const studentDoc = (id) => STUDENTS[id] && {
  _id: id, id, registrationNumber: STUDENTS[id].registrationNumber, userId: { name: STUDENTS[id].name, email: undefined },
};

// requireAuth looks the account up on every request
User.findById = (id) => ({ select: async () => accounts[id] || null });
Class.findById = (id) => query(() => {
  if (failNext) throw new Error("database down");
  const c = classes[String(id)];
  return c ? { _id: String(id), id: String(id), ...c } : null;
});
Student.find = (filter) => query(() => filter._id.$in.map(studentDoc).filter(Boolean));
Student.findOne = ({ registrationNumber }) => query(() => {
  const id = Object.keys(STUDENTS).find((key) => STUDENTS[key].registrationNumber === registrationNumber);
  return id ? studentDoc(id) : null;
});
Attendance.find = (filter) => query(() => records.filter((r) => matches(r, filter)).map((r) => ({ ...r })));
// Copies, like documents read from a real database
Attendance.findOne = (filter) => query(() => { const r = records.find((x) => matches(x, filter)); return r ? { ...r } : null; });
function upsert(filter, update) {
  const found = records.find((r) => matches(r, filter));
  const record = found || { _id: newId(), classId: String(filter.classId), studentId: String(filter.studentId), date: filter.date };
  Object.assign(record, update.$set, { updatedAt: new Date().toISOString() });
  for (const key of Object.keys(update.$unset || {})) delete record[key];
  if (!found) records.push(record);
  return found ? "matched" : "upserted";
}
Attendance.bulkWrite = async (ops, options) => {
  writes.push({ kind: "bulkWrite", ops: JSON.parse(JSON.stringify(ops)), options });
  const outcome = ops.map(({ updateOne }) => {
    assert.equal(updateOne.upsert, true, "every mark is an upsert");
    return upsert(updateOne.filter, updateOne.update);
  });
  return { upsertedCount: outcome.filter((o) => o === "upserted").length, matchedCount: outcome.filter((o) => o === "matched").length };
};
Attendance.updateOne = async (filter, update, options) => {
  writes.push({ kind: "updateOne", filter: JSON.parse(JSON.stringify(filter)), options });
  assert.equal(options.upsert, true);
  upsert(filter, update);
  return { acknowledged: true };
};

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
  app.use("/api/qr", qr);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, headers = {}, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    await run(call);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

const A = `/api/attendance/classes/${CLASS_A}`;
const session = (date, list) => ({ date, records: list.map(([studentId, status, note]) => ({ studentId, status, note })) });
const row = (day, id) => day.students.find((s) => s.studentId === id);

// ---------- Access ----------

test("access: own teacher marks and reads, admin only reads, others are refused", async () => {
  await withServer(async (call) => {
    const mark = session(TODAY, [[S1, "present"]]);
    const scan = { registrationNumber: STUDENTS[S1].registrationNumber };
    const routes = [
      ["POST", `${A}/sessions`, mark], ["POST", `${A}/qr`, scan],
      ["GET", `${A}?date=${TODAY}`], ["GET", `${A}/history?from=${TODAY}&to=${TODAY}`],
    ];
    for (const [method, path, body] of routes) {
      for (const id of [PARENT, STUDENT_USER]) {
        const res = await call(method, path, as(id), body);
        assert.equal(res.status, 403, `${accounts[id].role} ${method} ${path}`);
        assert.equal(res.body.message, "Access denied");
      }
      assert.equal((await call(method, path, {}, body)).status, 401, `no token ${method} ${path}`);
      assert.equal((await call(method, path, as(OTHER_TEACHER), body)).status, 403, `another teacher ${method} ${path}`);
    }
    assert.equal(records.length, 0, "nothing written by refused requests");

    // Admin reads any class, but does not mark
    assert.equal((await call("GET", `${A}?date=${TODAY}`, as(ADMIN))).status, 200);
    assert.equal((await call("GET", `${A}/history?from=${TODAY}&to=${TODAY}`, as(ADMIN))).status, 200);
    assert.equal((await call("POST", `${A}/sessions`, as(ADMIN), mark)).status, 403);
    assert.equal((await call("POST", `${A}/qr`, as(ADMIN), scan)).status, 403);

    // The class's own teacher
    assert.equal((await call("GET", `${A}?date=${TODAY}`, as(TEACHER))).status, 200);
    assert.equal((await call("POST", `${A}/sessions`, as(TEACHER), mark)).status, 200);

    // Bad and unknown ids, inactive classes
    assert.equal((await call("GET", "/api/attendance/classes/abc", as(TEACHER))).status, 400);
    const unknown = await call("GET", `/api/attendance/classes/${newId()}`, as(TEACHER));
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.message, "Class not found.");
    const off = `/api/attendance/classes/${CLASS_OFF}`;
    const closed = await call("POST", `${off}/sessions`, as(TEACHER), session(TODAY, [[S1, "present"]]));
    assert.equal(closed.status, 409);
    assert.equal(closed.body.message, "This class is not active.");
    assert.equal((await call("GET", `${off}?date=${TODAY}`, as(TEACHER))).status, 200, "an old class can still be read");
  });
});

test("database errors give a 500 with a plain message", async () => {
  await withServer(async (call) => {
    failNext = true;
    const res = await call("GET", A, as(TEACHER));
    assert.equal(res.status, 500);
    assert.equal(res.body.message, "Server error. Try again later.");
  });
});

// ---------- Marking a whole class ----------

test("sessions: one bulkWrite of upserts; marking again updates instead of adding", async () => {
  await withServer(async (call) => {
    const day = dayFrom(-1);
    const first = await call("POST", `${A}/sessions`, as(TEACHER),
      session(day, [[S1, "present"], [S2, "absent", "  Sick note sent  "]]));
    assert.equal(first.status, 200);
    assert.equal(first.body.message, "Attendance saved.");
    assert.equal(first.body.created, 2);
    assert.equal(first.body.updated, 0);

    const [bulk] = writes;
    assert.equal(bulk.kind, "bulkWrite");
    assert.equal(bulk.ops.length, 2);
    assert.deepEqual(bulk.ops[0].updateOne.filter, { classId: CLASS_A, studentId: S1, date: day });
    assert.deepEqual(bulk.ops[0].updateOne.update.$set, { status: "present", markedBy: TEACHER, method: "manual" });
    assert.equal(bulk.ops[1].updateOne.update.$set.note, "Sick note sent", "note trimmed");

    // The reply is the day view: the third student is listed as not marked
    assert.equal(first.body.date, day);
    assert.deepEqual(first.body.class, { id: CLASS_A, name: "Grade 10 Maths", subject: "Maths" });
    assert.deepEqual(first.body.summary, { present: 1, absent: 1, late: 0, excused: 0, notMarked: 1, total: 3 });
    assert.equal(row(first.body, S3).marked, false);
    assert.equal(row(first.body, S3).status, null);

    // Again for the same day: same records, new status, the old note cleared
    const again = await call("POST", `${A}/sessions`, as(TEACHER), session(day, [[S2, "late"], [S3, "excused"]]));
    assert.equal(again.status, 200);
    assert.equal(again.body.created, 1);
    assert.equal(again.body.updated, 1);
    assert.equal(records.length, 3, "one record per student per day");
    const kasun = records.find((r) => r.studentId === S2);
    assert.equal(kasun.status, "late");
    assert.equal(kasun.note, undefined);
    assert.deepEqual(again.body.summary, { present: 1, absent: 0, late: 1, excused: 1, notMarked: 0, total: 3 });

    // Another day is a separate record
    await call("POST", `${A}/sessions`, as(TEACHER), session(TODAY, [[S1, "absent"]]));
    assert.equal(records.length, 4);
    assert.equal(records.find((r) => r.studentId === S1 && r.date === day).status, "present");
  });
});

test("sessions: the date must be a real day, not in the future (today is fine)", async () => {
  await withServer(async (call) => {
    const post = (date) => call("POST", `${A}/sessions`, as(TEACHER), session(date, [[S1, "present"]]));
    for (const date of [undefined, "", "11/12/2026", "2026-02-30"]) {
      const res = await post(date);
      assert.equal(res.status, 400, String(date));
      assert.equal(res.body.message, "Date must be a real day in YYYY-MM-DD format.");
    }
    const future = await post(dayFrom(1));
    assert.equal(future.status, 400);
    assert.equal(future.body.message, "Date cannot be in the future.");
    assert.equal(writes.length, 0);
    assert.equal((await post(TODAY)).status, 200);
    assert.equal((await post(` ${dayFrom(-3)} `)).status, 200, "spaces around the date are fine");
  });
});

test("sessions: only enrolled students, valid statuses and short notes; nothing saved otherwise", async () => {
  await withServer(async (call) => {
    const post = (list) => call("POST", `${A}/sessions`, as(TEACHER), { date: TODAY, records: list });
    const cases = [
      [undefined, /Provide records/],
      [[], /Provide records/],
      [Array.from({ length: 501 }, () => ({ studentId: S1, status: "present" })), /At most 500 records/],
      [[{ studentId: "abc", status: "present" }], /valid studentId/],
      [[{ studentId: S1, status: "present" }, { studentId: S1, status: "late" }], /more than once/],
      [[{ studentId: S1, status: "sick" }], /Status must be one of: present, absent, late, excused/],
      [[{ studentId: S1, status: "Present" }], /Status must be one of/],
      [[{ studentId: S1, status: "late", note: "n".repeat(201) }], /at most 200 characters/],
      [[{ studentId: S1, status: "late", note: 5 }], /at most 200 characters/],
    ];
    for (const [list, message] of cases) {
      const res = await post(list);
      assert.equal(res.status, 400, String(message));
      assert.match(res.body.message, message);
    }
    const outsider = await post([{ studentId: S1, status: "present" }, { studentId: S4, status: "present" }]);
    assert.equal(outsider.status, 400);
    assert.equal(outsider.body.message, "Only students enrolled in this class can be marked.");
    assert.deepEqual(outsider.body.studentIds, [S4]);
    assert.equal(writes.length, 0, "a list with any problem saves nothing");

    assert.equal((await post([{ studentId: S1, status: "late", note: "n".repeat(200) }])).status, 200);
  });
});

// ---------- QR ----------

test("qr: a scanned code marks the student present today; scanning again keeps one record", async () => {
  await withServer(async (call) => {
    const scan = (body) => call("POST", `${A}/qr`, as(TEACHER), body);
    const payload = buildPayload(STUDENTS[S1].registrationNumber);

    const first = await scan({ qrPayload: payload });
    assert.equal(first.status, 200);
    assert.equal(first.body.message, "Marked present.");
    assert.equal(first.body.date, TODAY);
    assert.equal(first.body.method, "qr");
    assert.equal(first.body.alreadyPresent, false);
    assert.equal(first.body.previousStatus, null);
    assert.deepEqual(first.body.student, { id: S1, registrationNumber: "EDU-2026-0001", name: "Amaya Silva" });
    assert.deepEqual(writes.at(-1).filter, { classId: CLASS_A, studentId: S1, date: TODAY });

    const again = await scan({ qrPayload: payload });
    assert.equal(again.body.alreadyPresent, true);
    assert.equal(records.length, 1);
    assert.deepEqual({ status: records[0].status, method: records[0].method, markedBy: records[0].markedBy },
      { status: "present", method: "qr", markedBy: TEACHER });

    // Marked absent earlier, then arrives: becomes present
    await call("POST", `${A}/sessions`, as(TEACHER), session(TODAY, [[S2, "absent"]]));
    const late = await scan({ qrPayload: buildPayload(STUDENTS[S2].registrationNumber) });
    assert.equal(late.body.previousStatus, "absent");
    assert.equal(records.find((r) => r.studentId === S2).status, "present");

    // A typed registration number works too, recorded as manual
    const typed = await scan({ registrationNumber: " edu-2026-0003 " });
    assert.equal(typed.status, 200);
    assert.equal(typed.body.method, "manual");
    assert.equal(records.length, 3);
  });
});

test("qr: tampered or unknown codes and students from another class are refused", async () => {
  await withServer(async (call) => {
    const scan = (body) => call("POST", `${A}/qr`, as(TEACHER), body);
    const good = buildPayload(STUDENTS[S1].registrationNumber);
    const tampered = good.slice(0, -1) + (good.endsWith("0") ? "1" : "0");
    // Signed for another registration number, then given this student's number
    const swapped = good.replace(STUDENTS[S1].registrationNumber, STUDENTS[S2].registrationNumber);

    for (const qrPayload of [tampered, swapped, "EDUTRACK:EDU-2026-0001", "", 42]) {
      const res = await scan({ qrPayload });
      assert.equal(res.status, 400, String(qrPayload));
      assert.equal(res.body.message, "Invalid or tampered QR code.");
    }
    const none = await scan({});
    assert.equal(none.status, 400);
    assert.equal(none.body.message, "Provide qrPayload or registrationNumber.");
    const unknown = await scan({ registrationNumber: "EDU-2026-9999" });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.message, "Student not found.");
    const outsider = await scan({ qrPayload: buildPayload(STUDENTS[S4].registrationNumber) });
    assert.equal(outsider.status, 400);
    assert.equal(outsider.body.message, "This student is not enrolled in this class.");
    assert.equal(records.length, 0);
  });
});

test("qr.js: POST /api/qr/identify answers exactly as before the move to utils/qrIdentify.js", async () => {
  await withServer(async (call) => {
    const identify = (body, who = TEACHER) => call("POST", "/api/qr/identify", as(who), body);
    const ok = await identify({ qrPayload: buildPayload(STUDENTS[S1].registrationNumber) });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.student.id, S1);
    assert.equal(ok.body.student.name, "Amaya Silva");
    assert.equal((await identify({ registrationNumber: "edu-2026-0002" })).body.student.id, S2);
    const tampered = await identify({ qrPayload: "EDUTRACK:EDU-2026-0001:0000000000000000" });
    assert.deepEqual([tampered.status, tampered.body.message], [400, "Invalid or tampered QR code."]);
    const none = await identify({});
    assert.deepEqual([none.status, none.body.message], [400, "Provide qrPayload or registrationNumber."]);
    const unknown = await identify({ registrationNumber: "NOPE-0000" });
    assert.deepEqual([unknown.status, unknown.body.message], [404, "Student not found."]);
    assert.equal((await identify({ registrationNumber: "x" }, STUDENT_USER)).status, 403);
  });
});

// ---------- Reading ----------

test("class day: every enrolled student with a status or not marked, sorted by name", async () => {
  await withServer(async (call) => {
    const day = dayFrom(-2);
    await call("POST", `${A}/sessions`, as(TEACHER), session(day, [[S2, "late", "Bus"], [S3, "present"]]));
    // A student who was marked and has since left the class
    records.push({ _id: newId(), classId: CLASS_A, studentId: LEFT, date: day, status: "absent", method: "manual" });

    const res = await call("GET", `${A}?date=${day}`, as(ADMIN));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.students.map((s) => [s.name, s.marked, s.status, s.enrolled]), [
      ["Amaya Silva", false, null, true],
      ["Binu Fernando", true, "present", true],
      ["Kasun Perera", true, "late", true],
      ["Left Class", true, "absent", false],
    ]);
    const kasun = row(res.body, S2);
    assert.equal(kasun.registrationNumber, "EDU-2026-0002");
    assert.equal(kasun.note, "Bus");
    assert.equal(kasun.method, "manual");
    assert.ok(kasun.markedAt);
    assert.deepEqual(res.body.summary, { present: 1, absent: 1, late: 1, excused: 0, notMarked: 1, total: 4 });

    // No date means today; a future day can be looked at (all not marked)
    const today = await call("GET", A, as(TEACHER));
    assert.equal(today.body.date, TODAY);
    const ahead = await call("GET", `${A}?date=${dayFrom(5)}`, as(TEACHER));
    assert.equal(ahead.status, 200);
    assert.equal(ahead.body.summary.notMarked, 3);
    const bad = await call("GET", `${A}?date=2026-13-01`, as(TEACHER));
    assert.equal(bad.status, 400);
    assert.equal(bad.body.message, "Date must be a real day in YYYY-MM-DD format.");
  });
});

test("history: records between from and to (both included), at most 92 days", async () => {
  await withServer(async (call) => {
    const d = (n) => dayFrom(-n);
    for (const [n, list] of [[10, [[S1, "present"], [S2, "absent"]]], [5, [[S2, "late"], [S1, "present"]]], [1, [[S3, "excused"]]]]) {
      await call("POST", `${A}/sessions`, as(TEACHER), session(d(n), list));
    }
    // Another class's record never shows up here
    records.push({ _id: newId(), classId: CLASS_B, studentId: S4, date: d(5), status: "present", method: "manual" });

    const res = await call("GET", `${A}/history?from=${d(10)}&to=${d(5)}`, as(TEACHER));
    assert.equal(res.status, 200);
    assert.equal(res.body.from, d(10));
    assert.equal(res.body.to, d(5));
    assert.equal(res.body.count, 4);
    assert.deepEqual(res.body.records.map((r) => [r.date, r.name, r.status]), [
      [d(10), "Amaya Silva", "present"], [d(10), "Kasun Perera", "absent"],
      [d(5), "Amaya Silva", "present"], [d(5), "Kasun Perera", "late"],
    ]);
    assert.equal(res.body.records[0].registrationNumber, "EDU-2026-0001");
    assert.deepEqual(res.body.summary, { present: 2, absent: 1, late: 1, excused: 0 });

    const one = await call("GET", `${A}/history?from=${d(1)}&to=${d(1)}`, as(ADMIN));
    assert.deepEqual(one.body.records.map((r) => r.status), ["excused"]);

    const ask = (from, to) => call("GET", `${A}/history?from=${from}&to=${to}`, as(TEACHER));
    assert.equal((await ask("2026-01-01", "2026-04-02")).status, 200, "92 days");
    const tooLong = await ask("2026-01-01", "2026-04-03");
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.body.message, "Choose a range of at most 92 days.");
    const backwards = await ask(d(1), d(5));
    assert.equal(backwards.status, 400);
    assert.equal(backwards.body.message, "The from date must not be after the to date.");
    for (const path of [`${A}/history`, `${A}/history?from=${d(1)}`, `${A}/history?from=2026-02-30&to=2026-03-01`]) {
      const res2 = await call("GET", path, as(TEACHER));
      assert.equal(res2.status, 400, path);
      assert.equal(res2.body.message, "Provide from and to as real days in YYYY-MM-DD format.");
    }
  });
});
