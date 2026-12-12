// Run: node --test mobile/tests/profile-settings.test.cjs (from repository root).
// EDU-110 Part 3: profile Settings (language, change password, help, app version,
// log out with a confirmation), the change password screen (EDU-72), the name update
// passed up to App.js, and the photo permission text in app.json.
// fetch, SecureStore, the language context and React hooks are mocked.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  API_URL, tick, fakePassword, authValue, environment, reply, deferred, plain, body, all, text, button, inputs,
} = require("./support/screen-harness.cjs");

const MOBILE = path.resolve(__dirname, "..");
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8")).expo.version;
const PROFILE_URL = `${API_URL}/api/profile`;
const LANGUAGE_URL = `${API_URL}/api/users/me/language`;
const ADMIN = {
  id: "admin-id", name: "Sadeepa Admin", email: "admin@example.test", phone: null, role: "admin",
  createdAt: "2026-02-28T19:00:00.000Z", hasPhoto: false, photoUpdatedAt: null,
};
const SIGNED_IN = { id: "admin-id", name: "Sadeepa Admin", role: "admin", identifier: "admin@example.test" };

// Passwords are built at run time (see fakePassword in the harness)
const CURRENT = fakePassword(10);
const MIXED = "a".repeat(6) + "B".repeat(3) + "7".repeat(2) + "#"; // 12 characters, 4 kinds

const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);
const has = (tree, label) => Boolean(labelled(tree, label));
const typed = (tree, label, value) => inputs(tree).find((n) => n.props.accessibilityLabel === label).props.onChangeText(value);

// The profile screen with a fake server: the profile, and the language save
function profileScreen({ locale = "en", onUserUpdated } = {}) {
  const env = environment();
  env.setLocale(locale);
  const mod = env.load("screens/admin/AdminProfileScreen.js");
  let logouts = 0;
  const updates = [];
  const props = {
    user: SIGNED_IN,
    onLogout: async () => { logouts += 1; },
    onUserUpdated: onUserUpdated === null ? undefined : (changes) => updates.push(plain(changes)),
  };
  env.respond((url, options = {}) => {
    if (url === LANGUAGE_URL) return reply(200, { message: "Language updated.", language: JSON.parse(options.body).language });
    return reply(200, { profile: ADMIN });
  });
  return { env, mod, props, updates, show: () => env.render(mod.default, props), logouts: () => logouts };
}
async function loaded(s) {
  s.show(); await tick();
  return s.show();
}

// ---------- API client ----------

test("API: change password and save language", async () => {
  const env = environment();
  const api = env.load("api/profile.js");
  const NEW = fakePassword(12, "y");

  env.respond(() => reply(200, { message: "Password changed." }));
  assert.equal((await api.changePassword({ currentPassword: CURRENT, newPassword: NEW })).message, "Password changed.");
  const sent = env.requests[0];
  assert.equal(sent.url, `${PROFILE_URL}/password`);
  assert.equal(sent.options.method, "POST");
  assert.equal(sent.options.headers.Authorization, authValue("admin-token"));
  assert.equal(sent.options.headers["Content-Type"], "application/json");
  assert.deepEqual(body(sent), { currentPassword: CURRENT, newPassword: NEW });

  // Known server answers get a translation key; others keep only the server message
  const cases = [
    [400, "Current password is incorrect.", "profile.password.errors.wrongCurrent"],
    [400, "New password must be different from the current password.", "profile.password.errors.sameAsCurrent"],
    [400, "Enter your current password.", "profile.password.errors.currentRequired"],
    [400, "Password must be 8 to 72 characters.", "profile.password.errors.length"],
    [401, "Invalid or expired token", "profile.errors.sessionExpired"],
    [500, "Server error. Try again later.", "profile.errors.server"],
    [404, "User not found.", undefined],
  ];
  for (const [status, message, key] of cases) {
    env.respond(() => reply(status, { message }));
    await assert.rejects(api.changePassword({ currentPassword: CURRENT, newPassword: NEW }),
      (err) => err.status === status && err.messageKey === key, `${status} ${message}`);
  }

  env.respond((url, options) => reply(200, { message: "Language updated.", language: JSON.parse(options.body).language }));
  assert.equal(await api.saveLanguage("si"), "si");
  const language = env.requests.at(-1);
  assert.equal(language.url, LANGUAGE_URL);
  assert.equal(language.options.method, "PATCH");
  assert.equal(language.options.headers.Authorization, authValue("admin-token"));
  assert.deepEqual(body(language), { language: "si" });
  env.respond(() => reply(200, { language: "en" }));
  await assert.rejects(api.saveLanguage("si"), /Unexpected response/);
  env.respond(() => reply(400, { message: 'Language must be "en" or "si".' }));
  await assert.rejects(api.saveLanguage("si"), (err) => err.status === 400);
});

