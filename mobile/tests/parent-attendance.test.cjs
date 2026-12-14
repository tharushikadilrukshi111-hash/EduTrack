// Run: node --test mobile/tests/parent-attendance.test.cjs (from repository root).
// The parent's Attendance tab (EDU-101, EDU-106): API client for the child's attendance days and
// the statistics (EDU-105), the helpers, every screen state and Sinhala.
// fetch and SecureStore are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, tick, authValue, environment, reply, deferred, plain, all, text } = require("./support/screen-harness.cjs");

const API = `${API_URL}/api/parent/children`;
const CHILDREN = [
  { id: "s1", name: "Nethmi Silva", email: "nethmi@example.test", registrationNumber: "ET-2026-0001", dateOfBirth: null },
  { id: "s2", name: "Kavin Silva", email: null, registrationNumber: "ET-2026-0002", dateOfBirth: null },
];
const ZERO = { present: 0, absent: 0, late: 0, excused: 0, total: 0, percentage: null };
const STATS = {
  student: { id: "s1", registrationNumber: "ET-2026-0001" },
  months: 3,
  from: "2026-10-01",
  to: "2026-12-14",
  summary: { present: 2, absent: 1, late: 1, excused: 1, total: 5, percentage: 60 },
  monthly: [
    { month: "2026-10", ...ZERO },
    { month: "2026-11", present: 1, absent: 1, late: 0, excused: 1, total: 3, percentage: 33.3 },
    { month: "2026-12", present: 1, absent: 0, late: 1, excused: 0, total: 2, percentage: 100 },
  ],
  classes: [
    { classId: "c1", className: "Grade 10 Maths", subject: "Maths", present: 2, absent: 1, late: 0, excused: 0, total: 3, percentage: 66.7 },
    { classId: "c2", className: "Grade 10 Science", subject: "Science", present: 0, absent: 0, late: 1, excused: 1, total: 2, percentage: 50 },
  ],
};
const EMPTY_STATS = { ...STATS, summary: ZERO, monthly: STATS.monthly.map((m) => ({ month: m.month, ...ZERO })), classes: [] };
const record = (date, classId, className, status) => ({ date, classId, className, subject: null, status, method: "manual", note: null });
const DAYS = {
  student: { id: "s1", registrationNumber: "ET-2026-0001" },
  from: "2026-11-15",
  to: "2026-12-14",
  summary: { present: 1, absent: 1, late: 1, excused: 1, total: 4, percentage: 50 },
  classes: [],
  records: [
    record("2026-12-12", "c1", "Grade 10 Maths", "present"),
    record("2026-12-10", "c2", "Grade 10 Science", "late"),
    record("2026-12-03", "gone", null, "absent"),
    record("2026-11-20", "c2", "Grade 10 Science", "excused"),
  ],
};
const NO_DAYS = { ...DAYS, summary: ZERO, records: [] };
const S2_STATS = { ...STATS, student: { id: "s2" }, summary: { present: 9, absent: 1, late: 0, excused: 0, total: 10, percentage: 90 } };
const S2_DAYS = { ...DAYS, student: { id: "s2" }, records: [record("2026-12-11", "c3", "Art club", "present")] };

const settle = async () => { for (let i = 0; i < 6; i += 1) await tick(); };
const labelled = (tree, label) => all(tree).find((n) => n.props?.accessibilityLabel === label);
const pressable = (tree, label) => all(tree).find((n) => n.type === "TouchableOpacity" && n.props.accessibilityLabel === label);
const charts = ["MonthRateChart", "ClassRateChart"];

// Answers by kind of request; a function is called each time (for deferred or changing answers)
function routes(map) {
  return (url) => {
    const path = url.slice(API.length);
    const kind = path === "" ? "children"
      : /^\/([^/]+)\/attendance\/stats\?/.test(path) ? `${path.split("/")[1]}/stats`
      : /^\/([^/]+)\/attendance(\?|$)/.test(path) ? `${path.split("/")[1]}/days` : null;
    assert.ok(kind && kind in map, `unexpected request ${url}`);
    const value = map[kind];
    return typeof value === "function" ? value(url) : reply(200, value);
  };
}

