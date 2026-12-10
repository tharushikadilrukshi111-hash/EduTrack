// Run: node --test mobile/tests/admin-users.test.cjs (from repository root).
// Admin user management (EDU-49): API client, form rules and screen states.
// fetch, SecureStore, Alert and React hooks are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const resolve = (name) => require.resolve(name, { paths: [root] });
const babel = require(resolve("@babel/core"));
const plugins = ["@babel/plugin-transform-react-jsx", "@babel/plugin-transform-modules-commonjs"].map(resolve);
const tick = () => new Promise((done) => setImmediate(done));
const API = "http://test.invalid/api/admin/users";

// These values only exercise validation and mocked API responses.
const TEMPORARY_PASSWORD_FIXTURE = "t".repeat(10);
const VALID_PASSWORD_FIXTURE = "a".repeat(9);
const DIFFERENT_PASSWORD_FIXTURE = "b".repeat(9);
const RESET_PASSWORD_FIXTURE = "c".repeat(14);
const MISMATCHED_RESET_FIXTURE = "d".repeat(14);
const temporaryPasswordPattern = new RegExp(TEMPORARY_PASSWORD_FIXTURE);

// Hook-free wrappers are rendered so their text and buttons can be checked
// PasswordInput has one useState; it always renders in the same order, so its slot is stable
const EXPANDED = ["LocalizedText", "LocalizedTextInput", "SinhalaText", "SinhalaTextInput", "AdminButton", "PasswordInput", "AdminTabBar", "AdminAvatar",
  "RoleBadge", "StatusBadge", "AdminHeader", "AdminNotice"];

function environment() {
  const slots = [], requests = [], alerts = [];
  let cursor = 0, pending = [], locale = "en", token = "admin-token";
  let respond = () => reply(200, {});
  const React = {
    Fragment: "Fragment",
    createElement: (type, props, ...children) => {
      const merged = { ...props, ...(children.length ? { children } : {}) };
      if (EXPANDED.includes(type.name)) return type(merged);
      return { type, props: merged };
    },
    createContext: (value) => ({ value, Provider: "Provider" }),
    useContext: (context) => context.value,
    forwardRef: (fn) => fn,
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (v) => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
    },
    useRef(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i];
    },
    useEffect(fn, deps) {
      const i = cursor++;
      const previous = slots[i];
      if (!previous || deps.some((value, j) => value !== previous.deps[j])) {
        pending.push(() => {
          previous?.cleanup?.();
          slots[i] = { deps, cleanup: fn() };
        });
      }
    },
  };
  const flatten = (s) => Array.isArray(s) ? Object.assign({}, ...s.map(flatten)) : s || {};
  const native = new Proxy({
    StyleSheet: { create: (s) => s, flatten }, Platform: { OS: "android" },
    Alert: { alert: (...args) => alerts.push(args) },
  }, { get: (object, key) => key in object ? object[key] : key });
  const language = {
    useLanguage: () => ({
      language: locale,
      t: (key, params) => load("localization/i18n.js").createI18n(locale).t(key, params),
    }),
  };
  const cache = {};
  function load(file) {
    file = path.resolve(root, file);
    if (cache[file]) return cache[file].exports;
    const module = { exports: {} }; cache[file] = module;
    const { code } = babel.transformSync(fs.readFileSync(file, "utf8"), { plugins, configFile: false, babelrc: false });
    vm.runInNewContext(code, {
      module, exports: module.exports,
      process: { env: { EXPO_PUBLIC_API_URL: "http://test.invalid" } },
      fetch: async (url, options) => { requests.push({ url, options }); return respond(url, options); },
      require(name) {
        if (name === "react") return React;
        if (name === "react-native") return native;
        if (name === "@expo/vector-icons/Ionicons") return "Ionicons";
        if (name === "react-native-safe-area-context") return { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" };
        if (name.endsWith("/context/LanguageContext")) return language;
        if (name === "expo-font") return { useFonts: () => [false, null] };
        if (name.endsWith(".ttf")) return name;
        if (name === "expo-secure-store") return { getItemAsync: async () => token };
        return name.startsWith(".") ? load(path.resolve(path.dirname(file), `${name}.js`)) : require(resolve(name));
      },
    }, { filename: file });
    return module.exports;
  }
  return {
    load, requests, alerts,
    setToken: (value) => { token = value; },
    setLocale: (value) => { locale = value; },
    respond: (fn) => { respond = fn; },
    render(Component, props = {}) {
      cursor = 0; pending = [];
      const tree = Component(props);
      pending.forEach((effect) => effect());
      return tree;
    },
  };
}

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
// Objects made inside the vm have a different prototype, so compare plain copies
const plain = (value) => JSON.parse(JSON.stringify(value));
const body = (request) => JSON.parse(request.options.body);

// FlatList children are props, so walk its header, items, empty view and footer too
function kids(node) {
  if (node.type === "FlatList") {
    const p = node.props;
    return [p.ListHeaderComponent, p.data.length ? p.data.map((item) => p.renderItem({ item })) : p.ListEmptyComponent, p.ListFooterComponent];
  }
  return node.props?.children;
}
function all(node) {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== "object") return [];
  return [node, ...all(kids(node))];
}
function text(tree) {
  function strings(node) {
    if (Array.isArray(node)) return node.flatMap(strings);
    if (typeof node === "string" || typeof node === "number") return [String(node)];
    return node?.props ? strings(kids(node)) : [];
  }
  return strings(tree).join(" ");
}
function button(tree, label) {
  const node = all(tree).find((n) => ["TouchableOpacity", "Pressable"].includes(n.type) && n.props.accessibilityLabel === label);
  assert.ok(node, label); return node;
}
const inputs = (tree) => all(tree).filter((n) => n.type === "TextInput");

