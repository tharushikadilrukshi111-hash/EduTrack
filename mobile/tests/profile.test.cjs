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
// Where a downloaded photo is kept: the cache folder, with the user id and version in the name
const CACHE = "file:///cache/";
const localFile = (id, version) => `${CACHE}profile-photo-${id}-${version.replace(/[^A-Za-z0-9_-]/g, "_")}.img`;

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

  // Phones: FileSystem.uploadAsync (multipart PUT, field "photo", sign-in header), no FormData
  env.respond(() => reply(200, { hasPhoto: true, photoUpdatedAt: NEW_VERSION }));
  assert.deepEqual(plain(await api.uploadPhoto(ASSET)), { photoUpdatedAt: NEW_VERSION });
  assert.equal(env.uploads.length, 1);
  const upload = env.uploads[0];
  assert.equal(upload.url, `${PROFILE_URL}/photo`);
  assert.equal(upload.fileUri, ASSET.uri);
  assert.deepEqual(plain(upload.options), {
    httpMethod: "PUT", uploadType: 1, fieldName: "photo", mimeType: "image/jpeg",
    headers: { Authorization: authValue("admin-token") },
  });
  assert.equal(env.requests.at(-1).options.body, undefined, "fetch is not used on phones");
  await api.uploadPhoto({ ...ASSET, uri: "file:///cache/photo.png", mimeType: "image/png" });
  assert.equal(env.uploads[1].options.mimeType, "image/png");
  assert.equal(env.uploads[1].fileUri, "file:///cache/photo.png");
  await api.uploadPhoto({ ...ASSET, mimeType: undefined });
  assert.equal(env.uploads[2].options.mimeType, "image/jpeg", "unknown type is sent as JPEG");
  env.setToken(null);
  await assert.rejects(api.uploadPhoto(ASSET), /Please sign in again/);
  assert.equal(env.uploads.length, 3, "no upload without a sign-in");
  env.setToken("admin-token");

  // Phone replies are read like apiRequest: errors carry status, non-JSON replies still fail cleanly
  env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.status === 400 && /JPEG or PNG/.test(err.message)
    && err.messageKey === "profile.errors.photoType" && err.code === undefined);
  env.respond(() => reply(400, { message: 'Send one photo in the "photo" field.' }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.messageKey === "profile.errors.photoMissing");
  env.respond(() => reply(401, { message: "Invalid or expired token" }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.status === 401 && err.messageKey === "profile.errors.sessionExpired");
  env.respond(() => reply(403, { message: "Access denied" }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.messageKey === "profile.errors.accessDenied");
  env.respond(() => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("not JSON"); } }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => err.status === 502 && err.message === "API request failed."
    && err.messageKey === "profile.errors.server");
  env.respond(() => reply(200, { hasPhoto: true }));
  await assert.rejects(api.uploadPhoto(ASSET), (err) => /Unexpected response/.test(err.message) && err.messageKey === undefined);

  // Too large: refused before sending, or when the server says 413
  const count = env.uploads.length;
  await assert.rejects(api.uploadPhoto({ ...ASSET, fileSize: 2 * 1024 * 1024 + 1 }), (err) => err.code === "tooLarge");
  assert.equal(env.uploads.length, count, "nothing sent");
  env.respond(() => reply(413, { message: "Photo is too large. Maximum size is 2 MB." }));
  await assert.rejects(api.uploadPhoto({ ...ASSET, fileSize: undefined }), (err) => err.code === "tooLarge" && err.status === 413);

  // Web: the picker gives a File, sent in a FormData through fetch, with no JSON Content-Type
  env.setPlatform("web");
  const sent = env.uploads.length;
  const file = { kind: "web-file" };
  env.respond(() => reply(200, { hasPhoto: true, photoUpdatedAt: NEW_VERSION }));
  assert.deepEqual(plain(await api.uploadPhoto({ ...ASSET, uri: "blob:photo", file })), { photoUpdatedAt: NEW_VERSION });
  const web = env.requests.at(-1);
  assert.equal(env.uploads.length, sent, "no uploadAsync on the web");
  assert.equal(web.url, `${PROFILE_URL}/photo`);
  assert.equal(web.options.method, "PUT");
  assert.equal(web.options.headers["Content-Type"], undefined);
  assert.equal(web.options.headers.Authorization, authValue("admin-token"));
  assert.equal(web.options.body.parts.length, 1);
  assert.equal(web.options.body.parts[0][0], "photo");
  assert.equal(web.options.body.parts[0][1], file);
  assert.equal(web.options.body.parts[0][2], "photo.jpg");
  await api.uploadPhoto({ ...ASSET, mimeType: "image/png", file });
  assert.equal(env.requests.at(-1).options.body.parts[0][2], "photo.png");
  env.respond(() => reply(413, { message: "Photo is too large. Maximum size is 2 MB." }));
  await assert.rejects(api.uploadPhoto({ ...ASSET, fileSize: undefined, file }), (err) => err.code === "tooLarge");
  env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  await assert.rejects(api.uploadPhoto({ ...ASSET, file }), (err) => err.messageKey === "profile.errors.photoType");
  env.setPlatform("android");

  env.respond(() => reply(200, { removed: true }));
  await api.removePhoto();
  assert.equal(env.requests.at(-1).options.method, "DELETE");
  assert.equal(env.requests.at(-1).url, `${PROFILE_URL}/photo`);

});