// ---------- Helpers ----------

test("password helpers: UTF-8 length, strength hint and the rules checked before sending", () => {
  const env = environment();
  const { utf8Bytes, passwordStrength, validatePasswordChange } = env.load("screens/admin/ChangePasswordScreen.js");
  assert.equal(utf8Bytes("abc"), 3);
  assert.equal(utf8Bytes("අ"), 3, "a Sinhala letter is 3 bytes");
  assert.equal(utf8Bytes("é"), 2);
  assert.equal(utf8Bytes("😀"), 4);

  assert.equal(passwordStrength(""), null);
  assert.equal(passwordStrength("a".repeat(7) + "B"), "fair", "8 characters, 2 kinds");
  assert.equal(passwordStrength("aB7#"), "weak", "too short");
  assert.equal(passwordStrength("a".repeat(8)), "weak", "8 characters, 1 kind");
  assert.equal(passwordStrength("a".repeat(12)), "fair", "long but one kind");
  assert.equal(passwordStrength(MIXED), "strong");
  assert.equal(passwordStrength("a".repeat(10) + "B7"), "strong", "12 characters, 3 kinds");
  assert.equal(passwordStrength("a".repeat(9) + "B7"), "fair", "11 characters, 3 kinds");

  const check = (current, next, confirm = next) => validatePasswordChange({ current, next, confirm });
  assert.equal(check("", MIXED), "profile.password.errors.currentRequired");
  assert.equal(check(CURRENT, "x".repeat(7)), "profile.password.errors.length");
  assert.equal(check(CURRENT, "x".repeat(8)), null);
  assert.equal(check(CURRENT, "x".repeat(72)), null);
  assert.equal(check(CURRENT, "x".repeat(73)), "profile.password.errors.length");
  assert.equal(check(CURRENT, "අ".repeat(24)), null, "72 bytes");
  assert.equal(check(CURRENT, "අ".repeat(25)), "profile.password.errors.length", "75 bytes");
  assert.equal(check(CURRENT, MIXED, MIXED + "x"), "profile.password.errors.mismatch");
  assert.equal(check(CURRENT, CURRENT), "profile.password.errors.sameAsCurrent");
  assert.equal(check(CURRENT, MIXED), null);

  const { appVersion } = env.load("screens/admin/ProfileSettings.js");
  assert.equal(appVersion(), APP_VERSION);
});

// ---------- Change password screen ----------

