import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import {
  LocalizedText,
  LocalizedTextInput,
} from "../../components/LocalizedTypography";
import { setUserStatus, updateUser } from "../../api/adminUsers";
import PasswordInput from "../../components/PasswordInput";
import AdminButton from "./AdminButton";
import AdminAvatar from "./AdminAvatar";
import { AdminHeader, AdminNotice, RoleBadge, StatusBadge } from "./AdminParts";
import { COLORS } from "./adminTheme";

// Bytes the password takes in UTF-8 (bcrypt on the server allows at most 72)
function utf8Length(text) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

// Returns only the fields that changed, or an error key
export function getProfileChanges(original, name, email) {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanName || cleanName.length > 100) return { error: "admin.nameRequired" };
  if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return { error: "auth.invalidEmail" };

  const changes = {};
  if (cleanName !== original.name) changes.name = cleanName;
  if (cleanEmail !== (original.email || "").toLowerCase()) changes.email = cleanEmail;

  if (Object.keys(changes).length === 0) return { error: "admin.noChanges" };
  return { changes };
}

// Same password rule as the backend: 8 to 72 characters, and both boxes match
export function checkNewPassword(password, confirm) {
  if (password.length < 8 || utf8Length(password) > 72) return "admin.passwordLength";
  if (password !== confirm) return "admin.passwordMismatch";
  return null;
}

