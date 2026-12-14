// Run: node --test backend/tests/seed-demo-attendance.test.cjs (from repository root). No database needed.
// The demo attendance script (backend/scripts/seed-demo-attendance.js): arguments, Sri Lanka weekdays,
// the status mix, upserts without duplicates, and clear messages that change nothing.
// The database calls are replaced with a small in-memory store; .env is never loaded here.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Student = require("../models/Student");
const Class = require("../models/Class");
const Attendance = require("../models/Attendance");
const script = require("../scripts/seed-demo-attendance");
const pkg = require("../package.json");

const newId = () => new mongoose.Types.ObjectId().toString();
const STUDENT = newId(), LONELY = newId(), TEACHER_A = newId(), TEACHER_B = newId();
const MATHS = newId(), SCIENCE = newId(), OLD = newId();
// Monday 14 December 2026, 01:30 in Colombo (still Sunday 13 December in UTC)
const NOW = new Date("2026-12-13T20:00:00Z");

let students, classes, records, writes;
function reset() {
  students = [
    { _id: STUDENT, registrationNumber: "EDU-2026-0001" },
    { _id: LONELY, registrationNumber: "EDU-2026-0009" },
  ];
  classes = [
    { _id: MATHS, name: "Grade 10 Maths", teacherId: TEACHER_A, studentIds: [STUDENT], isActive: true },
    { _id: SCIENCE, name: "Grade 10 Science", teacherId: TEACHER_B, studentIds: [STUDENT], isActive: true },
    { _id: OLD, name: "Old class", teacherId: TEACHER_A, studentIds: [STUDENT, LONELY], isActive: false },
  ];
  records = [];
  writes = 0;
}
const select = (value) => ({ select: async () => value });
Student.findOne = (filter) => select(students.find((s) => s.registrationNumber === filter.registrationNumber) || null);
Class.find = (filter) => select(classes.filter((c) =>
  c.studentIds.map(String).includes(String(filter.studentIds)) && c.isActive === filter.isActive));
const same = (a, b) => String(a.classId) === String(b.classId) && String(a.studentId) === String(b.studentId) && a.date === b.date;
Attendance.bulkWrite = async (ops, options) => {
  writes += 1;
  assert.equal(options.ordered, false);
  let upsertedCount = 0, modifiedCount = 0;
  for (const { updateOne } of ops) {
    assert.equal(updateOne.upsert, true, "every record is an upsert");
    const found = records.find((r) => same(r, updateOne.filter));
    const next = { ...(found || updateOne.filter), ...updateOne.update.$set };
    for (const key of Object.keys(updateOne.update.$unset || {})) delete next[key];
    if (!found) { records.push(next); upsertedCount += 1; continue; }
    if (JSON.stringify(next) !== JSON.stringify(found)) {
      // Replace the stored copy, so $unset really removes a field
      for (const key of Object.keys(found)) delete found[key];
      Object.assign(found, next);
      modifiedCount += 1;
    }
  }
  return { upsertedCount, modifiedCount };
};

test("arguments: registration number (any case), days 1 to 92 with 60 by default", () => {
  assert.deepEqual(script.parseArgs([" edu-2026-0001 "]), { registrationNumber: "EDU-2026-0001", days: 60 });
  assert.deepEqual(script.parseArgs(["EDU-2026-0001", "92"]), { registrationNumber: "EDU-2026-0001", days: 92 });
  assert.deepEqual(script.parseArgs(["EDU-2026-0001", "1"]).days, 1);
  for (const bad of ["0", "93", "abc", "1.5", "-5", ""]) {
    assert.match(script.parseArgs(["EDU-2026-0001", bad]).error, /days must be a whole number from 1 to 92/, bad);
  }
  assert.match(script.parseArgs([]).error, /^Usage: node scripts\/seed-demo-attendance\.js <registrationNumber> \[days\]/);
  assert.equal(pkg.scripts["seed:attendance"], "node scripts/seed-demo-attendance.js");
});

test("weekdays: Monday to Friday of the last N days up to today in Sri Lanka, never a future day", () => {
  // 8 to 14 December: Saturday 12 and Sunday 13 are left out; today (Monday 14 in Colombo) is included
  assert.deepEqual(script.weekdaysBack(7, NOW), ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"]);
  // 23:59 on Sunday in Colombo: one day back is only a Sunday
  assert.deepEqual(script.weekdaysBack(1, new Date("2026-12-13T18:29:00Z")), []);
  const sixty = script.weekdaysBack(60, NOW);
  assert.equal(sixty.length, 42, "60 days from 16 October hold 42 weekdays");
  assert.equal(sixty[0], "2026-10-16");
  assert.equal(sixty.at(-1), "2026-12-14");
  assert.ok(sixty.every((day) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())));
  assert.deepEqual([...sixty].sort(), sixty, "oldest first, no repeats");
  assert.equal(new Set(sixty).size, sixty.length);
});

