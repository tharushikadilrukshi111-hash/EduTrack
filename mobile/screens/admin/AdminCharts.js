import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { COLORS, roleStyle } from "./adminTheme";

// Dashboard charts drawn with plain Views (no chart package).
// Every bar also shows its number as text, and has a spoken label for screen readers.

export const CHART_ROLES = ["student", "teacher", "parent", "admin"];
// "student" -> "admin.stats.students" (the plural labels used on the stat cards)
const roleLabelKey = (role) => `admin.stats.${role}s`;

// Whole percent of a total; 0 when the total is 0
export function percentOf(value, total) {
  return total > 0 ? Math.round((value * 100) / total) : 0;
}

// Bar length as a percent of the biggest value. A non-zero value is never
// drawn thinner than 3%, so small numbers stay visible.
export function barPercent(value, max) {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.max(3, Math.round((value * 100) / max));
}

// "2026-07" -> { short: "Jul", year: "2026", month: 7 }
export function monthParts(month, t) {
  const [year, number] = String(month).split("-");
  const n = Number(number);
  return { year, month: n, short: t(`admin.monthsShort.m${n}`) };
}

function ChartCard({ icon, title, children }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={styles.cardIcon}>
          <Ionicons name={icon} size={18} color={COLORS.teal} accessible={false} />
        </View>
        <LocalizedText accessibilityRole="header" style={styles.cardTitle}>{title}</LocalizedText>
      </View>
      {children}
    </View>
  );
}

function EmptyNote({ text }) {
  return <LocalizedText style={styles.emptyNote}>{text}</LocalizedText>;
}

