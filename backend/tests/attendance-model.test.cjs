// Run: node --test backend/tests/attendance-model.test.cjs (from repository root). No database needed.
// EDU-97 Part 1: the Attendance model rules and the Sri Lanka day helpers.
// Mongoose checks each record with validateSync(), which runs the same rules a save would.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const { ATTENDANCE_STATUSES, ATTENDANCE_METHODS } = require("../models/Attendance");
const { sriLankaDay, isCalendarDay, isFutureDay } = require("../utils/attendanceDates");

const newId = () => new mongoose.Types.ObjectId();
const valid = (fields = {}) => ({
  classId: newId(), studentId: newId(), date: "2026-12-11", status: "present", markedBy: newId(), ...fields,
});
// The validation messages for a record, by field ({} when it is valid)
function problems(fields) {
  const error = new Attendance(fields).validateSync();
  return Object.fromEntries(Object.entries(error?.errors || {}).map(([path, e]) => [path, e.message]));
}

test("a complete record is valid; method defaults to manual and the note is optional", () => {
  assert.deepEqual(problems(valid()), {});
  const record = new Attendance(valid());
  assert.equal(record.method, "manual");
  assert.equal(record.note, undefined);
  assert.deepEqual(problems(valid({ method: "qr", note: "Came with a parent" })), {});
});

test("class, student, date, status and markedBy are required", () => {
  const missing = problems({});
  assert.deepEqual(Object.keys(missing).sort(), ["classId", "date", "markedBy", "status", "studentId"]);
  assert.equal(missing.classId, "Class is required");
  assert.equal(missing.studentId, "Student is required");
  assert.equal(missing.date, "Date is required");
  assert.equal(missing.status, "Status is required");
  assert.equal(missing.markedBy, "Marked by is required");
  assert.match(problems(valid({ classId: "not-an-id" })).classId, /Cast to ObjectId failed/);
});

test("status is present, absent, late or excused; method is manual or qr", () => {
  assert.deepEqual([...ATTENDANCE_STATUSES], ["present", "absent", "late", "excused"]);
  assert.deepEqual([...ATTENDANCE_METHODS], ["manual", "qr"]);
  for (const status of ATTENDANCE_STATUSES) assert.deepEqual(problems(valid({ status })), {}, status);
  for (const status of ["Present", "sick", ""]) {
    assert.ok(problems(valid({ status })).status, `"${status}" is refused`);
  }
  assert.equal(problems(valid({ status: "sick" })).status, "Status must be present, absent, late or excused");
  for (const method of ATTENDANCE_METHODS) assert.deepEqual(problems(valid({ method })), {}, method);
  assert.equal(problems(valid({ method: "face" })).method, "Method must be manual or qr");
});

test("date is the day only, as a real YYYY-MM-DD day", () => {
  for (const date of ["2026-12-11", "2024-02-29", " 2026-01-01 "]) {
    assert.deepEqual(problems(valid({ date })), {}, date);
  }
  assert.equal(new Attendance(valid({ date: " 2026-01-01 " })).date, "2026-01-01", "spaces trimmed");
  for (const date of ["2026-12-11T10:00:00Z", "11/12/2026", "2026-2-1", "2026-02-30", "2025-02-29", "2026-13-01", "yesterday"]) {
    assert.equal(problems(valid({ date })).date, "Date must be a real day in YYYY-MM-DD format", date);
  }
  // A Date object is stored as text, which is not a plain day
  assert.ok(problems(valid({ date: new Date("2026-12-11T00:00:00Z") })).date);
});

test("note: trimmed, at most 200 characters", () => {
  assert.equal(new Attendance(valid({ note: "  Late bus  " })).note, "Late bus");
  assert.deepEqual(problems(valid({ note: "n".repeat(200) })), {});
  assert.equal(problems(valid({ note: "n".repeat(201) })).note, "Note cannot be longer than 200 characters");
});

test("one record per student, per class, per day (unique index), plus a student history index", () => {
  const indexes = Attendance.schema.indexes();
  const unique = indexes.find(([, options]) => options.unique);
  assert.deepEqual(unique[0], { classId: 1, studentId: 1, date: 1 });
  assert.equal(indexes.filter(([, options]) => options.unique).length, 1, "only that one is unique");
  assert.ok(indexes.some(([fields]) => JSON.stringify(fields) === JSON.stringify({ studentId: 1, date: -1 })));
  assert.equal(Attendance.schema.path("classId").options.ref, "Class");
  assert.equal(Attendance.schema.path("studentId").options.ref, "Student");
  assert.equal(Attendance.schema.path("markedBy").options.ref, "User");
  assert.ok(Attendance.schema.path("createdAt") && Attendance.schema.path("updatedAt"), "timestamps");
});

test("Sri Lanka day: the date changes at midnight in Colombo, not at midnight UTC", () => {
  // 18:29 UTC is 23:59 in Sri Lanka; 18:30 UTC is already the next day
  assert.equal(sriLankaDay(new Date("2026-12-10T18:29:59Z")), "2026-12-10");
  assert.equal(sriLankaDay(new Date("2026-12-10T18:30:00Z")), "2026-12-11");
  assert.equal(sriLankaDay(new Date("2026-12-31T20:00:00Z")), "2027-01-01", "across a year");

  const now = new Date("2026-12-10T20:00:00Z"); // 11 December, 01:30 in Sri Lanka
  assert.equal(isFutureDay("2026-12-11", now), false, "today is not in the future");
  assert.equal(isFutureDay("2026-12-10", now), false);
  assert.equal(isFutureDay("2026-12-12", now), true);

  assert.equal(isCalendarDay("2026-12-11"), true);
  for (const bad of ["2026-02-30", "2026-12-1", "", null, 20261211]) assert.equal(isCalendarDay(bad), false, String(bad));
});
