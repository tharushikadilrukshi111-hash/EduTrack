// Run: node --test mobile/tests/admin-students.test.cjs (from repository root).
// Admin "Add student": API client, form rules, the screen (register, approve, one-time code)
// and the Home quick action. fetch, SecureStore, Share and React hooks are mocked.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  API_URL, tick, authValue, environment, reply, deferred, plain, body, all, text, button, inputs,
} = require("./support/screen-harness.cjs");

const STUDENTS = `${API_URL}/api/students`;
// Activation codes are built at run time (22 characters, like the server's), never written out
const fakeCode = (char) => char.repeat(22);
const CODE_A = fakeCode("a"), CODE_B = fakeCode("b");
const EXPIRES = new Date(Date.UTC(2026, 11, 12, 6, 0)).toISOString();
const NEW_STUDENT = {
  id: "s1", userId: "u1", name: "Amaya Silva", email: "amaya@example.test", registrationNumber: "EDU-2026-0007",
  activationStatus: "pending", canApprove: true,
};
const registered = () => reply(201, { message: "Student registered successfully.", student: NEW_STUDENT });
const issued = (code = CODE_A) => reply(200, { code, expiresAt: EXPIRES });
const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);

function screen({ locale = "en", platform = "android", navigator } = {}) {
  const env = environment();
  env.setLocale(locale);
  env.setPlatform(platform);
  if (navigator) env.setNavigator(navigator);
  const Screen = env.load("screens/admin/AdminAddStudentScreen.js");
  const done = [];
  const show = () => env.render(Screen.default, { onDone: () => done.push(true) });
  return { env, Screen, show, done };
}

// Fills the form and registers, leaving the screen on the "registered" view
async function registerAmaya(s) {
  s.env.respond(registered);
  let tree = s.show();
  inputs(tree)[0].props.onChangeText(" Amaya Silva ");
  inputs(tree)[1].props.onChangeText("amaya@example.test");
  tree = s.show();
  button(tree, "Register student").props.onPress();
  await tick();
  return s.show();
}

// ---------- API client ----------

test("registerStudent: POST /api/students with trimmed fields, empty ones left out", async () => {
  const env = environment();
  const api = env.load("api/adminStudents.js");
  env.respond(registered);
  const student = await api.registerStudent({ name: " Amaya Silva ", email: " amaya@example.test ", phone: " ", dateOfBirth: "" });
  assert.deepEqual(plain(student), NEW_STUDENT);
  const [request] = env.requests;
  assert.equal(request.url, STUDENTS);
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, authValue("admin-token"));
  assert.deepEqual(body(request), { name: "Amaya Silva", email: "amaya@example.test" });

  await api.registerStudent({ name: "Kasun", email: "", phone: "+94771234567", dateOfBirth: "2012-05-04" });
  assert.deepEqual(body(env.requests[1]), { name: "Kasun", phone: "+94771234567", dateOfBirth: "2012-05-04" });

  for (const bad of [{}, { student: { id: "s1" } }, { student: { ...NEW_STUDENT, registrationNumber: "" } }]) {
    env.respond(() => reply(201, bad));
    await assert.rejects(api.registerStudent({ name: "A" }), /Unexpected response from the server/);
  }
  env.respond(() => reply(409, { message: "A user with this email already exists." }));
  await assert.rejects(api.registerStudent({ name: "A" }), /already exists/);
  env.respond(() => reply(403, { message: "Access denied" }));
  await assert.rejects(api.registerStudent({ name: "A" }), /Access denied/);
});