test("photo source: downloaded with the sign-in header into the cache, one file per version", async () => {
  const env = environment();
  const api = env.load("api/profile.js");
  const OLD = PARENT.photoUpdatedAt;
  env.respond(() => reply(200, {}));

  // Success: the Image gets the local file, with no headers
  const first = await api.photoSource("parent-id", OLD);
  assert.deepEqual(plain(first), { uri: localFile("parent-id", OLD) });
  assert.equal(env.downloads.length, 1);
  assert.equal(env.downloads[0].url, `${PROFILE_URL}/photo/parent-id?v=${encodeURIComponent(OLD)}`);
  assert.equal(env.downloads[0].fileUri, localFile("parent-id", OLD));
  assert.deepEqual(plain(env.downloads[0].options.headers), { Authorization: authValue("admin-token") });
  assert.deepEqual(plain(env.deleted), []);

  // Another user's photo is kept when this user's changes
  await api.photoSource("other-id", OLD);
  // A new version: a new file name, and the old file for this user is deleted
  const second = await api.photoSource("parent-id", NEW_VERSION);
  assert.equal(second.uri, localFile("parent-id", NEW_VERSION));
  assert.notEqual(second.uri, first.uri);
  assert.deepEqual(plain(env.deleted), [localFile("parent-id", OLD)]);
  assert.deepEqual(plain([...env.files]).sort(), [localFile("other-id", OLD), localFile("parent-id", NEW_VERSION)].sort());

  // 404 or 401: null (initials), and the saved error reply is deleted; nothing crashes
  for (const status of [404, 401]) {
    env.respond(() => reply(status, { message: "No photo." }));
    assert.equal(await api.photoSource("parent-id", "v-" + status), null);
    assert.ok(!env.files.has(localFile("parent-id", "v-" + status)), `no file kept after ${status}`);
  }
  assert.ok(env.files.has(localFile("parent-id", NEW_VERSION)), "a failed download keeps the last good photo file");

  // Not signed in: null, nothing downloaded
  const count = env.downloads.length;
  env.setToken(null);
  assert.equal(await api.photoSource("parent-id", NEW_VERSION), null);
  assert.equal(env.downloads.length, count);
  env.setToken("admin-token");

  // Removing the photo: every cached file for that user goes, other users keep theirs
  await api.clearPhotoCache("parent-id");
  assert.deepEqual(plain([...env.files]), [localFile("other-id", OLD)]);

  // Web: initials as before, no download
  env.setPlatform("web");
  env.respond(() => reply(200, {}));
  assert.equal(await api.photoSource("parent-id", NEW_VERSION), null);
  assert.equal(env.downloads.length, count);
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
  assert.ok(button(tree, "English"));
  assert.ok(button(tree, "Change password"));
  assert.ok(button(tree, "Log out"));
  assert.ok(button(tree, "Edit profile"));
  assert.deepEqual(s.env.requests.map((r) => r.url), [PROFILE_URL]);
});

