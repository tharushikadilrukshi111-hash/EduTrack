// Run: node --test mobile/tests/admin-charts.test.cjs (from repository root).
// Admin charts: getUserStats, the three plain-View charts and the Insights tab.
// fetch, SecureStore and React hooks are mocked; nothing is device-tested.
const test = require("node:test");
const assert = require("node:assert/strict");
const { API_URL, tick, authValue, environment, reply, plain, all, text } = require("./support/screen-harness.cjs");

const STATS_URL = `${API_URL}/api/admin/users/stats`;
const month = (name, counts = {}) => {
  const m = { month: name, student: 0, teacher: 0, parent: 0, admin: 0, ...counts };
  return { ...m, total: m.student + m.teacher + m.parent + m.admin };
};
const MONTHS = [
  month("2026-07"), month("2026-08", { teacher: 2 }), month("2026-09"),
  month("2026-10"), month("2026-11", { parent: 1 }), month("2027-01", { student: 3, teacher: 1 }),
];
const STATS = {
  total: 120, byRole: { student: 80, teacher: 20, parent: 15, admin: 5 }, active: 113, inactive: 7, months: MONTHS,
};

const labelled = (tree, pattern) => all(tree).filter((n) => pattern.test(n.props?.accessibilityLabel || ""));
const style = (node) => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));

function charts(locale = "en") {
  const env = environment();
  env.setLocale(locale);
  return { env, mod: env.load("screens/admin/AdminCharts.js") };
}

test("getUserStats asks /stats with the admin token and checks every number", async () => {
  const env = environment();
  const api = env.load("api/adminUsers.js");
  env.respond(() => reply(200, STATS));
  assert.deepEqual(plain(await api.getUserStats()), STATS);
  assert.equal(env.requests[0].url, STATS_URL);
  assert.equal(env.requests[0].options.method, undefined);
  assert.equal(env.requests[0].options.headers.Authorization, authValue("admin-token"));

  const bad = [
    { ...STATS, total: -1 },
    { ...STATS, active: "113" },
    { ...STATS, byRole: { student: 80, teacher: 20, parent: 15 } },
    { ...STATS, months: [] },
    { ...STATS, months: [{ ...MONTHS[0], month: "July" }] },
    { ...STATS, months: [{ ...MONTHS[0], admin: 1.5 }] },
    { ...STATS, months: undefined },
  ];
  for (const body of bad) {
    env.respond(() => reply(200, body));
    await assert.rejects(api.getUserStats(), /Unexpected response from the server/);
  }
  env.respond(() => reply(403, { message: "Access denied" }));
  await assert.rejects(api.getUserStats(), /Access denied/);
});

test("chart helpers: percents, bar lengths and month names", () => {
  const { env, mod } = charts();
  assert.equal(mod.percentOf(80, 120), 67);
  assert.equal(mod.percentOf(5, 0), 0);
  assert.equal(mod.barPercent(80, 80), 100);
  assert.equal(mod.barPercent(20, 80), 25);
  assert.equal(mod.barPercent(1, 1000), 3, "tiny values stay visible");
  assert.equal(mod.barPercent(0, 80), 0);
  assert.equal(mod.barPercent(5, 0), 0);
  const en = env.load("localization/i18n.js").createI18n("en");
  const t = (key, params) => en.t(key, params);
  assert.deepEqual(plain(mod.monthParts("2026-07", t)), { year: "2026", month: 7, short: "Jul" });
  const si = env.load("localization/i18n.js").createI18n("si");
  assert.equal(mod.monthParts("2026-12", (key) => si.t(key)).short, "දෙසැ");
});