const teacher = { id: "u1", name: "Nimal Perera", role: "teacher", identifier: "nimal@example.test", email: "nimal@example.test", isActive: true };
const parent = { id: "u2", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test", email: "kamala@example.test", isActive: false };
const list = (users, extra = {}) => reply(200, { total: users.length, page: 1, pages: 1, count: users.length, users, ...extra });

// ---------- API client ----------

test("getUsers sends the admin token and only the filters that are set", async () => {
  const env = environment(), api = env.load("api/adminUsers.js");
  env.respond(() => list([teacher]));
  const data = await api.getUsers();
  assert.equal(env.requests[0].url, API);
  assert.equal(env.requests[0].options.headers.Authorization, "Bearer admin-token");
  assert.equal(data.users[0].name, "Nimal Perera");

  await api.getUsers({ search: "  nimal perera ", role: "teacher", active: false, page: 2 });
  assert.equal(env.requests[1].url, `${API}?search=nimal%20perera&role=teacher&active=false&page=2`);
  await api.getUsers({ search: "   ", role: "", page: 1 });
  assert.equal(env.requests[2].url, API);
});

test("createUser leaves out an empty password so the server generates one", async () => {
  const env = environment(), api = env.load("api/adminUsers.js");
  env.respond(() => reply(201, { user: teacher, temporaryPassword: TEMPORARY_PASSWORD_FIXTURE }));
  const data = await api.createUser({ name: "Nimal", email: "nimal@example.test", role: "teacher", password: "" });
  assert.equal(env.requests[0].url, API);
  assert.equal(env.requests[0].options.method, "POST");
  assert.deepEqual(body(env.requests[0]), { name: "Nimal", email: "nimal@example.test", role: "teacher" });
  assert.equal(data.temporaryPassword, TEMPORARY_PASSWORD_FIXTURE);
  assert.deepEqual(plain(api.CREATABLE_ROLES), ["teacher", "parent", "admin"]);
});

test("updateUser sends only the given fields; setUserStatus uses the status route", async () => {
  const env = environment(), api = env.load("api/adminUsers.js");
  env.respond(() => reply(200, { user: teacher }));
  await api.updateUser("a/b", { name: "New Name", password: "" });
  assert.equal(env.requests[0].url, `${API}/a%2Fb`);
  assert.equal(env.requests[0].options.method, "PATCH");
  assert.deepEqual(body(env.requests[0]), { name: "New Name" });

  await api.setUserStatus("u1", false);
  assert.equal(env.requests[1].url, `${API}/u1/status`);
  assert.equal(env.requests[1].options.method, "PATCH");
  assert.deepEqual(body(env.requests[1]), { isActive: false });
});

test("API errors become readable messages", async () => {
  const env = environment(), api = env.load("api/adminUsers.js");
  env.respond(() => reply(401, { message: "jwt expired" }));
  await assert.rejects(api.getUsers(), /Session expired/);
  env.respond(() => reply(403, {}));
  await assert.rejects(api.getUsers(), /Access denied/);
  env.respond(() => reply(409, { message: "A user with this email already exists." }));
  await assert.rejects(api.createUser({ name: "A", email: "a@b.co", role: "admin" }), /already exists/);
  // A crash page that is not JSON must not break the error handling
  env.respond(() => ({ ok: false, status: 502, json: () => Promise.reject(new SyntaxError("bad json")) }));
  await assert.rejects(api.getUsers(), /API request failed/);

  const before = env.requests.length;
  env.setToken(null);
  await assert.rejects(api.getUsers(), /Please sign in again/);
  assert.equal(env.requests.length, before);
});

// ---------- Form rules ----------

test("create form rules match the backend", () => {
  const env = environment();
  const { validateNewUser } = env.load("screens/admin/AdminCreateUserScreen.js");
  const valid = { name: "Nimal", email: "nimal@example.test", role: "parent" };
  assert.equal(validateNewUser(valid), null);
  assert.equal(validateNewUser({ ...valid, name: "   " }), "admin.nameRequired");
  assert.equal(validateNewUser({ ...valid, name: "x".repeat(101) }), "admin.nameRequired");
  assert.equal(validateNewUser({ ...valid, email: "not-an-email" }), "auth.invalidEmail");
  assert.equal(validateNewUser({ ...valid, role: "student" }), "admin.roleRequired");
});

test("edit form sends only real changes and checks the new password", () => {
  const env = environment();
  const { getProfileChanges, checkNewPassword } = env.load("screens/admin/AdminEditUserScreen.js");
  assert.equal(getProfileChanges(teacher, " Nimal Perera ", "NIMAL@example.test").error, "admin.noChanges");
  assert.deepEqual(plain(getProfileChanges(teacher, "Nimal P.", "nimal@example.test")), { changes: { name: "Nimal P." } });
  assert.deepEqual(plain(getProfileChanges(teacher, "Nimal Perera", "new@example.test")), { changes: { email: "new@example.test" } });
  assert.equal(getProfileChanges(teacher, "", "nimal@example.test").error, "admin.nameRequired");
  assert.equal(getProfileChanges(teacher, "Nimal", "bad").error, "auth.invalidEmail");

  assert.equal(checkNewPassword("short", "short"), "admin.passwordLength");
  assert.equal(checkNewPassword(VALID_PASSWORD_FIXTURE, DIFFERENT_PASSWORD_FIXTURE), "admin.passwordMismatch");
  assert.equal(checkNewPassword(VALID_PASSWORD_FIXTURE, VALID_PASSWORD_FIXTURE), null);
  // Sinhala letters take 3 bytes each: 24 fit in 72 bytes, 25 do not
  assert.equal(checkNewPassword("අ".repeat(24), "අ".repeat(24)), null);
  assert.equal(checkNewPassword("අ".repeat(25), "අ".repeat(25)), "admin.passwordLength");
});

// ---------- User list ----------

test("user list: loading, then users with active/inactive labels, then role filter", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  env.respond(() => list([teacher, parent]));
  let tree = env.render(List);
  assert.match(text(tree), /Loading users/);
  await tick(); tree = env.render(List);
  const shown = text(tree);
  assert.match(shown, /Nimal Perera/);
  assert.match(shown, /Kamala Silva/);
  assert.match(shown, /Active/);
  assert.match(shown, /Inactive/);
  assert.match(shown, /Showing 2 of 2/);

  button(tree, "Teacher").props.onPress();
  env.render(List); await tick();
  assert.equal(env.requests.at(-1).url, `${API}?role=teacher`);
  tree = env.render(List);
  assert.equal(button(tree, "Teacher").props.accessibilityState.selected, true);

  inputs(tree)[0].props.onChangeText("  kamala ");
  tree = env.render(List);
  button(tree, "Search").props.onPress();
  env.render(List); await tick();
  assert.equal(env.requests.at(-1).url, `${API}?search=kamala&role=teacher`);
});

