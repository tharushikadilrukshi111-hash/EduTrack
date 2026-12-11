// Run: node --test mobile/tests/profile.test.cjs (from repository root).
// EDU-110 Part 2: the shared admin/parent profile (API client, photo, details, children,
// edit profile). fetch, SecureStore, expo-image-picker and React hooks are mocked.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  API_URL, tick, authValue, environment, reply, deferred, plain, body, all, text, button, inputs,
} = require("./support/screen-harness.cjs");

const PROFILE_URL = `${API_URL}/api/profile`;
const ADMIN = {
  id: "admin-id", name: "Sadeepa Admin", email: "admin@example.test", phone: null, role: "admin",
  createdAt: "2026-02-28T19:00:00.000Z", hasPhoto: false, photoUpdatedAt: null,
};
const PARENT = {
  id: "parent-id", name: "Kamala Silva", email: "kamala@example.test", phone: "0771234567", role: "parent",
  createdAt: "2026-06-15T04:00:00.000Z", hasPhoto: true, photoUpdatedAt: "2026-12-01T10:00:00.000Z",
  children: [{ id: "c1", name: "Amaya Silva", registrationNumber: "EDU-2026-0002" },
    { id: "c2", name: "Binu Silva", registrationNumber: "EDU-2026-0009" }],
};
const SIGNED_IN = { id: "admin-id", name: "Sadeepa Admin", role: "admin", identifier: "admin@example.test" };
const NEW_VERSION = "2026-12-11T08:30:00.000Z";
const ASSET = { uri: "file:///cache/photo.jpg", mimeType: "image/jpeg", fileSize: 400 * 1024, width: 900, height: 900 };

const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);
const has = (tree, label) => Boolean(labelled(tree, label));
const photoNode = (tree) => all(tree).find((n) => n.type === "Image");

// Renders the profile screen with a fake server that answers the profile and photo requests
function profileScreen({ profile = ADMIN, user = SIGNED_IN, locale = "en", token } = {}) {
  const env = environment(token ? { token } : {});
  env.setLocale(locale);
  const mod = env.load("screens/admin/AdminProfileScreen.js");
  let logouts = 0;
  const props = { user, onLogout: async () => { logouts += 1; } };
  env.respond((url, options = {}) => {
    if (url === `${PROFILE_URL}/photo` && options.method === "PUT") return reply(200, { message: "Photo saved.", hasPhoto: true, photoUpdatedAt: NEW_VERSION });
    if (url === `${PROFILE_URL}/photo` && options.method === "DELETE") return reply(200, { message: "Photo removed.", removed: true, hasPhoto: false });
    return reply(200, { profile });
  });
  return { env, mod, props, show: () => env.render(mod.default, props), logouts: () => logouts };
}
async function loaded(s) {
  s.show(); await tick();
  return s.show();
}

// ---------- API client ----------

