// Run: node --test mobile/tests/parents.test.cjs (from repository root).
// Parent account management (EDU-82): API client for /api/parents.
// fetch and SecureStore are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, fakePassword, environment, reply, plain, body } = require("./support/screen-harness.cjs");

const API = `${API_URL}/api/parents`;
const TEMP = fakePassword(10, "p");
const kid = (id, registrationNumber) => ({ id, registrationNumber });
const PARENTS = [
  { id: "p1", name: "Kamala Silva", email: "kamala@example.test", children: [kid("s1", "ET-2026-0001")] },
  { id: "p2", name: "Sunil Perera", email: "sunil@example.test", children: [] },
];

function setup() {
  const env = environment({ token: "teacher-token" });
  return { env, api: env.load("api/parents.js") };
}

test("cleanRegistrationNumbers trims, upper-cases and drops blanks and repeats", () => {
  const { api } = setup();
  assert.deepEqual(plain(api.cleanRegistrationNumbers([" et-2026-0001 ", "", "ET-2026-0001", "  ", "et-2026-0002"])),
    ["ET-2026-0001", "ET-2026-0002"]);
  assert.deepEqual(plain(api.cleanRegistrationNumbers(undefined)), []);
  assert.deepEqual(plain(api.cleanRegistrationNumbers([null, 42])), ["42"]);
  assert.equal(api.MAX_CHILDREN_AT_CREATE, 10);
});

test("getParents sends the token and returns the parents with their children", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, { count: 2, parents: PARENTS }));
  const parents = await api.getParents();
  assert.equal(env.requests[0].url, API);
  assert.equal(env.requests[0].options.method, undefined, "a plain GET");
  assert.equal(env.requests[0].options.headers.Authorization, "Bearer teacher-token");
  assert.deepEqual(plain(parents), PARENTS);

  env.respond(() => reply(200, { count: 0 }));
  await assert.rejects(api.getParents(), /Unexpected response/);
});

test("createParent sends cleaned registration numbers and never a password", async () => {
  const { env, api } = setup();
  env.respond(() => reply(201, {
    message: "Parent account created.",
    parent: { id: "p3", name: "Nimali", email: "nimali@example.test" },
    children: [kid("s1", "ET-2026-0001"), kid("s2", "ET-2026-0002")],
    temporaryPassword: TEMP,
  }));
  const data = await api.createParent({
    name: "Nimali",
    email: "nimali@example.test",
    registrationNumbers: [" et-2026-0001", "ET-2026-0002", "et-2026-0001", ""],
    // Even if a caller passes one, it must not be sent: the server makes a one-time password
    password: fakePassword(12, "z"),
  });
  assert.equal(env.requests[0].url, API);
  assert.equal(env.requests[0].options.method, "POST");
  assert.deepEqual(body(env.requests[0]), {
    name: "Nimali",
    email: "nimali@example.test",
    registrationNumbers: ["ET-2026-0001", "ET-2026-0002"],
  });
  assert.equal("password" in body(env.requests[0]), false);
  assert.equal(data.temporaryPassword, TEMP);
  assert.equal(data.children.length, 2);

  await api.createParent({ name: "No Kids", email: "nokids@example.test" });
  assert.deepEqual(body(env.requests[1]).registrationNumbers, []);
});

test("linkChild posts one cleaned registration number and returns the updated children", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, { message: "Student linked.", children: [kid("s1", "ET-2026-0001"), kid("s9", "ET-2026-0009")] }));
  const children = await api.linkChild("p/1", "  et-2026-0009 ");
  assert.equal(env.requests[0].url, `${API}/p%2F1/children`);
  assert.equal(env.requests[0].options.method, "POST");
  assert.deepEqual(body(env.requests[0]), { registrationNumber: "ET-2026-0009" });
  assert.deepEqual(plain(children).map((c) => c.registrationNumber), ["ET-2026-0001", "ET-2026-0009"]);
});

test("unlinkChild sends DELETE for that parent and student and returns the updated children", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, { message: "Student unlinked.", children: [] }));
  const children = await api.unlinkChild("p1", "s/1");
  assert.equal(env.requests[0].url, `${API}/p1/children/s%2F1`);
  assert.equal(env.requests[0].options.method, "DELETE");
  assert.equal(env.requests[0].options.body, undefined);
  assert.deepEqual(plain(children), []);

  env.respond(() => reply(200, { message: "Student unlinked." }));
  await assert.rejects(api.unlinkChild("p1", "s1"), /Unexpected response/);
});

test("server errors become readable messages", async () => {
  const { env, api } = setup();
  env.respond(() => reply(404, { message: "Student not found: ET-2026-0404" }));
  await assert.rejects(api.linkChild("p1", "ET-2026-0404"), /Student not found: ET-2026-0404/);
  env.respond(() => reply(409, { message: "Student ET-2026-0001 is already linked to another parent." }));
  await assert.rejects(api.createParent({ name: "A", email: "a@b.co", registrationNumbers: ["ET-2026-0001"] }),
    /already linked to another parent/);
  env.respond(() => reply(404, { message: "Link not found." }));
  await assert.rejects(api.unlinkChild("p1", "s1"), /Link not found/);
  // Students and parents are not allowed here
  env.respond(() => reply(403, { message: "Forbidden" }));
  await assert.rejects(api.getParents(), /Access denied/);
  env.respond(() => reply(401, {}));
  await assert.rejects(api.getParents(), /Session expired/);
  env.respond(() => ({ ok: false, status: 502, json: () => Promise.reject(new SyntaxError("not json")) }));
  await assert.rejects(api.getParents(), /API request failed/);

  const before = env.requests.length;
  env.setToken(null);
  await assert.rejects(api.getParents(), /Please sign in again/);
  assert.equal(env.requests.length, before, "no request without a token");
});