test("user list: error with retry, then empty state", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  env.respond(() => reply(500, { message: "Server error. Try again later." }));
  env.render(List); await tick();
  let tree = env.render(List);
  assert.match(text(tree), /Could not load users/);
  assert.match(text(tree), /Server error/);

  env.respond(() => list([]));
  button(tree, "Retry").props.onPress();
  await tick(); tree = env.render(List);
  assert.match(text(tree), /No users found/);
  assert.doesNotMatch(text(tree), /Could not load users/);
});

test("user list: an old response cannot replace a newer filter's results", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  const slow = deferred();
  env.respond((url) => url.includes("role=parent") ? list([parent]) : slow.promise);
  let tree = env.render(List);
  button(tree, "Parent").props.onPress();
  env.render(List); await tick();
  slow.resolve(list([teacher])); await tick();
  tree = env.render(List);
  assert.match(text(tree), /Kamala Silva/);
  assert.doesNotMatch(text(tree), /Nimal Perera/);
});

test("user list: load more appends the next page and tapping a user selects it", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  const selected = [];
  env.respond((url) => url.includes("page=2")
    ? list([parent], { total: 2, page: 2, pages: 2 })
    : list([teacher], { total: 2, page: 1, pages: 2 }));
  env.render(List, { onSelectUser: (user) => selected.push(user) }); await tick();
  let tree = env.render(List, { onSelectUser: (user) => selected.push(user) });
  assert.match(text(tree), /Showing 1 of 2/);
  button(tree, "Load more").props.onPress(); await tick();
  tree = env.render(List, { onSelectUser: (user) => selected.push(user) });
  assert.match(text(tree), /Showing 2 of 2/);
  assert.match(text(tree), /Kamala Silva/);
  button(tree, "Nimal Perera, Teacher, Active").props.onPress();
  assert.equal(selected[0].id, "u1");
});

// ---------- Create user ----------

test("create user: invalid input is not sent", () => {
  const env = environment();
  const Create = env.load("screens/admin/AdminCreateUserScreen.js").default;
  let tree = env.render(Create);
  button(tree, "Create user").props.onPress();
  tree = env.render(Create);
  assert.match(text(tree), /Please enter a name/);
  assert.equal(env.requests.length, 0);
});

test("create user: saving state, then the temporary password is shown once", async () => {
  const env = environment();
  const Create = env.load("screens/admin/AdminCreateUserScreen.js").default;
  const done = [];
  const props = { onDone: () => done.push(true) };
  env.respond(() => reply(201, { user: { ...parent, isActive: true }, temporaryPassword: TEMPORARY_PASSWORD_FIXTURE }));
  let tree = env.render(Create, props);
  inputs(tree)[0].props.onChangeText(" Kamala Silva ");
  inputs(tree)[1].props.onChangeText(" kamala@example.test ");
  tree = env.render(Create, props);
  button(tree, "Parent").props.onPress();
  tree = env.render(Create, props);

  const saving = button(tree, "Create user").props.onPress();
  tree = env.render(Create, props);
  assert.match(text(tree), /Creating user/);
  assert.equal(button(tree, "Back").props.disabled, true);
  await saving;

  assert.deepEqual(body(env.requests[0]), { name: "Kamala Silva", email: "kamala@example.test", role: "parent" });
  tree = env.render(Create, props);
  assert.match(text(tree), /User created/);
  assert.match(text(tree), temporaryPasswordPattern);
  assert.match(text(tree), /will not be shown again/);

  button(tree, "Create another user").props.onPress();
  tree = env.render(Create, props);
  assert.doesNotMatch(text(tree), temporaryPasswordPattern);
  assert.equal(inputs(tree)[0].props.value, "");
  button(tree, "Back").props.onPress();
  assert.equal(done.length, 1);
});