function screen({ children = [CHILDREN[0]], stats = STATS, days = DAYS, locale, answers } = {}) {
  const env = environment({ token: "parent-token", expanded: charts });
  if (locale) env.setLocale(locale);
  env.respond(routes(answers || { children: { count: children.length, children }, "s1/stats": stats, "s1/days": days,
    "s2/stats": S2_STATS, "s2/days": S2_DAYS }));
  const module = env.load("screens/parentApp/ParentAttendanceScreen.js");
  const chosen = [];
  const props = { selectedChildId: null, onSelectChild: (id) => { chosen.push(id); props.selectedChildId = id; } };
  return { env, module, props, chosen, show: () => env.render(module.default, props) };
}
// Render, let the children load, render again so the child's requests start, and let them finish
async function loaded(view) {
  view.show(); await settle(); view.show(); await settle();
  return view.show();
}

// ---------- API client ----------

test("getChildAttendance asks for the child's days in a range and checks the reply", async () => {
  const env = environment({ token: "parent-token" });
  const api = env.load("api/parentApp.js");
  env.respond(() => reply(200, DAYS));
  const data = plain(await api.getChildAttendance("s1", { from: "2026-10-01", to: "2026-12-14" }));
  assert.equal(env.requests[0].url, `${API}/s1/attendance?from=2026-10-01&to=2026-12-14`);
  assert.equal(env.requests[0].options.method, undefined, "a plain GET");
  assert.equal(env.requests[0].options.headers.Authorization, authValue("parent-token"));
  assert.deepEqual(data, { from: DAYS.from, to: DAYS.to, summary: DAYS.summary, classes: [], records: DAYS.records });

  // Without a range the server's default (last 30 days) is used; ids are encoded
  await api.getChildAttendance("s/1?x");
  assert.equal(env.requests.at(-1).url, `${API}/s%2F1%3Fx/attendance`);

  // No records is a normal answer, with a null percentage
  env.respond(() => reply(200, NO_DAYS));
  assert.deepEqual(plain(await api.getChildAttendance("s1")).records, []);

  for (const bad of [{ ...DAYS, records: undefined }, { ...DAYS, classes: null }, { ...DAYS, summary: { ...DAYS.summary, percentage: "50" } },
    { ...DAYS, summary: { ...DAYS.summary, late: undefined } }, null]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.getChildAttendance("s1"), /Unexpected response/);
  }
});

test("getChildAttendanceStats asks for 3 months by default and checks every month and class", async () => {
  const env = environment({ token: "parent-token" });
  const api = env.load("api/parentApp.js");
  env.respond(() => reply(200, STATS));
  const data = plain(await api.getChildAttendanceStats("s1"));
  assert.equal(env.requests[0].url, `${API}/s1/attendance/stats?months=3`);
  assert.equal(env.requests[0].options.headers.Authorization, authValue("parent-token"));
  assert.deepEqual(data, { months: 3, from: STATS.from, to: STATS.to, summary: STATS.summary, monthly: STATS.monthly, classes: STATS.classes });
  await api.getChildAttendanceStats("s1", 6);
  assert.equal(env.requests.at(-1).url, `${API}/s1/attendance/stats?months=6`);

  env.respond(() => reply(200, EMPTY_STATS));
  assert.equal(plain(await api.getChildAttendanceStats("s1")).summary.percentage, null, "null stays null, not 0");

  for (const bad of [{ ...STATS, monthly: undefined }, { ...STATS, classes: "none" }, { ...STATS, summary: undefined },
    { ...STATS, monthly: [{ ...STATS.monthly[1], month: undefined }] }, { ...STATS, monthly: [{ ...STATS.monthly[1], total: "3" }] },
    { ...STATS, classes: [{ ...STATS.classes[0], percentage: undefined }] }]) {
    env.respond(() => reply(200, bad));
    await assert.rejects(api.getChildAttendanceStats("s1"), /Unexpected response/);
  }
});