test("issueActivationCode: POST .../approval, checks the code shape and the expiry", async () => {
  const env = environment();
  const api = env.load("api/adminStudents.js");
  env.respond(() => issued());
  assert.deepEqual(plain(await api.issueActivationCode("s/1")), { code: CODE_A, expiresAt: EXPIRES });
  assert.equal(env.requests[0].url, `${STUDENTS}/s%2F1/approval`);
  assert.equal(env.requests[0].options.method, "POST");
  assert.equal(env.requests[0].options.headers.Authorization, authValue("admin-token"));

  for (const bad of [{}, { code: fakeCode("a").slice(1), expiresAt: EXPIRES }, { code: `${fakeCode("a").slice(1)}!`, expiresAt: EXPIRES },
    { code: CODE_A }, { code: CODE_A, expiresAt: "soon" }]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.issueActivationCode("s1"), /Unexpected response from the server/);
  }
  env.respond(() => reply(403, { code: "unavailable" }));
  await assert.rejects(api.issueActivationCode("s1"), /Access denied/);
});

// ---------- Form rules ----------

test("validateNewStudent: only the name is required; email, phone and date are checked when given", () => {
  const { Screen } = screen();
  const check = (fields) => Screen.validateNewStudent({ name: "Amaya", email: "", phone: "", dateOfBirth: "", ...fields },
    new Date(Date.UTC(2026, 11, 11)));
  assert.equal(check({}), null);
  assert.equal(check({ name: "  " }), "admin.nameRequired");
  assert.equal(check({ name: "x".repeat(101) }), "admin.nameRequired");
  assert.equal(check({ email: "not-an-email" }), "auth.invalidEmail");
  assert.equal(check({ email: " amaya@example.test " }), null);
  assert.equal(check({ phone: "12345" }), "admin.addStudent.phoneInvalid");
  assert.equal(check({ phone: "077 123 4567" }), "admin.addStudent.phoneInvalid");
  assert.equal(check({ phone: "+94771234567" }), null);
  assert.equal(check({ dateOfBirth: "04/05/2012" }), "admin.addStudent.dobInvalid");
  assert.equal(check({ dateOfBirth: "2012-02-30" }), "admin.addStudent.dobInvalid", "not a real date");
  assert.equal(check({ dateOfBirth: "2026-12-12" }), "admin.addStudent.dobInvalid", "in the future");
  assert.equal(check({ dateOfBirth: "2026-12-11" }), null);
  assert.equal(check({ dateOfBirth: "2012-05-04" }), null);
});

// ---------- Screen ----------

test("Add student screen: four fields, mistakes shown before sending, then saving", async () => {
  const s = screen();
  let tree = s.show();
  assert.match(text(tree), /Add student/);
  assert.deepEqual(inputs(tree).map((n) => n.props.accessibilityLabel),
    ["Full name", "Email (optional)", "Phone (optional)", "Date of birth (optional)"]);
  assert.match(text(tree), /No password is needed/);

  button(tree, "Register student").props.onPress();
  tree = s.show();
  assert.match(text(tree), /Could not register the student\./);
  assert.match(text(tree), /Please enter a name/);
  inputs(tree)[0].props.onChangeText("Amaya Silva");
  inputs(tree)[2].props.onChangeText("12");
  tree = s.show();
  button(tree, "Register student").props.onPress();
  assert.match(text(s.show()), /7 to 15 digits/);
  assert.equal(s.env.requests.length, 0, "nothing sent while the form has mistakes");

  inputs(tree)[2].props.onChangeText("0771234567");
  inputs(tree)[3].props.onChangeText("2012-05-04");
  const waiting = deferred();
  s.env.respond(() => waiting.promise);
  tree = s.show();
  button(tree, "Register student").props.onPress();
  tree = s.show();
  assert.ok(labelled(tree, "Registering student..."), "saving state");
  assert.equal(!!labelled(tree, "Register student"), false);
  assert.equal(labelled(tree, "Back").props.disabled, true, "Back is locked while saving");
  assert.equal(inputs(tree)[0].props.editable, false);
  await tick();
  assert.deepEqual(body(s.env.requests[0]), { name: "Amaya Silva", phone: "0771234567", dateOfBirth: "2012-05-04" });

  waiting.resolve(registered());
  await tick(); tree = s.show();
  assert.match(text(tree), /Student registered/);
});