test("create user: a server error keeps the form filled in", async () => {
  const env = environment();
  const Create = env.load("screens/admin/AdminCreateUserScreen.js").default;
  env.respond(() => reply(409, { message: "A user with this email already exists." }));
  let tree = env.render(Create);
  inputs(tree)[0].props.onChangeText("Nimal");
  inputs(tree)[1].props.onChangeText("nimal@example.test");
  tree = env.render(Create);
  await button(tree, "Create user").props.onPress();
  tree = env.render(Create);
  assert.match(text(tree), /Could not create user/);
  assert.match(text(tree), /already exists/);
  assert.equal(inputs(tree)[1].props.value, "nimal@example.test");
});

// ---------- Edit user ----------

test("edit user: no changes are not sent; a name change is saved", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  let tree = env.render(Edit, props);
  button(tree, "Save").props.onPress();
  tree = env.render(Edit, props);
  assert.match(text(tree), /no changes to save/);
  assert.equal(env.requests.length, 0);

  env.respond(() => reply(200, { user: { ...teacher, name: "Nimal P." } }));
  inputs(tree)[0].props.onChangeText("Nimal P.");
  tree = env.render(Edit, props);
  await button(tree, "Save").props.onPress();
  assert.deepEqual(body(env.requests[0]), { name: "Nimal P." });
  tree = env.render(Edit, props);
  assert.match(text(tree), /Profile saved/);
});

test("edit user: password reset checks both boxes and clears them after saving", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  let tree = env.render(Edit, props);
  inputs(tree)[2].props.onChangeText(RESET_PASSWORD_FIXTURE);
  inputs(tree)[3].props.onChangeText(MISMATCHED_RESET_FIXTURE);
  tree = env.render(Edit, props);
  button(tree, "Reset password").props.onPress();
  tree = env.render(Edit, props);
  assert.match(text(tree), /do not match/);
  assert.equal(env.requests.length, 0);

  env.respond(() => reply(200, { user: teacher }));
  inputs(tree)[3].props.onChangeText(RESET_PASSWORD_FIXTURE);
  tree = env.render(Edit, props);
  await button(tree, "Reset password").props.onPress();
  assert.deepEqual(body(env.requests[0]), { password: RESET_PASSWORD_FIXTURE });
  tree = env.render(Edit, props);
  assert.match(text(tree), /Password reset\./);
  assert.equal(inputs(tree)[2].props.value, "");
  assert.equal(inputs(tree)[3].props.value, "");
});

test("edit user: each password field has its own eye icon, and saving resets them to hidden", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  let tree = env.render(Edit, props);
  const eyes = all(tree).filter((n) => n.type === "Pressable").map((p) => all(p).find((n) => n.type === "Ionicons"));
  assert.deepEqual(eyes.map((n) => n.props.name), ["eye-outline", "eye-outline"]);
  assert.equal(all(tree).some((n) => typeof n.props?.onPress === "function" && text(n) === "Show password" && n.type !== "Pressable"), false);
  assert.equal(inputs(tree)[2].props.secureTextEntry, true);

  all(tree).filter((n) => n.type === "Pressable")[0].props.onPress();
  tree = env.render(Edit, props);
  assert.equal(inputs(tree)[2].props.secureTextEntry, false);
  assert.equal(inputs(tree)[3].props.secureTextEntry, true);
  assert.ok(button(tree, "Hide password"));

  // A new key after saving makes React re-create both fields, hidden again
  const keyBefore = inputs(tree)[2].props.key;
  env.respond(() => reply(200, { user: teacher }));
  inputs(tree)[2].props.onChangeText(RESET_PASSWORD_FIXTURE);
  inputs(tree)[3].props.onChangeText(RESET_PASSWORD_FIXTURE);
  tree = env.render(Edit, props);
  await button(tree, "Reset password").props.onPress();
  tree = env.render(Edit, props);
  assert.notEqual(inputs(tree)[2].props.key, keyBefore);
});

test("edit user: deactivate asks first, and cancelling sends nothing", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  let tree = env.render(Edit, props);
  button(tree, "Deactivate user").props.onPress();
  assert.equal(env.alerts.length, 1);
  const [title, message, choices] = env.alerts[0];
  assert.equal(title, "Deactivate user?");
  assert.match(message, /Nimal Perera/);
  assert.equal(choices[0].style, "cancel");
  assert.equal(choices[1].style, "destructive");
  assert.equal(env.requests.length, 0);

  env.respond(() => reply(200, { user: { ...teacher, isActive: false } }));
  await choices[1].onPress();
  assert.equal(env.requests[0].url, `${API}/u1/status`);
  assert.deepEqual(body(env.requests[0]), { isActive: false });
  tree = env.render(Edit, props);
  assert.match(text(tree), /User deactivated/);
  assert.match(text(tree), /Inactive/);
  assert.ok(button(tree, "Reactivate user"));
});

test("edit user: own account cannot be deactivated; missing user shows empty state", () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  let tree = env.render(Edit, { user: teacher, currentUserId: "u1", onBack() {} });
  assert.match(text(tree), /cannot deactivate your own account/);
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "Deactivate user"), false);

  const other = environment();
  const Empty = other.load("screens/admin/AdminEditUserScreen.js").default;
  tree = other.render(Empty, { user: null, onBack() {} });
  assert.match(text(tree), /No user selected/);
});