test("attendance requests: no child means no request, and server errors are readable", async () => {
  const env = environment({ token: "parent-token" });
  const api = env.load("api/parentApp.js");
  for (const id of [undefined, null, ""]) {
    await assert.rejects(api.getChildAttendance(id), /No child selected/);
    await assert.rejects(api.getChildAttendanceStats(id), /No child selected/);
  }
  assert.equal(env.requests.length, 0);

  env.respond(() => reply(403, { message: "Access denied" }));
  await assert.rejects(api.getChildAttendanceStats("s9"), /Access denied/);
  env.respond(() => reply(400, { message: "Choose months from 1 to 6." }));
  await assert.rejects(api.getChildAttendanceStats("s1", 9), /Choose months from 1 to 6/);
  env.respond(() => reply(400, { message: "Choose a range of at most 92 days." }));
  await assert.rejects(api.getChildAttendance("s1", { from: "2026-01-01", to: "2026-12-01" }), /at most 92 days/);
  env.respond(() => reply(401, {}));
  await assert.rejects(api.getChildAttendance("s1"), /Session expired/);
});

// ---------- Helpers ----------

test("helpers: Sri Lanka days, the two filter ranges, dates, percentages and colours", () => {
  const env = environment();
  const { sriLankaDay, rangeFor, formatDay, FILTERS, STATUS_TONES } = env.load("screens/parentApp/ParentAttendanceScreen.js");
  const { rateColor, percentText } = env.load("screens/parentApp/ParentAttendanceCharts.js");
  const i18n = env.load("localization/i18n.js").createI18n("en");
  const t = (key, params) => i18n.t(key, params);

  // 18:29 UTC is 23:59 in Colombo; 18:30 UTC is already the next day
  assert.equal(sriLankaDay(new Date("2026-11-30T18:29:00Z")), "2026-11-30");
  assert.equal(sriLankaDay(new Date("2026-11-30T18:30:00Z")), "2026-12-01");

  const now = new Date("2026-12-13T20:00:00Z"); // 14 December, 01:30 in Colombo
  assert.deepEqual(plain(rangeFor("30d", now)), { from: "2026-11-15", to: "2026-12-14" }, "30 days, both included");
  assert.deepEqual(plain(rangeFor("3m", now)), { from: "2026-10-01", to: "2026-12-14" }, "the same months as the charts");
  assert.deepEqual(plain(rangeFor("3m", new Date("2026-02-10T00:00:00Z"))), { from: "2025-12-01", to: "2026-02-10" }, "across a new year");
  // The longest "3 months" (October to December) is 92 days, the server's limit
  const longest = rangeFor("3m", new Date("2026-12-31T12:00:00Z"));
  assert.equal((Date.parse(longest.to) - Date.parse(longest.from)) / 86400000 + 1, 92);
  assert.deepEqual(plain(FILTERS.map((f) => f.id)), ["30d", "3m"]);

  assert.equal(formatDay("2026-12-03", t), "3 Dec 2026");
  assert.equal(formatDay("soon", t), "soon");
  assert.equal(percentText(66.7), "66.7%");
  assert.equal(percentText(0), "0%");
  assert.equal(percentText(null), "-");
  assert.deepEqual([rateColor(80), rateColor(79.9), rateColor(60), rateColor(59.9), rateColor(null)],
    ["#1E7A44", "#9A5B00", "#9A5B00", "#B52C40", "#5E6E84"]);
  assert.deepEqual(plain(Object.keys(STATUS_TONES)), ["present", "late", "absent", "excused"]);
});

// ---------- Screen ----------

