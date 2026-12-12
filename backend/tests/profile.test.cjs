// Run: node --test backend/tests/profile.test.cjs (from repository root). No database or server needed.
// EDU-110 Part 1 (+ EDU-72 change password): /api/profile for the signed-in user.
// The real requireAuth, multer, bcrypt and the real router run; the database calls are
// replaced with a small in-memory store.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

// A fresh secret for every run, so no real secret is written in this file
process.env.JWT_SECRET = crypto.randomBytes(24).toString("hex");

const express = require("express");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const ProfilePhoto = require("../models/ProfilePhoto");
const profile = require("../routes/profile");

const newId = () => new mongoose.Types.ObjectId().toString();
// Test passwords are built, never written out, so secret scanners do not flag them
const fakePassword = (length = 10, char = "x") => char.repeat(length);
const OLD_PASS = fakePassword(10, "o"), NEW_PASS = fakePassword(12, "n");

const ADMIN = newId(), TEACHER = newId(), PARENT = newId(), GONE = newId();
const CREATED = new Date("2026-03-01T04:00:00Z");
let users, photos, children, calls, failNext;
let oldHash;

function reset() {
  users = {
    [ADMIN]: { name: "Sadeepa Admin", email: "admin@example.test", role: "admin", isActive: true },
    [TEACHER]: { name: "Nimal Teacher", email: "nimal@example.test", phone: "0771234567", role: "teacher", isActive: true },
    [PARENT]: { name: "Kamala Parent", role: "parent", isActive: true },
    [GONE]: { name: "Gone", role: "admin", isActive: false },
  };
  for (const [id, u] of Object.entries(users)) Object.assign(u, { _id: id, id, createdAt: CREATED, passwordHash: oldHash });
  photos = [];
  children = [
    { _id: newId(), parentId: PARENT, registrationNumber: "EDU-2026-0009", userId: { name: "Binu" } },
    { _id: newId(), parentId: PARENT, registrationNumber: "EDU-2026-0002", userId: { name: "Amaya" } },
    { _id: newId(), parentId: newId(), registrationNumber: "EDU-2026-0003", userId: { name: "Not theirs" } },
  ].map((c) => ({ ...c, id: c._id }));
  calls = [];
  failNext = false;
}