test("edit user: a server error is shown and the action can be tried again", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  env.respond(() => reply(409, { message: "A user with this email already exists." }));
  let tree = env.render(Edit, props);
  inputs(tree)[1].props.onChangeText("kamala@example.test");
  tree = env.render(Edit, props);
  await button(tree, "Save").props.onPress();
  tree = env.render(Edit, props);
  assert.match(text(tree), /Could not update user/);
  assert.match(text(tree), /already exists/);
  assert.equal(button(tree, "Save").props.disabled, false);
});

// ---------- Sinhala ----------

test("admin screens switch to Sinhala text", async () => {
  const env = environment();
  env.setLocale("si");
  const si = env.load("localization/i18n.js").createI18n("si");
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  env.respond(() => list([parent]));
  env.render(List); await tick();
  const tree = env.render(List);
  assert.ok(text(tree).includes(si.t("admin.usersTitle")));
  assert.ok(text(tree).includes(si.t("admin.inactive")));
  assert.ok(button(tree, si.t("admin.roleNames.teacher")));
});

// ---------- Admin dashboard (EDU-86) ----------

const nameOf = (n) => n.type?.name;
const find = (tree, name) => all(tree).find((n) => nameOf(n) === name);
// One reply per filter; the unfiltered request also carries the newest users
function dashboardReplies(totals, users) {
  return (url) => {
    const query = url.split("?")[1] || "";
    return list(query ? [] : users, { total: totals[query] ?? 0 });
  };
}
const TOTALS = { "": 120, "role=student": 80, "role=teacher": 20, "role=parent": 15, "role=admin": 5, "active=false": 7 };
const NEWEST = Array.from({ length: 7 }, (_, i) => ({
  id: `n${i}`, name: `User ${i}`, role: "teacher", identifier: `u${i}@example.test`, email: `u${i}@example.test`, isActive: i !== 1,
}));

test("theme helpers: initials and time-based greeting", () => {
  const env = environment();
  const { initialsOf, greetingKey, roleStyle } = env.load("screens/admin/adminTheme.js");
  assert.equal(initialsOf("Nimal Perera"), "NP");
  assert.equal(initialsOf("  kamala  "), "K");
  assert.equal(initialsOf("Ama Kumari Silva"), "AS");
  assert.equal(initialsOf("නිමල් පෙරේරා"), "නප");
  assert.equal(initialsOf(""), "?");
  assert.equal(initialsOf(null), "?");
  const at = (hour, minute = 0) => greetingKey(new Date(2026, 0, 1, hour, minute));
  assert.equal(at(0), "admin.greetingMorning");
  assert.equal(at(11, 59), "admin.greetingMorning");
  assert.equal(at(12), "admin.greetingAfternoon");
  assert.equal(at(16, 59), "admin.greetingAfternoon");
  assert.equal(at(17), "admin.greetingEvening");
  assert.equal(at(23, 59), "admin.greetingEvening");
  assert.equal(roleStyle("parent").icon, "people-outline");
  assert.equal(roleStyle("unknown").icon, "person-outline");
});

test("dashboard data: six real totals from getUsers, newest five from the unfiltered request", async () => {
  const env = environment();
  const { loadDashboardData } = env.load("screens/admin/AdminHomeScreen.js");
  env.respond(dashboardReplies(TOTALS, NEWEST));
  const data = await loadDashboardData();
  assert.deepEqual(plain(data.counts), { total: 120, students: 80, teachers: 20, parents: 15, admins: 5, inactive: 7 });
  assert.deepEqual(data.recent.map((u) => u.id), ["n0", "n1", "n2", "n3", "n4"]);
  assert.deepEqual(env.requests.map((r) => r.url).sort(), [API, `${API}?active=false`, `${API}?role=admin`,
    `${API}?role=parent`, `${API}?role=student`, `${API}?role=teacher`]);

  env.respond(() => reply(200, { users: [] }));
  await assert.rejects(loadDashboardData(), /Unexpected dashboard response/);
});

test("dashboard: placeholders while loading, then hero, stats and recently added", async () => {
  const env = environment();
  const Home = env.load("screens/admin/AdminHomeScreen.js").default;
  const opened = [], created = [], selected = [];
  const props = {
    user: { id: "admin-id", name: "Sadeepa", role: "admin" },
    onOpenUsers: (filter) => opened.push(plain(filter)),
    onCreateUser: () => created.push(true),
    onSelectUser: (user) => selected.push(user.id),
  };
  env.respond(dashboardReplies(TOTALS, NEWEST));
  let tree = env.render(Home, props);
  assert.ok(all(tree).some((n) => n.props?.accessibilityLabel === "Loading dashboard..."));
  assert.equal(all(tree).some((n) => /^Teachers: /.test(n.props?.accessibilityLabel || "")), false);
  assert.ok(button(tree, "Add user"), "quick actions work while counts load");

  await tick(); tree = env.render(Home, props);
  const shown = text(tree);
  assert.match(shown, /Good (morning|afternoon|evening), Sadeepa/);
  assert.match(shown, /113 of 120 accounts are active/);
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "Loading dashboard..."), false);

  for (const [label, filter] of [["Total users: 120", {}], ["Students: 80", { role: "student" }],
    ["Teachers: 20", { role: "teacher" }], ["Parents: 15", { role: "parent" }],
    ["Admins: 5", { role: "admin" }], ["Inactive: 7", { active: false }]]) {
    const card = button(tree, label);
    assert.ok(all(card).some((n) => n.type === "Ionicons"), `${label} has an icon`);
    card.props.onPress();
    assert.deepEqual(opened.pop(), filter);
  }

  button(tree, "Add user").props.onPress();
  button(tree, "Manage users").props.onPress();
  button(tree, "Inactive users").props.onPress();
  button(tree, "View all").props.onPress();
  assert.equal(created.length, 1);
  assert.deepEqual(opened, [{}, { active: false }, {}]);

  const rows = all(tree).filter((n) => n.type === "TouchableOpacity" && /^User \d, /.test(n.props.accessibilityLabel || ""));
  assert.equal(rows.length, 5);
  assert.equal(rows[1].props.accessibilityLabel, "User 1, Teacher, Inactive");
  assert.match(text(rows[0]), /U0/);
  rows[2].props.onPress();
  assert.deepEqual(selected, ["n2"]);
});