test("status mix: mostly present, some late, a few absent, rarely excused, and the same on every run", () => {
  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (let i = 0; i < 4000; i += 1) counts[script.demoStatus(STUDENT, MATHS, `day-${i}`)] += 1;
  assert.ok(counts.present / 4000 > 0.75 && counts.present / 4000 < 0.85, `present ${counts.present}`);
  assert.ok(counts.late / 4000 > 0.07 && counts.late / 4000 < 0.13, `late ${counts.late}`);
  assert.ok(counts.absent / 4000 > 0.04 && counts.absent / 4000 < 0.10, `absent ${counts.absent}`);
  assert.ok(counts.excused > 0 && counts.excused < counts.absent, `excused ${counts.excused}`);
  assert.equal(script.demoStatus(STUDENT, MATHS, "2026-12-14"), script.demoStatus(STUDENT, MATHS, "2026-12-14"));
});

test("seeding: one record per active class and weekday, marked by the class teacher; a rerun adds nothing", async () => {
  reset();
  // A real mark that differs from the demo status is updated, not duplicated
  const day = "2026-12-11";
  const demo = script.demoStatus(STUDENT, MATHS, day);
  records.push({ classId: MATHS, studentId: STUDENT, date: day, status: demo === "absent" ? "present" : "absent",
    markedBy: TEACHER_A, method: "qr", note: "Old note" });

  const first = await script.seedDemoAttendance({ registrationNumber: "EDU-2026-0001", days: 7 }, { now: NOW });
  assert.deepEqual(first, { registrationNumber: "EDU-2026-0001", classes: ["Grade 10 Maths", "Grade 10 Science"],
    from: "2026-12-08", to: "2026-12-14", weekdays: 5, records: 10, created: 9, updated: 1, unchanged: 0 });
  assert.equal(records.length, 10);
  assert.ok(records.every((r) => String(r.classId) !== OLD), "inactive classes are skipped");
  for (const r of records) {
    assert.equal(String(r.markedBy), String(String(r.classId) === MATHS ? TEACHER_A : TEACHER_B));
    assert.equal(r.method, "manual");
    assert.equal(r.status, script.demoStatus(STUDENT, String(r.classId), r.date));
    assert.equal(r.note, undefined);
  }

  const again = await script.seedDemoAttendance({ registrationNumber: "EDU-2026-0001", days: 7 }, { now: NOW });
  assert.deepEqual([again.created, again.updated, again.unchanged], [0, 0, 10]);
  assert.equal(records.length, 10, "no duplicates");
});

test("not found or not in an active class: a clear message and nothing is written", async () => {
  reset();
  const missing = await script.seedDemoAttendance({ registrationNumber: "EDU-2026-0404", days: 60 }, { now: NOW });
  assert.equal(missing.error, "No student with registration number EDU-2026-0404. Nothing was changed.");
  const lonely = await script.seedDemoAttendance({ registrationNumber: "EDU-2026-0009", days: 60 }, { now: NOW });
  assert.equal(lonely.error, "EDU-2026-0009 is not enrolled in any active class. Nothing was changed.");
  assert.equal(writes, 0);
  assert.equal(records.length, 0);
});

test("main: connects only with good arguments and a URI, prints a summary, and always disconnects", async () => {
  const saved = process.env.MONGODB_URI;
  const run = async (args, uri) => {
    if (uri === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = uri;
    const calls = [], out = [], err = [];
    const code = await script.main(args, {
      log: (m) => out.push(m), logError: (m) => err.push(m), now: NOW,
      loadEnv: () => calls.push("loadEnv"), connect: async (u) => calls.push(["connect", u]), disconnect: async () => calls.push("disconnect"),
    });
    return { code, calls, out: out.join("\n"), err: err.join("\n") };
  };
  try {
    reset();
    const bad = await run(["EDU-2026-0001", "100"], "mongodb://test.invalid/demo");
    assert.equal(bad.code, 1);
    assert.match(bad.err, /days must be/);
    assert.deepEqual(bad.calls, [], "bad arguments: no .env and no connection");

    const noUri = await run(["EDU-2026-0001"], undefined);
    assert.equal(noUri.code, 1);
    assert.match(noUri.err, /MONGODB_URI is not set/);
    assert.deepEqual(noUri.calls, ["loadEnv"]);

    const missing = await run(["EDU-2026-0404"], "mongodb://test.invalid/demo");
    assert.equal(missing.code, 1);
    assert.match(missing.err, /Nothing was changed/);
    assert.deepEqual(missing.calls, ["loadEnv", ["connect", "mongodb://test.invalid/demo"], "disconnect"]);

    const ok = await run(["edu-2026-0001", "7"], "mongodb://test.invalid/demo");
    assert.equal(ok.code, 0);
    assert.equal(ok.out, [
      "Demo attendance for EDU-2026-0001",
      "Classes (2): Grade 10 Maths, Grade 10 Science",
      "Weekdays: 5 (2026-12-08 to 2026-12-14, Sri Lanka time)",
      "Records: 10 - created 10, updated 0, unchanged 0",
    ].join("\n"));
    assert.equal(ok.calls.at(-1), "disconnect");
  } finally {
    if (saved === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = saved;
  }
});