test("attendance tab: loading placeholders, then cards, both charts and the coloured list of days", async () => {
  const view = screen();
  let tree = view.show();
  assert.match(text(tree), /Attendance/);
  assert.ok(labelled(tree, "Loading attendance..."), "children placeholder");
  await settle(); tree = view.show();
  assert.ok(labelled(tree, "Loading attendance summary..."), "cards and charts placeholder");
  assert.ok(labelled(tree, "Loading attendance days..."), "list placeholder");
  await settle(); tree = view.show();

  const { rangeFor } = view.module;
  const range = rangeFor("30d");
  assert.deepEqual(view.env.requests.map((r) => r.url), [API, `${API}/s1/attendance/stats?months=3`,
    `${API}/s1/attendance?from=${range.from}&to=${range.to}`]);
  assert.ok(view.env.requests.every((r) => r.options.headers.Authorization === authValue("parent-token")));
  assert.equal(labelled(tree, "Loading attendance summary..."), undefined);
  assert.equal(labelled(tree, "Loading attendance days..."), undefined);
  assert.doesNotMatch(text(tree), /Choose a child/, "no selector for one child");

  // Summary cards
  assert.match(text(tree), /Summary - last 3 months/);
  for (const label of ["Attendance rate: 60%", "Present: 2", "Late: 1", "Absent: 1", "Excused: 1"]) assert.ok(labelled(tree, label), label);
  assert.match(text(tree), /3 of 5 classes attended/);

  // Monthly chart: one column per month, as tall as its percentage
  assert.match(text(tree), /Attendance by month/);
  const months = [["Oct 2026: no records", "0%"], ["Nov 2026: 33.3% attended, 1 of 3", "33%"], ["Dec 2026: 100% attended, 2 of 2", "100%"]];
  for (const [label, height] of months) {
    const column = labelled(tree, label);
    assert.ok(column, label);
    assert.ok(all(column).some((n) => n.type === "View" && n.props.style?.[1]?.height === height), `${label} is ${height} tall`);
  }
  assert.match(text(labelled(tree, months[0][0])), /^- /, "a month with no records shows a dash, not 0%");

  // Class chart: one bar per class, as long as its percentage
  assert.match(text(tree), /Attendance by class/);
  const maths = labelled(tree, "Grade 10 Maths: 66.7% attended, 2 of 3");
  assert.ok(all(maths).some((n) => n.props?.style?.[1]?.width === "67%"));
  assert.ok(labelled(tree, "Grade 10 Science: 50% attended, 1 of 2"));

  // Days: date, class and a coloured status badge; a missing class name is explained
  const rows = [["12 Dec 2026, Grade 10 Maths: Present", "#E3F4EA"], ["10 Dec 2026, Grade 10 Science: Late", "#FFF3DF"],
    ["3 Dec 2026, Class not found: Absent", "#FFF0F1"], ["20 Nov 2026, Grade 10 Science: Excused", "#E6EEF8"]];
  for (const [label, background] of rows) {
    const row = labelled(tree, label);
    assert.ok(row, label);
    assert.ok(all(row).some((n) => n.type === "View" && n.props.style?.[1]?.backgroundColor === background), `${label} badge colour`);
  }
  assert.equal(pressable(tree, "Last 30 days").props.accessibilityState.selected, true);
  assert.equal(pressable(tree, "Last 3 months").props.accessibilityState.selected, false);
  assert.doesNotMatch(text(tree), /null|NaN|undefined/);
});

