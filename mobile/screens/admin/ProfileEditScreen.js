import React, { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "../../components/LocalizedTypography";
import { updateProfile } from "../../api/profile";
import AdminButton from "./AdminButton";
import { AdminHeader, AdminNotice } from "./AdminParts";
import { COLORS } from "./adminTheme";

// Same rules as the server: a name of 1 to 100 characters, and an optional
// phone number of 7 to 15 digits (an optional + at the start).
export function validateProfile({ name, phone }) {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 100) return "admin.nameRequired";
  if (phone.trim() && !/^\+?[0-9]{7,15}$/.test(phone.trim())) return "admin.addStudent.phoneInvalid";
  return null;
}

// Edit my name and phone (shared by admins and parents). onSaved gets the new profile.
export default function ProfileEditScreen({ profile, onCancel, onSaved }) {
  const { t } = useLanguage();
  const [name, setName] = useState(profile?.name || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null); // { key } or { message }
  const busy = useRef(false);

  async function handleSave() {
    if (busy.current) return;
    const problem = validateProfile({ name, phone });
    if (problem) {
      setError({ key: problem });
      return;
    }

    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      onSaved(await updateProfile({ name, phone }));
    } catch (err) {
      setError(err?.message ? { message: err.message } : { key: "profile.saveFailed" });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const fields = [
    { id: "name", label: "admin.nameLabel", icon: "person-outline", value: name, onChange: setName,
      placeholder: "admin.namePlaceholder", maxLength: 100 },
    { id: "phone", label: "profile.phoneLabel", icon: "call-outline", value: phone, onChange: setPhone,
      placeholder: "admin.addStudent.phonePlaceholder", keyboardType: "phone-pad", maxLength: 16 },
  ];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AdminHeader
        title={t("profile.editProfile")}
        subtitle={t("profile.editSubtitle")}
        onBack={onCancel}
        backDisabled={saving}
      />

      {!!error && (
        <AdminNotice title={t("profile.saveFailed")} message={error.key ? t(error.key) : error.message} />
      )}

      <View style={styles.card}>
        {fields.map((field, i) => (
          <View key={field.id} style={i > 0 && styles.spaced}>
            <LocalizedText style={styles.label}>{t(field.label)}</LocalizedText>
            <View style={styles.field}>
              <Ionicons name={field.icon} size={18} color={COLORS.muted} accessible={false} />
              <LocalizedTextInput
                style={styles.input}
                placeholder={t(field.placeholder)}
                placeholderTextColor={COLORS.muted}
                value={field.value}
                onChangeText={field.onChange}
                keyboardType={field.keyboardType}
                maxLength={field.maxLength}
                autoCorrect={false}
                editable={!saving}
                accessibilityLabel={t(field.label)}
              />
            </View>
          </View>
        ))}
      </View>

      {saving ? (
        <View accessibilityLiveRegion="polite" style={styles.saving}>
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("profile.saving")} />
          <LocalizedText style={styles.detail}>{t("profile.saving")}</LocalizedText>
        </View>
      ) : (
        <View style={styles.buttons}>
          <AdminButton title={t("profile.saveChanges")} icon="checkmark" onPress={handleSave} wide />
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
  saving: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 46 },
  detail: { color: COLORS.muted, fontSize: 13 },
  buttons: { gap: 10 },
});