test("profile API: get, update, upload, remove and an Image source with the sign-in header", async () => {
  const env = environment();
  const api = env.load("api/profile.js");
  env.respond(() => reply(200, { profile: ADMIN }));
  assert.deepEqual(plain(await api.getProfile()), ADMIN);
  assert.equal(env.requests[0].url, PROFILE_URL);
  assert.equal(env.requests[0].options.headers.Authorization, authValue("admin-token"));

  env.respond(() => reply(200, { profile: { ...ADMIN, name: "New" } }));
  assert.equal((await api.updateProfile({ name: "  New ", phone: " 0771234567 " })).name, "New");
  assert.equal(env.requests[1].options.method, "PATCH");
  assert.deepEqual(body(env.requests[1]), { name: "New", phone: "0771234567" });

  for (const bad of [{}, { profile: { id: 5, role: "admin" } }, { profile: { id: "x" } }]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.getProfile(), /Unexpected response from the server/);
  }

  // Upload: a form with the photo, and no JSON Content-Type so the boundary is set by fetch
  env.respond(() => reply(200, { hasPhoto: true, photoUpdatedAt: NEW_VERSION }));
  assert.deepEqual(plain(await api.uploadPhoto(ASSET)), { photoUpdatedAt: NEW_VERSION });
  const upload = env.requests.at(-1);
  assert.equal(upload.url, `${PROFILE_URL}/photo`);
  assert.equal(upload.options.method, "PUT");
  assert.equal(upload.options.headers["Content-Type"], undefined);
  assert.equal(upload.options.headers.Authorization, authValue("admin-token"));
  assert.deepEqual(plain(upload.options.body.parts), [["photo", { uri: ASSET.uri, name: "photo.jpg", type: "image/jpeg" }]]);
  await api.uploadPhoto({ ...ASSET, mimeType: "image/png" });
  assert.deepEqual(plain(env.requests.at(-1).options.body.parts[0][1]), { uri: ASSET.uri, name: "photo.png", type: "image/png" });
  // On the web the picker gives a File, which is sent as it is
  const file = { kind: "web-file" };
  await api.uploadPhoto({ ...ASSET, file });
  assert.equal(env.requests.at(-1).options.body.parts[0][1], file);
  assert.equal(env.requests.at(-1).options.body.parts[0][2], "photo.jpg");

  // Too large: refused before sending, or when the server says 413
  const count = env.requests.length;
  await assert.rejects(api.uploadPhoto({ ...ASSET, fileSize: 2 * 1024 * 1024 + 1 }), (err) => err.code === "tooLarge");
  assert.equal(env.requests.length, count, "nothing sent");
  env.respond(() => reply(413, { message: "Photo is too large. Maximum size is 2 MB." }));
  await assert.rejects(api.uploadPhoto({ ...ASSET, fileSize: undefined }), (err) => err.code === "tooLarge" && err.status === 413);
  env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.code === undefined && /JPEG or PNG/.test(err.message));

  env.respond(() => reply(200, { removed: true }));
  await api.removePhoto();
  assert.equal(env.requests.at(-1).options.method, "DELETE");
  assert.equal(env.requests.at(-1).url, `${PROFILE_URL}/photo`);

  // The photo address changes with photoUpdatedAt, so a new photo is not served from the cache
  const source = await api.photoSource("parent-id", NEW_VERSION);
  assert.equal(source.uri, `${PROFILE_URL}/photo/parent-id?v=${encodeURIComponent(NEW_VERSION)}`);
  assert.deepEqual(plain(source.headers), { Authorization: authValue("admin-token") });
  assert.equal((await api.photoSource("parent-id")).uri, `${PROFILE_URL}/photo/parent-id`);
});

test("helpers: member since (Sri Lanka day) and the edit form rules", () => {
  const env = environment();
  const { memberSince, PICKER_OPTIONS } = env.load("screens/admin/AdminProfileScreen.js");
  const en = env.load("localization/i18n.js").createI18n("en");
  const t = (key, params) => en.t(key, params);
  // 28 Feb 19:00 UTC is already 1 March in Sri Lanka
  assert.equal(memberSince("2026-02-28T19:00:00.000Z", t), "1 Mar 2026");
  assert.equal(memberSince("2026-02-28T18:00:00.000Z", t), "28 Feb 2026");
  assert.equal(memberSince("soon", t), null);
  assert.deepEqual(plain(PICKER_OPTIONS), { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.6 });

  const { validateProfile } = env.load("screens/admin/ProfileEditScreen.js");
  assert.equal(validateProfile({ name: "Kamala", phone: "" }), null);
  assert.equal(validateProfile({ name: "Kamala", phone: "+94771234567" }), null);
  assert.equal(validateProfile({ name: "  ", phone: "" }), "admin.nameRequired");
  assert.equal(validateProfile({ name: "n".repeat(101), phone: "" }), "admin.nameRequired");
  assert.equal(validateProfile({ name: "Kamala", phone: "12345" }), "admin.addStudent.phoneInvalid");
  assert.equal(validateProfile({ name: "Kamala", phone: "077 123 4567" }), "admin.addStudent.phoneInvalid");
});

// ---------- Profile screen ----------

