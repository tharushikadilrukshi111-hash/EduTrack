import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import LanguageSettings from "../../components/LanguageSettings";
import AdminAvatar from "./AdminAvatar";
import { COLORS, roleStyle } from "./adminTheme";

// Profile tab: who is signed in, language and logout.
// Used by admins, and by parents until the parent home is built (role comes from the user).
export default function AdminProfileScreen({ user, onLogout }) {
  const { t } = useLanguage();
  const [loggingOut, setLoggingOut] = useState(false);
  const name = user?.name || t("dashboard.defaultUser");
  const role = user?.role || "admin";

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      // App.js shows an alert itself if the saved session cannot be removed
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  // Admins and parents sign in with their email, so the identifier is the email address
  const details = [
    { icon: "mail-outline", label: "login.email", value: user?.identifier },
    { icon: roleStyle(role).icon, label: "dashboard.roleLabel", value: t(`roles.${role}`) },
  ];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <LocalizedText accessibilityRole="header" style={styles.title}>{t("admin.tabProfile")}</LocalizedText>

      <View style={[styles.card, styles.identity]}>
        <AdminAvatar name={name} role={role} size={64} />
        <LocalizedText style={styles.name}>{name}</LocalizedText>
      </View>

      <View style={styles.card}>
        {details.map((row, i) => (
          <View key={row.label} style={[styles.row, i > 0 && styles.divider]}>
            <View style={styles.rowIcon}>
              <Ionicons name={row.icon} size={20} color={COLORS.teal} accessible={false} />
            </View>
            <View style={styles.rowBody}>
              <LocalizedText style={styles.rowLabel}>{t(row.label)}</LocalizedText>
              <LocalizedText style={styles.rowValue}>{row.value || "—"}</LocalizedText>
            </View>
          </View>
        ))}
      </View>

      <View style={[styles.card, styles.language]}>
        <View style={styles.rowIcon}>
          <Ionicons name="language-outline" size={20} color={COLORS.teal} accessible={false} />
        </View>
        <View style={styles.rowBody}>
          <LanguageSettings />
        </View>
      </View>

      {loggingOut ? (
        <View style={styles.loggingOut} accessibilityLiveRegion="polite">
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.loggingOut")} />
          <LocalizedText style={styles.rowLabel}>{t("admin.loggingOut")}</LocalizedText>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.logout}
          onPress={handleLogout}
          accessibilityRole="button"
          accessibilityLabel={t("common.logout")}
        >
          <Ionicons name="log-out-outline" size={20} color={COLORS.danger} accessible={false} />
          <LocalizedText style={styles.logoutText}>{t("common.logout")}</LocalizedText>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, gap: 14 },
  title: { color: COLORS.navy, fontSize: 28, fontWeight: "800", marginBottom: 4 },
  card: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
  },
  identity: { alignItems: "center", paddingVertical: 20, gap: 10 },
  name: { color: COLORS.navy, fontSize: 20, fontWeight: "800", textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderColor: COLORS.border },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1 },
  rowLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  rowValue: { color: COLORS.navy, fontSize: 15, fontWeight: "700", marginTop: 2 },
  language: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  loggingOut: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 52 },
  logout: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: COLORS.white,
  },
  logoutText: { color: COLORS.danger, fontSize: 16, fontWeight: "800" },
});
