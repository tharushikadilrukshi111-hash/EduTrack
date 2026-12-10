// Run: node --test mobile/tests/parent-app.test.cjs (from repository root).
// The parent's own app (EDU-81): API client for /api/parent (children, results, payments).
// fetch and SecureStore are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, tick, environment, reply, plain, all, text } = require("./support/screen-harness.cjs");

const API = `${API_URL}/api/parent/children`;
const CHILDREN = [
  { id: "s1", name: "Nethmi Silva", email: "nethmi@example.test", registrationNumber: "ET-2026-0001", dateOfBirth: "2012-04-02T00:00:00.000Z" },
  { id: "s2", name: "Kavin Silva", email: null, registrationNumber: "ET-2026-0002", dateOfBirth: null },
];
const RESULTS = {
  student: { id: "s1", registrationNumber: "ET-2026-0001" },
  count: 2,
  averagePercentage: 72.5,
  results: [
    { id: "r1", quizId: "q1", quizTitle: "Algebra", score: 8, totalMarks: 10, percentage: 80, submittedAt: "2026-12-01T08:00:00.000Z" },
    { id: "r2", quizId: "q2", quizTitle: "Geometry", score: 13, totalMarks: 20, percentage: 65, submittedAt: "2026-11-20T08:00:00.000Z" },
  ],
};
const PAYMENTS = {
  student: { id: "s1", registrationNumber: "ET-2026-0001" },
  count: 3,
  totalPaid: 7500,
  pendingCount: 1,
  payments: [
    { id: "y1", className: "Grade 10 Maths", subject: "Maths", amount: 2500, status: "pending", paymentMethod: "cash", paymentDate: "2026-12-05T00:00:00.000Z" },
    { id: "y2", className: "Grade 10 Maths", subject: "Maths", amount: 2500, status: "completed", paymentMethod: "cash", paymentDate: "2026-11-05T00:00:00.000Z" },
    { id: "y3", className: "Grade 10 Science", subject: "Science", amount: 5000, status: "completed", paymentMethod: "card", paymentDate: "2026-11-02T00:00:00.000Z" },
  ],
};

function setup() {
  const env = environment({ token: "parent-token" });
  return { env, api: env.load("api/parentApp.js") };
}

test("getMyChildren sends the parent token and returns the linked children", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, { count: 2, children: CHILDREN }));
  assert.deepEqual(plain(await api.getMyChildren()), CHILDREN);
  assert.equal(env.requests[0].url, API);
  assert.equal(env.requests[0].options.method, undefined, "a plain GET");
  assert.equal(env.requests[0].options.headers.Authorization, "Bearer parent-token");

  // No linked children is a normal answer, not an error
  env.respond(() => reply(200, { count: 0, children: [] }));
  assert.deepEqual(plain(await api.getMyChildren()), []);

  env.respond(() => reply(200, { count: 2 }));
  await assert.rejects(api.getMyChildren(), /Unexpected response/);
});

test("getChildResults returns the average, count and results for that child", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, RESULTS));
  const data = plain(await api.getChildResults("s1"));
  assert.equal(env.requests[0].url, `${API}/s1/results`);
  assert.equal(data.averagePercentage, 72.5);
  assert.equal(data.count, 2);
  assert.deepEqual(data.results, RESULTS.results);

  // No quizzes yet: the average stays null (unknown), it is not turned into 0
  env.respond(() => reply(200, { ...RESULTS, count: 0, averagePercentage: null, results: [] }));
  const empty = plain(await api.getChildResults("s1"));
  assert.equal(empty.averagePercentage, null);
  assert.equal(empty.count, 0);

  // The id is encoded so it cannot change the path
  env.respond(() => reply(200, RESULTS));
  await api.getChildResults("s/1?x");
  assert.equal(env.requests.at(-1).url, `${API}/s%2F1%3Fx/results`);

  for (const bad of [{ ...RESULTS, results: undefined }, { ...RESULTS, averagePercentage: "72" }, { ...RESULTS, averagePercentage: undefined }]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.getChildResults("s1"), /Unexpected response/);
  }
});

test("getChildPayments returns total paid, pending count and the payments", async () => {
  const { env, api } = setup();
  env.respond(() => reply(200, PAYMENTS));
  const data = plain(await api.getChildPayments("s1"));
  assert.equal(env.requests[0].url, `${API}/s1/payments`);
  assert.equal(data.totalPaid, 7500);
  assert.equal(data.pendingCount, 1);
  assert.equal(data.count, 3);
  assert.deepEqual(data.payments, PAYMENTS.payments);

  env.respond(() => reply(200, { ...PAYMENTS, count: 0, totalPaid: 0, pendingCount: 0, payments: [] }));
  assert.deepEqual(plain(await api.getChildPayments("s1")), { count: 0, totalPaid: 0, pendingCount: 0, payments: [] });

  for (const bad of [{ ...PAYMENTS, payments: null }, { ...PAYMENTS, totalPaid: "7500" }, { ...PAYMENTS, pendingCount: undefined }]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.getChildPayments("s1"), /Unexpected response/);
  }
});

test("no child id means no request", async () => {
  const { env, api } = setup();
  for (const id of [undefined, null, ""]) {
    await assert.rejects(api.getChildResults(id), /No child selected/);
    await assert.rejects(api.getChildPayments(id), /No child selected/);
  }
  assert.equal(env.requests.length, 0);
});

test("server errors become readable messages", async () => {
  const { env, api } = setup();
  // Another family's child
  env.respond(() => reply(403, { message: "Access denied" }));
  await assert.rejects(api.getChildResults("s9"), /Access denied/);
  env.respond(() => reply(400, { message: "Invalid student id." }));
  await assert.rejects(api.getChildPayments("bad"), /Invalid student id/);
  env.respond(() => reply(401, {}));
  await assert.rejects(api.getMyChildren(), /Session expired/);
  env.respond(() => ({ ok: false, status: 502, json: async () => { throw new Error("not JSON"); } }));
  await assert.rejects(api.getMyChildren(), /API request failed/);

  const count = env.requests.length;
  env.setToken(null);
  await assert.rejects(api.getMyChildren(), /Please sign in again/);
  assert.equal(env.requests.length, count, "no request without a token");
});

test("profile screen shows the signed-in parent's own role", async () => {
  const env = environment({ token: "parent-token" });
  const Profile = env.load("screens/admin/AdminProfileScreen.js").default;
  let loggedOut = 0;
  const user = { id: "u1", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test" };
  const tree = env.render(Profile, { user, onLogout: async () => { loggedOut += 1; } });
  assert.match(text(tree), /Kamala Silva/);
  assert.match(text(tree), /kamala@example\.test/);
  assert.match(text(tree), /Parent \/ Guardian/);
  assert.doesNotMatch(text(tree), /Administrator/);
  assert.ok(all(tree).some((n) => n.type === "Ionicons" && n.props.name === "people-outline"));
  await all(tree).find((n) => n.props?.accessibilityLabel === "Log out").props.onPress();
  await tick();
  assert.equal(loggedOut, 1);
});