test("role chart: one bar per role, longest for the biggest role, numbers as text", () => {
  const { env, mod } = charts();
  const tree = env.render(mod.RoleChart, { byRole: STATS.byRole, total: 120 });
  assert.match(text(tree), /Users by role/);
  const rows = labelled(tree, /^(Students|Teachers|Parents|Admins): /);
  assert.deepEqual(rows.map((r) => r.props.accessibilityLabel),
    ["Students: 80 (67%)", "Teachers: 20 (17%)", "Parents: 15 (13%)", "Admins: 5 (4%)"]);
  for (const row of rows) assert.ok(text(row).includes(row.props.accessibilityLabel.split(": ")[1]), "number shown as text");

  const fills = rows.map((row) => all(row).find((n) => style(n).width?.endsWith?.("%")));
  assert.deepEqual(fills.map((f) => style(f).width), ["100%", "25%", "19%", "6%"]);
  assert.deepEqual(fills.map((f) => style(f).backgroundColor), ["#078692", "#173B64", "#9A5B00", "#6B3FA0"]);

  // One admin among 1000 students still gets a visible bar; an empty role gets none
  const tiny = env.render(mod.RoleChart, { byRole: { student: 1000, teacher: 0, parent: 0, admin: 1 }, total: 1001 });
  const width = (label) => style(all(labelled(tiny, label)[0]).find((n) => style(n).width?.endsWith?.("%"))).width;
  assert.equal(width(/^Admins: 1 \(0%\)$/), "3%");
  assert.equal(width(/^Teachers: 0 \(0%\)$/), "0%");

  const empty = env.render(mod.RoleChart, { byRole: { student: 0, teacher: 0, parent: 0, admin: 0 }, total: 0 });
  assert.match(text(empty), /No users yet/);
  assert.equal(labelled(empty, /^Students: /).length, 0);
});

test("monthly chart: six columns with totals, months, years and role colors", () => {
  const { env, mod } = charts();
  const tree = env.render(mod.MonthlyChart, { months: MONTHS });
  assert.match(text(tree), /7 new accounts in the last 6 months/);
  const columns = labelled(tree, /new/).filter((n) => n.props.accessible && n.props.style);
  assert.deepEqual(columns.map((c) => c.props.accessibilityLabel), [
    "Jul 2026: 0 new", "Aug 2026: 2 new, Teachers 2", "Sep 2026: 0 new", "Oct 2026: 0 new",
    "Nov 2026: 1 new, Parents 1", "Jan 2027: 4 new, Students 3, Teachers 1",
  ]);
  // Visible text under each column: total, month and (first column or January) the year
  assert.deepEqual(columns.map((c) => text(c)), [
    "0 Jul 2026", "2 Aug  ", "0 Sep  ", "0 Oct  ", "1 Nov  ", "4 Jan 2027",
  ]);

  const stack = (c) => all(c).find((n) => /%$/.test(style(n).height || ""));
  assert.deepEqual(columns.map((c) => style(stack(c)).height), ["0%", "50%", "0%", "0%", "25%", "100%"]);
  // January: teacher on top, students at the bottom, sized by count
  const parts = stack(columns[5]).props.children.flat().filter(Boolean);
  assert.deepEqual(parts.map((p) => [p.props.style.flex, p.props.style.backgroundColor]), [[1, "#173B64"], [3, "#078692"]]);
  assert.match(text(tree), /Students.*Teachers.*Parents.*Admins/, "legend");

  const quiet = env.render(mod.MonthlyChart, { months: MONTHS.map((m) => month(m.month)) });
  assert.match(text(quiet), /No new accounts in the last 6 months/);
  assert.equal(labelled(quiet, /new/).filter((n) => n.props.style).length, 0, "no empty columns drawn");
});

test("active chart: one bar split by count, with numbers and percents as text", () => {
  const { env, mod } = charts();
  let tree = env.render(mod.ActiveChart, { active: 113, inactive: 7 });
  assert.match(text(tree), /Active and inactive accounts/);
  assert.deepEqual(labelled(tree, /^(Active|Inactive): /).map((n) => n.props.accessibilityLabel),
    ["Active: 113 (94%)", "Inactive: 7 (6%)"]);
  const bar = all(tree).find((n) => style(n).height === 18);
  assert.deepEqual(bar.props.children.flat().filter(Boolean).map((p) => [p.props.style.flex, p.props.style.backgroundColor]),
    [[113, "#1E7A44"], [7, "#B52C40"]]);

  tree = env.render(mod.ActiveChart, { active: 4, inactive: 0 });
  assert.equal(all(tree).find((n) => style(n).height === 18).props.children.flat().filter(Boolean).length, 1);
  assert.ok(labelled(tree, /^Inactive: 0 \(0%\)$/).length);

  tree = env.render(mod.ActiveChart, { active: 0, inactive: 0 });
  assert.match(text(tree), /No users yet/);
  assert.equal(all(tree).some((n) => style(n).height === 18), false);
});

