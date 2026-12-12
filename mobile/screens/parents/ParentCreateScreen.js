import React, { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "../../components/LocalizedTypography";
import { MAX_CHILDREN_AT_CREATE, cleanRegistrationNumbers, createParent } from "../../api/parents";
import AdminButton from "../admin/AdminButton";
import AdminAvatar from "../admin/AdminAvatar";
import { AdminHeader, AdminNotice, RoleBadge, TemporaryPasswordBox } from "../admin/AdminParts";
import { COLORS } from "../admin/adminTheme";

// Same rules as backend/routes/parents.js, so mistakes show before sending.
// Returns an error key, or null when the form is fine.
export function validateNewParent({ name, email, registrationNumbers }) {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 100) return "admin.nameRequired";
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return "auth.invalidEmail";
  const numbers = cleanRegistrationNumbers(registrationNumbers);
  if (numbers.length === 0) return "parents.childRequired";
  if (numbers.length > MAX_CHILDREN_AT_CREATE) return "parents.tooManyChildren";
  return null;
}

// Create a parent account linked to one or more students.
// The server generates the password; it is shown once and kept only in this screen's state.
export default function ParentCreateScreen({ onDone }) {
  const { t } = useLanguage();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [numbers, setNumbers] = useState([""]); // one box per student
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null); // { key } or { message }
  const [created, setCreated] = useState(null); // { parent, children, temporaryPassword }
  const busy = useRef(false);

  function setNumber(index, value) {
    setNumbers(numbers.map((old, i) => (i === index ? value : old)));
  }

  function addNumber() {
    if (numbers.length < MAX_CHILDREN_AT_CREATE) setNumbers([...numbers, ""]);
  }

  function removeNumber(index) {
    setNumbers(numbers.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (busy.current) return;

    const problem = validateNewParent({ name, email, registrationNumbers: numbers });
    if (problem) {
      setError({ key: problem });
      return;
    }

    busy.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const data = await createParent({ name: name.trim(), email: email.trim(), registrationNumbers: numbers });
      if (!data?.parent) throw new Error(t("parents.createFailed"));
      setCreated({
        parent: data.parent,
        children: Array.isArray(data.children) ? data.children : [],
        temporaryPassword: data.temporaryPassword || "",
      });
    } catch (err) {
      // The typed details stay, so a wrong registration number can be fixed
      setError(err?.message ? { message: err.message } : { key: "parents.createFailed" });
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  // Clears the form and forgets the password shown for the last parent
  function createAnother() {
    setCreated(null);
    setName("");
    setEmail("");
    setNumbers([""]);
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
            {t("parents.created")}
          </LocalizedText>
        </View>

        <View style={[styles.card, styles.parentCard]}>
          <AdminAvatar name={created.parent.name} role="parent" size={52} />
          <View style={styles.parentBody}>
            <LocalizedText style={styles.parentName}>{created.parent.name}</LocalizedText>
            <LocalizedText style={styles.detail}>{created.parent.email}</LocalizedText>
            <RoleBadge role="parent" />
          </View>
        </View>

        <View style={styles.card}>
          <LocalizedText style={styles.label}>{t("parents.linkedChildren")}</LocalizedText>
          <View style={styles.chips}>
            {created.children.map((child) => (
              <View key={child.id} style={styles.chip}>
                <Ionicons name="school-outline" size={12} color={COLORS.teal} accessible={false} />
                <LocalizedText style={styles.chipText}>{child.registrationNumber}</LocalizedText>
              </View>
            ))}
          </View>
        </View>

        <TemporaryPasswordBox password={created.temporaryPassword} />

        <View style={styles.buttons}>
          <AdminButton title={t("admin.done")} icon="checkmark" onPress={onDone} wide />
          <AdminButton title={t("parents.createAnother")} icon="person-add-outline" onPress={createAnother} light wide />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Back is disabled while saving so the password reply is not lost */}
      <AdminHeader
        title={t("parents.createTitle")}
        subtitle={t("parents.createSubtitle")}
        onBack={onDone}
        backDisabled={submitting}
      />

      {!!error && (
        <AdminNotice title={t("parents.createFailed")} message={error.key ? t(error.key, { max: MAX_CHILDREN_AT_CREATE }) : error.message} />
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

      <View style={styles.card}>
        <LocalizedText style={styles.label}>{t("parents.studentNumbers")}</LocalizedText>
        <LocalizedText style={styles.hintText}>{t("parents.studentNumbersHint", { max: MAX_CHILDREN_AT_CREATE })}</LocalizedText>
        {numbers.map((value, index) => {
          const label = t("parents.studentNumberN", { n: index + 1 });
          return (
            <View key={index} style={styles.numberRow}>
              <View style={[styles.field, styles.numberField]}>
                <Ionicons name="school-outline" size={18} color={COLORS.muted} accessible={false} />
                <LocalizedTextInput
                  style={styles.input}
                  placeholder="ET-2026-0142"
                  placeholderTextColor={COLORS.muted}
                  value={value}
                  onChangeText={(text) => setNumber(index, text)}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  editable={!submitting}
                  accessibilityLabel={label}
                />
              </View>
              {numbers.length > 1 && (
                <TouchableOpacity
                  style={styles.removeButton}
                  onPress={() => removeNumber(index)}
                  disabled={submitting}
                  accessibilityRole="button"
                  accessibilityLabel={t("parents.removeNumber", { n: index + 1 })}
                >
                  <Ionicons name="close" size={20} color={COLORS.danger} accessible={false} />
                </TouchableOpacity>
              )}
            </View>
          );
        })}
        {numbers.length < MAX_CHILDREN_AT_CREATE && (
          <View style={styles.addRow}>
            <AdminButton
              title={t("parents.addAnotherStudent")}
              icon="add"
              light
              onPress={addNumber}
              disabled={submitting}
            />
          </View>
        )}
      </View>

      <View style={styles.hint}>
        <Ionicons name="key-outline" size={16} color={COLORS.muted} accessible={false} />
        <LocalizedText style={styles.hintText}>{t("admin.passwordGenerated")}</LocalizedText>
      </View>

      {submitting ? (
        <View accessibilityLiveRegion="polite" style={styles.saving}>
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("parents.creating")} />
          <LocalizedText style={styles.detail}>{t("parents.creating")}</LocalizedText>
        </View>
      ) : (
        <AdminButton title={t("parents.createButton")} icon="person-add-outline" onPress={handleSubmit} wide />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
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
  numberRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  numberField: { flex: 1 },
  removeButton: {
    width: 44,
    height: 44,
    marginTop: 6,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.dangerLight,
  },
  addRow: { marginTop: 12 },
  hint: { flexDirection: "row", alignItems: "center", gap: 8 },
  hintText: { flex: 1, color: COLORS.muted, fontSize: 13, lineHeight: 19, marginTop: 2 },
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
  successTitle: { color: COLORS.navy, fontSize: 24, fontWeight: "800", textAlign: "center" },
  parentCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  parentBody: { flex: 1, gap: 4 },
  parentName: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: COLORS.lightTeal,
  },
  chipText: { color: COLORS.teal, fontSize: 12, fontWeight: "800" },
  buttons: { gap: 10 },
});