test("change password screen: fields, strength hint, checks, saving and success", async () => {
  const env = environment();
  const Screen = env.load("screens/admin/ChangePasswordScreen.js").default;
  let changed = 0, cancelled = 0;
  const props = { onChanged: () => { changed += 1; }, onCancel: () => { cancelled += 1; } };
  let tree = env.render(Screen, props);
  assert.match(text(tree), /Change password/);
  assert.match(text(tree), /Enter your current password, then choose a new one\./);
  assert.deepEqual(inputs(tree).map((n) => n.props.accessibilityLabel), ["Current password", "New password", "Confirm new password"]);
  assert.ok(inputs(tree).every((n) => n.props.secureTextEntry === true), "hidden by PasswordInput");
  assert.equal(all(tree).filter((n) => n.props?.accessibilityLabel === "Show password").length, 3);
  assert.deepEqual(inputs(tree).map((n) => n.props.autoComplete), ["current-password", "new-password", "new-password"]);
  assert.match(text(tree), /Use 8 to 72 characters/);
  assert.doesNotMatch(text(tree), /Password strength/, "no strength until typing");

  // Strength follows the new password
  typed(tree, "New password", "a".repeat(5));
  tree = env.render(Screen, props);
  assert.ok(has(tree, "Password strength: Weak"));
  typed(tree, "New password", "a".repeat(7) + "B");
  tree = env.render(Screen, props);
  assert.ok(has(tree, "Password strength: Fair"));
  typed(tree, "New password", MIXED);
  tree = env.render(Screen, props);
  assert.ok(has(tree, "Password strength: Strong"));
  assert.match(text(tree), /Password strength: Strong/);

  // Checked before sending
  const tryIt = () => { button(env.render(Screen, props), "Change password").props.onPress(); return env.render(Screen, props); };
  tree = tryIt();
  assert.match(text(tree), /Could not change your password\./);
  assert.match(text(tree), /Enter your current password\./);
  typed(tree, "Current password", CURRENT);
  typed(tree, "Confirm new password", MIXED + "x");
  tree = tryIt();
  assert.match(text(tree), /The new passwords do not match\./);
  typed(tree, "New password", CURRENT);
  typed(tree, "Confirm new password", CURRENT);
  tree = tryIt();
  assert.match(text(tree), /must be different from your current password/);
  typed(tree, "New password", "x".repeat(7));
  tree = tryIt();
  assert.match(text(tree), /must be 8 to 72 characters/);
  assert.equal(env.requests.length, 0, "nothing sent while the form has a problem");
  // Typing clears the message
  typed(tree, "New password", MIXED);
  assert.doesNotMatch(text(env.render(Screen, props)), /Could not change your password/);

  // Saving: locked, then onChanged
  typed(tree, "Confirm new password", MIXED);
  const waiting = deferred();
  env.respond(() => waiting.promise);
  button(env.render(Screen, props), "Change password").props.onPress();
  tree = env.render(Screen, props);
  assert.match(text(tree), /Changing password\.\.\./);
  assert.equal(labelled(tree, "Back").props.disabled, true);
  assert.ok(inputs(tree).every((n) => n.props.editable === false));
  assert.equal(has(tree, "Cancel"), false);
  await tick();
  assert.deepEqual(body(env.requests[0]), { currentPassword: CURRENT, newPassword: MIXED });
  assert.equal(changed, 0);
  waiting.resolve(reply(200, { message: "Password changed." }));
  await tick();
  assert.equal(changed, 1);

  // Server answers: known ones in the user's words, unknown ones with the server message
  env.respond(() => reply(400, { message: "Current password is incorrect." }));
  button(env.render(Screen, props), "Change password").props.onPress();
  await tick(); tree = env.render(Screen, props);
  assert.match(text(tree), /Your current password is incorrect\./);
  assert.ok(button(tree, "Cancel"), "the form is usable again");
  env.respond(() => reply(404, { message: "User not found." }));
  button(env.render(Screen, props), "Change password").props.onPress();
  await tick();
  assert.match(text(env.render(Screen, props)), /User not found\./);
  assert.equal(changed, 1);

  button(env.render(Screen, props), "Cancel").props.onPress();
  labelled(env.render(Screen, props), "Back").props.onPress();
  assert.equal(cancelled, 2);
});

test("change password screen in Sinhala, with the general message for unknown errors", async () => {
  const env = environment();
  env.setLocale("si");
  const Screen = env.load("screens/admin/ChangePasswordScreen.js").default;
  const props = { onChanged() {}, onCancel() {} };
  let tree = env.render(Screen, props);
  assert.deepEqual(inputs(tree).map((n) => n.props.accessibilityLabel), ["වත්මන් මුරපදය", "නව මුරපදය", "නව මුරපදය තහවුරු කරන්න"]);
  assert.match(text(tree), /අක්ෂර 8 සිට 72 දක්වා/);
  typed(tree, "නව මුරපදය", MIXED);
  tree = env.render(Screen, props);
  assert.ok(has(tree, "මුරපදයේ ශක්තිය: ශක්තිමත්"));

  typed(tree, "වත්මන් මුරපදය", CURRENT);
  typed(tree, "නව මුරපදය තහවුරු කරන්න", MIXED);
  env.respond(() => reply(400, { message: "Current password is incorrect." }));
  button(env.render(Screen, props), "මුරපදය වෙනස් කරන්න").props.onPress();
  await tick();
  assert.match(text(env.render(Screen, props)), /ඔබේ වත්මන් මුරපදය වැරදියි\./);
  env.respond(() => reply(404, { message: "User not found." }));
  button(env.render(Screen, props), "මුරපදය වෙනස් කරන්න").props.onPress();
  await tick();
  tree = env.render(Screen, props);
  assert.match(text(tree), /ඔබේ මුරපදය වෙනස් කිරීමට නොහැකි විය\./);
  assert.doesNotMatch(text(tree), /User not found/);
});

// ---------- Settings on the profile ----------

test("settings: rows for language, change password, help and the app version", async () => {
  const s = profileScreen();
  const tree = await loaded(s);
  const shown = text(tree);
  for (const part of ["Settings", "Language", "English", "සිංහල", "Change password", "Help and contact", "App version", APP_VERSION, "Log out"]) {
    assert.ok(shown.includes(part), part);
  }
  assert.ok(has(tree, `App version: ${APP_VERSION}`));
  assert.equal(labelled(tree, "English").props.accessibilityState.selected, true);
  assert.equal(labelled(tree, "සිංහල").props.accessibilityState.selected, false);
  assert.equal(labelled(tree, "Change password").props.accessibilityHint, "Update the password you use to sign in");
  for (const icon of ["language-outline", "key-outline", "help-circle-outline", "information-circle-outline", "log-out-outline"]) {
    assert.ok(all(tree).some((n) => n.type === "Ionicons" && n.props.name === icon), icon);
  }
});

