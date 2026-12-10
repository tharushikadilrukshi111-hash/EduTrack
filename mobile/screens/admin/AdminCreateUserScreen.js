import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import {
  LocalizedText,
  LocalizedTextInput,
} from "../../components/LocalizedTypography";
import { CREATABLE_ROLES, createUser } from "../../api/adminUsers";
import AdminButton from "./AdminButton";
import AdminAvatar from "./AdminAvatar";
import { AdminHeader, AdminNotice, RoleBadge, StatusBadge } from "./AdminParts";
import { COLORS, roleStyle } from "./adminTheme";

// Same rules as backend/routes/adminUsers.js, so mistakes show before sending
export function validateNewUser({ name, email, role }) {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 100) return "admin.nameRequired";
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return "auth.invalidEmail";
  if (!CREATABLE_ROLES.includes(role)) return "admin.roleRequired";
  return null;
}

// Create a teacher, parent or admin. The server generates the password,
// and this screen shows it once. It is kept only in this screen's state.
export default function AdminCreateUserScreen({ onDone }) {
  const { t } = useLanguage();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("teacher");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null); // { key } or { message }
  const [created, setCreated] = useState(null); // { user, temporaryPassword }
  const busy = useRef(false);

  async function handleSubmit() {
    if (busy.current) return;

    const problem = validateNewUser({ name, email, role });
    if (problem) {
      setError({ key: problem });
      return;
    }

    busy.current = true;
    setSubmitting(true);
    setError(null);

    try {
      // No password is sent, so the server generates a temporary one
      const data = await createUser({ name: name.trim(), email: email.trim(), role });
      if (!data?.user) throw new Error(t("admin.createFailed"));
      setCreated({ user: data.user, temporaryPassword: data.temporaryPassword || "" });
    } catch (err) {
      setError(err?.message ? { message: err.message } : { key: "admin.createFailed" });
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  // Clears the form and forgets the password shown for the last user
  function createAnother() {
    setCreated(null);
    setName("");
    setEmail("");
    setRole("teacher");
    setError(null);
  }

  if (created) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.successTop}>
          <View style={styles.successIcon}>
            <Ionicons name="checkmark" size={34} color={COLORS.white} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.successTitle}>
            {t("admin.created")}
          </LocalizedText>
        </View>

        <View style={[styles.card, styles.userCard]}>
          <AdminAvatar name={created.user.name} role={created.user.role} size={52} />
          <View style={styles.userBody}>
            <LocalizedText style={styles.userName}>{created.user.name}</LocalizedText>
            <LocalizedText style={styles.detail}>{created.user.email}</LocalizedText>
            <View style={styles.badges}>
              <RoleBadge role={created.user.role} />
              <StatusBadge active={created.user.isActive !== false} />
            </View>
          </View>
        </View>

        {!!created.temporaryPassword && (
          <View style={styles.passwordBox}>
            <View style={styles.passwordLabelRow}>
              <Ionicons name="key-outline" size={18} color={COLORS.navy} accessible={false} />
              <LocalizedText style={styles.label}>{t("admin.tempPasswordLabel")}</LocalizedText>
            </View>
            {/* selectable lets the admin long-press to copy */}
            <Text style={styles.password} selectable>
              {created.temporaryPassword}
            </Text>
            <View style={styles.passwordLabelRow}>
              <Ionicons name="warning-outline" size={16} color="#7A5A00" accessible={false} />
              <LocalizedText style={styles.warning}>{t("admin.tempPasswordWarning")}</LocalizedText>
            </View>
          </View>
        )}

        <View style={styles.buttons}>
          <AdminButton title={t("admin.done")} icon="checkmark" onPress={onDone} wide />
          <AdminButton title={t("admin.createAnother")} icon="person-add-outline" onPress={createAnother} light wide />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Back is disabled while saving so the password reply is not lost */}
      <AdminHeader
        title={t("admin.createTitle")}
        subtitle={t("admin.createSubtitle")}
        onBack={onDone}
        backDisabled={submitting}
      />

      {!!error && (
        <AdminNotice title={t("admin.createFailed")} message={error.key ? t(error.key) : error.message} />
      )}

      <View style={styles.card}>
        <LocalizedText style={styles.label}>{t("admin.nameLabel")}</LocalizedText>
        <View style={styles.field}>
          <Ionicons name="person-outline" size={18} color={COLORS.muted} accessible={false} />
          <LocalizedTextInput
            style={styles.input}
            placeholder={t("admin.namePlaceholder")}
            placeholderTextColor={COLORS.muted}
            value={name}
            onChangeText={setName}
            maxLength={100}
            editable={!submitting}
            accessibilityLabel={t("admin.nameLabel")}
          />
        </View>

        <LocalizedText style={[styles.label, styles.spaced]}>{t("login.email")}</LocalizedText>
        <View style={styles.field}>
          <Ionicons name="mail-outline" size={18} color={COLORS.muted} accessible={false} />
          <LocalizedTextInput
            style={styles.input}
            placeholder="name@example.com"
            placeholderTextColor={COLORS.muted}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!submitting}
            accessibilityLabel={t("login.email")}
          />
        </View>
      </View>

      <View style={styles.section}>
        <LocalizedText style={styles.label}>{t("admin.filterRole")}</LocalizedText>
        <View style={styles.roles}>
          {CREATABLE_ROLES.map((option) => {
            const selected = role === option;
            const look = roleStyle(option);
            return (
              <TouchableOpacity
                key={option}
                style={[styles.roleOption, selected && styles.roleSelected]}
                onPress={() => setRole(option)}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={t(`admin.roleNames.${option}`)}
                accessibilityState={{ selected, disabled: submitting }}
              >
                <View style={[styles.roleIcon, { backgroundColor: look.background }]}>
                  <Ionicons name={look.icon} size={20} color={look.color} accessible={false} />
                </View>
                <LocalizedText style={[styles.roleText, selected && styles.roleTextSelected]}>
                  {t(`admin.roleNames.${option}`)}
                </LocalizedText>
                {selected && (
                  <Ionicons name="checkmark-circle" size={18} color={COLORS.teal} style={styles.roleCheck} accessible={false} />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.hint}>
        <Ionicons name="key-outline" size={16} color={COLORS.muted} accessible={false} />
        <LocalizedText style={styles.hintText}>{t("admin.passwordGenerated")}</LocalizedText>
      </View>

      {submitting ? (
        <View accessibilityLiveRegion="polite" style={styles.saving}>
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.creating")} />
          <LocalizedText style={styles.detail}>{t("admin.creating")}</LocalizedText>
        </View>
      ) : (
        <AdminButton title={t("admin.createButton")} icon="person-add-outline" onPress={handleSubmit} wide />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, paddingBottom: 40, gap: 16 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
  },
  section: { gap: 8 },
  label: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  spaced: { marginTop: 14 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    marginTop: 6,
    paddingLeft: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  input: { flex: 1, height: 48, color: COLORS.navy, fontSize: 15 },
  roles: { flexDirection: "row", gap: 10 },
  roleOption: {
    flex: 1,
    alignItems: "center",
    gap: 6,
    minHeight: 88,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  roleSelected: { borderColor: COLORS.teal, borderWidth: 2, backgroundColor: COLORS.lightTeal },
  roleIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  roleText: { color: COLORS.navy, fontSize: 13, fontWeight: "700", textAlign: "center" },
  roleTextSelected: { color: COLORS.teal, fontWeight: "800" },
  roleCheck: { position: "absolute", top: 6, right: 6 },
  hint: { flexDirection: "row", alignItems: "center", gap: 8 },
  hintText: { flex: 1, color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  saving: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 46 },
  detail: { color: COLORS.muted, fontSize: 13 },
  successTop: { alignItems: "center", gap: 10, paddingVertical: 8 },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.success,
    alignItems: "center",
    justifyContent: "center",
  },
  successTitle: { color: COLORS.navy, fontSize: 24, fontWeight: "800" },
  userCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  userBody: { flex: 1, gap: 3 },
  userName: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  passwordBox: {
    backgroundColor: "#FFF8E5",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E8C66A",
    padding: 16,
    gap: 10,
  },
  passwordLabelRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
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
  warning: { flex: 1, color: "#7A5A00", fontSize: 13, lineHeight: 19 },
  buttons: { gap: 10 },
});
