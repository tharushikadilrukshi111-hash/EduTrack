// Run: node --test mobile/tests/parents.test.cjs (from repository root).
// Parent account management (EDU-82): API client for /api/parents.
// fetch and SecureStore are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, fakePassword, authValue, environment, reply, plain, body } = require("./support/screen-harness.cjs");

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
  assert.equal(env.requests[0].options.headers.Authorization, authValue("teacher-token"));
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

// ---------- Screens (Part 2) ----------
const { tick, deferred, all, text, button, inputs } = require("./support/screen-harness.cjs");

const nameOf = (node) => (typeof node?.type === "function" ? node.type.name : node?.type);
const find = (tree, name) => all(tree).find((n) => nameOf(n) === name);
const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);
const many = (count) => Array.from({ length: count }, (_, i) => ({
  id: `p${i}`, name: `Parent ${i}`, email: `parent${i}@example.test`, children: [],
}));

test("parent list: loading, then cards with linked children, search and selection", async () => {
  const { env } = setup();
  const List = env.load("screens/parents/ParentListScreen.js").default;
  const opened = [], created = [];
  const props = { onBack() {}, onCreate: () => created.push(true), onSelect: (p) => opened.push(p.id) };
  env.respond(() => reply(200, { count: 2, parents: PARENTS }));

  let tree = env.render(List, props);
  assert.match(text(tree), /Loading parents/);
  assert.equal(inputs(tree).length, 0, "no search box while loading");

  await tick(); tree = env.render(List, props);
  assert.equal(env.requests.length, 1);
  assert.match(text(tree), /Kamala Silva/);
  assert.match(text(tree), /ET-2026-0001/);
  assert.match(text(tree), /Showing 2 of 2/);
  assert.ok(button(tree, "Kamala Silva, 1 linked child"));
  assert.ok(button(tree, "Sunil Perera, No linked children"));
  assert.doesNotMatch(text(tree), /newest 100/);

  // Search by a child's registration number, in any case
  inputs(tree)[0].props.onChangeText("et-2026-0001");
  tree = env.render(List, props);
  assert.match(text(tree), /Showing 1 of 2/);
  assert.doesNotMatch(text(tree), /Sunil/);
  inputs(tree)[0].props.onChangeText("nobody");
  tree = env.render(List, props);
  assert.match(text(tree), /No parents match your search/);
  assert.equal(all(tree).filter((n) => n.props?.accessibilityLabel === "Add parent").length, 1, "only the header button while searching");
  button(tree, "Clear").props.onPress();
  tree = env.render(List, props);
  assert.match(text(tree), /Showing 2 of 2/);

  button(tree, "Sunil Perera, No linked children").props.onPress();
  assert.deepEqual(opened, ["p2"]);
  button(tree, "Add parent").props.onPress();
  assert.equal(created.length, 1);
});

test("parent list: error with retry, empty state, and the 100 limit note", async () => {
  const { env } = setup();
  const List = env.load("screens/parents/ParentListScreen.js").default;
  const created = [];
  const props = { onBack() {}, onCreate: () => created.push(true), onSelect() {} };
  env.respond(() => reply(500, { message: "Database is down." }));
  let tree = env.render(List, props);
  await tick(); tree = env.render(List, props);
  assert.match(text(tree), /Could not load parents/);
  assert.match(text(tree), /Database is down/);

  env.respond(() => reply(200, { count: 0, parents: [] }));
  button(tree, "Retry").props.onPress();
  await tick(); tree = env.render(List, props);
  assert.equal(env.requests.length, 2);
  assert.match(text(tree), /No parents yet/);
  assert.equal(inputs(tree).length, 0, "no search box when there is nothing to search");
  const addButtons = all(tree).filter((n) => n.props?.accessibilityLabel === "Add parent");
  assert.equal(addButtons.length, 2, "header and empty state both offer Add parent");
  addButtons[1].props.onPress();
  assert.equal(created.length, 1);

  // A failed pull-to-refresh keeps the list on screen
  env.respond(() => reply(200, { count: 100, parents: many(100) }));
  find(tree, "FlatList").props.onRefresh();
  await tick(); tree = env.render(List, props);
  assert.match(text(tree), /Only the newest 100 parents are listed/);
  env.respond(() => reply(502, {}));
  find(tree, "FlatList").props.onRefresh();
  tree = env.render(List, props);
  assert.equal(find(tree, "FlatList").props.refreshing, true);
  await tick(); tree = env.render(List, props);
  assert.match(text(tree), /Parent 99/);
  assert.match(text(tree), /Could not load parents/);
  assert.equal(find(tree, "FlatList").props.refreshing, false);
});