test("settings: the language switch changes the app at once and saves it to the account", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  const before = s.env.requests.length;
  button(tree, "English").props.onPress();
  await tick();
  assert.equal(s.env.requests.length, before, "choosing the current language does nothing");
  assert.deepEqual(plain(s.env.languageCalls), []);

  const waiting = deferred();
  s.env.respond((url) => (url === LANGUAGE_URL ? waiting.promise : reply(200, { profile: ADMIN })));
  const choosing = button(tree, "සිංහල").props.onPress();
  await tick(); tree = s.show();
  assert.deepEqual(plain(s.env.languageCalls), ["si"], "changed on this phone first");
  assert.equal(s.env.requests.at(-1).url, LANGUAGE_URL);
  assert.deepEqual(body(s.env.requests.at(-1)), { language: "si" });
  assert.ok(has(tree, "ඔබේ භාෂාව සුරකිමින්..."), "saving, already in Sinhala");
  assert.equal(labelled(tree, "English").props.disabled, true, "locked while saving");
  waiting.resolve(reply(200, { language: "si" }));
  await choosing; tree = s.show();
  assert.equal(labelled(tree, "සිංහල").props.accessibilityState.selected, true);
  assert.match(text(tree), /සැකසුම්|මුරපදය වෙනස් කරන්න/);
  assert.doesNotMatch(text(tree), /සුරකිමින්|සුරැකීමට නොහැකි/);
});

test("settings: a failed language save shows a message, and tapping again retries", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  s.env.respond((url) => (url === LANGUAGE_URL ? reply(500, { message: "Server error. Try again later." }) : reply(200, { profile: ADMIN })));
  await button(tree, "සිංහල").props.onPress();
  tree = s.show();
  assert.match(text(tree), /මෙම දුරකථනයේ භාෂාව වෙනස් විය, නමුත් එය ඔබේ ගිණුමට සුරැකීමට නොහැකි විය/);
  assert.equal(labelled(tree, "සිංහල").props.accessibilityState.selected, true, "still changed on the phone");

  // Retry by tapping the same language
  s.env.respond((url, options) => (url === LANGUAGE_URL ? reply(200, { language: JSON.parse(options.body).language }) : reply(200, { profile: ADMIN })));
  await button(tree, "සිංහල").props.onPress();
  tree = s.show();
  assert.doesNotMatch(text(tree), /සුරැකීමට නොහැකි/);
  assert.deepEqual(plain(s.env.languageCalls), ["si", "si"]);

  // The phone could not keep it (setLanguage answers false), even though the server did
  s.env.setLanguageSaved(false);
  await button(tree, "English").props.onPress();
  tree = s.show();
  assert.match(text(tree), /could not be saved to your account/);
});

test("settings: Help and contact opens and closes a short help text", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  assert.doesNotMatch(text(tree), /Contact your school office/);
  assert.equal(labelled(tree, "Help and contact").props.accessibilityState.expanded, false);
  button(tree, "Help and contact").props.onPress();
  tree = s.show();
  assert.match(text(tree), /Need help with EduTrack\? Contact your school office or your class teacher\./);
  assert.equal(labelled(tree, "Help and contact").props.accessibilityState.expanded, true);
  button(tree, "Help and contact").props.onPress();
  assert.doesNotMatch(text(s.show()), /Contact your school office/);
});

test("settings: Log out asks for confirmation; Cancel keeps you signed in", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  button(tree, "Log out").props.onPress();
  tree = s.show();
  assert.match(text(tree), /Log out of EduTrack\?/);
  assert.match(text(tree), /You will need to sign in again to use the app\./);
  assert.equal(has(tree, "Log out"), false, "the confirmation replaces the button");
  assert.equal(s.logouts(), 0);
  button(tree, "Cancel").props.onPress();
  tree = s.show();
  assert.doesNotMatch(text(tree), /Log out of EduTrack/);
  assert.equal(s.logouts(), 0);

  button(tree, "Log out").props.onPress();
  const leaving = deferred();
  s.props.onLogout = () => { leaving.resolve(); return Promise.resolve(); };
  await button(s.show(), "Yes, log out").props.onPress();
  await leaving.promise;
  assert.doesNotMatch(text(s.show()), /Log out of EduTrack/);
});

