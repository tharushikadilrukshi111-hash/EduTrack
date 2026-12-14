import React, { useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { getChildAttendance, getChildAttendanceStats, getMyChildren } from "../../api/parentApp";
import AdminButton from "../admin/AdminButton";
import { AdminHeader, AdminNotice } from "../admin/AdminParts";
import { monthParts } from "../admin/AdminCharts";
import { COLORS, roleStyle } from "../admin/adminTheme";
import { ClassRateChart, MonthRateChart, attendedOf, percentText, rateColor } from "./ParentAttendanceCharts";

const AMBER = roleStyle("parent");
const SRI_LANKA_OFFSET_MINUTES = 5 * 60 + 30;
const DAY = 86400000;

// The two list filters. "3m" covers the same calendar months as the charts (at most 92 days).
export const FILTERS = [
  { id: "30d", label: "parentAttendance.last30" },
  { id: "3m", label: "parentAttendance.last3Months" },
];

// Status badge colours: present green, late amber, absent red, excused blue
export const STATUS_TONES = {
  present: { color: COLORS.success, background: COLORS.successLight },
  late: { color: AMBER.color, background: AMBER.background },
  absent: { color: COLORS.danger, background: COLORS.dangerLight },
  excused: { color: COLORS.navy, background: "#E6EEF8" },
};
const STATUSES = Object.keys(STATUS_TONES);

// Today in Sri Lanka as "YYYY-MM-DD" (attendance days are Sri Lanka days, like on the server)
export function sriLankaDay(now = new Date()) {
  return new Date(now.getTime() + SRI_LANKA_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

// { from, to } for a filter: the last 30 days, or the first day of the month two months back up to today
export function rangeFor(filter, now = new Date()) {
  const to = sriLankaDay(now);
  if (filter === "3m") {
    const start = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 3, 1));
    return { from: start.toISOString().slice(0, 10), to };
  }
  return { from: sriLankaDay(new Date(now.getTime() - 29 * DAY)), to };
}

// "2026-12-13" -> "13 Dec 2026" with translated month names; anything else is shown as it is
export function formatDay(day, t) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ""));
  if (!match) return String(day || "");
  const { short } = monthParts(`${match[1]}-${match[2]}`, t);
  return `${Number(match[3])} ${short} ${match[1]}`;
}

