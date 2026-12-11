// Run: node --test backend/tests/admin-students.test.cjs (from repository root). No database or server needed.
// /api/students for teachers and admins: list, view, register and issue activation codes.
// The real requireAuth/requireRole and the real students router run; the database calls
// are replaced with a small in-memory store.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

// A fresh secret for every run, so no real secret is written in this file
process.env.JWT_SECRET = crypto.randomBytes(24).toString("hex");

const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Student = require("../models/Student");
const Counter = require("../models/Counter");
const { codeDigest } = require("../routes/studentActivation");
const students = require("../routes/students");

// Hashing a random password is slow and not what these tests check
bcrypt.hash = async () => "hashed";

const newId = () => new mongoose.Types.ObjectId().toString();
const ADMIN = newId(), TEACHER = newId(), OTHER_TEACHER = newId(), PARENT = newId(), STUDENT = newId(), GONE = newId();
const accounts = {
  [ADMIN]: { role: "admin", isActive: true },
  [TEACHER]: { role: "teacher", isActive: true },
  [OTHER_TEACHER]: { role: "teacher", isActive: true },
  [PARENT]: { role: "parent", isActive: true },
  [STUDENT]: { role: "student", isActive: true },
  [GONE]: { role: "admin", isActive: false },
};

// ---------- In-memory store ----------
let users, studentRows, seq, updates;
function reset() {
  users = new Map();
  studentRows = [];
  seq = 0;
  updates = [];
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const userOf = (row) => users.get(String(row.userId)) || null;
const populated = (row) => ({ ...row, userId: userOf(row) });

// requireAuth looks the account up on every request
User.findById = (id) => ({ select: async () => accounts[id] || null });
User.exists = async (filter) => {
  if (filter.email) return [...users.values()].some((u) => u.email === filter.email) || null;
  return accounts[filter._id]?.role === filter.role ? { _id: filter._id } : null;
};
User.create = async (doc) => {
  const id = newId();
  const user = { ...doc, _id: id, id, studentActivation: { ...doc.studentActivation, teacherId: String(doc.studentActivation.teacherId) } };
  users.set(id, user);
  return user;
};
User.deleteOne = async ({ _id }) => { users.delete(String(_id)); };
User.updateOne = async (filter, update) => {
  updates.push(plain(filter));
  const user = users.get(String(filter._id));
  const a = user?.studentActivation;
  const matches = user && user.role === filter.role && a &&
    filter["studentActivation.status"].$in.includes(a.status) &&
    (!("studentActivation.teacherId" in filter) || String(a.teacherId) === String(filter["studentActivation.teacherId"]));
  if (!matches) return { modifiedCount: 0 };
  a.status = update.$set["studentActivation.status"];
  a.codeDigest = update.$set["studentActivation.codeDigest"];
  a.expiresAt = update.$set["studentActivation.expiresAt"];
  return { modifiedCount: 1 };
};
Counter.findOneAndUpdate = async () => ({ seq: ++seq });
Student.create = async (doc) => {
  const id = newId();
  const row = { ...doc, _id: id, id, userId: String(doc.userId) };
  studentRows.push(row);
  return row;
};
Student.find = () => ({
  populate: () => ({ sort: () => ({ limit: async () => [...studentRows].reverse().map(populated) }) }),
});
Student.findById = (id) => {
  const row = studentRows.find((s) => s.id === String(id));
  return { select: async () => row || null, populate: async () => (row ? populated(row) : null) };
};

// A student added straight to the store, registered by "teacherId", in the given state
function seedStudent(teacherId, status, name) {
  const userId = newId(), id = newId();
  users.set(userId, { _id: userId, id: userId, name, role: "student", email: undefined,
    studentActivation: { teacherId, status } });
  const row = { _id: id, id, userId, registrationNumber: `EDU-2026-${String(++seq).padStart(4, "0")}` };
  studentRows.push(row);
  return row;
}

// ---------- HTTP helpers ----------
const tokenFor = (id) => jwt.sign({ sub: id, role: accounts[id].role }, process.env.JWT_SECRET, { expiresIn: "5m" });
// Builds the header at run time, so no complete header text is written in this file
const authHeader = (token) => ({ Authorization: ["Bearer", token].join(" ") });
const as = (id) => authHeader(tokenFor(id));
// A value for the "password" field, built so no password is written in this file
const fakePassword = () => "x".repeat(10);

async function withServer(run) {
  reset();
  const app = express();
  app.use(express.json());
  app.use("/api/students", students);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}/api/students`;
  const call = async (method, path, headers = {}, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
  };
  try {
    await run(call);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

const CODE_SHAPE = /^[A-Za-z0-9_-]{22}$/;
const DAY = 24 * 60 * 60 * 1000;

// ---------- Tests ----------

test("parents, students, deactivated and signed-out users cannot use student management", async () => {
  await withServer(async (call) => {
    const row = seedStudent(TEACHER, "pending", "Kasun");
    const before = plain([...users.values()]);
    const routes = [["GET", "/"], ["GET", `/${row.id}`], ["POST", "/"], ["POST", `/${row.id}/approval`]];
    for (const [method, path] of routes) {
      const body = method === "POST" && path === "/" ? { name: "Someone" } : undefined;
      for (const id of [PARENT, STUDENT]) {
        const res = await call(method, path, as(id), body);
        assert.equal(res.status, 403, `${accounts[id].role} ${method} ${path}`);
        assert.equal(res.body.message, "Access denied");
      }
      assert.equal((await call(method, path, as(GONE), body)).status, 401, `deactivated admin ${method} ${path}`);
      assert.equal((await call(method, path, {}, body)).status, 401, `no token ${method} ${path}`);
    }
    assert.deepEqual(plain([...users.values()]), before, "nothing changed");
    assert.equal(studentRows.length, 1);
    assert.equal(updates.length, 0);
  });
});

test("teacher: registers a student as their own and issues a code only for their own students", async () => {
  await withServer(async (call) => {
    const res = await call("POST", "/", as(TEACHER), { name: " Nimali Perera ", email: "Nimali@Example.test", phone: "0771234567" });
    assert.equal(res.status, 201);
    const mine = res.body.student;
    assert.match(mine.registrationNumber, /^EDU-\d{4}-0001$/);
    assert.equal(mine.name, "Nimali Perera");
    assert.equal(mine.email, "nimali@example.test");
    assert.equal(mine.activationStatus, "pending");
    assert.equal(mine.canApprove, true);
    assert.equal(users.get(mine.userId).studentActivation.teacherId, TEACHER);

    const theirs = seedStudent(OTHER_TEACHER, "pending", "Other class");

    // The list and the detail page work as before: canApprove is true only for their own students
    const list = await call("GET", "/", as(TEACHER));
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.students.map((s) => [s.name, s.canApprove]), [["Other class", false], ["Nimali Perera", true]]);
    assert.equal((await call("GET", `/${theirs.id}`, as(TEACHER))).body.student.canApprove, false);
    assert.equal((await call("GET", `/${mine.id}`, as(TEACHER))).body.student.canApprove, true);

    // Own student: a one-time code
    const ok = await call("POST", `/${mine.id}/approval`, as(TEACHER));
    assert.equal(ok.status, 200);
    assert.match(ok.body.code, CODE_SHAPE);
    assert.equal(ok.cache, "no-store");
    assert.equal(users.get(mine.userId).studentActivation.status, "approved");
    assert.equal(users.get(mine.userId).studentActivation.codeDigest, codeDigest(ok.body.code));
    assert.equal(updates.at(-1)["studentActivation.teacherId"], TEACHER, "the teacher check is still in the query");

    // Another teacher's student: refused, nothing changes
    const refused = await call("POST", `/${theirs.id}/approval`, as(TEACHER));
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, "unavailable");
    assert.equal(users.get(theirs.userId).studentActivation.status, "pending");
    assert.equal(users.get(theirs.userId).studentActivation.codeDigest, undefined);
  });
});

test("admin: registers, lists and views any student, with canApprove for pending and approved", async () => {
  await withServer(async (call) => {
    const res = await call("POST", "/", as(ADMIN), { name: "Amaya Silva", email: "amaya@example.test", dateOfBirth: "2012-05-04", phone: "+94771234567" });
    assert.equal(res.status, 201);
    const added = res.body.student;
    assert.match(added.registrationNumber, /^EDU-\d{4}-0001$/);
    assert.equal(added.activationStatus, "pending");
    assert.equal(added.canApprove, true);
    assert.equal(added.phone, "+94771234567");
    assert.equal(users.get(added.userId).role, "student");
    assert.equal(users.get(added.userId).studentActivation.teacherId, ADMIN, "the admin is recorded as who registered");

    seedStudent(TEACHER, "pending", "Teacher pending");
    seedStudent(OTHER_TEACHER, "approved", "Teacher approved");
    const done = seedStudent(TEACHER, "activated", "Already active");

    const list = await call("GET", "/", as(ADMIN));
    assert.equal(list.status, 200);
    assert.equal(list.body.count, 4);
    assert.deepEqual(list.body.students.map((s) => [s.name, s.activationStatus, s.canApprove]), [
      ["Already active", "activated", false],
      ["Teacher approved", "approved", true],
      ["Teacher pending", "pending", true],
      ["Amaya Silva", "pending", true],
    ]);

    const one = await call("GET", `/${done.id}`, as(ADMIN));
    assert.equal(one.status, 200);
    assert.equal(one.body.student.name, "Already active");
    assert.equal(one.body.student.canApprove, false);
    assert.equal((await call("GET", `/${newId()}`, as(ADMIN))).status, 404);
    assert.equal((await call("GET", "/abc", as(ADMIN))).status, 400);
  });
});

test("admin: the same checks on new students (bad email, password, duplicate email)", async () => {
  await withServer(async (call) => {
    assert.equal((await call("POST", "/", as(ADMIN), { name: "" })).status, 400);
    assert.equal((await call("POST", "/", as(ADMIN), { name: "A", email: "not-an-email" })).status, 400);
    assert.equal((await call("POST", "/", as(ADMIN), { name: "A", phone: "12" })).status, 400);
    assert.equal((await call("POST", "/", as(ADMIN), { name: "A", dateOfBirth: "2999-01-01" })).status, 400);
    const withPassword = await call("POST", "/", as(ADMIN), { name: "A", password: fakePassword() });
    assert.equal(withPassword.status, 400);
    assert.match(withPassword.body.message, /set their password during activation/);
    assert.equal(users.size, 0);

    assert.equal((await call("POST", "/", as(ADMIN), { name: "A", email: "same@example.test" })).status, 201);
    const twice = await call("POST", "/", as(ADMIN), { name: "B", email: "SAME@example.test" });
    assert.equal(twice.status, 409);
    assert.equal(users.size, 1);
  });
});

test("admin: issues a code for any pending or approved student, never for an activated one", async () => {
  await withServer(async (call) => {
    const pending = seedStudent(TEACHER, "pending", "Pending");
    const approved = seedStudent(OTHER_TEACHER, "approved", "Approved");
    const done = seedStudent(TEACHER, "activated", "Activated");

    const started = Date.now();
    const first = await call("POST", `/${pending.id}/approval`, as(ADMIN));
    assert.equal(first.status, 200);
    assert.match(first.body.code, CODE_SHAPE);
    assert.equal(first.cache, "no-store");
    const stored = users.get(pending.userId).studentActivation;
    assert.equal(stored.status, "approved");
    assert.equal(stored.codeDigest, codeDigest(first.body.code), "only a digest of the code is stored");
    assert.equal(stored.teacherId, TEACHER, "who registered the student does not change");
    const expires = new Date(first.body.expiresAt).getTime();
    assert.ok(expires >= started + DAY - 5000 && expires <= Date.now() + DAY, "valid for 24 hours");
    assert.equal("studentActivation.teacherId" in updates.at(-1), false, "admin is not limited to one teacher");

    // Asking again replaces the old code
    const again = await call("POST", `/${pending.id}/approval`, as(ADMIN));
    assert.equal(again.status, 200);
    assert.notEqual(again.body.code, first.body.code);
    assert.equal(users.get(pending.userId).studentActivation.codeDigest, codeDigest(again.body.code));

    assert.equal((await call("POST", `/${approved.id}/approval`, as(ADMIN))).status, 200, "another teacher's approved student");

    const refused = await call("POST", `/${done.id}/approval`, as(ADMIN));
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, "unavailable");
    assert.equal(users.get(done.userId).studentActivation.status, "activated");
    assert.equal(users.get(done.userId).studentActivation.codeDigest, undefined);

    assert.equal((await call("POST", `/${newId()}/approval`, as(ADMIN))).status, 404);
    assert.equal((await call("POST", "/abc/approval", as(ADMIN))).status, 400);
  });
});