test("parent list: an older response cannot replace a newer one", async () => {
  const { env } = setup();
  const List = env.load("screens/parents/ParentListScreen.js").default;
  const props = { onBack() {}, onCreate() {}, onSelect() {} };
  const slow = deferred(), fast = deferred();
  const queue = [slow, fast];
  env.respond(() => queue.shift().promise);
  let tree = env.render(List, props);
  await tick(); tree = env.render(List, props);
  find(tree, "FlatList").props.onRefresh();
  await tick();
  fast.resolve(reply(200, { count: 1, parents: [PARENTS[1]] }));
  await tick(); await tick();
  slow.resolve(reply(200, { count: 1, parents: [PARENTS[0]] }));
  await tick(); await tick();
  tree = env.render(List, props);
  assert.match(text(tree), /Sunil Perera/);
  assert.doesNotMatch(text(tree), /Kamala Silva/);
});

test("create form rules match the backend", () => {
  const { env } = setup();
  const { validateNewParent } = env.load("screens/parents/ParentCreateScreen.js");
  const ok = { name: "Kamala", email: "kamala@example.test", registrationNumbers: ["ET-1"] };
  assert.equal(validateNewParent(ok), null);
  assert.equal(validateNewParent({ ...ok, name: "  " }), "admin.nameRequired");
  assert.equal(validateNewParent({ ...ok, name: "x".repeat(101) }), "admin.nameRequired");
  assert.equal(validateNewParent({ ...ok, email: "kamala" }), "auth.invalidEmail");
  assert.equal(validateNewParent({ ...ok, registrationNumbers: ["", "  "] }), "parents.childRequired");
  const eleven = Array.from({ length: 11 }, (_, i) => `ET-${i}`);
  assert.equal(validateNewParent({ ...ok, registrationNumbers: eleven }), "parents.tooManyChildren");
  // Repeats count once, so ten different numbers plus a repeat is fine
  assert.equal(validateNewParent({ ...ok, registrationNumbers: [...eleven.slice(0, 10), "et-0"] }), null);
});

test("create parent: number rows, saving state, then the one-time password and linked children", async () => {
  const { env } = setup();
  const Create = env.load("screens/parents/ParentCreateScreen.js").default;
  const done = [];
  const props = { onDone: () => done.push(true) };
  let tree = env.render(Create, props);
  assert.match(text(tree), /temporary password will be generated/);
  assert.equal(all(tree).some((n) => /^Remove student/.test(n.props?.accessibilityLabel || "")), false, "one row cannot be removed");

  // Nothing is sent while the form is wrong
  await button(tree, "Create parent").props.onPress();
  tree = env.render(Create, props);
  assert.match(text(tree), /Please enter a name/);
  inputs(tree)[0].props.onChangeText(" Kamala Silva ");
  inputs(tree)[1].props.onChangeText(" kamala@example.test ");
  tree = env.render(Create, props);
  await button(tree, "Create parent").props.onPress();
  tree = env.render(Create, props);
  assert.match(text(tree), /at least one student registration number/);
  assert.equal(env.requests.length, 0);

  // Add three rows, remove the middle one
  labelled(tree, "Student 1 registration number").props.onChangeText("et-2026-0001");
  tree = env.render(Create, props);
  button(tree, "Add another student").props.onPress();
  tree = env.render(Create, props);
  labelled(tree, "Student 2 registration number").props.onChangeText("WRONG");
  tree = env.render(Create, props);
  button(tree, "Add another student").props.onPress();
  tree = env.render(Create, props);
  labelled(tree, "Student 3 registration number").props.onChangeText("et-2026-0002");
  tree = env.render(Create, props);
  button(tree, "Remove student 2").props.onPress();
  tree = env.render(Create, props);
  assert.equal(labelled(tree, "Student 2 registration number").props.value, "et-2026-0002");
  assert.equal(labelled(tree, "Student 3 registration number"), undefined);

  const reply201 = deferred();
  env.respond(() => reply201.promise);
  const saving = button(tree, "Create parent").props.onPress();
  button(tree, "Create parent").props.onPress(); // a double tap sends nothing more
  tree = env.render(Create, props);
  assert.match(text(tree), /Creating parent/);
  assert.equal(button(tree, "Back").props.disabled, true);
  await tick();
  assert.equal(env.requests.length, 1);
  assert.deepEqual(body(env.requests[0]), {
    name: "Kamala Silva", email: "kamala@example.test", registrationNumbers: ["ET-2026-0001", "ET-2026-0002"],
  });

  reply201.resolve(reply(201, {
    parent: { id: "p9", name: "Kamala Silva", email: "kamala@example.test" },
    children: [kid("s1", "ET-2026-0001"), kid("s2", "ET-2026-0002")],
    temporaryPassword: TEMP,
  }));
  await saving;
  tree = env.render(Create, props);
  assert.match(text(tree), /Parent account created/);
  assert.match(text(tree), /ET-2026-0001.*ET-2026-0002/);
  assert.ok(text(tree).includes(TEMP));
  assert.match(text(tree), /will not be shown again/);

  button(tree, "Add another parent").props.onPress();
  tree = env.render(Create, props);
  assert.equal(text(tree).includes(TEMP), false);
  assert.equal(inputs(tree)[0].props.value, "");
  assert.equal(inputs(tree).length, 3, "name, email and one number row");
  button(tree, "Back").props.onPress();
  assert.equal(done.length, 1);
});

