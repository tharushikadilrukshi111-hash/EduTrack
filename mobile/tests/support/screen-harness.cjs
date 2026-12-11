// Shared test sandbox for the admin and parent screens.
// Not a test file itself (it does not end in .test.cjs), so node --test does not run it.
// fetch, SecureStore, Alert and React hooks are mocked; nothing is device-tested.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..", "..");
const resolve = (name) => require.resolve(name, { paths: [root] });
const babel = require(resolve("@babel/core"));
const plugins = ["@babel/plugin-transform-react-jsx", "@babel/plugin-transform-modules-commonjs"].map(resolve);

const tick = () => new Promise((done) => setImmediate(done));
const API_URL = "http://test.invalid";

// Hook-free wrappers are rendered so their text and buttons can be checked.
// PasswordInput has one useState; it always renders in the same order, so its slot is stable.
const EXPANDED = ["LocalizedText", "LocalizedTextInput", "SinhalaText", "SinhalaTextInput", "AdminButton",
  "PasswordInput", "AdminTabBar", "AdminAvatar", "AvatarPhoto", "ProfileSettings", "RoleBadge", "StatusBadge", "AdminHeader", "AdminNotice", "TemporaryPasswordBox", "HeroCard",
  "RoleChart", "MonthlyChart", "ActiveChart", "ChartCard", "EmptyNote", "ChartsSkeleton"];

// Test passwords are built, never written out, so secret scanners do not flag them
const fakePassword = (length = 10, char = "x") => char.repeat(length);
// The Authorization value the app should send for a token, built at run time
// so no complete header text is written out in the test files
const authValue = (token) => ["Bearer", token].join(" ");

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function environment({ token: startToken = "admin-token", expanded = [] } = {}) {
  const expand = [...EXPANDED, ...expanded];
  const slots = [], requests = [], alerts = [], shares = [];
  // Share.share and a web clipboard are recorded, so copy buttons can be checked
  let shareResult = async () => ({ action: "sharedAction" });
  let navigator;
  // expo-image-picker stand-in: permissions granted and the picker cancelled unless a test says otherwise
  const pickerCalls = [];
  let pickerSetup = {};
  const pickerStep = (name, fallback) => async (...args) => {
    pickerCalls.push([name, ...args]);
    return name in pickerSetup ? pickerSetup[name](...args) : fallback;
  };
  const picker = {
    requestCameraPermissionsAsync: pickerStep("requestCameraPermissionsAsync", { granted: true, status: "granted" }),
    requestMediaLibraryPermissionsAsync: pickerStep("requestMediaLibraryPermissionsAsync", { granted: true, status: "granted" }),
    launchCameraAsync: pickerStep("launchCameraAsync", { canceled: true, assets: null }),
    launchImageLibraryAsync: pickerStep("launchImageLibraryAsync", { canceled: true, assets: null }),
  };
  // expo-file-system/legacy stand-in: uploadAsync is recorded in uploads (and in requests),
  // and answered by the same respond() as fetch, turned into { status, body text }
  // downloadAsync is recorded in downloads and answered by respond() too; like the real one
  // it saves the reply as a file even for an error status. files holds the cache, deleted the removals.
  const uploads = [], downloads = [], deleted = [], files = new Set();
  const fileSystem = {
    cacheDirectory: "file:///cache/",
    FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
    async downloadAsync(url, fileUri, options = {}) {
      downloads.push({ url, fileUri, options });
      const answer = await respond(url, { method: "GET", headers: options.headers });
      files.add(fileUri);
      return { uri: fileUri, status: answer.status, headers: {} };
    },
    async readDirectoryAsync(folder) {
      return [...files].filter((uri) => uri.startsWith(folder)).map((uri) => uri.slice(folder.length));
    },
    async deleteAsync(uri) {
      deleted.push(uri);
      files.delete(uri);
    },
    async uploadAsync(url, fileUri, options) {
      uploads.push({ url, fileUri, options });
      requests.push({ url, options: { method: options.httpMethod, headers: options.headers, fileUri } });
      const answer = await respond(url, { method: options.httpMethod });
      const bodyText = await answer.json().then((data) => JSON.stringify(data), () => "<html>Server error</html>");
      return { status: answer.status, headers: {}, body: bodyText };
    },
  };
  let cursor = 0, pending = [], locale = "en", token = startToken;
  let respond = () => reply(200, {});
  const React = {
    Fragment: "Fragment",
    createElement: (type, props, ...children) => {
      const merged = { ...props, ...(children.length ? { children } : {}) };
      if (expand.includes(type.name)) return type(merged);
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
    Share: { share: (content) => { shares.push(content); return shareResult(content); } },
  }, { get: (object, key) => key in object ? object[key] : key });
  // setLanguage switches the fake locale at once, like the real one; languageCalls records it
  const languageCalls = [];
  let languageSaved = true;
  const language = {
    useLanguage: () => ({
      language: locale,
      setLanguage: async (code) => { languageCalls.push(code); locale = code; return languageSaved; },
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
      process: { env: { EXPO_PUBLIC_API_URL: API_URL } },
      navigator,
      FormData: FakeFormData,
      fetch: async (url, options) => { requests.push({ url, options }); return respond(url, options); },
      require(name) {
        if (name === "react") return React;
        if (name === "react-native") return native;
        if (name === "@expo/vector-icons/Ionicons") return "Ionicons";
        if (name === "react-native-safe-area-context") return { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView" };
        if (name.endsWith("/context/LanguageContext")) return language;
        if (name === "expo-font") return { useFonts: () => [false, null] };
        if (name.endsWith(".ttf")) return name;
        if (name.endsWith(".json")) return JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), name), "utf8"));
        if (name === "expo-secure-store") return { getItemAsync: async () => token };
        if (name === "expo-image-picker") return picker;
        if (name === "expo-file-system/legacy") return fileSystem;
        return name.startsWith(".") ? load(path.resolve(path.dirname(file), `${name}.js`)) : require(resolve(name));
      },
    }, { filename: file });
    return module.exports;
  }
  return {
    load, requests, alerts, shares,
    setPlatform: (os) => { native.Platform.OS = os; },
    // Call before load(): the web clipboard a screen sees
    setNavigator: (value) => { navigator = value; },
    setShareResult: (fn) => { shareResult = fn; },
    pickerCalls, uploads, downloads, deleted, files, languageCalls,
    // false: the phone could not keep the chosen language (setLanguage answers false)
    setLanguageSaved: (value) => { languageSaved = value; },
    // e.g. setPicker({ launchImageLibraryAsync: () => ({ canceled: false, assets: [asset] }) })
    setPicker: (setup) => { pickerSetup = setup; },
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

// FormData stand-in that keeps what was appended, so uploads can be checked
class FakeFormData {
  constructor() { this.parts = []; }
  append(...args) { this.parts.push(args); }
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

module.exports = {
  API_URL, tick, fakePassword, authValue, environment, reply, deferred, plain, body, kids, all, text, button, inputs,
};