test("Add student screen: a server error keeps the form so it can be fixed", async () => {
  const s = screen();
  s.env.respond(() => reply(409, { message: "A user with this email already exists." }));
  let tree = s.show();
  inputs(tree)[0].props.onChangeText("Amaya Silva");
  inputs(tree)[1].props.onChangeText("amaya@example.test");
  tree = s.show();
  button(tree, "Register student").props.onPress();
  await tick(); tree = s.show();
  assert.match(text(tree), /Could not register the student\./);
  assert.match(text(tree), /already exists/);
  assert.equal(inputs(tree)[0].props.value, "Amaya Silva");
  assert.ok(button(tree, "Register student"));
});

test("after saving: registration number, then Approve and issue code shows the one-time code", async () => {
  const s = screen();
  let tree = await registerAmaya(s);
  assert.ok(labelled(tree, "Registration number: EDU-2026-0007"));
  assert.match(text(tree), /EDU-2026-0007/);
  assert.match(text(tree), /Pending approval/);
  assert.match(text(tree), /issue a one-time activation code/);
  assert.doesNotMatch(text(tree), /One-time activation code/);

  const waiting = deferred();
  s.env.respond(() => waiting.promise);
  button(tree, "Approve and issue code").props.onPress();
  tree = s.show();
  assert.ok(labelled(tree, "Issuing code..."), "loading state");
  assert.equal(!!labelled(tree, "Approve and issue code"), false);
  assert.equal(button(tree, "Done").props.disabled, true);
  await tick();
  assert.equal(s.env.requests[1].url, `${STUDENTS}/s1/approval`);

  waiting.resolve(issued());
  await tick(); tree = s.show();
  const shown = text(tree);
  assert.match(shown, /One-time activation code/);
  assert.ok(shown.includes(CODE_A), "the code is shown");
  assert.match(shown, /lasts 24 hours and is shown only once\. Share it privately with student EDU-2026-0007/);
  assert.match(shown, /Approved · Ready for activation/);
  assert.equal(!!labelled(tree, "Approve and issue code"), false, "no second code from this screen");
  assert.ok(all(tree).some((n) => n.props?.selectable && [n.props.children].flat().includes(CODE_A)), "long-press to select");

  button(tree, "Done").props.onPress();
  assert.equal(s.done.length, 1);
});

test("issuing a code: an error shows a notice, and the button stays for another try", async () => {
  const s = screen();
  let tree = await registerAmaya(s);
  s.env.respond(() => reply(403, { code: "unavailable" }));
  button(tree, "Approve and issue code").props.onPress();
  await tick(); tree = s.show();
  assert.match(text(tree), /Could not issue a code\./);
  assert.match(text(tree), /Access denied/);
  assert.doesNotMatch(text(tree), /One-time activation code/);

  s.env.respond(() => issued(CODE_B));
  button(tree, "Approve and issue code").props.onPress();
  await tick(); tree = s.show();
  assert.ok(text(tree).includes(CODE_B));
  assert.doesNotMatch(text(tree), /Could not issue a code/);
});

test("copy on a phone opens the share sheet with only the code", async () => {
  const s = screen({ platform: "android" });
  let tree = await registerAmaya(s);
  s.env.respond(() => issued());
  button(tree, "Approve and issue code").props.onPress();
  await tick(); tree = s.show();
  button(tree, "Copy or share code").props.onPress();
  await tick();
  assert.deepEqual(plain(s.env.shares), [{ message: CODE_A }]);

  s.env.setShareResult(async () => { throw new Error("no share sheet"); });
  button(s.show(), "Copy or share code").props.onPress();
  await tick();
  assert.match(text(s.show()), /Could not copy\. Press and hold the code/);
});

test("copy on the web writes the code to the clipboard and says so", async () => {
  const copied = [];
  const s = screen({ platform: "web", navigator: { clipboard: { writeText: async (value) => { copied.push(value); } } } });
  let tree = await registerAmaya(s);
  s.env.respond(() => issued());
  button(tree, "Approve and issue code").props.onPress();
  await tick(); tree = s.show();
  assert.equal(!!labelled(tree, "Copy or share code"), false);
  button(tree, "Copy code").props.onPress();
  await tick(); tree = s.show();
  assert.deepEqual(copied, [CODE_A]);
  assert.match(text(tree), /Code copied\./);
  assert.equal(s.env.shares.length, 0);
});