test("create parent: limit of ten rows, and a server error keeps the form filled in", async () => {
  const { env } = setup();
  const Create = env.load("screens/parents/ParentCreateScreen.js").default;
  const props = { onDone() {} };
  let tree = env.render(Create, props);
  for (let i = 1; i < 10; i += 1) {
    button(tree, "Add another student").props.onPress();
    tree = env.render(Create, props);
  }
  assert.ok(labelled(tree, "Student 10 registration number"));
  assert.equal(labelled(tree, "Add another student"), undefined, "no eleventh row");

  inputs(tree)[0].props.onChangeText("Kamala");
  inputs(tree)[1].props.onChangeText("kamala@example.test");
  labelled(tree, "Student 1 registration number").props.onChangeText("ET-404");
  tree = env.render(Create, props);
  env.respond(() => reply(404, { message: "Student not found: ET-404" }));
  await button(tree, "Create parent").props.onPress();
  tree = env.render(Create, props);
  assert.match(text(tree), /Could not create the parent/);
  assert.match(text(tree), /Student not found: ET-404/);
  assert.equal(inputs(tree)[1].props.value, "kamala@example.test");
  assert.equal(labelled(tree, "Student 1 registration number").props.value, "ET-404");
});

test("parent detail: linking asks first, checks the number, and updates the children", async () => {
  const { env } = setup();
  const Detail = env.load("screens/parents/ParentDetailScreen.js").default;
  const changes = [];
  const props = { parent: PARENTS[0], onBack() {}, onChildrenChange: (c) => changes.push(plain(c)) };
  let tree = env.render(Detail, props);
  assert.match(text(tree), /Kamala Silva/);
  assert.match(text(tree), /ET-2026-0001/);

  // Empty and already-linked numbers are stopped before any question
  button(tree, "Link student").props.onPress();
  tree = env.render(Detail, props);
  assert.match(text(tree), /at least one student registration number/);
  labelled(tree, "Registration number").props.onChangeText(" et-2026-0001 ");
  tree = env.render(Detail, props);
  button(tree, "Link student").props.onPress();
  tree = env.render(Detail, props);
  assert.match(text(tree), /already linked to this parent/);
  assert.equal(env.alerts.length, 0);

  labelled(tree, "Registration number").props.onChangeText(" et-2026-0002 ");
  tree = env.render(Detail, props);
  button(tree, "Link student").props.onPress();
  const [title, message, choices] = env.alerts[0];
  assert.equal(title, "Link student?");
  assert.equal(message, "Link ET-2026-0002 to Kamala Silva?");
  assert.equal(choices[0].style, "cancel");
  assert.equal(env.requests.length, 0, "nothing is sent before confirming");

  const answer = deferred();
  env.respond(() => answer.promise);
  const linking = choices[1].onPress();
  tree = env.render(Detail, props);
  assert.match(text(tree), /Saving/);
  assert.equal(button(tree, "Back").props.disabled, true);
  assert.equal(button(tree, "Link student").props.disabled, true);
  assert.equal(button(tree, "Unlink ET-2026-0001").props.disabled, true);
  await tick();
  assert.equal(env.requests[0].url, `${API}/p1/children`);
  assert.deepEqual(body(env.requests[0]), { registrationNumber: "ET-2026-0002" });

  const both = [kid("s1", "ET-2026-0001"), kid("s2", "ET-2026-0002")];
  answer.resolve(reply(200, { message: "Linked.", children: both }));
  await linking;
  tree = env.render(Detail, props);
  assert.match(text(tree), /ET-2026-0002 linked/);
  assert.ok(button(tree, "Unlink ET-2026-0002"));
  assert.equal(labelled(tree, "Registration number").props.value, "", "input clears after linking");
  assert.deepEqual(changes, [both]);
});