// ---------- Insights tab ----------

const ZERO = { total: 0, byRole: { student: 0, teacher: 0, parent: 0, admin: 0 }, active: 0, inactive: 0,
  months: MONTHS.map((m) => month(m.month)) };
const SERVER_ERROR = () => reply(500, { message: "Server error. Try again later." });
const button = (tree, label) => all(tree).find((n) => n.props?.accessibilityRole === "button" && n.props.accessibilityLabel === label);

function insights(locale = "en") {
  const env = environment();
  env.setLocale(locale);
  const Screen = env.load("screens/admin/AdminInsightsScreen.js").default;
  return { env, show: () => env.render(Screen, {}) };
}

test("insights: placeholders while loading, then summary cards and the three charts", async () => {
  const { env, show } = insights();
  env.respond(() => reply(200, STATS));
  let tree = show();
  assert.match(text(tree), /Insights/);
  assert.ok(labelled(tree, /^Loading insights\.\.\.$/).length, "loading label");
  const grey = all(tree).filter((n) => n.props?.style && style(n).backgroundColor === "#E6ECF3");
  assert.ok(grey.length >= 9 + 3 * 5, "grey summary cards and three chart placeholders");
  assert.equal(labelled(tree, /^(Students|Total users): /).length, 0, "no numbers before data");

  await tick(); tree = show();
  assert.deepEqual(env.requests.map((r) => r.url), [STATS_URL]);
  assert.equal(env.requests[0].options.headers.Authorization, authValue("admin-token"));
  assert.equal(labelled(tree, /^Loading insights/).length, 0);
  // Summary cards: total, active and this month's new accounts (the last month in the list)
  assert.deepEqual(labelled(tree, /^(Total users|Active accounts|New this month): /).map((n) => n.props.accessibilityLabel),
    ["Total users: 120", "Active accounts: 113", "New this month: 4"]);
  for (const card of labelled(tree, /^(Total users|Active accounts|New this month): /)) {
    assert.ok(text(card).includes(card.props.accessibilityLabel.split(": ")[1]), "number shown as text");
  }
  assert.ok(labelled(tree, /^Students: 80 \(67%\)$/).length, "role chart");
  assert.ok(labelled(tree, /^Jan 2027: 4 new/).length, "monthly chart");
  assert.ok(labelled(tree, /^Inactive: 7 \(6%\)$/).length, "active chart");
  assert.doesNotMatch(text(tree), /Could not load insights/);
});

test("insights: error with Retry, and a failed pull-to-refresh keeps the charts", async () => {
  const { env, show } = insights();
  env.respond(SERVER_ERROR);
  show(); await tick();
  let tree = show();
  assert.match(text(tree), /Could not load insights\./);
  assert.match(text(tree), /Server error/);
  assert.equal(labelled(tree, /^(Students|Total users): /).length, 0, "no charts after an error");

  env.respond(() => reply(200, STATS));
  button(tree, "Retry").props.onPress();
  await tick(); tree = show();
  assert.ok(labelled(tree, /^Students: 80/).length);
  assert.doesNotMatch(text(tree), /Could not load insights/);
  assert.equal(env.requests.length, 2);

  env.respond(SERVER_ERROR);
  tree.props.refreshControl.props.onRefresh();
  tree = show();
  assert.equal(tree.props.refreshControl.props.refreshing, true);
  assert.equal(labelled(tree, /^Loading insights/).length, 0, "a refresh keeps the charts instead of placeholders");
  await tick(); tree = show();
  assert.equal(tree.props.refreshControl.props.refreshing, false);
  assert.match(text(tree), /Could not load insights/);
  assert.ok(labelled(tree, /^Total users: 120$/).length, "old numbers stay visible");

  // A good refresh replaces the numbers and clears the error
  env.respond(() => reply(200, { ...STATS, total: 121, active: 114, byRole: { ...STATS.byRole, teacher: 21 } }));
  tree.props.refreshControl.props.onRefresh();
  await tick(); tree = show();
  assert.ok(labelled(tree, /^Total users: 121$/).length);
  assert.doesNotMatch(text(tree), /Could not load insights/);
});