// Parent Attendance tab (EDU-101 and EDU-106): child selector, summary cards and charts for the
// last 3 months, and the list of days with a "Last 30 days / Last 3 months" filter.
// The chosen child id is kept by ParentAppArea, so it is the same child as on the Home tab.
export default function ParentAttendanceScreen({ selectedChildId, onSelectChild }) {
  const { t } = useLanguage();
  // Children: { status: loading | ready | error, list, error }
  const [kids, setKids] = useState({ status: "loading", list: [], error: "" });
  // Charts of ONE child: { childId, status: loading | ready | error, data, error }
  const [stats, setStats] = useState(null);
  // Days of ONE child and filter: { key, status, data, error }
  const [days, setDays] = useState(null);
  const [filter, setFilter] = useState("30d");
  const [refreshing, setRefreshing] = useState(false);
  const kidsRequest = useRef(0);
  const statsRequest = useRef(0);
  const daysRequest = useRef(0);

  const list = kids.list;
  const child = list.find((c) => c.id === selectedChildId) || list[0] || null;
  const childId = child?.id || null;
  const daysKey = `${childId}|${filter}`;

  async function loadChildren(isRefresh = false) {
    const id = ++kidsRequest.current;
    if (!isRefresh) setKids((old) => ({ ...old, status: "loading", error: "" }));
    try {
      const next = await getMyChildren();
      if (id !== kidsRequest.current) return;
      setKids({ status: "ready", list: next, error: "" });
    } catch (err) {
      if (id !== kidsRequest.current) return;
      const error = err?.message || t("parentHome.loadFailed");
      // A failed refresh keeps the children already on screen
      setKids((old) => (isRefresh && old.status === "ready" ? { ...old, error } : { status: "error", list: [], error }));
    }
  }

  async function loadStats(forChild, isRefresh = false) {
    const id = ++statsRequest.current;
    if (!isRefresh) setStats({ childId: forChild, status: "loading", data: null, error: "" });
    try {
      const data = await getChildAttendanceStats(forChild, 3);
      // An answer for a child who is no longer chosen is ignored
      if (id !== statsRequest.current) return;
      setStats({ childId: forChild, status: "ready", data, error: "" });
    } catch (err) {
      if (id !== statsRequest.current) return;
      const error = err?.message || t("parentAttendance.statsFailed");
      setStats((old) =>
        isRefresh && old?.childId === forChild && old.status === "ready"
          ? { ...old, error }
          : { childId: forChild, status: "error", data: null, error }
      );
    }
  }

  async function loadDays(forChild, forFilter, isRefresh = false) {
    const id = ++daysRequest.current;
    const key = `${forChild}|${forFilter}`;
    if (!isRefresh) setDays({ key, status: "loading", data: null, error: "" });
    try {
      const data = await getChildAttendance(forChild, rangeFor(forFilter));
      // An answer for another child or another filter is ignored
      if (id !== daysRequest.current) return;
      setDays({ key, status: "ready", data, error: "" });
    } catch (err) {
      if (id !== daysRequest.current) return;
      const error = err?.message || t("parentAttendance.listFailed");
      setDays((old) =>
        isRefresh && old?.key === key && old.status === "ready" ? { ...old, error } : { key, status: "error", data: null, error }
      );
    }
  }

  useEffect(() => {
    loadChildren();
    return () => {
      kidsRequest.current += 1;
    };
  }, []);

  // A new child: load the charts for this child
  useEffect(() => {
    if (childId) loadStats(childId);
    return () => {
      statsRequest.current += 1;
    };
  }, [childId]);

  // A new child or filter: load the days again
  useEffect(() => {
    if (childId) loadDays(childId, filter);
    return () => {
      daysRequest.current += 1;
    };
  }, [childId, filter]);

  async function refresh() {
    setRefreshing(true);
    try {
      await Promise.all([
        loadChildren(true),
        childId ? loadStats(childId, true) : null,
        childId ? loadDays(childId, filter, true) : null,
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  const currentStats = stats?.childId === childId ? stats : null;
  const currentDays = days?.key === daysKey ? days : null;
  const childName = (c) => c?.name || t("parentHome.noName");
  const statusLabel = (status) => (STATUSES.includes(status) ? t(`parentAttendance.status.${status}`) : String(status));
  // No records at all in the last 3 months: one friendly message instead of zeros and empty charts
  const nothingMarked = currentStats?.status === "ready" && currentStats.data.summary.total === 0;

  // Red notice with a Retry button (shared AdminNotice)
  function errorBox(title, message, onRetry) {
    return (
      <AdminNotice title={title} message={message}>
        <View style={styles.retry}>
          <AdminButton title={t("common.retry")} icon="refresh" variant="danger" onPress={onRetry} />
        </View>
      </AdminNotice>
    );
  }

  function skeleton(label, rows) {
    return (
      <View style={styles.card} accessible accessibilityLabel={label} accessibilityLiveRegion="polite">
        {rows.map((width, i) => (
          <View key={i} style={[styles.skeleton, styles.skeletonLine, { width }]} />
        ))}
      </View>
    );
  }

  function selector() {
    return (
      <View style={styles.section}>
        <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
          {t("parentHome.chooseChild")}
        </LocalizedText>
        <View style={styles.chips}>
          {list.map((c) => {
            const selected = c.id === childId;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, selected && styles.chipSelected]}
                onPress={() => onSelectChild(c.id)}
                accessibilityRole="button"
                accessibilityLabel={childName(c)}
                accessibilityState={{ selected }}
              >
                <Ionicons
                  name={selected ? "checkmark-circle" : "person-circle-outline"}
                  size={18}
                  color={selected ? COLORS.white : COLORS.teal}
                  accessible={false}
                />
                <LocalizedText style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {childName(c)}
                </LocalizedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  }

  // Attendance rate card, then one card per status.
  // With no records every number is a dash ("-"), never 0% or a row of zeros.
  function summaryCards(summary) {
    const none = summary.total === 0;
    const rate = none ? null : summary.percentage;
    const rateValue = rate === null ? t("parentAttendance.noRate") : percentText(rate);
    const count = (status) => (none ? "-" : String(summary[status]));
    const spokenCount = (status) => (none ? t("parentAttendance.noRate") : summary[status]);
    return (
      <>
        <View
          style={[styles.card, styles.rateCard]}
          accessible
          accessibilityLabel={`${t("parentAttendance.rate")}: ${rateValue}`}
        >
          <View style={styles.rateIcon}>
            <Ionicons name="checkmark-done-outline" size={22} color={COLORS.teal} accessible={false} />
          </View>
          <View style={styles.rateBody}>
            <LocalizedText style={styles.statLabel}>{t("parentAttendance.rate")}</LocalizedText>
            <Text style={[styles.rateNumber, { color: rateColor(rate) }]}>{percentText(rate)}</Text>
            <LocalizedText style={styles.rateDetail}>
              {none
                ? t("parentAttendance.noRate")
                : t("parentAttendance.attendedOf", { value: attendedOf(summary), total: summary.total })}
            </LocalizedText>
          </View>
        </View>
        <View style={styles.grid}>
          {STATUSES.map((status) => {
            const tone = STATUS_TONES[status];
            const label = statusLabel(status);
            return (
              <View key={status} style={styles.statCard} accessible accessibilityLabel={`${label}: ${spokenCount(status)}`}>
                <View style={[styles.dot, { backgroundColor: tone.color }]} />
                <Text style={[styles.statNumber, { color: none ? COLORS.muted : tone.color }]}>{count(status)}</Text>
                <LocalizedText style={styles.statLabel}>{label}</LocalizedText>
              </View>
            );
          })}
        </View>
      </>
    );
  }

  function statsSection() {
    return (
      <View style={styles.section}>
        <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
          {t("parentAttendance.summaryTitle")}
        </LocalizedText>
        {(!currentStats || currentStats.status === "loading") &&
          skeleton(t("parentAttendance.statsLoading"), ["40%", "70%", "90%", "60%"])}
        {currentStats?.status === "error" &&
          errorBox(t("parentAttendance.statsFailed"), currentStats.error, () => loadStats(childId))}
        {currentStats?.status === "ready" && (
          <>
            {!!currentStats.error &&
              errorBox(t("parentAttendance.statsFailed"), currentStats.error, () => loadStats(childId, true))}
            {summaryCards(currentStats.data.summary)}
            {nothingMarked ? (
              // Nothing to chart or list yet: the summary (dashes) and a friendly message
              <View style={[styles.card, styles.empty]}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="calendar-outline" size={28} color={COLORS.teal} accessible={false} />
                </View>
                <LocalizedText accessibilityRole="header" style={styles.emptyTitle}>
                  {t("parentAttendance.emptyTitle")}
                </LocalizedText>
                <LocalizedText style={styles.emptyText}>{t("parentAttendance.emptyHint")}</LocalizedText>
              </View>
            ) : (
              <>
                <MonthRateChart monthly={currentStats.data.monthly} />
                {currentStats.data.classes.length > 0 && <ClassRateChart classes={currentStats.data.classes} />}
              </>
            )}
          </>
        )}
      </View>
    );
  }

  function dayRow(record, index) {
    const tone = STATUS_TONES[record.status] || { color: COLORS.muted, background: COLORS.background };
    const date = formatDay(record.date, t);
    const className = record.className || t("parentAttendance.unknownClass");
    const status = statusLabel(record.status);
    return (
      <View
        key={`${record.date}-${record.classId}-${index}`}
        style={[styles.dayRow, index > 0 && styles.divider]}
        accessible
        accessibilityLabel={`${date}, ${className}: ${status}`}
      >
        <View style={styles.dayBody}>
          <Text style={styles.dayDate}>{date}</Text>
          <LocalizedText style={styles.dayClass}>{className}</LocalizedText>
        </View>
        <View style={[styles.badge, { backgroundColor: tone.background }]}>
          <LocalizedText style={[styles.badgeText, { color: tone.color }]}>{status}</LocalizedText>
        </View>
      </View>
    );
  }

  function daysSection() {
    return (
      <View style={styles.section}>
        <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
          {t("parentAttendance.days")}
        </LocalizedText>
        <View style={styles.chips} accessibilityLabel={t("parentAttendance.filterLabel")}>
          {FILTERS.map((f) => {
            const selected = f.id === filter;
            return (
              <TouchableOpacity
                key={f.id}
                style={[styles.chip, selected && styles.chipSelected]}
                onPress={() => setFilter(f.id)}
                accessibilityRole="button"
                accessibilityLabel={t(f.label)}
                accessibilityState={{ selected }}
              >
                <LocalizedText style={[styles.chipText, selected && styles.chipTextSelected]}>{t(f.label)}</LocalizedText>
              </TouchableOpacity>
            );
          })}
        </View>
        {(!currentDays || currentDays.status === "loading") &&
          skeleton(t("parentAttendance.listLoading"), ["85%", "65%", "75%"])}
        {currentDays?.status === "error" &&
          errorBox(t("parentAttendance.listFailed"), currentDays.error, () => loadDays(childId, filter))}
        {currentDays?.status === "ready" && (
          <>
            {!!currentDays.error &&
              errorBox(t("parentAttendance.listFailed"), currentDays.error, () => loadDays(childId, filter, true))}
            {currentDays.data.records.length === 0 ? (
              <View style={styles.card}>
                <LocalizedText style={styles.emptyText}>{t("parentAttendance.noDays")}</LocalizedText>
              </View>
            ) : (
              <View style={styles.card}>{currentDays.data.records.map(dayRow)}</View>
            )}
          </>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[COLORS.teal]} tintColor={COLORS.teal} />
      }
    >
      <AdminHeader title={t("parentAttendance.title")} subtitle={t("parentAttendance.subtitle")} />

      {kids.status === "loading" && skeleton(t("parentAttendance.loading"), ["60%", "90%", "75%"])}

      {kids.status === "error" && errorBox(t("parentHome.loadFailed"), kids.error, () => loadChildren())}

      {kids.status === "ready" && !!kids.error &&
        errorBox(t("parentHome.loadFailed"), kids.error, () => loadChildren(true))}

      {/* No linked child: the same message as the Home tab */}
      {kids.status === "ready" && list.length === 0 && (
        <View style={[styles.card, styles.empty]}>
          <View style={styles.emptyIcon}>
            <Ionicons name="people-outline" size={28} color={COLORS.teal} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.emptyTitle}>
            {t("parentHome.noChildrenTitle")}
          </LocalizedText>
          <LocalizedText style={styles.emptyText}>{t("parentHome.noChildrenHint")}</LocalizedText>
          <View style={styles.emptyAction}>
            <AdminButton title={t("parentHome.checkAgain")} icon="refresh" light onPress={() => loadChildren()} />
          </View>
        </View>
      )}

      {kids.status === "ready" && child && (
        <>
          {list.length > 1 && selector()}
          {statsSection()}
          {!nothingMarked && daysSection()}
        </>
      )}
    </ScrollView>
  );
}

const card = {
  backgroundColor: COLORS.white,
  borderColor: COLORS.border,
  borderWidth: 1,
  borderRadius: 16,
};

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, gap: 22 },
  section: { gap: 10 },
  sectionTitle: { color: COLORS.navy, fontSize: 19, fontWeight: "800" },
  card: { ...card, padding: 16, gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  chipSelected: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { color: COLORS.navy, fontSize: 14, fontWeight: "700" },
  chipTextSelected: { color: COLORS.white },
  rateCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  rateIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  rateBody: { flex: 1, gap: 2 },
  rateNumber: { fontSize: 28, fontWeight: "800" },
  rateDetail: { color: COLORS.muted, fontSize: 13 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { ...card, flexGrow: 1, flexBasis: "45%", padding: 14, gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  statNumber: { fontSize: 24, fontWeight: "800" },
  statLabel: { color: COLORS.muted, fontSize: 13, fontWeight: "700" },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  divider: { borderTopWidth: 1, borderColor: COLORS.border, paddingTop: 12 },
  dayBody: { flex: 1, gap: 2 },
  dayDate: { color: COLORS.navy, fontSize: 15, fontWeight: "800" },
  dayClass: { color: COLORS.muted, fontSize: 13 },
  badge: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: "800" },
  empty: { alignItems: "center", paddingVertical: 24 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: COLORS.navy, fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyText: { color: COLORS.muted, fontSize: 14, textAlign: "center" },
  emptyAction: { marginTop: 4 },
  retry: { marginTop: 8, alignSelf: "flex-start" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonLine: { height: 14 },
});