// A tiny query object: chain select/sort/populate, then await it
function query(run) {
  let order = null;
  const q = {
    select: () => q, populate: () => q,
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
const copy = (doc) => (doc ? { ...doc } : null);
function apply(doc, update) {
  Object.assign(doc, update.$set || {});
  for (const key of Object.keys(update.$unset || {})) delete doc[key];
}

User.findById = (id) => query(() => copy(users[id]));
User.findByIdAndUpdate = (id, update, options) => query(() => {
  calls.push({ kind: "findByIdAndUpdate", update: JSON.parse(JSON.stringify(update)), options });
  if (!users[id]) return null;
  apply(users[id], update);
  return copy(users[id]);
});
User.updateOne = async (filter, update) => {
  calls.push({ kind: "updateOne", filter: String(filter._id) });
  apply(users[String(filter._id)], update);
  return { modifiedCount: 1 };
};
Student.find = (filter) => query(() => children.filter((c) => String(c.parentId) === String(filter.parentId)).map(copy));
ProfilePhoto.findOne = (filter) => query(() => (failNext ? Promise.reject(new Error("database down")) : null) || copy(photos.find((p) => String(p.userId) === String(filter.userId))));
ProfilePhoto.findOneAndUpdate = (filter, update, options) => query(() => {
  calls.push({ kind: "photoSave", options });
  let photo = photos.find((p) => String(p.userId) === String(filter.userId));
  if (!photo) {
    assert.equal(options.upsert, true);
    photo = { userId: String(filter.userId) };
    photos.push(photo);
  }
  Object.assign(photo, update.$set, { updatedAt: new Date() });
  return copy(photo);
});
ProfilePhoto.deleteOne = async (filter) => {
  const before = photos.length;
  photos = photos.filter((p) => String(p.userId) !== String(filter.userId));
  return { deletedCount: before - photos.length };
};

// ---------- HTTP helpers ----------
const tokenFor = (id) => jwt.sign({ sub: id, role: users[id].role }, process.env.JWT_SECRET, { expiresIn: "5m" });
// Builds the header at run time, so no complete header text is written in this file
const authHeader = (token) => ({ Authorization: ["Bearer", token].join(" ") });
const as = (id) => authHeader(tokenFor(id));

async function withServer(run) {
  reset();
  const app = express();
  app.use(express.json());
  app.use("/api/profile", profile);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}/api/profile`;
  const call = async (method, path, headers = {}, body) => {
    const isForm = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      headers: { ...headers, ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    const type = response.headers.get("content-type") || "";
    const result = { status: response.status, headers: response.headers };
    if (type.startsWith("application/json")) result.body = await response.json();
    else result.bytes = Buffer.from(await response.arrayBuffer());
    return result;
  };
  try {
    await run(call);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

// Image bytes: the real file signatures followed by filler
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 9)]);
function photoForm(bytes, { name = "me.jpg", type = "image/jpeg", field = "photo" } = {}) {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type }), name);
  return form;
}

test.before(async () => {
  // Cheaper rounds for the starting password; the route itself must use 12
  oldHash = await bcrypt.hash(OLD_PASS, 4);
});

// ---------- Helpers ----------

test("photoType: reads the real type from the first bytes", () => {
  assert.equal(profile.photoType(JPEG), "image/jpeg");
  assert.equal(profile.photoType(PNG), "image/png");
  assert.equal(profile.photoType(Buffer.from("GIF89a-not-allowed")), null);
  assert.equal(profile.photoType(Buffer.from("just some text, named photo.jpg")), null);
  assert.equal(profile.photoType(Buffer.from([0xff, 0xd8])), null, "too short");
  // Starts like a JPEG but is not one: all three marker bytes must match
  assert.equal(profile.photoType(Buffer.from([0xff, 0xfe, 0x00, 0x41, 0, 0, 0, 0])), null);
  assert.equal(profile.photoType(Buffer.from([0xff, 0xd8, 0x00, 0x41, 0, 0, 0, 0])), null);
  // A PNG with one wrong signature byte
  assert.equal(profile.photoType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x00])), null);
  assert.equal(profile.photoType(undefined), null);
});

// ---------- Access ----------

test("every profile route needs a signed-in, active account", async () => {
  await withServer(async (call) => {
    const routes = [["GET", ""], ["PATCH", "", { name: "X" }], ["PUT", "/photo"], ["DELETE", "/photo"],
      ["GET", `/photo/${ADMIN}`], ["POST", "/password", { currentPassword: OLD_PASS, newPassword: NEW_PASS }]];
    for (const [method, path, body] of routes) {
      assert.equal((await call(method, path, {}, body)).status, 401, `no token ${method} ${path}`);
      assert.equal((await call(method, path, as(GONE), body)).status, 401, `deactivated ${method} ${path}`);
    }
    assert.equal(calls.length, 0);
  });
});

test("database errors give a 500 with a plain message", async () => {
  await withServer(async (call) => {
    const header = as(ADMIN);
    failNext = true;
    // Sign-in still works; the photo lookup inside GET /api/profile fails
    const res = await call("GET", "", header);
    assert.equal(res.status, 500);
    assert.equal(res.body.message, "Server error. Try again later.");
  });
});

// ---------- GET / PATCH ----------

test("GET: my details; parents also get their linked children", async () => {
  await withServer(async (call) => {
    const admin = await call("GET", "", as(ADMIN));
    assert.equal(admin.status, 200);
    assert.deepEqual(admin.body.profile, {
      id: ADMIN, name: "Sadeepa Admin", email: "admin@example.test", phone: null, role: "admin",
      createdAt: CREATED.toISOString(), hasPhoto: false, photoUpdatedAt: null,
    });
    assert.equal("passwordHash" in admin.body.profile, false);

    const teacher = await call("GET", "", as(TEACHER));
    assert.equal(teacher.body.profile.phone, "0771234567");
    assert.equal("children" in teacher.body.profile, false, "only parents get children");

    const parent = await call("GET", "", as(PARENT));
    assert.equal(parent.body.profile.email, null);
    assert.deepEqual(parent.body.profile.children.map((c) => [c.name, c.registrationNumber]),
      [["Amaya", "EDU-2026-0002"], ["Binu", "EDU-2026-0009"]]);
  });
});

test("PATCH: name and phone only, with the usual rules; an empty phone removes it", async () => {
  await withServer(async (call) => {
    const ok = await call("PATCH", "", as(PARENT), { name: "  Kamala Silva ", phone: " +94771234567 " });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.message, "Profile updated.");
    assert.equal(ok.body.profile.name, "Kamala Silva");
    assert.equal(ok.body.profile.phone, "+94771234567");
    assert.equal(ok.body.profile.children.length, 2, "the reply is the full profile");
    assert.deepEqual(calls.at(-1).update, { $set: { name: "Kamala Silva", phone: "+94771234567" } });
    assert.equal(calls.at(-1).options.runValidators, true);

    const removed = await call("PATCH", "", as(TEACHER), { phone: "" });
    assert.equal(removed.body.profile.phone, null);
    assert.deepEqual(calls.at(-1).update, { $unset: { phone: "" } }, "no empty $set is sent");
    assert.equal(users[TEACHER].name, "Nimal Teacher", "the name is untouched");

    const before = JSON.stringify(users);
    const writes = calls.length;
    for (const [body, message] of [
      [{}, "Provide a name or phone to update."],
      [{ name: "  " }, "Name is required (maximum 100 characters)."],
      [{ name: "n".repeat(101) }, "Name is required (maximum 100 characters)."],
      [{ phone: "12345" }, "Please provide a valid phone number."],
      [{ phone: "077 123 4567" }, "Please provide a valid phone number."],
      [{ phone: 771234567 }, "Please provide a valid phone number."],
      [{ role: "admin" }, "Only name and phone can be changed here."],
      [{ name: "OK", email: "new@example.test" }, "Only name and phone can be changed here."],
      [{ isActive: false }, "Only name and phone can be changed here."],
      [{ passwordHash: "x" }, "Only name and phone can be changed here."],
    ]) {
      const res = await call("PATCH", "", as(TEACHER), body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.message, message);
    }
    assert.equal(JSON.stringify(users), before, "nothing changed");
    assert.equal(calls.length, writes);
  });
});

// ---------- Photo ----------

test("photo: JPEG or PNG by content, saved in ProfilePhoto, replaced on a new upload", async () => {
  await withServer(async (call) => {
    // Labelled PNG, but the bytes are a JPEG: the bytes win
    const saved = await call("PUT", "/photo", as(PARENT), photoForm(JPEG, { name: "me.png", type: "image/png" }));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.message, "Photo saved.");
    assert.equal(saved.body.hasPhoto, true);
    assert.ok(saved.body.photoUpdatedAt);
    assert.equal(photos.length, 1);
    assert.equal(photos[0].contentType, "image/jpeg");
    assert.ok(Buffer.from(photos[0].data).equals(JPEG));
    assert.equal(calls.at(-1).options.upsert, true);
    assert.equal(users[PARENT].photo, undefined, "nothing stored on the user");

    const me = await call("GET", "", as(PARENT));
    assert.equal(me.body.profile.hasPhoto, true);
    assert.ok(me.body.profile.photoUpdatedAt);

    const image = await call("GET", `/photo/${PARENT}`, as(PARENT));
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/jpeg");
    assert.equal(image.headers.get("x-content-type-options"), "nosniff");
    assert.match(image.headers.get("cache-control"), /private/);
    assert.ok(image.bytes.equals(JPEG));

    const again = await call("PUT", "/photo", as(PARENT), photoForm(PNG, { name: "new.png", type: "image/png" }));
    assert.equal(again.status, 200);
    assert.equal(photos.length, 1, "one photo per user");
    assert.equal((await call("GET", `/photo/${PARENT}`, as(PARENT))).headers.get("content-type"), "image/png");
  });
});

test("photo: wrong content, too large, missing or wrong field are refused and nothing is saved", async () => {
  await withServer(async (call) => {
    const put = (form) => call("PUT", "/photo", as(TEACHER), form);
    const fake = await put(photoForm(Buffer.from("this is not really an image at all"), { name: "me.jpg", type: "image/jpeg" }));
    assert.equal(fake.status, 400);
    assert.equal(fake.body.message, "Photo must be a JPEG or PNG image.");
    const gif = await put(photoForm(Buffer.from("GIF89a................"), { name: "me.gif", type: "image/gif" }));
    assert.equal(gif.status, 400);

    const big = Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]);
    const tooBig = await put(photoForm(big));
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.body.message, "Photo is too large. Maximum size is 2 MB.");
    const exactly = Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024 - JPEG.length)]);
    assert.equal((await put(photoForm(exactly))).status, 200, "exactly 2 MB is allowed");
    photos = [];

    const wrongField = await put(photoForm(JPEG, { field: "image" }));
    assert.equal(wrongField.status, 400);
    assert.equal(wrongField.body.message, 'Send one photo in the "photo" field.');
    const twoFiles = photoForm(JPEG);
    twoFiles.append("photo", new Blob([PNG], { type: "image/png" }), "b.png");
    assert.equal((await put(twoFiles)).status, 400);
    const none = await call("PUT", "/photo", as(TEACHER), { photo: "x" });
    assert.equal(none.status, 400);
    assert.equal(none.body.message, 'Send one photo in the "photo" field.');
    assert.equal(photos.length, 0);
  });
});

test("photo: only the owner and admins can open it; 404 without one; delete removes it", async () => {
  await withServer(async (call) => {
    await call("PUT", "/photo", as(TEACHER), photoForm(PNG, { type: "image/png", name: "t.png" }));
    assert.equal((await call("GET", `/photo/${TEACHER}`, as(ADMIN))).status, 200, "admin can open any photo");
    const other = await call("GET", `/photo/${TEACHER}`, as(PARENT));
    assert.equal(other.status, 403);
    assert.equal(other.body.message, "Access denied");
    assert.equal((await call("GET", "/photo/abc", as(ADMIN))).status, 400);
    const missing = await call("GET", `/photo/${PARENT}`, as(PARENT));
    assert.equal(missing.status, 404);
    assert.equal(missing.body.message, "No photo.");

    const removed = await call("DELETE", "/photo", as(TEACHER));
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body, { message: "Photo removed.", removed: true, hasPhoto: false });
    assert.equal(photos.length, 0);
    assert.equal((await call("GET", `/photo/${TEACHER}`, as(TEACHER))).status, 404);
    assert.equal((await call("GET", "", as(TEACHER))).body.profile.hasPhoto, false);
    assert.equal((await call("DELETE", "/photo", as(TEACHER))).body.removed, false, "deleting again is harmless");
  });
});

// ---------- Password (EDU-72) ----------

test("password: checks the current one, saves a bcrypt hash (12 rounds) of the new one", async () => {
  await withServer(async (call) => {
    const res = await call("POST", "/password", as(PARENT), { currentPassword: OLD_PASS, newPassword: NEW_PASS });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { message: "Password changed." });
    const hash = users[PARENT].passwordHash;
    assert.notEqual(hash, oldHash);
    assert.equal(bcrypt.getRounds(hash), 12);
    assert.equal(await bcrypt.compare(NEW_PASS, hash), true);
    assert.equal(await bcrypt.compare(OLD_PASS, hash), false);
    assert.equal(users[ADMIN].passwordHash, oldHash, "only my own account");
    assert.equal(JSON.stringify(res.body).includes(NEW_PASS), false, "the password is never sent back");
  });
});

test("password: wrong current, same as old, or a weak new password gives 400 and changes nothing", async () => {
  await withServer(async (call) => {
    const post = (body) => call("POST", "/password", as(TEACHER), body);
    for (const [body, message] of [
      [{ currentPassword: fakePassword(10, "w"), newPassword: NEW_PASS }, "Current password is incorrect."],
      [{ currentPassword: OLD_PASS, newPassword: OLD_PASS }, "New password must be different from the current password."],
      [{ currentPassword: OLD_PASS, newPassword: fakePassword(7) }, "Password must be 8 to 72 characters."],
      [{ currentPassword: OLD_PASS, newPassword: fakePassword(73) }, "Password must be 8 to 72 characters."],
      [{ currentPassword: OLD_PASS, newPassword: "é".repeat(37) }, "Password must be 8 to 72 characters."],
      [{ currentPassword: OLD_PASS }, "Password must be 8 to 72 characters."],
      [{ newPassword: NEW_PASS }, "Enter your current password."],
      [{ currentPassword: "", newPassword: NEW_PASS }, "Enter your current password."],
    ]) {
      const res = await post(body);
      assert.equal(res.status, 400, message);
      assert.equal(res.body.message, message);
    }
    assert.equal(users[TEACHER].passwordHash, oldHash);
    assert.equal(calls.filter((c) => c.kind === "updateOne").length, 0);
    assert.equal((await post({ currentPassword: OLD_PASS, newPassword: fakePassword(72) })).status, 200, "72 is the limit");
  });
});
