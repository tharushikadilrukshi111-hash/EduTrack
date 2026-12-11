import React from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { COLORS, roleStyle } from "./adminTheme";

// Small building blocks used by several admin screens, so they look the same

// Colored pill with the role's icon and name ("label" replaces the short role name)
export function RoleBadge({ role, label }) {
  const { t } = useLanguage();
  const { icon, color, background } = roleStyle(role);
  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <Ionicons name={icon} size={12} color={color} accessible={false} />
      <LocalizedText style={[styles.pillText, { color }]}>{label || t(`admin.roleNames.${role}`)}</LocalizedText>
    </View>
  );
}

// Green "Active" or red "Inactive" pill with a dot
export function StatusBadge({ active }) {
  const { t } = useLanguage();
  const color = active ? COLORS.success : COLORS.danger;
  return (
    <View style={[styles.pill, { backgroundColor: active ? COLORS.successLight : COLORS.dangerLight }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <LocalizedText style={[styles.pillText, { color }]}>
        {t(active ? "admin.active" : "admin.inactive")}
      </LocalizedText>
    </View>
  );
}

// Screen title with an optional round Back button and an optional right-side action
export function AdminHeader({ title, subtitle, onBack, backDisabled = false, right }) {
  const { t } = useLanguage();
  return (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        {!!onBack && (
          <TouchableOpacity
            style={[styles.back, backDisabled && styles.disabled]}
            onPress={onBack}
            disabled={backDisabled}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
            accessibilityState={{ disabled: backDisabled }}
          >
            <Ionicons name="arrow-back" size={22} color={COLORS.navy} accessible={false} />
          </TouchableOpacity>
        )}
        <LocalizedText accessibilityRole="header" style={styles.title}>{title}</LocalizedText>
        {right}
      </View>
      {!!subtitle && <LocalizedText style={styles.subtitle}>{subtitle}</LocalizedText>}
    </View>
  );
}

// Error (red) or success (green) message box with an icon
export function AdminNotice({ type = "error", title, message, children }) {
  const error = type === "error";
  const color = error ? COLORS.danger : COLORS.success;
  return (
    <View
      style={[styles.notice, { backgroundColor: error ? COLORS.dangerLight : COLORS.successLight }]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons
        name={error ? "alert-circle-outline" : "checkmark-circle-outline"}
        size={22}
        color={color}
        accessible={false}
      />
      <View style={styles.noticeBody}>
        {!!title && <LocalizedText style={[styles.noticeTitle, { color }]}>{title}</LocalizedText>}
        {!!message && <LocalizedText style={[styles.noticeText, { color }]}>{message}</LocalizedText>}
        {children}
      </View>
    </View>
  );
}

// Yellow box that shows a one-time secret: a temporary password (admin users and
// parents) or, with "label" and "warning", a student activation code.
// selectable lets the user long-press the value to copy it; "children" adds buttons.
export function TemporaryPasswordBox({ password, label, warning, children }) {
  const { t } = useLanguage();
  if (!password) return null;
  return (
    <View style={styles.passwordBox}>
      <View style={styles.passwordRow}>
        <Ionicons name="key-outline" size={18} color={COLORS.navy} accessible={false} />
        <LocalizedText style={styles.passwordLabel}>{label || t("admin.tempPasswordLabel")}</LocalizedText>
      </View>
      <Text style={styles.password} selectable>
        {password}
      </Text>
      <View style={styles.passwordRow}>
        <Ionicons name="warning-outline" size={16} color={WARNING_TEXT} accessible={false} />
        <LocalizedText style={styles.warning}>{warning || t("admin.tempPasswordWarning")}</LocalizedText>
      </View>
      {children}
    </View>
  );
}

// Navy welcome card at the top of a dashboard (admin and parent Home).
// "stat" is an optional line of real numbers under the subtitle.
export function HeroCard({ icon, badge, title, subtitle, stat }) {
  return (
    <View style={styles.hero}>
      <View style={styles.heroBadge}>
        <Ionicons name={icon} size={14} color={COLORS.navy} accessible={false} />
        <LocalizedText style={styles.heroBadgeText}>{badge}</LocalizedText>
      </View>
      <LocalizedText accessibilityRole="header" style={styles.heroTitle}>{title}</LocalizedText>
      <LocalizedText style={styles.heroDetail}>{subtitle}</LocalizedText>
      {!!stat && <LocalizedText style={styles.heroStat}>{stat}</LocalizedText>}
    </View>
  );
}

const WARNING_TEXT = "#7A5A00";

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: { fontSize: 11, fontWeight: "800" },
  dot: { width: 6, height: 6, borderRadius: 3 },
  header: { gap: 6 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  disabled: { opacity: 0.5 },
  title: { flex: 1, color: COLORS.navy, fontSize: 24, fontWeight: "800" },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderRadius: 14, padding: 14 },
  noticeBody: { flex: 1, gap: 2 },
  noticeTitle: { fontSize: 14, fontWeight: "800" },
  noticeText: { fontSize: 13, lineHeight: 19 },
  passwordBox: {
    backgroundColor: "#FFF8E5",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E8C66A",
    padding: 16,
    gap: 10,
  },
  passwordRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  passwordLabel: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  password: {
    color: COLORS.navy,
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: 1.5,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    textAlign: "center",
  },
  warning: { flex: 1, color: WARNING_TEXT, fontSize: 13, lineHeight: 19 },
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
});