test("admin profile: header, account details and settings; no children section", async () => {
  const s = profileScreen();
  let tree = s.show();
  assert.ok(has(tree, "Loading profile..."), "loading placeholder");
  assert.equal(button(tree, "Change photo").props.disabled, true, "no photo changes before loading");

  tree = await loaded(s);
  assert.equal(has(tree, "Loading profile..."), false);
  const shown = text(tree);
  for (const part of ["Profile", "Sadeepa Admin", "Administrator", "admin@example.test", "Account details", "Settings"]) {
    assert.ok(shown.includes(part), part);
  }
  assert.deepEqual(["Email address", "Phone", "Member since"].map((label) =>
    all(tree).find((n) => n.props?.accessibilityLabel?.startsWith(`${label}: `)).props.accessibilityLabel), [
    "Email address: admin@example.test", "Phone: Not added", "Member since: 1 Mar 2026",
  ]);
  assert.doesNotMatch(shown, /My children/);
  assert.equal(photoNode(tree), undefined, "initials without a photo");
  assert.match(shown, /SA/);
  assert.ok(all(tree).some((n) => n.type?.name === "LanguageSettings"));
  assert.ok(button(tree, "Log out"));
  assert.ok(button(tree, "Edit profile"));
  assert.deepEqual(s.env.requests.map((r) => r.url), [PROFILE_URL]);
});