test("attendance tab: the filter loads the last 3 months, and a late 30-day answer is ignored", async () => {
  const slow = deferred();
  const asked = [];
  const view = screen({ answers: { children: { count: 1, children: [CHILDREN[0]] }, "s1/stats": STATS,
    "s1/days": (url) => { asked.push(url); return asked.length === 1 ? slow.promise : reply(200, { ...DAYS, records: [DAYS.records[3]] }); } } });
  let tree = await loaded(view);
  assert.ok(labelled(tree, "Loading attendance days..."), "the 30-day list is still loading");

  pressable(tree, "Last 3 months").props.onPress();
  tree = view.show(); await settle(); tree = view.show();
  const range = view.module.rangeFor("3m");
  assert.equal(asked[1], `${API}/s1/attendance?from=${range.from}&to=${range.to}`);
  assert.equal(pressable(tree, "Last 3 months").props.accessibilityState.selected, true);
  assert.ok(labelled(tree, "20 Nov 2026, Grade 10 Science: Excused"));
  assert.equal(view.env.requests.filter((r) => r.url.includes("/stats")).length, 1, "the charts are not loaded again");

  // The old 30-day answer arrives late: it must not replace the 3-month list
  slow.resolve(reply(200, DAYS));
  await settle(); tree = view.show();
  assert.equal(labelled(tree, "12 Dec 2026, Grade 10 Maths: Present"), undefined);
  assert.ok(labelled(tree, "20 Nov 2026, Grade 10 Science: Excused"));

  pressable(tree, "Last 30 days").props.onPress();
  tree = view.show(); await settle(); tree = view.show();
  assert.equal(asked.length, 3, "switching back asks again");
});

test("attendance tab: nothing marked yet shows the summary with dashes and the friendly message", async () => {
  const view = screen({ stats: EMPTY_STATS, days: NO_DAYS });
  const tree = await loaded(view);
  // The summary is there, with a dash for the rate and for every count
  assert.match(text(tree), /Summary - last 3 months/);
  const rate = labelled(tree, "Attendance rate: No records yet");
  assert.ok(rate, "rate card");
  assert.ok(all(rate).some((n) => n.type === "Text" && n.props.children?.[0] === "-"), "the rate is a dash");
  for (const status of ["Present", "Late", "Absent", "Excused"]) {
    const card = labelled(tree, `${status}: No records yet`);
    assert.ok(card, status);
    assert.ok(all(card).some((n) => n.type === "Text" && n.props.children?.[0] === "-"), `${status} is a dash`);
  }
  // ...and the friendly message under it, not a lone card
  assert.match(text(tree), /No attendance has been marked yet/);
  assert.match(text(tree), /after a teacher marks it/);
  const shown = text(tree);
  assert.ok(shown.indexOf("Attendance rate") < shown.indexOf("No attendance has been marked yet"), "summary first, then the message");
  // No empty charts, no empty list, and never zeros or 0%
  assert.doesNotMatch(shown, /Attendance by month|Attendance by class|Attendance days|Last 30 days|0%|0 of 0|null|NaN|undefined/);
  assert.equal(labelled(tree, "Present: 0"), undefined);
  assert.equal(all(tree).filter((n) => n.type === "Text" && /^\d/.test(String(n.props.children?.[0] ?? ""))).length, 0, "no numbers at all");
});

test("attendance tab: a period with no days says so, and the cards and charts stay", async () => {
  const tree = await loaded(screen({ days: NO_DAYS }));
  assert.match(text(tree), /No attendance in this period/);
  assert.ok(labelled(tree, "Attendance rate: 60%"));
  assert.doesNotMatch(text(tree), /No attendance has been marked yet/);
});