test("parent profile: the photo with the sign-in header, and My children", async () => {
  const s = profileScreen({ profile: PARENT, token: "parent-token",
    user: { id: "parent-id", name: "Kamala Silva", role: "parent", identifier: "kamala@example.test" } });
  const tree = await loaded(s);
  const image = photoNode(tree);
  assert.deepEqual(plain(image.props.source), { uri: localFile("parent-id", PARENT.photoUpdatedAt) });
  assert.equal(s.env.downloads[0].options.headers.Authorization, authValue("parent-token"));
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
  assert.equal(photoNode(tree).props.source.uri, localFile("admin-id", NEW_VERSION));
  assert.equal(s.env.downloads.at(-1).url, `${PROFILE_URL}/photo/admin-id?v=${encodeURIComponent(NEW_VERSION)}`);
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

  // Known server errors are shown in the user's own words; others show the server message
  s.env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  tree = await choose("Take photo");
  assert.match(text(tree), /The photo must be a JPEG or PNG image\./);
  s.env.respond(() => reply(500, { message: "Server error. Try again later." }));
  tree = await choose("Take photo");
  assert.match(text(tree), /The server had a problem\. Please try again later\./);
  s.env.respond(() => reply(409, { message: "Something odd happened." }));
  tree = await choose("Take photo");
  assert.match(text(tree), /Something odd happened\./);
  // The phone photo went through FileSystem.uploadAsync, not fetch
  assert.ok(s.env.uploads.length >= 4);
  assert.ok(s.env.uploads.every((u) => u.options.httpMethod === "PUT" && u.options.fieldName === "photo"));
});

test("photo errors in Sinhala: known errors translated, unknown ones use the general message", async () => {
  const s = profileScreen({ locale: "si" });
  await loaded(s);
  const choose = async () => {
    button(s.show(), "ඡායාරූපය වෙනස් කරන්න").props.onPress();
    await button(s.show(), "ඡායාරූපයක් ගන්න").props.onPress();
    return text(s.show());
  };
  s.env.setPicker({ launchCameraAsync: () => ({ canceled: false, assets: [ASSET] }) });
  s.env.respond(() => reply(400, { message: "Photo must be a JPEG or PNG image." }));
  assert.match(await choose(), /ඡායාරූපය JPEG හෝ PNG රූපයක් විය යුතුය\./);
  s.env.respond(() => reply(401, { message: "Invalid or expired token" }));
  assert.match(await choose(), /ඔබේ පිවිසුම කල් ඉකුත් වී ඇත/);
  s.env.respond(() => reply(413, { message: "Photo is too large. Maximum size is 2 MB." }));
  assert.match(await choose(), /මෙම ඡායාරූපය විශාල වැඩියි/);
  s.env.respond(() => reply(409, { message: "Something odd happened." }));
  const shown = await choose();
  assert.match(shown, /ඡායාරූපය යාවත්කාලීන කිරීමට නොහැකි විය\./);
  assert.doesNotMatch(shown, /Something odd/);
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
  assert.deepEqual(plain(s.env.deleted), [localFile("parent-id", PARENT.photoUpdatedAt)], "the cached file is deleted");
  assert.equal(s.env.files.size, 0);
});

test("photo that cannot be shown: a failed download or a broken image shows the initials", async () => {
  const user = { id: "parent-id", name: "Kamala Silva", role: "parent" };
  const s = profileScreen({ profile: PARENT, user });
  s.env.respond((url) => (url.includes("/photo/") ? reply(404, { message: "No photo." }) : reply(200, { profile: PARENT })));
  let tree = await loaded(s);
  assert.equal(s.env.downloads.length, 1);
  assert.equal(photoNode(tree), undefined, "404: initials");
  assert.match(text(tree), /KS/);
  assert.match(text(tree), /Kamala Silva/, "the screen still works");

  // The download worked but the file cannot be drawn: Image onError falls back to the initials
  const broken = profileScreen({ profile: PARENT, user });
  tree = await loaded(broken);
  const image = photoNode(tree);
  assert.ok(image);
  image.props.onError({ nativeEvent: { error: "decode failed" } });
  tree = broken.show();
  assert.equal(photoNode(tree), undefined);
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
  button(tree, "Log out").props.onPress();
  await button(s.show(), "Yes, log out").props.onPress();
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