test("parent detail: unlinking asks first; cancel sends nothing; errors are shown", async () => {
  const { env } = setup();
  const Detail = env.load("screens/parents/ParentDetailScreen.js").default;
  const changes = [];
  const props = { parent: PARENTS[0], onBack() {}, onChildrenChange: (c) => changes.push(plain(c)) };
  let tree = env.render(Detail, props);
  button(tree, "Unlink ET-2026-0001").props.onPress();
  let [title, message, choices] = env.alerts[0];
  assert.equal(title, "Unlink student?");
  assert.match(message, /Kamala Silva will no longer see ET-2026-0001/);
  assert.equal(choices[1].style, "destructive");
  assert.equal(env.requests.length, 0);

  env.respond(() => reply(404, { message: "Link not found." }));
  await choices[1].onPress();
  tree = env.render(Detail, props);
  assert.equal(env.requests[0].options.method, "DELETE");
  assert.equal(env.requests[0].url, `${API}/p1/children/s1`);
  assert.match(text(tree), /Could not update the links/);
  assert.match(text(tree), /Link not found/);
  assert.ok(button(tree, "Unlink ET-2026-0001"), "the child stays after a failure");
  assert.equal(changes.length, 0);

  // Try again: busy spinner on that row, then the empty message
  button(tree, "Unlink ET-2026-0001").props.onPress();
  [, , choices] = env.alerts[1];
  const answer = deferred();
  env.respond(() => answer.promise);
  const unlinking = choices[1].onPress();
  tree = env.render(Detail, props);
  assert.equal(labelled(tree, "Unlink ET-2026-0001"), undefined);
  assert.ok(labelled(tree, "Saving..."));
  answer.resolve(reply(200, { message: "Unlinked.", children: [] }));
  await unlinking;
  tree = env.render(Detail, props);
  assert.match(text(tree), /ET-2026-0001 unlinked/);
  assert.match(text(tree), /No students are linked to this parent yet/);
  assert.doesNotMatch(text(tree), /Could not update/);
  assert.deepEqual(changes, [[]]);
});

test("parent detail: no parent selected shows an empty state with Back", () => {
  const { env } = setup();
  const Detail = env.load("screens/parents/ParentDetailScreen.js").default;
  const back = [];
  const tree = env.render(Detail, { parent: null, onBack: () => back.push(true) });
  assert.match(text(tree), /No parent selected/);
  button(tree, "Back").props.onPress();
  assert.equal(back.length, 1);
});