// Edit one user: name, email, password reset and active status
export default function AdminEditUserScreen({ user: initialUser, currentUserId, onBack }) {
  const { t } = useLanguage();
  const [user, setUser] = useState(initialUser);
  const [name, setName] = useState(initialUser?.name || "");
  const [email, setEmail] = useState(initialUser?.email || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // Changing this key re-creates the password fields, so they go back to hidden
  const [passwordKey, setPasswordKey] = useState(0);

  // Which action is running: "profile", "password", "status" or null
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null); // { key } or { message }
  const [success, setSuccess] = useState("");
  const running = useRef(false);

  // Empty state: nothing was selected (for example after the app reloaded)
  if (!user) {
    return (
      <View style={styles.content}>
        <AdminHeader title={t("admin.editTitle")} onBack={onBack} />
        <View style={styles.empty}>
          <Ionicons name="person-outline" size={32} color={COLORS.muted} accessible={false} />
          <LocalizedText style={styles.emptyText}>{t("admin.noUserSelected")}</LocalizedText>
        </View>
      </View>
    );
  }

  const active = user.isActive !== false;
  const isSelf = user.id === currentUserId;

  // Runs one request at a time and shows its result
  async function run(kind, request, successKey) {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError(null);
    setSuccess("");

    try {
      const data = await request();
      if (!data?.user) throw new Error(t("admin.updateFailed"));
      setUser(data.user);
      setSuccess(successKey);
      return data.user;
    } catch (err) {
      setError(err?.message ? { message: err.message } : { key: "admin.updateFailed" });
      return null;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  async function saveProfile() {
    const result = getProfileChanges(user, name, email);
    if (result.error) {
      setSuccess("");
      setError({ key: result.error });
      return;
    }

    const updated = await run(
      "profile",
      () => updateUser(user.id, result.changes),
      "admin.profileSaved"
    );
    if (updated) {
      setName(updated.name);
      setEmail(updated.email || "");
    }
  }

  async function resetPassword() {
    const problem = checkNewPassword(password, confirm);
    if (problem) {
      setSuccess("");
      setError({ key: problem });
      return;
    }

    const updated = await run(
      "password",
      () => updateUser(user.id, { password }),
      "admin.passwordSaved"
    );
    // Never keep the new password on screen after it is saved
    if (updated) {
      setPassword("");
      setConfirm("");
      setPasswordKey((key) => key + 1);
    }
  }

  // Asks first, then deactivates or reactivates
  function confirmStatusChange() {
    const nextActive = !active;
    Alert.alert(
      t(nextActive ? "admin.reactivateTitle" : "admin.deactivateTitle"),
      t(nextActive ? "admin.reactivateMessage" : "admin.deactivateMessage", { name: user.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t(nextActive ? "admin.reactivate" : "admin.deactivate"),
          style: nextActive ? "default" : "destructive",
          onPress: () =>
            run(
              "status",
              () => setUserStatus(user.id, nextActive),
              nextActive ? "admin.reactivated" : "admin.deactivated"
            ),
        },
      ]
    );
  }

  const disabled = busy !== null;

  function renderBusy(kind, label = "admin.saving") {
    if (busy !== kind) return null;
    return (
      <View accessibilityLiveRegion="polite" style={styles.busy}>
        <ActivityIndicator color={COLORS.teal} accessibilityLabel={t(label)} />
        <LocalizedText style={styles.detail}>{t(label)}</LocalizedText>
      </View>
    );
  }

  // A white card with an icon, a title and an optional help line
  function section(icon, titleKey, helpKey, children) {
    return (
      <View style={styles.card}>
        <View style={styles.sectionHead}>
          <View style={styles.sectionIcon}>
            <Ionicons name={icon} size={18} color={COLORS.teal} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.cardTitle}>{t(titleKey)}</LocalizedText>
        </View>
        {!!helpKey && <LocalizedText style={styles.small}>{t(helpKey)}</LocalizedText>}
        {children}
      </View>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AdminHeader title={t("admin.editTitle")} onBack={onBack} backDisabled={disabled} />

      {/* Who is being edited */}
      <View style={[styles.card, styles.identity]}>
        <AdminAvatar name={user.name} role={user.role} size={56} />
        <View style={styles.identityBody}>
          <LocalizedText style={styles.identityName}>{user.name}</LocalizedText>
          <LocalizedText style={styles.detail}>{user.identifier}</LocalizedText>
          <View style={styles.badges}>
            <RoleBadge role={user.role} />
            <StatusBadge active={active} />
          </View>
        </View>
      </View>

      {!!error && (
        <AdminNotice title={t("admin.updateFailed")} message={error.key ? t(error.key) : error.message} />
      )}
      {!!success && <AdminNotice type="success" title={t(success)} />}

      {section("person-outline", "admin.profileSection", null, (
        <>
          <LocalizedText style={styles.label}>{t("admin.nameLabel")}</LocalizedText>
          <LocalizedTextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            maxLength={100}
            editable={!disabled}
            accessibilityLabel={t("admin.nameLabel")}
          />

          <LocalizedText style={styles.label}>{t("login.email")}</LocalizedText>
          <LocalizedTextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!disabled}
            accessibilityLabel={t("login.email")}
          />
          {user.role === "student" && (
            <LocalizedText style={styles.small}>{t("admin.studentLoginNote")}</LocalizedText>
          )}

          <View style={styles.action}>
            <AdminButton title={t("common.save")} icon="save-outline" onPress={saveProfile} disabled={disabled} />
            {renderBusy("profile")}
          </View>
        </>
      ))}

      {section("key-outline", "admin.passwordSection", "admin.passwordHelp", (
        <>
          <LocalizedText style={styles.label}>{t("admin.newPassword")}</LocalizedText>
          <PasswordInput
            key={`new-${passwordKey}`}
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            accessibilityLabel={t("admin.newPassword")}
            editable={!disabled}
          />

          <LocalizedText style={styles.label}>{t("admin.confirmPassword")}</LocalizedText>
          <PasswordInput
            key={`confirm-${passwordKey}`}
            style={styles.input}
            value={confirm}
            onChangeText={setConfirm}
            accessibilityLabel={t("admin.confirmPassword")}
            editable={!disabled}
          />

          <View style={styles.action}>
            <AdminButton title={t("admin.resetPassword")} icon="key-outline" onPress={resetPassword} disabled={disabled} />
            {renderBusy("password")}
          </View>
        </>
      ))}

      {section("power-outline", "admin.statusSection", active ? "admin.activeHelp" : "admin.inactiveHelp", (
        isSelf ? (
          <View style={styles.selfNote}>
            <Ionicons name="information-circle-outline" size={18} color={COLORS.muted} accessible={false} />
            <LocalizedText style={styles.selfText}>{t("admin.cannotDeactivateSelf")}</LocalizedText>
          </View>
        ) : (
          <View style={styles.action}>
            <AdminButton
              title={t(active ? "admin.deactivate" : "admin.reactivate")}
              icon={active ? "person-remove-outline" : "person-add-outline"}
              variant={active ? "danger" : "primary"}
              onPress={confirmStatusChange}
              disabled={disabled}
            />
            {renderBusy("status")}
          </View>
        )
      ))}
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
  identity: { flexDirection: "row", alignItems: "center", gap: 14 },
  identityBody: { flex: 1, gap: 3 },
  identityName: { color: COLORS.navy, fontSize: 18, fontWeight: "800" },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  detail: { color: COLORS.muted, fontSize: 13 },
  small: { color: COLORS.muted, fontSize: 13, marginTop: 8, lineHeight: 19 },
  label: { color: COLORS.navy, fontSize: 13, fontWeight: "800", marginTop: 14 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    color: COLORS.navy,
    paddingHorizontal: 14,
    height: 48,
    marginTop: 6,
    fontSize: 15,
  },
  action: { marginTop: 16, gap: 8 },
  busy: { flexDirection: "row", alignItems: "center", gap: 8 },
  selfNote: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 12 },
  selfText: { flex: 1, color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 32 },
  emptyText: { color: COLORS.navy, fontSize: 16, fontWeight: "700", textAlign: "center" },
});