// Horizontal bars: how many users each role has
export function RoleChart({ byRole, total }) {
  const { t } = useLanguage();
  const max = Math.max(0, ...CHART_ROLES.map((role) => byRole[role]));

  return (
    <ChartCard icon="bar-chart-outline" title={t("admin.charts.byRole")}>
      {total === 0 ? (
        <EmptyNote text={t("admin.noUsersYet")} />
      ) : (
        CHART_ROLES.map((role) => {
          const value = byRole[role];
          const label = t(roleLabelKey(role));
          const amount = t("admin.charts.valuePercent", { value, percent: percentOf(value, total) });
          const { color, icon } = roleStyle(role);
          return (
            <View key={role} style={styles.roleRow} accessible accessibilityLabel={`${label}: ${amount}`}>
              <View style={styles.roleHead}>
                <Ionicons name={icon} size={14} color={color} accessible={false} />
                <LocalizedText style={styles.roleLabel}>{label}</LocalizedText>
                <LocalizedText style={styles.roleValue}>{amount}</LocalizedText>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${barPercent(value, max)}%`, backgroundColor: color }]} />
              </View>
            </View>
          );
        })
      )}
    </ChartCard>
  );
}

// Six columns, one per month, split by role (students at the bottom)
export function MonthlyChart({ months }) {
  const { t } = useLanguage();
  const max = Math.max(0, ...months.map((m) => m.total));
  const sum = months.reduce((all, m) => all + m.total, 0);

  return (
    <ChartCard icon="calendar-outline" title={t("admin.charts.newAccounts")}>
      <LocalizedText style={styles.summary}>{t("admin.charts.newTotal", { count: sum })}</LocalizedText>
      {sum > 0 && (
        <>
          <View style={styles.columns}>
            {months.map((m, i) => {
              const { short, year, month } = monthParts(m.month, t);
              const showYear = i === 0 || month === 1;
              const parts = CHART_ROLES.filter((role) => m[role] > 0)
                .map((role) => `${t(roleLabelKey(role))} ${m[role]}`)
                .join(", ");
              const spoken = t("admin.charts.monthColumn", { month: `${short} ${year}`, total: m.total });
              return (
                <View
                  key={m.month}
                  style={styles.column}
                  accessible
                  accessibilityLabel={parts ? `${spoken}, ${parts}` : spoken}
                >
                  <Text style={styles.columnValue}>{m.total}</Text>
                  <View style={styles.columnArea}>
                    <View style={[styles.stack, { height: `${barPercent(m.total, max)}%` }]}>
                      {[...CHART_ROLES].reverse().map((role) =>
                        m[role] > 0 ? (
                          <View key={role} style={{ flex: m[role], backgroundColor: roleStyle(role).color }} />
                        ) : null
                      )}
                    </View>
                  </View>
                  <LocalizedText style={styles.columnLabel}>{short}</LocalizedText>
                  <Text style={styles.columnYear}>{showYear ? year : " "}</Text>
                </View>
              );
            })}
          </View>
          <View style={styles.legend}>
            {CHART_ROLES.map((role) => (
              <View key={role} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: roleStyle(role).color }]} />
                <LocalizedText style={styles.legendText}>{t(roleLabelKey(role))}</LocalizedText>
              </View>
            ))}
          </View>
        </>
      )}
    </ChartCard>
  );
}

// One bar split into active (green) and inactive (red)
export function ActiveChart({ active, inactive }) {
  const { t } = useLanguage();
  const total = active + inactive;
  const parts = [
    { id: "active", label: t("admin.active"), value: active, color: COLORS.success },
    { id: "inactive", label: t("admin.inactive"), value: inactive, color: COLORS.danger },
  ];

  return (
    <ChartCard icon="pie-chart-outline" title={t("admin.charts.activeTitle")}>
      {total === 0 ? (
        <EmptyNote text={t("admin.noUsersYet")} />
      ) : (
        <>
          <View style={[styles.track, styles.splitTrack]} accessible={false}>
            {parts.map((part) =>
              part.value > 0 ? (
                <View key={part.id} style={{ flex: part.value, backgroundColor: part.color }} />
              ) : null
            )}
          </View>
          <View style={styles.legend}>
            {parts.map((part) => {
              const amount = t("admin.charts.valuePercent", { value: part.value, percent: percentOf(part.value, total) });
              return (
                <View key={part.id} style={styles.legendItem} accessible accessibilityLabel={`${part.label}: ${amount}`}>
                  <View style={[styles.swatch, { backgroundColor: part.color }]} />
                  <LocalizedText style={styles.legendStrong}>{part.label}</LocalizedText>
                  <LocalizedText style={styles.legendText}>{amount}</LocalizedText>
                </View>
              );
            })}
          </View>
        </>
      )}
    </ChartCard>
  );
}

// Grey shapes shown while the numbers load
export function ChartsSkeleton() {
  return (
    <View style={styles.card}>
      <View style={[styles.skeleton, styles.skeletonTitle]} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[styles.skeleton, styles.skeletonBar, { width: `${90 - i * 18}%` }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { flex: 1, color: COLORS.navy, fontSize: 16, fontWeight: "800" },
  emptyNote: { color: COLORS.muted, fontSize: 14, textAlign: "center", paddingVertical: 12 },
  summary: { color: COLORS.muted, fontSize: 13, fontWeight: "700" },
  roleRow: { gap: 6 },
  roleHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  roleLabel: { flex: 1, color: COLORS.navy, fontSize: 13, fontWeight: "700" },
  roleValue: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  track: { height: 12, borderRadius: 6, backgroundColor: COLORS.background, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 6 },
  splitTrack: { flexDirection: "row", height: 18, borderRadius: 9 },
  columns: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  column: { flex: 1, alignItems: "center", gap: 4 },
  columnValue: { color: COLORS.navy, fontSize: 12, fontWeight: "800" },
  columnArea: { width: "100%", height: 120, justifyContent: "flex-end", alignItems: "center" },
  stack: { width: "70%", maxWidth: 32, borderRadius: 6, overflow: "hidden", backgroundColor: COLORS.background },
  columnLabel: { color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  columnYear: { color: COLORS.muted, fontSize: 10 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  legendStrong: { color: COLORS.navy, fontSize: 12, fontWeight: "800" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonTitle: { width: "50%", height: 16 },
  skeletonBar: { height: 12 },
});
