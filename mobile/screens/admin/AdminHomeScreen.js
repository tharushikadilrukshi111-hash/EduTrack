import React, { useEffect, useRef, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { getUsers } from "../../api/adminUsers";
import AdminAvatar from "./AdminAvatar";
import { RoleBadge, StatusBadge } from "./AdminParts";
import { COLORS, greetingKey, roleStyle } from "./adminTheme";

const RECENT_COUNT = 5;

// Each stat card asks the server for the "total" of one filter.
// Tapping the card opens the user list with the same filter.
export const STAT_CARDS = [
  { id: "total", icon: "people-circle-outline", filter: {} },
  { id: "students", icon: roleStyle("student").icon, filter: { role: "student" }, role: "student" },
  { id: "teachers", icon: roleStyle("teacher").icon, filter: { role: "teacher" }, role: "teacher" },
  { id: "parents", icon: roleStyle("parent").icon, filter: { role: "parent" }, role: "parent" },
  { id: "admins", icon: roleStyle("admin").icon, filter: { role: "admin" }, role: "admin" },
  { id: "inactive", icon: "person-remove-outline", filter: { active: false } },
];

// Loads every count in parallel. The "total" request is sorted newest first,
// so its first users are also the "recently added" list (no extra request).
export async function loadDashboardData() {
  const results = await Promise.all(STAT_CARDS.map((card) => getUsers(card.filter)));

  const counts = {};
  STAT_CARDS.forEach((card, i) => {
    const total = results[i]?.total;
    if (!Number.isInteger(total)) throw new Error("Unexpected dashboard response.");
    counts[card.id] = total;
  });

  const users = results[0].users;
  if (!Array.isArray(users)) throw new Error("Unexpected dashboard response.");

  return { counts, recent: users.slice(0, RECENT_COUNT) };
}

// Admin Home tab: greeting, live user counts, quick actions and newest users
export default function AdminHomeScreen({ user, onOpenUsers, onCreateUser, onSelectUser, onOpenParents }) {
  const { t } = useLanguage();
  const [data, setData] = useState(null); // { counts, recent }
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  async function load(isRefresh = false) {
    const id = ++requestId.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const next = await loadDashboardData();
      if (id !== requestId.current) return;
      setData(next);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err?.message || t("admin.dashboardFailed"));
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    load();
    // Ignore any answer that arrives after this screen closes
    return () => {
      requestId.current += 1;
    };
  }, []);

  const name = user?.name || t("dashboard.defaultUser");
  const counts = data?.counts;
  const showSkeleton = loading && !data;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(true)}
          colors={[COLORS.teal]}
          tintColor={COLORS.teal}
        />
      }
    >
      {/* Hero */}
      <View style={styles.hero}>
        <View style={styles.heroBadge}>
          <Ionicons name="shield-checkmark" size={14} color={COLORS.navy} accessible={false} />
          <LocalizedText style={styles.heroBadgeText}>{t("roles.admin")}</LocalizedText>
        </View>
        <LocalizedText accessibilityRole="header" style={styles.heroTitle}>
          {t(greetingKey(), { name })}
        </LocalizedText>
        <LocalizedText style={styles.heroDetail}>{t("admin.heroSubtitle")}</LocalizedText>
        {counts && (
          <LocalizedText style={styles.heroStat}>
            {t("admin.heroActive", { active: counts.total - counts.inactive, total: counts.total })}
          </LocalizedText>
        )}
      </View>

      {/* Error: full card when nothing is loaded, slim banner after a failed refresh */}
      {!!error && (
        <View style={styles.errorBox} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle-outline" size={22} color={COLORS.danger} accessible={false} />
          <View style={styles.errorBody}>
            <LocalizedText style={styles.errorTitle}>{t("admin.dashboardFailed")}</LocalizedText>
            <LocalizedText style={styles.errorText}>{error}</LocalizedText>
          </View>
          <TouchableOpacity
            style={styles.retry}
            onPress={() => load(!!data)}
            accessibilityRole="button"
            accessibilityLabel={t("common.retry")}
          >
            <LocalizedText style={styles.retryText}>{t("common.retry")}</LocalizedText>
          </TouchableOpacity>
        </View>
      )}

      {/* Stats */}
      {(showSkeleton || counts) && (
        <View style={styles.section}>
          <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
            {t("admin.overview")}
          </LocalizedText>
          <View
            style={styles.grid}
            accessibilityLabel={showSkeleton ? t("admin.loadingDashboard") : undefined}
            accessibilityLiveRegion={showSkeleton ? "polite" : undefined}
          >
            {STAT_CARDS.map((card) => {
              const label = t(`admin.stats.${card.id}`);
              if (showSkeleton) {
                return (
                  <View key={card.id} style={styles.statCard}>
                    <View style={[styles.skeleton, styles.skeletonIcon]} />
                    <View style={[styles.skeleton, styles.skeletonNumber]} />
                    <View style={[styles.skeleton, styles.skeletonLine]} />
                  </View>
                );
              }
              const tone = card.id === "inactive"
                ? { color: COLORS.danger, background: COLORS.dangerLight }
                : card.role ? roleStyle(card.role) : { color: COLORS.teal, background: COLORS.lightTeal };
              return (
                <TouchableOpacity
                  key={card.id}
                  style={styles.statCard}
                  onPress={() => onOpenUsers(card.filter)}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}: ${counts[card.id]}`}
                  accessibilityHint={t("admin.openListHint")}
                >
                  <View style={[styles.statIcon, { backgroundColor: tone.background }]}>
                    <Ionicons name={card.icon} size={20} color={tone.color} accessible={false} />
                  </View>
                  <Text style={styles.statNumber}>{counts[card.id]}</Text>
                  <LocalizedText style={styles.statLabel}>{label}</LocalizedText>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {/* Quick actions (they work even while counts are loading) */}
      <View style={styles.section}>
        <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
          {t("admin.quickActions")}
        </LocalizedText>
        <View style={styles.actions}>
          {[
            { label: "admin.addUser", icon: "person-add-outline", onPress: onCreateUser },
            { label: "admin.manageUsers", icon: "people-outline", onPress: () => onOpenUsers({}) },
            { label: "admin.inactiveUsers", icon: "person-remove-outline", onPress: () => onOpenUsers({ active: false }) },
            { label: "admin.manageParents", icon: "link-outline", onPress: onOpenParents },
          ].map((action) => (
            <TouchableOpacity
              key={action.label}
              style={styles.action}
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={t(action.label)}
            >
              <View style={styles.actionIcon}>
                <Ionicons name={action.icon} size={22} color={COLORS.teal} accessible={false} />
              </View>
              <LocalizedText style={styles.actionLabel}>{t(action.label)}</LocalizedText>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Recently added */}
      {(showSkeleton || data) && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>
              {t("admin.recentlyAdded")}
            </LocalizedText>
            {!!data?.recent.length && (
              <TouchableOpacity
                onPress={() => onOpenUsers({})}
                accessibilityRole="button"
                accessibilityLabel={t("admin.viewAll")}
                style={styles.viewAll}
              >
                <LocalizedText style={styles.viewAllText}>{t("admin.viewAll")}</LocalizedText>
                <Ionicons name="chevron-forward" size={16} color={COLORS.teal} accessible={false} />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.listCard}>
            {showSkeleton &&
              [0, 1, 2].map((i) => (
                <View key={i} style={[styles.row, i > 0 && styles.rowDivider]}>
                  <View style={[styles.skeleton, styles.skeletonAvatar]} />
                  <View style={styles.rowBody}>
                    <View style={[styles.skeleton, styles.skeletonLine]} />
                    <View style={[styles.skeleton, styles.skeletonShort]} />
                  </View>
                </View>
              ))}

            {data && data.recent.length === 0 && (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={28} color={COLORS.muted} accessible={false} />
                <LocalizedText style={styles.emptyText}>{t("admin.noUsersYet")}</LocalizedText>
              </View>
            )}

            {data?.recent.map((item, i) => {
              const active = item.isActive !== false;
              const roleName = t(`admin.roleNames.${item.role}`);
              const status = t(active ? "admin.active" : "admin.inactive");
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.row, i > 0 && styles.rowDivider]}
                  onPress={() => onSelectUser(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${roleName}, ${status}`}
                  accessibilityHint={t("admin.editHint")}
                >
                  <AdminAvatar name={item.name} role={item.role} />
                  <View style={styles.rowBody}>
                    <LocalizedText style={styles.rowName} numberOfLines={1}>{item.name}</LocalizedText>
                    <View style={styles.rowMeta}>
                      <RoleBadge role={item.role} />
                      <StatusBadge active={active} />
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.muted} accessible={false} />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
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
  hero: { backgroundColor: COLORS.navy, borderRadius: 22, padding: 20, gap: 8 },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: COLORS.lightTeal,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroBadgeText: { color: COLORS.navy, fontSize: 12, fontWeight: "800" },
  heroTitle: { color: COLORS.white, fontSize: 23, fontWeight: "800", marginTop: 4 },
  heroDetail: { color: COLORS.heroText, fontSize: 14, lineHeight: 20 },
  heroStat: { color: COLORS.white, fontSize: 14, fontWeight: "700", marginTop: 4 },
  section: { gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: COLORS.navy, fontSize: 19, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { ...card, flexGrow: 1, flexBasis: "30%", minWidth: 96, minHeight: 112, padding: 12, gap: 6 },
  statIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  statNumber: { color: COLORS.navy, fontSize: 24, fontWeight: "800" },
  statLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  action: { ...card, flexGrow: 1, flexBasis: "45%", minHeight: 96, alignItems: "center", justifyContent: "center", padding: 10, gap: 8 },
  actionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  actionLabel: { color: COLORS.navy, fontSize: 13, fontWeight: "700", textAlign: "center" },
  viewAll: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingLeft: 12 },
  viewAllText: { color: COLORS.teal, fontSize: 14, fontWeight: "700" },
  listCard: { ...card, paddingHorizontal: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 68 },
  rowDivider: { borderTopWidth: 1, borderColor: COLORS.border },
  rowBody: { flex: 1, gap: 6 },
  rowName: { color: COLORS.navy, fontSize: 15, fontWeight: "700" },
  rowMeta: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  empty: { alignItems: "center", paddingVertical: 24, gap: 6 },
  emptyText: { color: COLORS.muted, fontSize: 14 },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.dangerLight,
    borderRadius: 16,
    padding: 14,
  },
  errorBody: { flex: 1 },
  errorTitle: { color: COLORS.danger, fontSize: 14, fontWeight: "800" },
  errorText: { color: COLORS.danger, fontSize: 13, marginTop: 2 },
  retry: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  retryText: { color: COLORS.danger, fontWeight: "800" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonIcon: { width: 36, height: 36, borderRadius: 10 },
  skeletonNumber: { width: 44, height: 24 },
  skeletonLine: { width: "70%", height: 12 },
  skeletonShort: { width: "40%", height: 12 },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
});
