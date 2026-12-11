import React, { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import PasswordInput from "../../components/PasswordInput";
import { changePassword } from "../../api/profile";
import AdminButton from "./AdminButton";
import { AdminHeader, AdminNotice } from "./AdminParts";
import { COLORS } from "./adminTheme";

// Bytes in UTF-8 (the server allows at most 72; a Sinhala letter takes 3)
export function utf8Bytes(text) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

// A simple hint, not a rule: "weak", "fair" or "strong" (null while empty).
// Longer passwords that mix lower case, upper case, numbers and symbols score higher.
export function passwordStrength(password) {
  if (!password) return null;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length;
  if (password.length < 8) return "weak";
  if (password.length >= 12 && kinds >= 3) return "strong";
  if (password.length >= 12 || kinds >= 2) return "fair";
  return "weak";
}

// The same rules as the server, checked before sending. Returns a translation key or null.
export function validatePasswordChange({ current, next, confirm }) {
  if (!current) return "profile.password.errors.currentRequired";
  if (next.length < 8 || utf8Bytes(next) > 72) return "profile.password.errors.length";
  if (next !== confirm) return "profile.password.errors.mismatch";
  if (next === current) return "profile.password.errors.sameAsCurrent";
  return null;
}

const STRENGTH = {
  weak: { bars: 1, color: COLORS.danger },
  fair: { bars: 2, color: COLORS.navy },
  strong: { bars: 3, color: COLORS.success },
};

// Change my password (admins and parents). onChanged runs after the server accepts it.
export default function ChangePasswordScreen({ onCancel, onChanged }) {
  const { t, language } = useLanguage();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null); // { key } or { message }
  const busy = useRef(false);

  async function handleSave() {
    if (busy.current) return;
    const problem = validatePasswordChange({ current, next, confirm });
    if (problem) {
      setError({ key: problem });
      return;
    }

    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await changePassword({ currentPassword: current, newPassword: next });
      onChanged();
    } catch (err) {
      // A known answer in the user's language; otherwise the server's English
      // message in English, or the general message in Sinhala
      if (err?.messageKey) setError({ key: err.messageKey });
      else if (language === "en" && err?.message) setError({ message: err.message });
      else setError({ key: "profile.password.failed" });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const strength = passwordStrength(next);
  const fields = [
    { id: "current", label: "profile.password.current", placeholder: "profile.password.currentPlaceholder",
      value: current, onChange: setCurrent, autoComplete: "current-password", textContentType: "password" },
    { id: "new", label: "profile.password.new", placeholder: "profile.password.newPlaceholder",
      value: next, onChange: setNext, autoComplete: "new-password", textContentType: "newPassword" },
    { id: "confirm", label: "profile.password.confirm", placeholder: "profile.password.confirmPlaceholder",
      value: confirm, onChange: setConfirm, autoComplete: "new-password", textContentType: "newPassword" },
  ];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AdminHeader
        title={t("profile.changePassword")}
        subtitle={t("profile.password.subtitle")}
        onBack={onCancel}
        backDisabled={saving}
      />

      {!!error && (
        <AdminNotice title={t("profile.password.failed")} message={error.key ? t(error.key) : error.message} />
      )}

      <View style={styles.card}>
        {fields.map((field, i) => (
          <View key={field.id} style={i > 0 && styles.spaced}>
            <LocalizedText style={styles.label}>{t(field.label)}</LocalizedText>
            <PasswordInput
              style={styles.input}
              value={field.value}
              onChangeText={(value) => {
                field.onChange(value);
                if (error) setError(null);
              }}
              placeholder={t(field.placeholder)}
              placeholderTextColor={COLORS.muted}
              autoComplete={field.autoComplete}
              textContentType={field.textContentType}
              maxLength={72}
              editable={!saving}
              accessibilityLabel={t(field.label)}
            />

            {/* Strength hint under the new password */}
            {field.id === "new" && (
              <View style={styles.hintBox}>
                {!!strength && (
                  <View style={styles.strengthRow} accessible accessibilityLiveRegion="polite"
                    accessibilityLabel={t("profile.password.strength", { value: t(`profile.password.${strength}`) })}>
                    <View style={styles.bars}>
                      {[1, 2, 3].map((bar) => (
                        <View
                          key={bar}
                          style={[styles.bar, bar <= STRENGTH[strength].bars && { backgroundColor: STRENGTH[strength].color }]}
                        />
                      ))}
                    </View>
                    <LocalizedText style={[styles.strengthText, { color: STRENGTH[strength].color }]}>
                      {t("profile.password.strength", { value: t(`profile.password.${strength}`) })}
                    </LocalizedText>
                  </View>
                )}
                <View style={styles.hintRow}>
                  <Ionicons name="information-circle-outline" size={16} color={COLORS.muted} accessible={false} />
                  <LocalizedText style={styles.hint}>{t("profile.password.hint")}</LocalizedText>
                </View>
              </View>
            )}
          </View>
        ))}
      </View>

      {saving ? (
        <View accessibilityLiveRegion="polite" style={styles.saving}>
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("profile.password.saving")} />
          <LocalizedText style={styles.hint}>{t("profile.password.saving")}</LocalizedText>
        </View>
      ) : (
        <View style={styles.buttons}>
          <AdminButton title={t("profile.password.save")} icon="key-outline" onPress={handleSave} wide />
          <AdminButton title={t("common.cancel")} onPress={onCancel} light wide />
        </View>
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
  label: { color: COLORS.navy, fontSize: 13, fontWeight: "800", marginBottom: 6 },
  spaced: { marginTop: 14 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.background,
    color: COLORS.navy,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
  },
  hintBox: { marginTop: 8, gap: 6 },
  strengthRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  bars: { flexDirection: "row", gap: 4 },
  bar: { width: 28, height: 6, borderRadius: 3, backgroundColor: COLORS.border },
  strengthText: { fontSize: 13, fontWeight: "800" },
  hintRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  hint: { flex: 1, color: COLORS.muted, fontSize: 13 },
  saving: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 46 },
  buttons: { gap: 10 },
});