test("parent profile: the photo with the sign-in header, and My children", async () => {
  const s = profileScreen({ profile: PARENT, token: "parent-token",
    user: { id: "parent-id", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test" } });
  const tree = await loaded(s);
  const image = photoNode(tree);
  assert.equal(image.props.source.uri, `${PROFILE_URL}/photo/parent-id?v=${encodeURIComponent(PARENT.photoUpdatedAt)}`);
  assert.equal(image.props.source.headers.Authorization, authValue("parent-token"));
  assert.equal(image.props.style.find((st) => st?.width).width, 88);
  assert.match(text(tree), /Parent \/ Guardian/);
  assert.ok(has(tree, "Phone: 0771234567"));
  assert.match(text(tree), /My children/);
  assert.ok(has(tree, "Amaya Silva, Registration number EDU-2026-0002"));
  assert.ok(has(tree, "Binu Silva, Registration number EDU-2026-0009"));

  const lonely = profileScreen({ profile: { ...PARENT, children: [] }, token: "parent-token" });
  assert.match(text(await loaded(lonely)), /No children are linked to your account yet\. Please contact the teacher\./);
});

test("photo menu: gallery with square crop and quality 0.6, then the new photo shows at once", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  assert.equal(has(tree, "Take photo"), false, "menu closed at first");
  button(tree, "Change photo").props.onPress();
  tree = s.show();
  assert.ok(button(tree, "Take photo"));
  assert.ok(button(tree, "Choose from gallery"));
  assert.equal(has(tree, "Remove photo"), false, "nothing to remove yet");
  assert.ok(button(tree, "Cancel"));

  s.env.setPicker({ launchImageLibraryAsync: () => ({ canceled: false, assets: [ASSET] }) });
  const waiting = deferred();
  const respond = s.env.requests.length;
  s.env.respond((url, options) => (options?.method === "PUT" ? waiting.promise : reply(200, { profile: ADMIN })));
  const picking = button(tree, "Choose from gallery").props.onPress();
  await tick(); tree = s.show();
  assert.deepEqual(plain(s.env.pickerCalls.map((c) => c[0])), ["requestMediaLibraryPermissionsAsync", "launchImageLibraryAsync"]);
  assert.deepEqual(plain(s.env.pickerCalls[1][1]), { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.6 });
  assert.match(text(tree), /Saving photo/);
  assert.equal(button(tree, "Change photo").props.disabled, true);
  assert.equal(s.env.requests.length, respond + 1);

  waiting.resolve(reply(200, { hasPhoto: true, photoUpdatedAt: NEW_VERSION }));
  await picking; tree = s.show();
  assert.equal(photoNode(tree).props.source.uri, `${PROFILE_URL}/photo/admin-id?v=${encodeURIComponent(NEW_VERSION)}`);
  assert.match(text(tree), /Photo updated\./);
  assert.doesNotMatch(text(tree), /Saving photo/);

  // Now there is a photo to remove
  button(tree, "Change photo").props.onPress();
  assert.ok(button(s.show(), "Remove photo"));
  button(s.show(), "Cancel").props.onPress();
  assert.equal(has(s.show(), "Take photo"), false);
});

test("photo menu: camera, permission denied, cancelled picker and a photo that is too large", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  const choose = async (label) => {
    button(s.show(), "Change photo").props.onPress();
    await button(s.show(), label).props.onPress();
    return s.show();
  };

  s.env.setPicker({ requestCameraPermissionsAsync: () => ({ granted: false, status: "denied", canAskAgain: false }) });
  tree = await choose("Take photo");
  assert.match(text(tree), /Camera access is turned off\. To take a photo, allow camera access/);
  assert.equal(s.env.pickerCalls.some((c) => c[0] === "launchCameraAsync"), false, "no camera without permission");

  s.env.setPicker({ requestMediaLibraryPermissionsAsync: () => ({ granted: false, status: "denied" }) });
  tree = await choose("Choose from gallery");
  assert.match(text(tree), /Photo access is turned off/);

  const before = s.env.requests.length;
  s.env.setPicker({});
  tree = await choose("Take photo");
  assert.ok(s.env.pickerCalls.some((c) => c[0] === "launchCameraAsync"));
  assert.equal(s.env.requests.length, before, "a cancelled camera sends nothing");
  assert.doesNotMatch(text(tree), /turned off|Photo updated/);

  s.env.setPicker({ launchCameraAsync: () => ({ canceled: false, assets: [{ ...ASSET, fileSize: 3 * 1024 * 1024 }] }) });
  tree = await choose("Take photo");
  assert.match(text(tree), /This photo is too large \(over 2 MB\)\. Please choose a smaller photo/);
  assert.equal(s.env.requests.length, before, "too large: not sent");

  // The size was unknown, and the server refused it
  s.env.setPicker({ launchCameraAsync: () => ({ canceled: false, assets: [{ ...ASSET, fileSize: undefined }] }) });
  s.env.respond(() => reply(413, { message: "Photo is too large. Maximum size is 2 MB." }));
  tree = await choose("Take photo");
  assert.match(text(tree), /This photo is too large/);
  assert.equal(photoNode(tree), undefined);

  s.env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  tree = await choose("Take photo");
  assert.match(text(tree), /Photo must be a JPEG or PNG image/);
});

test("photo menu: Remove photo goes back to the initials", async () => {
  const s = profileScreen({ profile: PARENT, user: { id: "parent-id", name: "Kamala Silva", role: "parent" } });
  let tree = await loaded(s);
  assert.ok(photoNode(tree));
  button(tree, "Change photo").props.onPress();
  await button(s.show(), "Remove photo").props.onPress();
  tree = s.show();
  assert.equal(s.env.requests.at(-1).options.method, "DELETE");
  assert.equal(photoNode(tree), undefined);
  assert.match(text(tree), /Photo removed\./);
  assert.match(text(tree), /KS/);
});

test("profile: an error shows Retry, while the header, settings and log out still work", async () => {
  const s = profileScreen();
  s.env.respond(() => reply(500, { message: "Server error. Try again later." }));
  let tree = await loaded(s);
  assert.match(text(tree), /Could not load your profile\./);
  assert.match(text(tree), /Server error/);
  assert.match(text(tree), /Sadeepa Admin/, "name from the signed-in user");
  assert.match(text(tree), /admin@example\.test/);
  assert.doesNotMatch(text(tree), /Account details/);
  assert.equal(has(tree, "Edit profile"), false);
  await button(tree, "Log out").props.onPress();
  assert.equal(s.logouts(), 1);

  s.env.respond(() => reply(200, { profile: ADMIN }));
  button(tree, "Retry").props.onPress();
  await tick(); tree = s.show();
  assert.match(text(tree), /Account details/);
  assert.doesNotMatch(text(tree), /Could not load your profile/);

  // Pull to refresh asks again
  s.env.respond(() => reply(200, { profile: { ...ADMIN, phone: "0712345678" } }));
  tree.props.refreshControl.props.onRefresh();
  assert.equal(s.show().props.refreshControl.props.refreshing, true);
  await tick(); tree = s.show();
  assert.equal(tree.props.refreshControl.props.refreshing, false);
  assert.ok(has(tree, "Phone: 0712345678"));
});

test("profile: Edit profile opens the edit screen; saving there updates the profile", async () => {
  const s = profileScreen();
  let tree = await loaded(s);
  button(tree, "Edit profile").props.onPress();
  tree = s.show();
  assert.equal(tree.type.name, "ProfileEditScreen");
  assert.equal(tree.props.profile.name, "Sadeepa Admin");

  tree.props.onCancel();
  assert.match(text(s.show()), /Account details/);

  button(s.show(), "Edit profile").props.onPress();
  s.show().props.onSaved({ ...ADMIN, name: "Sadeepa Perera", phone: "0771234567" });
  await tick(); tree = s.show();
  assert.match(text(tree), /Sadeepa Perera/);
  assert.match(text(tree), /Profile updated\./);
  assert.ok(has(tree, "Phone: 0771234567"));
});

// ---------- Edit profile screen ----------

test("edit profile screen: prefilled fields, checks before sending, saving and errors", async () => {
  const env = environment();
  const Edit = env.load("screens/admin/ProfileEditScreen.js").default;
  const saved = [], cancelled = [];
  const props = { profile: PARENT, onSaved: (p) => saved.push(plain(p)), onCancel: () => cancelled.push(true) };
  let tree = env.render(Edit, props);
  assert.match(text(tree), /Edit profile/);
  assert.deepEqual(inputs(tree).map((n) => [n.props.accessibilityLabel, n.props.value]),
    [["Full name", "Kamala Silva"], ["Phone (optional)", "0771234567"]]);

  inputs(tree)[1].props.onChangeText("12");
  tree = env.render(Edit, props);
  button(tree, "Save changes").props.onPress();
  tree = env.render(Edit, props);
  assert.match(text(tree), /Could not save your profile\./);
  assert.match(text(tree), /7 to 15 digits/);
  assert.equal(env.requests.length, 0);

  inputs(tree)[0].props.onChangeText(" Kamala Perera ");
  inputs(tree)[1].props.onChangeText("");
  const waiting = deferred();
  env.respond(() => waiting.promise);
  tree = env.render(Edit, props);
  button(tree, "Save changes").props.onPress();
  tree = env.render(Edit, props);
  assert.ok(has(tree, "Saving..."));
  assert.equal(labelled(tree, "Back").props.disabled, true);
  assert.equal(inputs(tree)[0].props.editable, false);
  await tick();
  assert.deepEqual(body(env.requests[0]), { name: "Kamala Perera", phone: "" }, "an empty phone removes it");

  waiting.resolve(reply(200, { profile: { ...PARENT, name: "Kamala Perera", phone: null } }));
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "Kamala Perera");

  env.respond(() => reply(400, { message: "Only name and phone can be changed here." }));
  tree = env.render(Edit, props);
  button(tree, "Save changes").props.onPress();
  await tick(); tree = env.render(Edit, props);
  assert.match(text(tree), /Only name and phone can be changed here/);
  assert.equal(saved.length, 1);
  button(tree, "Cancel").props.onPress();
  assert.equal(cancelled.length, 1);
});