test("dashboard: error with retry, and a failed pull-to-refresh keeps the numbers", async () => {
  const env = environment();
  const Home = env.load("screens/admin/AdminHomeScreen.js").default;
  const props = { user: { name: "Sadeepa" }, onOpenUsers() {}, onCreateUser() {}, onSelectUser() {} };
  env.respond(() => reply(500, { message: "Server error. Try again later." }));
  env.render(Home, props); await tick();
  let tree = env.render(Home, props);
  assert.match(text(tree), /Could not load the dashboard/);
  assert.match(text(tree), /Server error/);
  assert.equal(all(tree).some((n) => /^Teachers: /.test(n.props?.accessibilityLabel || "")), false);
  assert.ok(button(tree, "Add user"));

  env.respond(dashboardReplies(TOTALS, NEWEST));
  button(tree, "Retry").props.onPress();
  await tick(); tree = env.render(Home, props);
  assert.ok(button(tree, "Teachers: 20"));
  assert.doesNotMatch(text(tree), /Could not load the dashboard/);

  env.respond(() => reply(500, { message: "Server error. Try again later." }));
  tree.props.refreshControl.props.onRefresh();
  tree = env.render(Home, props);
  assert.equal(tree.props.refreshControl.props.refreshing, true);
  await tick(); tree = env.render(Home, props);
  assert.equal(tree.props.refreshControl.props.refreshing, false);
  assert.ok(button(tree, "Teachers: 20"), "old numbers stay visible");
  assert.match(text(tree), /Could not load the dashboard/);
});

test("dashboard: no users yet shows an empty message instead of a list", async () => {
  const env = environment();
  const Home = env.load("screens/admin/AdminHomeScreen.js").default;
  const props = { user: { name: "Sadeepa" }, onOpenUsers() {}, onCreateUser() {}, onSelectUser() {} };
  env.respond(dashboardReplies({}, []));
  env.render(Home, props); await tick();
  const tree = env.render(Home, props);
  assert.match(text(tree), /No users yet/);
  assert.ok(button(tree, "Total users: 0"));
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "View all"), false);
});

test("AdminArea: tabs, dashboard filters, and Back returns to the page it came from", () => {
  const env = environment();
  const Area = env.load("screens/admin/AdminArea.js").default;
  const user = { id: "admin-id", name: "Sadeepa", role: "admin", identifier: "admin@example.test" };
  const logOut = async () => {};
  let page = "dashboard";
  const show = () => env.render(Area, { page, user, onNavigate: (next) => { page = next; }, onLogout: logOut });
  const tabs = (tree) => all(tree).filter((n) => n.props?.accessibilityRole === "tab");

  let tree = show();
  assert.ok(find(tree, "AdminHomeScreen"));
  assert.deepEqual(tabs(tree).map((n) => [n.props.accessibilityLabel, n.props.accessibilityState.selected]),
    [["Home", true], ["Users", false], ["Profile", false]]);

  // A dashboard filter opens the list with that filter
  find(tree, "AdminHomeScreen").props.onOpenUsers({ active: false });
  tree = show();
  assert.equal(page, "adminUsers");
  assert.deepEqual(plain(find(tree, "AdminUserListScreen").props.initialFilters), { active: false });
  assert.equal(find(tree, "AdminUserListScreen").props.onBack, undefined);
  // The Users tab always shows everyone
  button(tree, "Users").props.onPress();
  tree = show();
  assert.deepEqual(plain(find(tree, "AdminUserListScreen").props.initialFilters), {});

  // Edit from the list goes back to the list; edit and create have no tabs
  find(tree, "AdminUserListScreen").props.onSelectUser(teacher);
  tree = show();
  assert.equal(page, "adminEditUser");
  assert.equal(find(tree, "AdminEditUserScreen").props.user, teacher);
  assert.equal(find(tree, "AdminEditUserScreen").props.currentUserId, "admin-id");
  assert.equal(tabs(tree).length, 0);
  find(tree, "AdminEditUserScreen").props.onBack();
  assert.equal(page, "adminUsers");

  // Edit and create from Home go back to Home
  button(show(), "Home").props.onPress();
  find(show(), "AdminHomeScreen").props.onSelectUser(parent);
  find(show(), "AdminEditUserScreen").props.onBack();
  assert.equal(page, "dashboard");
  find(show(), "AdminHomeScreen").props.onCreateUser();
  tree = show();
  assert.ok(find(tree, "AdminCreateUserScreen"));
  assert.equal(tabs(tree).length, 0);
  find(tree, "AdminCreateUserScreen").props.onDone();
  assert.equal(page, "dashboard");

  button(show(), "Profile").props.onPress();
  tree = show();
  assert.equal(find(tree, "AdminProfileScreen").props.user, user);
  assert.equal(find(tree, "AdminProfileScreen").props.onLogout, logOut);
  assert.equal(tabs(tree).find((n) => n.props.accessibilityState.selected).props.accessibilityLabel, "Profile");
});

