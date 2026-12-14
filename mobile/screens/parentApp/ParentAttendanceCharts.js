import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { barPercent, monthParts } from "../admin/AdminCharts";
import { COLORS, roleStyle } from "../admin/adminTheme";

// Parent attendance charts (EDU-106), drawn with plain Views like screens/admin/AdminCharts.js.
// Every bar shows its percentage as text and has a spoken label for screen readers.

const AMBER = roleStyle("parent");

// Colour for an attendance percentage: green from 80%, amber from 60%, red below; grey with no records
export function rateColor(percentage) {
  if (percentage === null || percentage === undefined) return COLORS.muted;
  if (percentage >= 80) return COLORS.success;
  if (percentage >= 60) return AMBER.color;
  return COLORS.danger;
}

// "66.7%"; "-" when there are no records (never "null%" or "0%")
export function percentText(percentage) {
  return percentage === null || percentage === undefined ? "-" : `${percentage}%`;
}

// Present and late both count as attended (the same rule as the server)
export const attendedOf = (counts) => counts.present + counts.late;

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

// One column per month (oldest first), as tall as that month's attendance percentage
export function MonthRateChart({ monthly }) {
  const { t } = useLanguage();
  return (
    <ChartCard icon="calendar-outline" title={t("parentAttendance.monthlyTitle")}>
      <View style={styles.columns}>
        {monthly.map((m, i) => {
          const { short, year, month } = monthParts(m.month, t);
          const showYear = i === 0 || month === 1;
          const name = `${short} ${year}`;
          const spoken = m.percentage === null
            ? t("parentAttendance.monthNone", { month: name })
            : t("parentAttendance.monthColumn", { month: name, percent: m.percentage, value: attendedOf(m), total: m.total });
          return (
            <View key={m.month} style={styles.column} accessible accessibilityLabel={spoken}>
              <Text style={[styles.columnValue, { color: rateColor(m.percentage) }]}>{percentText(m.percentage)}</Text>
              <View style={styles.columnArea}>
                <View
                  style={[styles.bar, { height: `${barPercent(m.percentage, 100)}%`, backgroundColor: rateColor(m.percentage) }]}
                />
              </View>
              <LocalizedText style={styles.columnLabel}>{short}</LocalizedText>
              <Text style={styles.columnYear}>{showYear ? year : " "}</Text>
            </View>
          );
        })}
      </View>
    </ChartCard>
  );
}

// One horizontal bar per class, as long as that class's attendance percentage
export function ClassRateChart({ classes }) {
  const { t } = useLanguage();
  return (
    <ChartCard icon="school-outline" title={t("parentAttendance.classTitle")}>
      {classes.map((c) => {
        const name = c.className || t("parentAttendance.unknownClass");
        const spoken = t("parentAttendance.classRow", { name, percent: c.percentage, value: attendedOf(c), total: c.total });
        return (
          <View key={c.classId || name} style={styles.classRow} accessible accessibilityLabel={spoken}>
            <View style={styles.classHead}>
              <LocalizedText style={styles.className}>{name}</LocalizedText>
              <Text style={[styles.classValue, { color: rateColor(c.percentage) }]}>{percentText(c.percentage)}</Text>
            </View>
            <View style={styles.track}>
              <View
                style={[styles.fill, { width: `${barPercent(c.percentage, 100)}%`, backgroundColor: rateColor(c.percentage) }]}
              />
            </View>
          </View>
        );
      })}
    </ChartCard>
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
  columns: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  column: { flex: 1, alignItems: "center", gap: 4 },
  columnValue: { fontSize: 12, fontWeight: "800" },
  columnArea: {
    width: "100%",
    height: 120,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  bar: { width: "70%", maxWidth: 32, borderRadius: 6 },
  columnLabel: { color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  columnYear: { color: COLORS.muted, fontSize: 10 },
  classRow: { gap: 6 },
  classHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  className: { flex: 1, color: COLORS.navy, fontSize: 13, fontWeight: "700" },
  classValue: { fontSize: 13, fontWeight: "800" },
  track: { height: 12, borderRadius: 6, backgroundColor: COLORS.background, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 6 },
});