test("insights: no accounts shows zeros and the empty messages", async () => {
  const { env, show } = insights();
  env.respond(() => reply(200, ZERO));
  show(); await tick();
  const tree = show();
  assert.deepEqual(labelled(tree, /^(Total users|Active accounts|New this month): /).map((n) => n.props.accessibilityLabel),
    ["Total users: 0", "Active accounts: 0", "New this month: 0"]);
  assert.equal((text(tree).match(/No users yet\./g) || []).length, 2, "role and active charts");
  assert.match(text(tree), /No new accounts in the last 6 months/);
  assert.equal(labelled(tree, /^Students: /).length, 0);
});

test("Insights tab: stats-chart icon next to Users, same look as the other tabs", () => {
  const env = environment();
  const { default: TabBar, ADMIN_TABS } = env.load("screens/admin/AdminTabBar.js");
  const { ADMIN_PAGES } = env.load("screens/admin/AdminArea.js");
  assert.deepEqual(plain(ADMIN_TABS.map((tab) => tab.page)), ["dashboard", "adminUsers", "adminInsights", "adminProfile"]);
  assert.ok(ADMIN_PAGES.includes("adminInsights"), "App.js hands the page to AdminArea");
  const opened = [];
  const icon = (tab) => all(tab).find((n) => n.type === "Ionicons").props;
  let tree = env.render(TabBar, { page: "dashboard", onNavigate: (p) => opened.push(p) });
  let tab = all(tree).find((n) => n.props?.accessibilityRole === "tab" && n.props.accessibilityLabel === "Insights");
  assert.equal(icon(tab).name, "stats-chart-outline");
  assert.equal(icon(tab).color, "#5E6E84");
  tab.props.onPress();
  assert.deepEqual(opened, ["adminInsights"]);

  tree = env.render(TabBar, { page: "adminInsights", onNavigate() {} });
  tab = all(tree).find((n) => n.props?.accessibilityRole === "tab" && n.props.accessibilityLabel === "Insights");
  assert.equal(tab.props.accessibilityState.selected, true);
  assert.equal(icon(tab).name, "stats-chart");
  assert.equal(icon(tab).color, "#078692");
  assert.equal(style(tab).backgroundColor, "#E3F3F4");
});

test("charts switch to Sinhala text", () => {
  const { env, mod } = charts("si");
  const tr = env.load("localization/i18n.js").createI18n("si");
  let tree = env.render(mod.MonthlyChart, { months: MONTHS });
  assert.ok(text(tree).includes(tr.t("admin.charts.newAccounts")));
  assert.ok(text(tree).includes(tr.t("admin.charts.newTotal", { count: 7 })));
  const january = tr.t("admin.charts.monthColumn", { month: "ජන 2027", total: 4 });
  assert.ok(all(tree).some((n) => (n.props?.accessibilityLabel || "").startsWith(january)), january);
  tree = env.render(mod.RoleChart, { byRole: STATS.byRole, total: 120 });
  assert.ok(text(tree).includes(tr.t("admin.charts.byRole")));
  const students = `${tr.t("admin.stats.students")}: ${tr.t("admin.charts.valuePercent", { value: 80, percent: 67 })}`;
  assert.equal(students.includes("සියයට 67"), true);
  assert.ok(all(tree).some((n) => n.props?.accessibilityLabel === students), students);
});

test("Insights screen and tab in Sinhala", async () => {
  const { env, show } = insights("si");
  env.respond(() => reply(200, STATS));
  show(); await tick();
  const tree = show();
  assert.ok(text(tree).includes("විශ්ලේෂණ"), "title");
  const tr = env.load("localization/i18n.js").createI18n("si");
  assert.ok(labelled(tree, new RegExp(`^${tr.t("admin.insights.newThisMonth")}: 4$`)).length);

  const tabEnv = environment();
  tabEnv.setLocale("si");
  const TabBar = tabEnv.load("screens/admin/AdminTabBar.js").default;
  const tabs = all(tabEnv.render(TabBar, { page: "dashboard", onNavigate() {} })).filter((n) => n.props?.accessibilityRole === "tab");
  assert.equal(tabs[2].props.accessibilityLabel, "විශ්ලේෂණ");
});