test("Profile tab: name, email, role, language and logout with a loading state", async () => {
  const env = environment();
  const Profile = env.load("screens/admin/AdminProfileScreen.js").default;
  const leaving = deferred();
  let calls = 0;
  const props = {
    user: { id: "admin-id", name: "Sadeepa Admin", role: "admin", identifier: "admin@example.test" },
    onLogout: () => { calls += 1; return leaving.promise; },
  };
  let tree = env.render(Profile, props);
  const shown = text(tree);
  for (const part of ["Sadeepa Admin", "SA", "admin@example.test", "Administrator", "Email address", "Role"]) {
    assert.ok(shown.includes(part), part);
  }
  assert.ok(find(tree, "LanguageSettings"));

  const pending = button(tree, "Log out").props.onPress();
  tree = env.render(Profile, props);
  assert.match(text(tree), /Logging out/);
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "Log out"), false);
  leaving.resolve(); await pending;
  tree = env.render(Profile, props);
  assert.ok(button(tree, "Log out"));
  assert.equal(calls, 1);
});

test("user list: opens with the dashboard's filter and can change status", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  const props = { initialFilters: { active: false } };
  env.respond(() => list([parent]));
  env.render(List, props); await tick();
  let tree = env.render(List, props);
  assert.equal(env.requests[0].url, `${API}?active=false`);
  assert.equal(button(tree, "Inactive").props.accessibilityState.selected, true);
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "Back to Dashboard"), false);

  button(tree, "Active").props.onPress();
  env.render(List, props); await tick();
  assert.equal(env.requests.at(-1).url, `${API}?active=true`);
  tree = env.render(List, props);
  button(tree, "All statuses").props.onPress();
  env.render(List, props); await tick();
  assert.equal(env.requests.at(-1).url, API);
});

// ---------- Polished screens (EDU-49 / EDU-86 UI) ----------

const icons = (tree) => all(tree).filter((n) => n.type === "Ionicons");
const flat = (style) => Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {};

test("shared parts: role badges, status badges, icon buttons and the Back header", () => {
  const env = environment();
  const { RoleBadge, StatusBadge, AdminHeader } = env.load("screens/admin/AdminParts.js");
  const AdminButton = env.load("screens/admin/AdminButton.js").default;
  const { ROLE_STYLES, COLORS } = env.load("screens/admin/adminTheme.js");

  const seen = new Set();
  for (const role of ["student", "teacher", "parent", "admin"]) {
    const badge = RoleBadge({ role });
    assert.equal(icons(badge)[0].props.name, ROLE_STYLES[role].icon);
    assert.equal(flat(badge.props.style).backgroundColor, ROLE_STYLES[role].background);
    seen.add(ROLE_STYLES[role].color);
  }
  assert.equal(seen.size, 4, "every role has its own color");
  assert.match(text(RoleBadge({ role: "parent" })), /Parent/);
  assert.match(text(StatusBadge({ active: true })), /Active/);
  assert.equal(flat(StatusBadge({ active: false }).props.style).backgroundColor, COLORS.dangerLight);
  const labelColor = (badge) => flat(all(badge).find((n) => n.type === "Text").props.style).color;
  assert.equal(labelColor(StatusBadge({ active: false })), COLORS.danger);
  assert.equal(labelColor(StatusBadge({ active: true })), COLORS.success);

  let pressed = 0;
  const danger = AdminButton({ title: "Deactivate user", icon: "person-remove-outline", variant: "danger", onPress: () => pressed++ });
  assert.equal(icons(danger)[0].props.name, "person-remove-outline");
  assert.equal(flat(danger.props.style).borderColor, COLORS.danger);
  danger.props.onPress();
  assert.equal(pressed, 1);
  assert.equal(icons(AdminButton({ title: "Save" })).length, 0, "icon is optional");
  assert.ok(flat(AdminButton({ title: "Save" }).props.style).minHeight >= 44);

  let back = 0;
  const header = AdminHeader({ title: "Edit user", onBack: () => back++, backDisabled: true });
  const backButton = button(header, "Back");
  assert.equal(backButton.props.disabled, true);
  assert.equal(icons(backButton)[0].props.name, "arrow-back");
  assert.equal(all(AdminHeader({ title: "Users" })).some((n) => n.props?.accessibilityLabel === "Back"), false);
});