test("ParentArea: list, create and detail for teacher and admin page names", () => {
  for (const role of ["teacher", "admin"]) {
    const { env } = setup();
    const area = env.load("screens/parents/ParentArea.js");
    const pages = role === "teacher" ? area.TEACHER_PARENT_PAGES : area.ADMIN_PARENT_PAGES;
    let page = pages.list, exits = 0;
    const show = () => env.render(area.default, { page, pages, onNavigate: (next) => { page = next; }, onExit: () => { exits += 1; } });

    let tree = show();
    find(tree, "ParentListScreen").props.onBack();
    assert.equal(exits, 1);
    find(tree, "ParentListScreen").props.onCreate();
    assert.equal(page, pages.create);
    find(show(), "ParentCreateScreen").props.onDone();
    assert.equal(page, pages.list);

    find(show(), "ParentListScreen").props.onSelect(PARENTS[0]);
    assert.equal(page, pages.detail);
    tree = show();
    assert.equal(find(tree, "ParentDetailScreen").props.parent, PARENTS[0]);
    // A link or unlink is remembered when the detail screen is shown again
    find(tree, "ParentDetailScreen").props.onChildrenChange([]);
    assert.deepEqual(plain(find(show(), "ParentDetailScreen").props.parent.children), []);
    find(show(), "ParentDetailScreen").props.onBack();
    assert.equal(page, pages.list);
  }
  const { env } = setup();
  const { TEACHER_PARENT_PAGES, ADMIN_PARENT_PAGES } = env.load("screens/parents/ParentArea.js");
  const names = [...Object.values(TEACHER_PARENT_PAGES), ...Object.values(ADMIN_PARENT_PAGES)];
  assert.equal(new Set(names).size, 6, "teacher and admin page names never clash");
});

test("admin: Manage parents quick action opens the parent pages inside AdminArea", () => {
  const env = environment();
  const Area = env.load("screens/admin/AdminArea.js");
  const { ADMIN_PARENT_PAGES } = env.load("screens/parents/ParentArea.js");
  const user = { id: "admin-id", name: "Sadeepa", role: "admin", identifier: "admin@example.test" };
  let page = "dashboard";
  const show = () => env.render(Area.default, { page, user, onNavigate: (next) => { page = next; }, onLogout() {} });

  find(show(), "AdminHomeScreen").props.onOpenParents();
  assert.equal(page, ADMIN_PARENT_PAGES.list);
  for (const name of Object.values(ADMIN_PARENT_PAGES)) assert.ok(Area.ADMIN_PAGES.includes(name));
  let tree = show();
  const parentArea = find(tree, "ParentArea");
  assert.equal(parentArea.props.pages, ADMIN_PARENT_PAGES);
  assert.equal(all(tree).some((n) => n.props?.accessibilityRole === "tab"), false, "no tabs on parent pages");
  parentArea.props.onExit();
  assert.equal(page, "dashboard");

  // The dashboard button itself (a fresh sandbox, because hook slots belong to one screen)
  const homeEnv = environment();
  const Home = homeEnv.load("screens/admin/AdminHomeScreen.js").default;
  const opened = [];
  homeEnv.respond(() => reply(200, { total: 0, page: 1, pages: 1, count: 0, users: [] }));
  tree = homeEnv.render(Home, { user, onOpenUsers() {}, onCreateUser() {}, onSelectUser() {}, onOpenParents: () => opened.push(true) });
  button(tree, "Manage parents").props.onPress();
  assert.equal(opened.length, 1);
});

test("parent screens switch to Sinhala text", async () => {
  const { env } = setup();
  env.setLocale("si");
  const tr = env.load("localization/i18n.js").createI18n("si");
  env.respond(() => reply(200, { count: 2, parents: PARENTS }));
  const List = env.load("screens/parents/ParentListScreen.js").default;
  const props = { onBack() {}, onCreate() {}, onSelect() {} };
  env.render(List, props);
  await tick();
  let tree = env.render(List, props);
  assert.ok(text(tree).includes(tr.t("parents.title")));
  assert.ok(button(tree, `Kamala Silva, ${tr.t("parents.childCount", { count: 1 })}`));
  assert.ok(text(tree).includes("මව්පිය"));

  const detailEnv = environment();
  detailEnv.setLocale("si");
  const Detail = detailEnv.load("screens/parents/ParentDetailScreen.js").default;
  tree = detailEnv.render(Detail, { parent: PARENTS[0], onBack() {} });
  assert.ok(button(tree, tr.t("parents.unlinkLabel", { reg: "ET-2026-0001" })));
  assert.ok(text(tree).includes(tr.t("parents.linkSection")));
});
