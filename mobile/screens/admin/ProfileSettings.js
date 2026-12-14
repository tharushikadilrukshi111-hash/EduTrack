import React from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { SinhalaText } from "../../components/SinhalaTypography";
import AdminButton from "./AdminButton";
import { COLORS } from "./adminTheme";

// The version in app.json. Loaded when shown, and "—" if it cannot be read.
export function appVersion() {
  try {
    return require("../../app.json").expo.version || "—";
  } catch {
    return "—";
  }
}

const LANGUAGES = [
  { code: "en", label: "language.english" },
  { code: "si", label: "language.sinhala" },
];

// Settings on the profile: language, change password, help, app version and log out.
// It keeps no state itself: AdminProfileScreen owns it and passes it in.
export default function ProfileSettings({
  languageSaving, languageError, onChooseLanguage, onChangePassword,
  helpOpen, onToggleHelp, confirmingLogout, loggingOut, onLogoutPress, onConfirmLogout, onCancelLogout,
}) {
  const { t, language } = useLanguage();

  return (
    <View style={styles.section}>
      <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>{t("profile.settings")}</LocalizedText>

      <View style={styles.card}>
        {/* Language: English / Sinhala, saved on this phone and to the account */}
        <View style={styles.row}>
          <View style={styles.rowIcon}>
            <Ionicons name="language-outline" size={20} color={COLORS.teal} accessible={false} />
          </View>
          <View style={styles.rowBody}>
            <LocalizedText style={styles.rowTitle}>{t("language.label")}</LocalizedText>
            <View style={styles.choices}>
              {LANGUAGES.map((item) => {
                const selected = language === item.code;
                return (
                  <TouchableOpacity
                    key={item.code}
                    style={[styles.choice, selected && styles.choiceSelected, languageSaving && styles.dimmed]}
                    onPress={() => onChooseLanguage(item.code)}
                    disabled={languageSaving}
                    accessibilityRole="button"
                    accessibilityLabel={t(item.label)}
                    accessibilityState={{ selected, disabled: languageSaving, busy: languageSaving }}
                  >
                    <SinhalaText enabled={item.code === "si"} weight="bold" style={[styles.choiceText, selected && styles.choiceTextSelected]}>
                      {t(item.label)}
                    </SinhalaText>
                  </TouchableOpacity>
                );
              })}
            </View>
            {languageSaving && (
              <View style={styles.inline} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={COLORS.teal} accessibilityLabel={t("profile.languageSaving")} />
                <LocalizedText style={styles.rowHint}>{t("profile.languageSaving")}</LocalizedText>
              </View>
            )}
            {languageError && !languageSaving && (
              <LocalizedText style={styles.error} accessibilityLiveRegion="polite">{t("profile.languageNotSaved")}</LocalizedText>
            )}
          </View>
        </View>

        {/* Change password */}
        <TouchableOpacity
          style={[styles.row, styles.divider]}
          onPress={onChangePassword}
          accessibilityRole="button"
          accessibilityLabel={t("profile.changePassword")}
          accessibilityHint={t("profile.changePasswordHint")}
        >
          <View style={styles.rowIcon}>
            <Ionicons name="key-outline" size={20} color={COLORS.teal} accessible={false} />
          </View>
          <View style={styles.rowBody}>
            <LocalizedText style={styles.rowTitle}>{t("profile.changePassword")}</LocalizedText>
            <LocalizedText style={styles.rowHint}>{t("profile.changePasswordHint")}</LocalizedText>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.muted} accessible={false} />
        </TouchableOpacity>

        {/* Help and contact */}
        <TouchableOpacity
          style={[styles.row, styles.divider]}
          onPress={onToggleHelp}
          accessibilityRole="button"
          accessibilityLabel={t("profile.help")}
          accessibilityHint={t("profile.helpHint")}
          accessibilityState={{ expanded: helpOpen }}
        >
          <View style={styles.rowIcon}>
            <Ionicons name="help-circle-outline" size={20} color={COLORS.teal} accessible={false} />
          </View>
          <View style={styles.rowBody}>
            <LocalizedText style={styles.rowTitle}>{t("profile.help")}</LocalizedText>
          </View>
          <Ionicons name={helpOpen ? "chevron-up" : "chevron-down"} size={20} color={COLORS.muted} accessible={false} />
        </TouchableOpacity>
        {helpOpen && (
          <View style={styles.helpBox}>
            <LocalizedText style={styles.helpText}>{t("profile.helpText")}</LocalizedText>
          </View>
        )}

        {/* App version */}
        <View style={[styles.row, styles.divider]} accessible accessibilityLabel={`${t("profile.appVersion")}: ${appVersion()}`}>
          <View style={styles.rowIcon}>
            <Ionicons name="information-circle-outline" size={20} color={COLORS.teal} accessible={false} />
          </View>
          <View style={styles.rowBody}>
            <LocalizedText style={styles.rowTitle}>{t("profile.appVersion")}</LocalizedText>
          </View>
          <LocalizedText style={styles.version}>{appVersion()}</LocalizedText>
        </View>
      </View>

      {/* Log out, after a confirmation */}
      {loggingOut ? (
        <View style={styles.loggingOut} accessibilityLiveRegion="polite">
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.loggingOut")} />
          <LocalizedText style={styles.rowHint}>{t("admin.loggingOut")}</LocalizedText>
        </View>
      ) : confirmingLogout ? (
        <View style={[styles.card, styles.confirm]} accessibilityLiveRegion="polite">
          <LocalizedText accessibilityRole="header" style={styles.confirmTitle}>{t("profile.logoutTitle")}</LocalizedText>
          <LocalizedText style={styles.rowHint}>{t("profile.logoutText")}</LocalizedText>
          <View style={styles.confirmButtons}>
            <AdminButton title={t("profile.logoutConfirm")} icon="log-out-outline" variant="danger" onPress={onConfirmLogout} wide />
            <AdminButton title={t("common.cancel")} onPress={onCancelLogout} light wide />
          </View>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.logout}
          onPress={onLogoutPress}
          accessibilityRole="button"
          accessibilityLabel={t("common.logout")}
        >
          <Ionicons name="log-out-outline" size={20} color={COLORS.danger} accessible={false} />
          <LocalizedText style={styles.logoutText}>{t("common.logout")}</LocalizedText>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionTitle: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  card: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 56 },
  divider: { borderTopWidth: 1, borderColor: COLORS.border },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, gap: 4 },
  rowTitle: { color: COLORS.navy, fontSize: 15, fontWeight: "700" },
  rowHint: { color: COLORS.muted, fontSize: 13 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  choice: {
    minHeight: 44,
    minWidth: 96,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.white,
  },
  choiceSelected: { backgroundColor: COLORS.teal },
  choiceText: { color: COLORS.teal, fontSize: 15, fontWeight: "700" },
  choiceTextSelected: { color: COLORS.white },
  dimmed: { opacity: 0.6 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  error: { color: COLORS.danger, fontSize: 13 },
  helpBox: { backgroundColor: COLORS.lightTeal, borderRadius: 12, padding: 12, marginBottom: 12 },
  helpText: { color: COLORS.navy, fontSize: 14, lineHeight: 20 },
  version: { color: COLORS.muted, fontSize: 14, fontWeight: "700" },
  loggingOut: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 52 },
  confirm: { paddingVertical: 14, gap: 6, borderColor: COLORS.danger },
  confirmTitle: { color: COLORS.navy, fontSize: 16, fontWeight: "800" },
  confirmButtons: { gap: 8, marginTop: 8 },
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
