// Run: node --test mobile/tests/parent-app.test.cjs (from repository root).
// The parent's own app (EDU-81): API client for /api/parent (children, results, payments).
// fetch and SecureStore are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, tick, authValue, environment, reply, plain, all, text } = require("./support/screen-harness.cjs");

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
  assert.equal(env.requests[0].options.headers.Authorization, authValue("parent-token"));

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
  all(tree).find((n) => n.props?.accessibilityLabel === "Log out").props.onPress();
  const confirm = env.render(Profile, { user, onLogout: async () => { loggedOut += 1; } });
  assert.equal(loggedOut, 0, "Log out asks first");
  await all(confirm).find((n) => n.props?.accessibilityLabel === "Yes, log out").props.onPress();
  await tick();
  assert.equal(loggedOut, 1);
});

// ---------- Parent Home and tabs (Part 4) ----------
const { deferred } = require("./support/screen-harness.cjs");

const settle = async () => { for (let i = 0; i < 6; i += 1) await tick(); };
const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);
const pressable = (tree, label) => all(tree).find((n) => n.type === "TouchableOpacity" && n.props.accessibilityLabel === label);
const nameOf = (node) => (typeof node?.type === "function" ? node.type.name : node?.type);
const find = (tree, name) => all(tree).find((n) => nameOf(n) === name);
const PARENT = { id: "u1", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test" };
const S2_RESULTS = { student: { id: "s2" }, count: 1, averagePercentage: 90, results: [{ ...RESULTS.results[0], id: "r9", percentage: 90 }] };
const S2_PAYMENTS = { student: { id: "s2" }, count: 1, totalPaid: 1250.5, pendingCount: 0, payments: [{ ...PAYMENTS.payments[1], id: "y9", amount: 1250.5 }] };
const NO_RESULTS = { student: { id: "s1" }, count: 0, averagePercentage: null, results: [] };
const NO_PAYMENTS = { student: { id: "s1" }, count: 0, totalPaid: 0, pendingCount: 0, payments: [] };

// Answers by URL ending; a function is called each time (for deferred or changing answers)
function routes(map) {
  return (url) => {
    const key = Object.keys(map).find((ending) => url.endsWith(ending));
    assert.ok(key, `unexpected request ${url}`);
    const value = map[key];
    return typeof value === "function" ? value() : reply(200, value);
  };
}

function home({ children = [CHILDREN[0]], results = RESULTS, payments = PAYMENTS, locale } = {}) {
  const env = environment({ token: "parent-token" });
  if (locale) env.setLocale(locale);
  env.respond(routes({ "/children": { count: children.length, children }, "/s1/results": results, "/s1/payments": payments,
    "/s2/results": S2_RESULTS, "/s2/payments": S2_PAYMENTS }));
  const Home = env.load("screens/parentApp/ParentHomeScreen.js").default;
  const chosen = [];
  const props = { user: PARENT, selectedChildId: null, onSelectChild: (id) => { chosen.push(id); props.selectedChildId = id; } };
  return { env, Home, props, chosen, show: () => env.render(Home, props) };
}

test("money and date helpers", () => {
  const env = environment();
  const { formatAmount, formatDate } = env.load("screens/parentApp/ParentHomeScreen.js");
  assert.equal(formatAmount(7500), "7,500");
  assert.equal(formatAmount(1250.5), "1,250.50");
  assert.equal(formatAmount(1234567.891), "1,234,567.89");
  assert.equal(formatAmount(0), "0");
  assert.equal(formatDate("2012-04-02T00:00:00.000Z"), "2012-04-02");
  assert.equal(formatDate(null), "");
  assert.equal(formatDate("soon"), "");
});

test("parent home: loading placeholders, then greeting, child details and four real summary cards", async () => {
  const { env, show } = home();
  let tree = show();
  assert.match(text(tree), /Good (morning|afternoon|evening), Kamala Silva/);
  assert.ok(labelled(tree, "Loading your child's details..."), "child placeholder");
  assert.ok(labelled(tree, "Loading summary..."), "card placeholders");
  assert.doesNotMatch(text(tree), /Quiz average/);

  await settle(); tree = show(); await settle(); tree = show();
  assert.deepEqual(env.requests.map((r) => r.url), [API, `${API}/s1/results`, `${API}/s1/payments`]);
  assert.ok(env.requests.every((r) => r.options.headers.Authorization === authValue("parent-token")));
  const shown = text(tree);
  assert.match(shown, /1 linked child/);
  assert.match(shown, /Nethmi Silva/);
  assert.match(shown, /ET-2026-0001/);
  assert.match(shown, /2012-04-02/);
  assert.match(shown, /nethmi@example\.test/);
  assert.equal(labelled(tree, "Choose a child"), undefined);
  assert.doesNotMatch(shown, /Choose a child/, "no selector for one child");
  assert.equal(labelled(tree, "Loading summary..."), undefined);

  for (const label of ["Quiz average: 72.5%", "Quizzes taken: 2", "Total paid: Rs. 7,500", "Pending payments: 1"]) {
    assert.ok(labelled(tree, label), label);
  }
  // Pending payments are highlighted; the cards are not buttons (quiz and payment pages are EDU-83/84)
  const pending = labelled(tree, "Pending payments: 1");
  assert.equal(all(pending).find((n) => n.type === "Text").props.style[1].color, "#9A5B00");
  assert.equal(all(tree).filter((n) => n.type === "TouchableOpacity").length, 0, "nothing to tap on a one-child home");
});

test("parent home: no quizzes and no payments show friendly messages, not 0% or Rs. 0", async () => {
  const { show } = home({ results: NO_RESULTS, payments: NO_PAYMENTS });
  show(); await settle(); show(); await settle();
  const tree = show();
  assert.ok(labelled(tree, "Quiz average: No quizzes yet"));
  assert.ok(labelled(tree, "Total paid: No payments yet"));
  assert.ok(labelled(tree, "Quizzes taken: 0"));
  assert.ok(labelled(tree, "Pending payments: 0"));
  assert.doesNotMatch(text(tree), /0%|Rs\. 0|null|NaN|undefined/);
});

test("parent home: no linked child asks the parent to contact the teacher", async () => {
  const { env, show } = home({ children: [] });
  show(); await settle();
  let tree = show(); await settle(); tree = show();
  assert.match(text(tree), /No child linked yet/);
  assert.match(text(tree), /contact your child's teacher/);
  assert.doesNotMatch(text(tree), /Quiz average|Summary|linked child/);
  assert.equal(env.requests.length, 1, "no summary requests without a child");

  // "Check again" really asks the server again
  env.respond(routes({ "/children": { count: 1, children: [CHILDREN[0]] }, "/s1/results": RESULTS, "/s1/payments": PAYMENTS }));
  pressable(tree, "Check again").props.onPress();
  await settle(); tree = show(); await settle(); tree = show();
  assert.equal(env.requests[1].url, API);
  assert.ok(labelled(tree, "Quiz average: 72.5%"));
});

test("parent home: errors show Retry for the children and for one child's summary", async () => {
  const env = environment({ token: "parent-token" });
  let childrenAnswer = () => reply(500, { message: "Server error. Try again later." });
  let summaryAnswer = () => reply(403, { message: "Access denied" });
  env.respond(routes({ "/children": () => childrenAnswer(), "/s1/results": () => summaryAnswer(), "/s1/payments": PAYMENTS }));
  const Home = env.load("screens/parentApp/ParentHomeScreen.js").default;
  const props = { user: PARENT, selectedChildId: null, onSelectChild() {} };
  env.render(Home, props); await settle();
  let tree = env.render(Home, props);
  assert.match(text(tree), /Could not load your children/);
  assert.match(text(tree), /Server error/);

  childrenAnswer = () => reply(200, { count: 1, children: [CHILDREN[0]] });
  pressable(tree, "Retry").props.onPress();
  await settle(); tree = env.render(Home, props); await settle(); tree = env.render(Home, props);
  assert.match(text(tree), /Nethmi Silva/, "child details stay visible");
  assert.match(text(tree), /Could not load this child's summary/);
  assert.match(text(tree), /Access denied/);

  summaryAnswer = () => reply(200, RESULTS);
  const before = env.requests.length;
  pressable(tree, "Retry").props.onPress();
  await settle(); tree = env.render(Home, props);
  assert.deepEqual(env.requests.slice(before).map((r) => r.url).sort(), [`${API}/s1/payments`, `${API}/s1/results`]);
  assert.ok(labelled(tree, "Quiz average: 72.5%"));
  assert.doesNotMatch(text(tree), /Could not load/);
});

test("parent home: several children get a selector, and an old child's late answer is ignored", async () => {
  const env = environment({ token: "parent-token" });
  const slowResults = deferred(), slowPayments = deferred();
  env.respond(routes({ "/children": { count: 2, children: CHILDREN }, "/s1/results": () => slowResults.promise,
    "/s1/payments": () => slowPayments.promise, "/s2/results": S2_RESULTS, "/s2/payments": S2_PAYMENTS }));
  const Home = env.load("screens/parentApp/ParentHomeScreen.js").default;
  const chosen = [];
  const props = { user: PARENT, selectedChildId: null, onSelectChild: (id) => chosen.push(id) };
  env.render(Home, props); await settle();
  let tree = env.render(Home, props); await settle(); tree = env.render(Home, props);

  // First child is chosen by default, its summary is still loading
  assert.match(text(tree), /2 linked children/);
  assert.match(text(tree), /Choose a child/);
  assert.equal(pressable(tree, "Nethmi Silva").props.accessibilityState.selected, true);
  assert.equal(pressable(tree, "Kavin Silva").props.accessibilityState.selected, false);
  assert.ok(labelled(tree, "Loading summary..."));

  pressable(tree, "Kavin Silva").props.onPress();
  assert.deepEqual(chosen, ["s2"]);
  props.selectedChildId = "s2";
  tree = env.render(Home, props); await settle(); tree = env.render(Home, props);
  assert.equal(pressable(tree, "Kavin Silva").props.accessibilityState.selected, true);
  assert.match(text(tree), /ET-2026-0002/);
  assert.doesNotMatch(text(tree), /2012-04-02|nethmi@/, "only the chosen child's details");
  assert.ok(labelled(tree, "Quiz average: 90%"));
  assert.ok(labelled(tree, "Total paid: Rs. 1,250.50"));

  // Nethmi's answers arrive late: they must not replace Kavin's numbers
  slowResults.resolve(reply(200, RESULTS));
  slowPayments.resolve(reply(200, PAYMENTS));
  await settle(); tree = env.render(Home, props);
  assert.ok(labelled(tree, "Quiz average: 90%"));
  assert.equal(labelled(tree, "Quiz average: 72.5%"), undefined);

  // A child who is no longer linked falls back to the first child
  props.selectedChildId = "gone";
  tree = env.render(Home, props);
  assert.equal(pressable(tree, "Nethmi Silva").props.accessibilityState.selected, true);
});

test("parent home: pull to refresh reloads, and a failed refresh keeps the numbers", async () => {
  const env = environment({ token: "parent-token" });
  let paid = 7500, fail = false;
  env.respond((url) => {
    if (fail) return reply(503, { message: "Server is busy." });
    if (url.endsWith("/children")) return reply(200, { count: 1, children: [CHILDREN[0]] });
    if (url.endsWith("/results")) return reply(200, RESULTS);
    return reply(200, { ...PAYMENTS, totalPaid: paid });
  });
  const Home = env.load("screens/parentApp/ParentHomeScreen.js").default;
  const props = { user: PARENT, selectedChildId: null, onSelectChild() {} };
  env.render(Home, props); await settle();
  let tree = env.render(Home, props); await settle(); tree = env.render(Home, props);
  assert.ok(labelled(tree, "Total paid: Rs. 7,500"));

  paid = 10000;
  const count = env.requests.length;
  const refreshing = tree.props.refreshControl.props.onRefresh();
  tree = env.render(Home, props);
  assert.equal(tree.props.refreshControl.props.refreshing, true);
  assert.ok(labelled(tree, "Total paid: Rs. 7,500"), "no placeholders while refreshing");
  await refreshing; tree = env.render(Home, props);
  assert.equal(env.requests.length, count + 3, "children, results and payments again");
  assert.ok(labelled(tree, "Total paid: Rs. 10,000"));
  assert.equal(tree.props.refreshControl.props.refreshing, false);

  fail = true;
  await tree.props.refreshControl.props.onRefresh();
  tree = env.render(Home, props);
  assert.ok(labelled(tree, "Total paid: Rs. 10,000"));
  assert.match(text(tree), /Nethmi Silva/);
  assert.match(text(tree), /Could not load your children/);
  assert.match(text(tree), /Server is busy/);
});

test("ParentAppArea: Home, Attendance and Profile tabs through page state, keeping the chosen child", () => {
  const env = environment({ token: "parent-token" });
  const area = env.load("screens/parentApp/ParentAppArea.js");
  assert.deepEqual(plain(area.PARENT_APP_PAGES), ["dashboard", "parentAttendance", "parentProfile"]);
  assert.deepEqual(plain(area.PARENT_TABS.map((tab) => tab.icon)), ["home", "calendar", "person-circle"]);
  let page = "dashboard";
  const logOut = async () => {};
  const show = () => env.render(area.default, { page, user: PARENT, onNavigate: (next) => { page = next; }, onLogout: logOut });
  const tabs = (tree) => all(tree).filter((n) => n.props?.accessibilityRole === "tab");

  let tree = show();
  assert.deepEqual(tabs(tree).map((n) => [n.props.accessibilityLabel, n.props.accessibilityState.selected]),
    [["Home", true], ["Attendance", false], ["Profile", false]]);
  const homeScreen = find(tree, "ParentHomeScreen");
  assert.equal(homeScreen.props.user, PARENT);
  homeScreen.props.onSelectChild("s2");

  tabs(tree)[1].props.onPress();
  assert.equal(page, "parentAttendance");
  tree = show();
  const attendance = find(tree, "ParentAttendanceScreen");
  assert.equal(attendance.props.selectedChildId, "s2", "the same child as on Home");
  assert.equal(find(tree, "ParentHomeScreen"), undefined);
  assert.equal(tabs(tree)[1].props.accessibilityState.selected, true);
  attendance.props.onSelectChild("s1");

  tabs(tree)[2].props.onPress();
  assert.equal(page, "parentProfile");
  tree = show();
  const profile = find(tree, "AdminProfileScreen");
  assert.equal(profile.props.user, PARENT);
  assert.equal(profile.props.onLogout, logOut);
  assert.equal(tabs(tree)[2].props.accessibilityState.selected, true);

  tabs(tree)[0].props.onPress();
  assert.equal(page, "dashboard");
  assert.equal(find(show(), "ParentHomeScreen").props.selectedChildId, "s1", "the child chosen on Attendance, also after Profile");
});

test("parent home switches to Sinhala text", async () => {
  const { env, show } = home({ locale: "si", results: NO_RESULTS, payments: NO_PAYMENTS });
  const tr = env.load("localization/i18n.js").createI18n("si");
  show(); await settle(); show(); await settle();
  const tree = show();
  for (const key of ["parentHome.heroSubtitle", "parentHome.childDetails", "parentHome.noQuizzes", "parentHome.noPayments", "roles.parent"]) {
    assert.ok(text(tree).includes(tr.t(key)), key);
  }
  assert.ok(labelled(tree, `${tr.t("parentHome.quizAverage")}: ${tr.t("parentHome.noQuizzes")}`));
  assert.equal(tr.t("parentHome.money", { amount: "7,500" }), "රු. 7,500");
});