test("user list: avatar, colored badges, search and clear icon buttons, and icon chips", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  const created = [];
  const props = { onCreateUser: () => created.push(true) };
  env.respond(() => list([teacher, parent]));
  env.render(List, props); await tick();
  let tree = env.render(List, props);

  const card = button(tree, "Kamala Silva, Parent, Inactive");
  assert.match(text(card), /KS/);
  assert.match(text(card), /Parent/);
  assert.match(text(card), /Inactive/);
  assert.ok(icons(card).some((n) => n.props.name === "people-outline"), "parent role icon");
  assert.ok(icons(card).some((n) => n.props.name === "chevron-forward"));

  const add = button(tree, "Add user");
  assert.equal(icons(add)[0].props.name, "person-add-outline");
  add.props.onPress();
  assert.equal(created.length, 1);

  assert.equal(icons(button(tree, "Search"))[0].props.name, "arrow-forward");
  assert.equal(icons(button(tree, "Teacher"))[0].props.name, "easel-outline");
  assert.equal(icons(button(tree, "All"))[0].props.name, "apps-outline");
  assert.equal(all(tree).some((n) => n.props?.accessibilityLabel === "Clear"), false, "no Clear until there is text");
  inputs(tree)[0].props.onChangeText("kam");
  tree = env.render(List, props);
  assert.equal(icons(button(tree, "Clear"))[0].props.name, "close-circle");
  button(tree, "Clear").props.onPress();
  tree = env.render(List, props);
  assert.equal(inputs(tree)[0].props.value, "");

  // Icons are decoration: the text next to them already says what they mean
  assert.ok(icons(tree).every((n) => n.props.accessible === false));
});

test("user list: loading placeholders and an empty state with an icon", async () => {
  const env = environment();
  const List = env.load("screens/admin/AdminUserListScreen.js").default;
  const slow = deferred();
  env.respond(() => slow.promise);
  let tree = env.render(List);
  assert.match(text(tree), /Loading users/);
  assert.equal(all(tree).filter((n) => n.props?.accessibilityRole === "button" && /, /.test(n.props.accessibilityLabel || "")).length, 0);
  slow.resolve(list([])); await tick();
  tree = env.render(List);
  assert.match(text(tree), /No users found/);
  assert.ok(icons(tree).some((n) => n.props.name === "search-outline"));
});

test("create user: role options with icons, and a success view with avatar and key icon", async () => {
  const env = environment();
  const Create = env.load("screens/admin/AdminCreateUserScreen.js").default;
  const { ROLE_STYLES } = env.load("screens/admin/adminTheme.js");
  env.respond(() => reply(201, { user: { ...parent, isActive: true }, temporaryPassword: TEMPORARY_PASSWORD_FIXTURE }));
  const props = { onDone() {} };
  let tree = env.render(Create, props);
  for (const role of ["teacher", "parent", "admin"]) {
    const option = button(tree, { teacher: "Teacher", parent: "Parent", admin: "Admin" }[role]);
    assert.ok(icons(option).some((n) => n.props.name === ROLE_STYLES[role].icon), role);
  }
  assert.ok(icons(button(tree, "Teacher")).some((n) => n.props.name === "checkmark-circle"), "selected role is ticked");
  assert.equal(icons(button(tree, "Parent")).some((n) => n.props.name === "checkmark-circle"), false);
  assert.equal(icons(button(tree, "Create user"))[0].props.name, "person-add-outline");
  assert.equal(icons(button(tree, "Back"))[0].props.name, "arrow-back");

  inputs(tree)[0].props.onChangeText("Kamala Silva");
  inputs(tree)[1].props.onChangeText("kamala@example.test");
  tree = env.render(Create, props);
  button(tree, "Parent").props.onPress();
  tree = env.render(Create, props);
  await button(tree, "Create user").props.onPress();
  tree = env.render(Create, props);
  assert.match(text(tree), /KS/);
  assert.match(text(tree), /Parent/);
  assert.match(text(tree), /Active/);
  assert.ok(icons(tree).some((n) => n.props.name === "key-outline"));
  assert.equal(icons(button(tree, "Done"))[0].props.name, "checkmark");
  assert.ok(icons(tree).every((n) => n.props.accessible === false));
});

test("edit user: identity card, section icons, red Deactivate and teal Reactivate", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/AdminEditUserScreen.js").default;
  const { COLORS } = env.load("screens/admin/adminTheme.js");
  const props = { user: teacher, currentUserId: "me", onBack() {} };
  let tree = env.render(Edit, props);
  assert.match(text(tree), /NP/);
  assert.match(text(tree), /nimal@example\.test/);
  for (const name of ["person-outline", "key-outline", "power-outline"]) {
    assert.ok(icons(tree).some((n) => n.props.name === name), name);
  }
  assert.equal(icons(button(tree, "Save"))[0].props.name, "save-outline");
  const deactivate = button(tree, "Deactivate user");
  assert.equal(flat(deactivate.props.style).borderColor, COLORS.danger);
  assert.equal(icons(deactivate)[0].props.name, "person-remove-outline");

  // While saving, the header Back is disabled too
  const slow = deferred();
  env.respond(() => slow.promise);
  inputs(tree)[0].props.onChangeText("Nimal P.");
  tree = env.render(Edit, props);
  const saving = button(tree, "Save").props.onPress();
  tree = env.render(Edit, props);
  assert.equal(button(tree, "Back").props.disabled, true);
  slow.resolve(reply(200, { user: { ...teacher, name: "Nimal P." } })); await saving;
  tree = env.render(Edit, props);
  assert.ok(icons(tree).some((n) => n.props.name === "checkmark-circle-outline"), "success notice icon");

  const other = environment();
  const Inactive = other.load("screens/admin/AdminEditUserScreen.js").default;
  tree = other.render(Inactive, { user: parent, currentUserId: "me", onBack() {} });
  const reactivate = button(tree, "Reactivate user");
  assert.equal(flat(reactivate.props.style).backgroundColor, COLORS.teal);
  assert.ok(icons(tree).every((n) => n.props.accessible === false));
});