test("settings: Change password opens the screen; success returns with a message", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  button(tree, "Change password").props.onPress();
  tree = s.show();
  assert.equal(tree.type.name, "ChangePasswordScreen");
  tree.props.onCancel();
  assert.match(text(s.show()), /Account details/);

  button(s.show(), "Change password").props.onPress();
  s.show().props.onChanged();
  tree = s.show();
  assert.match(text(tree), /Password changed\. Use your new password the next time you sign in\./);
  assert.match(text(tree), /Account details/);
});

test("a name change is passed up with onUserUpdated (and works without it)", async () => {
  const s = profileScreen();
  await loaded(s);
  button(s.show(), "Edit profile").props.onPress();
  s.show().props.onSaved({ ...ADMIN, name: "Sadeepa Perera" });
  await tick();
  assert.deepEqual(s.updates, [{ name: "Sadeepa Perera" }]);
  assert.match(text(s.show()), /Sadeepa Perera/);

  const alone = profileScreen({ onUserUpdated: null });
  await loaded(alone);
  button(alone.show(), "Edit profile").props.onPress();
  alone.show().props.onSaved({ ...ADMIN, name: "Sadeepa Perera" });
  await tick();
  assert.match(text(alone.show()), /Profile updated\./);
});

test("both areas pass onUserUpdated on, and App.js merges the change into the signed-in user", () => {
  const changes = () => {};
  const env = environment();
  const ParentArea = env.load("screens/parentApp/ParentAppArea.js").default;
  const user = { id: "u1", name: "Kamala Silva", role: "parent" };
  const parent = all(env.render(ParentArea, { page: "parentProfile", user, onNavigate() {}, onLogout() {}, onUserUpdated: changes }))
    .find((n) => n.type?.name === "AdminProfileScreen");
  assert.equal(parent.props.onUserUpdated, changes);
  const adminEnv = environment();
  const AdminArea = adminEnv.load("screens/admin/AdminArea.js").default;
  const admin = all(adminEnv.render(AdminArea, { page: "adminProfile", user: SIGNED_IN, onNavigate() {}, onLogout() {}, onUserUpdated: changes }))
    .find((n) => n.type?.name === "AdminProfileScreen");
  assert.equal(admin.props.onUserUpdated, changes);

  // App.js: both areas get the same small callback that keeps the rest of the user
  const app = fs.readFileSync(path.join(MOBILE, "App.js"), "utf8");
  const merge = "onUserUpdated={(changes) => setUser((current) => ({ ...current, ...changes }))}";
  assert.ok(app.includes(`<AdminArea page={page} user={user} onNavigate={setPage} onLogout={logOut} ${merge} />`));
  assert.ok(app.includes(`<ParentAppArea page={page} user={user} onNavigate={setPage} onLogout={logOut} ${merge} />`));
});

test("app.json: friendly camera and photo permission text for expo-image-picker", () => {
  const config = JSON.parse(fs.readFileSync(path.join(MOBILE, "app.json"), "utf8")).expo;
  const plugin = config.plugins.find((p) => Array.isArray(p) && p[0] === "expo-image-picker");
  assert.ok(plugin, "plugin configured");
  assert.match(plugin[1].photosPermission, /EduTrack needs access to your photos so you can choose a profile photo/);
  assert.match(plugin[1].cameraPermission, /EduTrack needs access to your camera so you can take a profile photo/);
  assert.equal(plugin[1].microphonePermission, false, "photos only: no microphone");
  assert.ok(config.plugins.includes("expo-secure-store"), "existing plugin kept");
});

test("Sinhala: settings, help and the log out confirmation", async () => {
  const s = profileScreen({ locale: "si" });
  let tree = await loaded(s);
  for (const part of ["භාෂාව", "මුරපදය වෙනස් කරන්න", "උදව් සහ සම්බන්ධ වීම", "යෙදුම් අනුවාදය"]) {
    assert.ok(text(tree).includes(part), part);
  }
  button(tree, "උදව් සහ සම්බන්ධ වීම").props.onPress();
  assert.match(text(s.show()), /ඔබේ පාසල් කාර්යාලය හෝ පන්ති භාර ගුරුවරයා අමතන්න/);
  const logout = all(s.show()).find((n) => n.props?.accessibilityRole === "button" && n.props.accessibilityLabel
    && all(n).some((c) => c.type === "Ionicons" && c.props.name === "log-out-outline"));
  logout.props.onPress();
  tree = s.show();
  assert.match(text(tree), /EduTrack වෙතින් ඉවත් වන්නද\?/);
  assert.ok(button(tree, "ඔව්, ඉවත් වන්න"));
});
