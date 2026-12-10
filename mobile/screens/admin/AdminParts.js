import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { COLORS, roleStyle } from "./adminTheme";

// Small building blocks used by several admin screens, so they look the same

// Colored pill with the role's icon and name
export function RoleBadge({ role }) {
  const { t } = useLanguage();
  const { icon, color, background } = roleStyle(role);
  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <Ionicons name={icon} size={12} color={color} accessible={false} />
      <LocalizedText style={[styles.pillText, { color }]}>{t(`admin.roleNames.${role}`)}</LocalizedText>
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
});