test("Add another student clears the form and forgets the code", async () => {
  const s = screen();
  let tree = await registerAmaya(s);
  s.env.respond(() => issued());
  button(tree, "Approve and issue code").props.onPress();
  await tick(); tree = s.show();
  button(tree, "Add another student").props.onPress();
  tree = s.show();
  assert.ok(button(tree, "Register student"));
  assert.deepEqual(inputs(tree).map((n) => n.props.value), ["", "", "", ""]);
  assert.equal(text(tree).includes(CODE_A), false);
  assert.doesNotMatch(text(tree), /Student registered|Could not/);

  // The next student starts at "Approve and issue code", without the old code
  tree = await registerAmaya(s);
  assert.ok(button(tree, "Approve and issue code"));
  assert.equal(text(tree).includes(CODE_A), false);
  assert.match(text(tree), /Pending approval/);
});

test("Sinhala: form, registration number and code note", async () => {
  const s = screen({ locale: "si" });
  const tr = s.env.load("localization/i18n.js").createI18n("si");
  let tree = s.show();
  assert.ok(text(tree).includes("සිසුවෙකු එක් කරන්න"));
  assert.equal(inputs(tree)[3].props.accessibilityLabel, tr.t("admin.addStudent.dobLabel"));
  s.env.respond(registered);
  inputs(tree)[0].props.onChangeText("Amaya Silva");
  tree = s.show();
  button(tree, tr.t("admin.addStudent.register")).props.onPress();
  await tick(); tree = s.show();
  assert.ok(labelled(tree, `${tr.t("admin.addStudent.regNumber")}: EDU-2026-0007`));
  s.env.respond(() => issued());
  button(tree, tr.t("activation.approve")).props.onPress();
  await tick(); tree = s.show();
  const note = tr.t("admin.addStudent.codeWarning", { number: "EDU-2026-0007" });
  assert.ok(text(tree).includes(note), note);
  assert.ok(note.includes("පැය 24"));
});

// ---------- Quick action and navigation ----------

test("Home: Add student quick action; AdminArea opens the screen without tabs and returns Home", () => {
  const homeEnv = environment();
  const Home = homeEnv.load("screens/admin/AdminHomeScreen.js").default;
  const added = [];
  homeEnv.respond(() => reply(500, {}));
  const tree = homeEnv.render(Home, { user: { name: "Sadeepa" }, onOpenUsers() {}, onCreateUser() {},
    onAddStudent: () => added.push(true), onSelectUser() {}, onOpenParents() {}, onOpenInsights() {} });
  const action = button(tree, "Add student");
  assert.ok(all(action).some((n) => n.type === "Ionicons" && n.props.name === "school-outline"));
  action.props.onPress();
  assert.equal(added.length, 1);

  const env = environment();
  const Area = env.load("screens/admin/AdminArea.js");
  assert.ok(Area.ADMIN_PAGES.includes("adminAddStudent"), "App.js hands the page to AdminArea");
  const user = { id: "admin-id", name: "Sadeepa", role: "admin" };
  let page = "dashboard";
  const show = () => env.render(Area.default, { page, user, onNavigate: (next) => { page = next; }, onLogout() {} });
  const find = (t, name) => all(t).find((n) => n.type?.name === name);
  find(show(), "AdminHomeScreen").props.onAddStudent();
  assert.equal(page, "adminAddStudent");
  const area = show();
  assert.ok(find(area, "AdminAddStudentScreen"));
  assert.equal(all(area).some((n) => n.props?.accessibilityRole === "tab"), false, "no tabs on the form");
  find(area, "AdminAddStudentScreen").props.onDone();
  assert.equal(page, "dashboard");
});
