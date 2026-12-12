import React, { useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { getChildPayments, getChildResults, getMyChildren } from "../../api/parentApp";
import AdminButton from "../admin/AdminButton";
import AdminAvatar from "../admin/AdminAvatar";
import { AdminNotice, HeroCard } from "../admin/AdminParts";
import { COLORS, greetingKey, roleStyle } from "../admin/adminTheme";

const AMBER = roleStyle("parent");

// 7500 -> "7,500", 1250.5 -> "1,250.50" (no Intl, so it works the same on every phone)
export function formatAmount(value) {
  const n = Math.round(Number(value) * 100) / 100;
  const fixed = n.toFixed(Number.isInteger(n) ? 0 : 2);
  const [whole, cents] = fixed.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (cents ? `.${cents}` : "");
}

// "2012-04-02T00:00:00.000Z" -> "2012-04-02"; anything else -> ""
export function formatDate(value) {
  const match = /^\d{4}-\d{2}-\d{2}/.exec(String(value || ""));
  return match ? match[0] : "";
}

// Both summary requests for one child, at the same time
export async function loadChildSummary(childId) {
  const [results, payments] = await Promise.all([getChildResults(childId), getChildPayments(childId)]);
  return { results, payments };
}

// Parent Home tab (EDU-81): greeting, child selector, the chosen child's details and four summary cards.
// The chosen child id is kept by ParentAppArea, so it survives a trip to the Profile tab.
export default function ParentHomeScreen({ user, selectedChildId, onSelectChild }) {
  const { t } = useLanguage();
  // Children: { status: loading | ready | error, list, error }
  const [kids, setKids] = useState({ status: "loading", list: [], error: "" });
  // Summary of ONE child: { childId, status: loading | ready | error, data, error }
  const [summary, setSummary] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const kidsRequest = useRef(0);
  const summaryRequest = useRef(0);

  const list = kids.list;
  const child = list.find((c) => c.id === selectedChildId) || list[0] || null;
  const childId = child?.id || null;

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

  async function loadSummary(forChild, isRefresh = false) {
    const id = ++summaryRequest.current;
    if (!isRefresh) setSummary({ childId: forChild, status: "loading", data: null, error: "" });
    try {
      const data = await loadChildSummary(forChild);
      // An answer for a child who is no longer chosen is ignored
      if (id !== summaryRequest.current) return;
      setSummary({ childId: forChild, status: "ready", data, error: "" });
    } catch (err) {
      if (id !== summaryRequest.current) return;
      const error = err?.message || t("parentHome.summaryFailed");
      setSummary((old) =>
        isRefresh && old?.childId === forChild && old.status === "ready"
          ? { ...old, error }
          : { childId: forChild, status: "error", data: null, error }
      );
    }
  }

  useEffect(() => {
    loadChildren();
    return () => {
      kidsRequest.current += 1;
    };
  }, []);

  // A new child: forget the old summary and load this one
  useEffect(() => {
    if (childId) loadSummary(childId);
    return () => {
      summaryRequest.current += 1;
    };
  }, [childId]);

  async function refresh() {
    setRefreshing(true);
    try {
      await Promise.all([loadChildren(true), childId ? loadSummary(childId, true) : null]);
    } finally {
      setRefreshing(false);
    }
  }

  const name = user?.name || t("dashboard.defaultUser");
  const current = summary?.childId === childId ? summary : null;
  const childName = (c) => c?.name || t("parentHome.noName");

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

  function skeletonCards() {
    return (
      <View
        style={styles.grid}
        accessible
        accessibilityLabel={t("parentHome.summaryLoading")}
        accessibilityLiveRegion="polite"
      >
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.statCard}>
            <View style={[styles.skeleton, styles.skeletonIcon]} />
            <View style={[styles.skeleton, styles.skeletonNumber]} />
            <View style={[styles.skeleton, styles.skeletonLine]} />
          </View>
        ))}
      </View>
    );
  }

  // The four summary cards. With no quizzes or payments a friendly message replaces the number.
  function summaryCards({ results, payments }) {
    const noQuizzes = results.count === 0;
    const noPayments = payments.count === 0;
    const cards = [
      {
        id: "average",
        icon: "ribbon-outline",
        label: t("parentHome.quizAverage"),
        value: noQuizzes ? null : `${results.averagePercentage}%`,
        empty: t("parentHome.noQuizzes"),
      },
      { id: "quizzes", icon: "document-text-outline", label: t("parentHome.quizCount"), value: String(results.count) },
      {
        id: "paid",
        icon: "wallet-outline",
        label: t("parentHome.totalPaid"),
        value: noPayments ? null : t("parentHome.money", { amount: formatAmount(payments.totalPaid) }),
        empty: t("parentHome.noPayments"),
      },
      {
        id: "pending",
        icon: "time-outline",
        label: t("parentHome.pendingPayments"),
        value: String(payments.pendingCount),
        warn: payments.pendingCount > 0,
      },
    ];
    return (
      <View style={styles.grid}>
        {cards.map((card) => {
          const tone = card.warn ? AMBER : { color: COLORS.teal, background: COLORS.lightTeal };
          return (
            <View
              key={card.id}
              style={styles.statCard}
              accessible
              accessibilityLabel={`${card.label}: ${card.value ?? card.empty}`}
            >
              <View style={[styles.statIcon, { backgroundColor: tone.background }]}>
                <Ionicons name={card.icon} size={20} color={tone.color} accessible={false} />
              </View>
              {card.value === null ? (
                <LocalizedText style={styles.statEmpty}>{card.empty}</LocalizedText>
              ) : (
                <Text style={[styles.statNumber, card.warn && { color: AMBER.color }]}>{card.value}</Text>
              )}
              <LocalizedText style={styles.statLabel}>{card.label}</LocalizedText>
            </View>
          );
        })}
      </View>
    );
  }

  function childSection() {
    const details = [
      { icon: "id-card-outline", label: t("parents.registrationNumber"), value: child.registrationNumber },
      { icon: "calendar-outline", label: t("parentHome.dateOfBirth"), value: formatDate(child.dateOfBirth) },
      { icon: "mail-outline", label: t("login.email"), value: child.email },
    ].filter((row) => row.value);

    return (
      <>
        {list.length > 1 && (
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
        )}

        <View style={styles.section}>
          <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
            {t("parentHome.childDetails")}
          </LocalizedText>
          <View style={styles.card}>
            <View style={styles.childTop}>
              <AdminAvatar name={childName(child)} role="student" size={52} />
              <LocalizedText style={styles.childName}>{childName(child)}</LocalizedText>
            </View>
            {details.map((row) => (
              <View key={row.label} style={[styles.row, styles.divider]}>
                <Ionicons name={row.icon} size={18} color={COLORS.teal} accessible={false} />
                <LocalizedText style={styles.rowLabel}>{row.label}</LocalizedText>
                <LocalizedText style={styles.rowValue}>{row.value}</LocalizedText>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
            {t("parentHome.summary")}
          </LocalizedText>
          {(!current || current.status === "loading") && skeletonCards()}
          {current?.status === "error" &&
            errorBox(t("parentHome.summaryFailed"), current.error, () => loadSummary(childId))}
          {current?.status === "ready" && (
            <>
              {!!current.error && errorBox(t("parentHome.summaryFailed"), current.error, () => loadSummary(childId, true))}
              {summaryCards(current.data)}
            </>
          )}
        </View>
      </>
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
      <HeroCard
        icon="people"
        badge={t("roles.parent")}
        title={t(greetingKey(), { name })}
        subtitle={t("parentHome.heroSubtitle")}
        stat={kids.status === "ready" && list.length > 0 ? t("parents.childCount", { count: list.length }) : ""}
      />

      {kids.status === "loading" && (
        <View style={styles.section}>
          <View style={[styles.card, styles.childTop]} accessible accessibilityLabel={t("parentHome.loading")}>
            <View style={[styles.skeleton, styles.skeletonAvatar]} />
            <View style={styles.skeletonBody}>
              <View style={[styles.skeleton, styles.skeletonLine]} />
              <View style={[styles.skeleton, styles.skeletonShort]} />
            </View>
          </View>
          {skeletonCards()}
        </View>
      )}

      {kids.status === "error" && errorBox(t("parentHome.loadFailed"), kids.error, () => loadChildren())}

      {kids.status === "ready" && !!kids.error &&
        errorBox(t("parentHome.loadFailed"), kids.error, () => loadChildren(true))}

      {/* No linked child: tell the parent who can fix it */}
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

      {kids.status === "ready" && child && childSection()}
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
  card: { ...card, padding: 16 },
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
  childTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  childName: { flex: 1, color: COLORS.navy, fontSize: 18, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderColor: COLORS.border, marginTop: 4 },
  rowLabel: { flex: 1, color: COLORS.muted, fontSize: 13, fontWeight: "700" },
  rowValue: { color: COLORS.navy, fontSize: 14, fontWeight: "700", flexShrink: 1, textAlign: "right" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { ...card, flexGrow: 1, flexBasis: "45%", minHeight: 118, padding: 14, gap: 6 },
  statIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  statNumber: { color: COLORS.navy, fontSize: 24, fontWeight: "800" },
  statEmpty: { color: COLORS.muted, fontSize: 15, fontWeight: "700", minHeight: 29, textAlignVertical: "center" },
  statLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  empty: { alignItems: "center", gap: 8, paddingVertical: 28 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: COLORS.navy, fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptyText: { color: COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: "center" },
  emptyAction: { marginTop: 8 },
  retry: { marginTop: 10, alignSelf: "flex-start" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonBody: { flex: 1, gap: 8 },
  skeletonIcon: { width: 36, height: 36, borderRadius: 10 },
  skeletonNumber: { width: 56, height: 24 },
  skeletonLine: { width: "70%", height: 12 },
  skeletonShort: { width: "40%", height: 12 },
  skeletonAvatar: { width: 52, height: 52, borderRadius: 26 },
});