test("Sinhala: profile sections and the permission message", async () => {
  const s = profileScreen({ profile: { ...PARENT, children: [] }, locale: "si" });
  const tr = s.env.load("localization/i18n.js").createI18n("si");
  let tree = await loaded(s);
  for (const key of ["profile.accountDetails", "profile.myChildren", "profile.settings", "profile.noChildren"]) {
    assert.ok(text(tree).includes(tr.t(key)), key);
  }
  s.env.setPicker({ requestCameraPermissionsAsync: () => ({ granted: false }) });
  button(tree, tr.t("profile.changePhoto")).props.onPress();
  await button(s.show(), tr.t("profile.takePhoto")).props.onPress();
  assert.ok(text(s.show()).includes(tr.t("profile.cameraDenied")));
});

// ---------- Both areas keep the same profile tab ----------

test("the admin and parent Profile tabs still open this screen with the user and logout", () => {
  const env = environment();
  const logOut = async () => {};
  const user = { id: "u1", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test" };
  const ParentArea = env.load("screens/parentApp/ParentAppArea.js").default;
  const parentTree = env.render(ParentArea, { page: "parentProfile", user, onNavigate() {}, onLogout: logOut });
  const parentProfile = all(parentTree).find((n) => n.type?.name === "AdminProfileScreen");
  assert.equal(parentProfile.props.user, user);
  assert.equal(parentProfile.props.onLogout, logOut);

  const adminEnv = environment();
  const AdminArea = adminEnv.load("screens/admin/AdminArea.js").default;
  const adminTree = adminEnv.render(AdminArea, { page: "adminProfile", user: SIGNED_IN, onNavigate() {}, onLogout: logOut });
  const adminProfile = all(adminTree).find((n) => n.type?.name === "AdminProfileScreen");
  assert.equal(adminProfile.props.user, SIGNED_IN);
  assert.equal(adminProfile.props.onLogout, logOut);
});
