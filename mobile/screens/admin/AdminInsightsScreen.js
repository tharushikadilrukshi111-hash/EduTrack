import React, { useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { getUserStats } from "../../api/adminUsers";
import AdminButton from "./AdminButton";
import { ActiveChart, ChartsSkeleton, MonthlyChart, RoleChart } from "./AdminCharts";
import { AdminHeader, AdminNotice } from "./AdminParts";
import { COLORS } from "./adminTheme";

// The three summary cards at the top; "value" reads the number from the stats.
// The months are oldest first, so the last one is the current month.
export const SUMMARY_CARDS = [
  { id: "total", icon: "people-circle-outline", color: COLORS.teal, background: COLORS.lightTeal,
    value: (stats) => stats.total },
  { id: "active", icon: "checkmark-circle-outline", color: COLORS.success, background: COLORS.successLight,
    value: (stats) => stats.active },
  { id: "newThisMonth", icon: "person-add-outline", color: COLORS.navy, background: COLORS.background,
    value: (stats) => stats.months[stats.months.length - 1].total },
];

// Admin Insights tab: summary cards and the three charts, all from one
// GET /api/admin/users/stats request. Pull down to load the numbers again.
export default function AdminInsightsScreen() {
  const { t } = useLanguage();
  const [stats, setStats] = useState(null);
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
      const next = await getUserStats();
      if (id !== requestId.current) return;
      setStats(next);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err?.message || t("admin.insights.failed"));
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

  const showSkeleton = loading && !stats;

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
      <AdminHeader title={t("admin.insights.title")} subtitle={t("admin.insights.subtitle")} />

      {/* Error with Retry. After a failed refresh the old numbers stay below it. */}
      {!!error && (
        <AdminNotice title={t("admin.insights.failed")} message={error}>
          <View style={styles.retry}>
            <AdminButton title={t("common.retry")} icon="refresh" variant="danger" onPress={() => load(!!stats)} />
          </View>
        </AdminNotice>
      )}

      {/* Grey placeholders while the first answer loads */}
      {showSkeleton && (
        <View
          style={styles.section}
          accessibilityLabel={t("admin.insights.loading")}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.summary}>
            {SUMMARY_CARDS.map((card) => (
              <View key={card.id} style={styles.summaryCard}>
                <View style={[styles.skeleton, styles.skeletonIcon]} />
                <View style={[styles.skeleton, styles.skeletonNumber]} />
                <View style={[styles.skeleton, styles.skeletonLine]} />
              </View>
            ))}
          </View>
          <ChartsSkeleton />
          <ChartsSkeleton />
          <ChartsSkeleton />
        </View>
      )}

      {stats && (
        <View style={styles.section}>
          <View style={styles.summary}>
            {SUMMARY_CARDS.map((card) => {
              const label = t(`admin.insights.${card.id}`);
              const value = card.value(stats);
              return (
                <View key={card.id} style={styles.summaryCard} accessible accessibilityLabel={`${label}: ${value}`}>
                  <View style={[styles.summaryIcon, { backgroundColor: card.background }]}>
                    <Ionicons name={card.icon} size={20} color={card.color} accessible={false} />
                  </View>
                  <Text style={styles.summaryNumber}>{value}</Text>
                  <LocalizedText style={styles.summaryLabel}>{label}</LocalizedText>
                </View>
              );
            })}
          </View>
          <RoleChart byRole={stats.byRole} total={stats.total} />
          <MonthlyChart months={stats.months} />
          <ActiveChart active={stats.active} inactive={stats.inactive} />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, gap: 18 },
  section: { gap: 12 },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  summaryCard: {
    flexGrow: 1,
    flexBasis: "30%",
    minWidth: 96,
    minHeight: 112,
    padding: 12,
    gap: 6,
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
  },
  summaryIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  summaryNumber: { color: COLORS.navy, fontSize: 24, fontWeight: "800" },
  summaryLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  retry: { marginTop: 10, alignSelf: "flex-start" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonIcon: { width: 36, height: 36, borderRadius: 10 },
  skeletonNumber: { width: 44, height: 24 },
  skeletonLine: { width: "70%", height: 12 },
});