test("attendance tab: no linked child shows the Home message and sends no attendance request", async () => {
  const view = screen({ children: [] });
  let tree = await loaded(view);
  assert.match(text(tree), /No child linked yet/);
  assert.match(text(tree), /contact your child's teacher/);
  assert.equal(view.env.requests.length, 1);

  view.env.respond(routes({ children: { count: 1, children: [CHILDREN[0]] }, "s1/stats": STATS, "s1/days": DAYS }));
  pressable(tree, "Check again").props.onPress();
  tree = await loaded(view);
  assert.ok(labelled(tree, "Attendance rate: 60%"));
});

test("attendance tab: each part has its own error box with Retry", async () => {
  let childrenAnswer = () => reply(500, { message: "Server error. Try again later." });
  let statsAnswer = () => reply(403, { message: "Access denied" });
  let daysAnswer = () => reply(400, { message: "Choose a range of at most 92 days." });
  const view = screen({ answers: { children: () => childrenAnswer(), "s1/stats": () => statsAnswer(), "s1/days": () => daysAnswer() } });
  view.show(); await settle();
  let tree = view.show();
  assert.match(text(tree), /Could not load your children/);
  assert.match(text(tree), /Server error/);

  childrenAnswer = () => reply(200, { count: 1, children: [CHILDREN[0]] });
  pressable(tree, "Retry").props.onPress();
  tree = await loaded(view);
  assert.match(text(tree), /Could not load the attendance summary/);
  assert.match(text(tree), /Access denied/);
  assert.match(text(tree), /Could not load the attendance days/);
  assert.match(text(tree), /at most 92 days/);
  const retries = all(tree).filter((n) => n.type === "TouchableOpacity" && n.props.accessibilityLabel === "Retry");
  assert.equal(retries.length, 2, "one Retry for the summary and one for the days");

  // Retry the summary only: the days keep their error
  statsAnswer = () => reply(200, STATS);
  const before = view.env.requests.length;
  retries[0].props.onPress();
  await settle(); tree = view.show();
  assert.deepEqual(view.env.requests.slice(before).map((r) => r.url), [`${API}/s1/attendance/stats?months=3`]);
  assert.ok(labelled(tree, "Attendance rate: 60%"));
  assert.match(text(tree), /Could not load the attendance days/);

  daysAnswer = () => reply(200, DAYS);
  pressable(tree, "Retry").props.onPress();
  await settle(); tree = view.show();
  assert.ok(labelled(tree, "12 Dec 2026, Grade 10 Maths: Present"));
  assert.doesNotMatch(text(tree), /Could not load/);
});

test("attendance tab: several children get a selector, and an old child's late answers are ignored", async () => {
  const slowStats = deferred(), slowDays = deferred();
  const view = screen({ answers: { children: { count: 2, children: CHILDREN }, "s1/stats": () => slowStats.promise,
    "s1/days": () => slowDays.promise, "s2/stats": S2_STATS, "s2/days": S2_DAYS } });
  let tree = await loaded(view);
  assert.match(text(tree), /Choose a child/);
  assert.equal(pressable(tree, "Nethmi Silva").props.accessibilityState.selected, true);
  assert.ok(labelled(tree, "Loading attendance summary..."));

  pressable(tree, "Kavin Silva").props.onPress();
  assert.deepEqual(view.chosen, ["s2"]);
  tree = view.show(); await settle(); tree = view.show();
  assert.equal(pressable(tree, "Kavin Silva").props.accessibilityState.selected, true);
  assert.ok(labelled(tree, "Attendance rate: 90%"));
  assert.ok(labelled(tree, "11 Dec 2026, Art club: Present"));

  slowStats.resolve(reply(200, STATS));
  slowDays.resolve(reply(200, DAYS));
  await settle(); tree = view.show();
  assert.ok(labelled(tree, "Attendance rate: 90%"));
  assert.equal(labelled(tree, "Attendance rate: 60%"), undefined);
  assert.equal(labelled(tree, "12 Dec 2026, Grade 10 Maths: Present"), undefined);
});

test("attendance tab: pull to refresh reloads everything, and a failed refresh keeps what is shown", async () => {
  let percentage = 60, fail = false;
  const view = screen({ answers: {
    children: () => (fail ? reply(503, { message: "Server is busy." }) : reply(200, { count: 1, children: [CHILDREN[0]] })),
    "s1/stats": () => (fail ? reply(503, { message: "Server is busy." }) : reply(200, { ...STATS, summary: { ...STATS.summary, percentage } })),
    "s1/days": () => (fail ? reply(503, { message: "Server is busy." }) : reply(200, DAYS)),
  } });
  let tree = await loaded(view);
  assert.ok(labelled(tree, "Attendance rate: 60%"));

  percentage = 80;
  const count = view.env.requests.length;
  const refreshing = tree.props.refreshControl.props.onRefresh();
  tree = view.show();
  assert.equal(tree.props.refreshControl.props.refreshing, true);
  assert.ok(labelled(tree, "Attendance rate: 60%"), "no placeholders while refreshing");
  await refreshing; tree = view.show();
  assert.equal(view.env.requests.length, count + 3, "children, stats and days again");
  assert.ok(labelled(tree, "Attendance rate: 80%"));
  assert.equal(tree.props.refreshControl.props.refreshing, false);

  fail = true;
  await tree.props.refreshControl.props.onRefresh();
  tree = view.show();
  assert.ok(labelled(tree, "Attendance rate: 80%"));
  assert.ok(labelled(tree, "12 Dec 2026, Grade 10 Maths: Present"));
  assert.match(text(tree), /Could not load your children/);
  assert.match(text(tree), /Could not load the attendance summary/);
  assert.match(text(tree), /Could not load the attendance days/);
});

test("attendance tab switches to Sinhala text, including the tab bar", async () => {
  const view = screen({ locale: "si" });
  const tr = view.env.load("localization/i18n.js").createI18n("si");
  const tree = await loaded(view);
  for (const key of ["parentAttendance.title", "parentAttendance.subtitle", "parentAttendance.summaryTitle", "parentAttendance.rate",
    "parentAttendance.monthlyTitle", "parentAttendance.classTitle", "parentAttendance.days", "parentAttendance.last30",
    "parentAttendance.last3Months", "parentAttendance.status.present", "parentAttendance.status.late",
    "parentAttendance.status.absent", "parentAttendance.status.excused", "parentAttendance.unknownClass"]) {
    assert.ok(text(tree).includes(tr.t(key)), key);
  }
  assert.ok(labelled(tree, `${tr.t("parentAttendance.rate")}: 60%`));
  assert.ok(labelled(tree, `12 ${tr.t("admin.monthsShort.m12")} 2026, Grade 10 Maths: ${tr.t("parentAttendance.status.present")}`));
  assert.ok(labelled(tree, tr.t("parentAttendance.monthNone", { month: `${tr.t("admin.monthsShort.m10")} 2026` })));
  assert.doesNotMatch(text(tree), /Present|Absent|Attendance rate|Last 30 days|\[missing/);

  const empty = await loaded(screen({ locale: "si", stats: EMPTY_STATS, days: NO_DAYS }));
  assert.ok(text(empty).includes(tr.t("parentAttendance.emptyTitle")));
  assert.ok(labelled(empty, `${tr.t("parentAttendance.rate")}: ${tr.t("parentAttendance.noRate")}`), "Sinhala empty summary");
  assert.ok(text(await loaded(screen({ locale: "si", days: NO_DAYS }))).includes(tr.t("parentAttendance.noDays")));

  const env = view.env;
  const area = env.load("screens/parentApp/ParentAppArea.js");
  const bar = env.render(area.default, { page: "parentAttendance", user: { name: "Kamala" }, onNavigate() {}, onLogout: async () => {} });
  const tabs = all(bar).filter((n) => n.props?.accessibilityRole === "tab");
  assert.deepEqual(tabs.map((n) => n.props.accessibilityLabel), [tr.t("admin.tabHome"), tr.t("parentAttendance.tab"), tr.t("admin.tabProfile")]);
  assert.equal(tabs[1].props.accessibilityState.selected, true);
  assert.ok(all(tabs[1]).some((n) => n.type === "Ionicons" && n.props.name === "calendar"), "filled calendar icon when chosen");
});
