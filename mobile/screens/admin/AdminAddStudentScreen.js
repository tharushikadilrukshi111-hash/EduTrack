import React, { useRef, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "../../components/LocalizedTypography";
import { issueActivationCode, registerStudent } from "../../api/adminStudents";
import AdminButton from "./AdminButton";
import AdminAvatar from "./AdminAvatar";
import { AdminHeader, AdminNotice, TemporaryPasswordBox } from "./AdminParts";
import { COLORS } from "./adminTheme";

// "2012-05-04" -> true when it is a real calendar date that is not in the future
function isPastDate(value, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date <= now;
}

// Same rules as backend/routes/students.js, so mistakes show before sending.
// Only the name is required. Returns a translation key, or null when all is fine.
export function validateNewStudent({ name, email, phone, dateOfBirth }, now = new Date()) {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 100) return "admin.nameRequired";
  if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) return "auth.invalidEmail";
  if (phone.trim() && !/^\+?[0-9]{7,15}$/.test(phone.trim())) return "admin.addStudent.phoneInvalid";
  if (dateOfBirth.trim() && !isPastDate(dateOfBirth.trim(), now)) return "admin.addStudent.dobInvalid";
  return null;
}

// On the web the code goes straight to the clipboard. On phones (no clipboard
// package in this app) the system share sheet opens, which has a Copy option.
export async function copyCode(code) {
  const clipboard = globalThis.navigator?.clipboard;
  if (Platform.OS === "web" && clipboard?.writeText) {
    await clipboard.writeText(code);
    return "copied";
  }
  await Share.share({ message: code });
  return "shared";
}

const EMPTY = { name: "", email: "", phone: "", dateOfBirth: "" };

// Register a student, then (optionally) approve them and show a one-time code.
// The code is kept only in this screen's state and is never stored.
export default function AdminAddStudentScreen({ onDone }) {
  const { t } = useLanguage();
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null); // { key } or { message }
  const [student, setStudent] = useState(null);
  const [issuing, setIssuing] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [activation, setActivation] = useState(null); // { code, expiresAt }
  const [copyState, setCopyState] = useState(""); // "", "copied" or "failed"
  const busy = useRef(false);

  const update = (field) => (value) => setForm((previous) => ({ ...previous, [field]: value }));

  async function handleSubmit() {
    if (busy.current) return;
    const problem = validateNewStudent(form);
    if (problem) {
      setError({ key: problem });
      return;
    }

    busy.current = true;
    setSubmitting(true);
    setError(null);
    try {
      setStudent(await registerStudent(form));
    } catch (err) {
      setError(err?.message ? { message: err.message } : { key: "admin.addStudent.failed" });
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  async function handleIssue() {
    if (busy.current) return;
    busy.current = true;
    setIssuing(true);
    setCodeError("");
    try {
      setActivation(await issueActivationCode(student.id));
    } catch (err) {
      setCodeError(err?.message || t("admin.addStudent.codeFailed"));
    } finally {
      busy.current = false;
      setIssuing(false);
    }
  }

  async function handleCopy() {
    try {
      const result = await copyCode(activation.code);
      setCopyState(result === "copied" ? "copied" : "");
    } catch {
      setCopyState("failed");
    }
  }

  // Clears everything, including the code shown for the last student
  function addAnother() {
    setForm(EMPTY);
    setError(null);
    setStudent(null);
    setActivation(null);
    setCodeError("");
    setCopyState("");
  }

  if (student) {
    const number = student.registrationNumber;
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.successTop}>
          <View style={styles.successIcon}>
            <Ionicons name="checkmark" size={34} color={COLORS.white} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.successTitle}>
            {t("admin.addStudent.registeredTitle")}
          </LocalizedText>
        </View>

        <View style={[styles.card, styles.studentCard]}>
          <View style={styles.studentRow}>
            <AdminAvatar name={student.name} role="student" size={52} />
            <View style={styles.studentBody}>
              <LocalizedText style={styles.studentName}>{student.name}</LocalizedText>
              {!!student.email && <LocalizedText style={styles.detail}>{student.email}</LocalizedText>}
              <View style={[styles.status, activation ? styles.statusApproved : styles.statusPending]}>
                <LocalizedText style={[styles.statusText, { color: activation ? COLORS.success : WARNING_TEXT }]}>
                  {t(activation ? "activation.approved" : "activation.pending")}
                </LocalizedText>
              </View>
            </View>
          </View>
          <View
            style={styles.numberBox}
            accessible
            accessibilityLabel={`${t("admin.addStudent.regNumber")}: ${number}`}
          >
            <LocalizedText style={styles.numberLabel}>{t("admin.addStudent.regNumber")}</LocalizedText>
            <Text style={styles.number} selectable>{number}</Text>
          </View>
        </View>

        {!activation && (
          <>
            <View style={styles.hint}>
              <Ionicons name="information-circle-outline" size={16} color={COLORS.muted} accessible={false} />
              <LocalizedText style={styles.hintText}>{t("admin.addStudent.nextStep")}</LocalizedText>
            </View>
            {!!codeError && <AdminNotice title={t("admin.addStudent.codeFailed")} message={codeError} />}
            {issuing ? (
              <View accessibilityLiveRegion="polite" style={styles.saving}>
                <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.addStudent.issuing")} />
                <LocalizedText style={styles.detail}>{t("admin.addStudent.issuing")}</LocalizedText>
              </View>
            ) : (
              <AdminButton title={t("activation.approve")} icon="key-outline" onPress={handleIssue} wide />
            )}
          </>
        )}

        {/* The one-time code: shown once, never stored */}
        <TemporaryPasswordBox
          password={activation?.code}
          label={t("admin.addStudent.codeLabel")}
          warning={t("admin.addStudent.codeWarning", { number })}
        >
          <View style={styles.copyRow}>
            <AdminButton
              title={t(Platform.OS === "web" ? "admin.addStudent.copy" : "admin.addStudent.copyShare")}
              icon="copy-outline"
              onPress={handleCopy}
              light
            />
            {!!copyState && (
              <LocalizedText
                accessibilityLiveRegion="polite"
                style={[styles.copyNote, copyState === "failed" && { color: COLORS.danger }]}
              >
                {t(copyState === "copied" ? "admin.addStudent.copied" : "admin.addStudent.copyFailed")}
              </LocalizedText>
            )}
          </View>
        </TemporaryPasswordBox>

        <View style={styles.buttons}>
          <AdminButton title={t("admin.done")} icon="checkmark" onPress={onDone} disabled={issuing} light={!activation} wide />
          <AdminButton title={t("admin.addStudent.another")} icon="school-outline" onPress={addAnother} disabled={issuing} light wide />
        </View>
      </ScrollView>
    );
  }

  const fields = [
    { id: "name", label: "admin.nameLabel", icon: "person-outline", placeholder: "admin.namePlaceholder", maxLength: 100 },
    { id: "email", label: "admin.addStudent.emailLabel", icon: "mail-outline", placeholder: "admin.addStudent.emailPlaceholder",
      keyboardType: "email-address", autoCapitalize: "none" },
    { id: "phone", label: "admin.addStudent.phoneLabel", icon: "call-outline", placeholder: "admin.addStudent.phonePlaceholder",
      keyboardType: "phone-pad", maxLength: 16 },
    { id: "dateOfBirth", label: "admin.addStudent.dobLabel", icon: "calendar-outline", placeholder: "admin.addStudent.dobPlaceholder",
      keyboardType: "numbers-and-punctuation", maxLength: 10 },
  ];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Back is disabled while saving so the registration number is not lost */}
      <AdminHeader
        title={t("admin.addStudent.title")}
        subtitle={t("admin.addStudent.subtitle")}
        onBack={onDone}
        backDisabled={submitting}
      />

      {!!error && (
        <AdminNotice title={t("admin.addStudent.failed")} message={error.key ? t(error.key) : error.message} />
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
                value={form[field.id]}
                onChangeText={update(field.id)}
                keyboardType={field.keyboardType}
                autoCapitalize={field.autoCapitalize}
                autoCorrect={false}
                maxLength={field.maxLength}
                editable={!submitting}
                accessibilityLabel={t(field.label)}
              />
            </View>
          </View>
        ))}
      </View>

      <View style={styles.hint}>
        <Ionicons name="key-outline" size={16} color={COLORS.muted} accessible={false} />
        <LocalizedText style={styles.hintText}>{t("admin.addStudent.passwordNote")}</LocalizedText>
      </View>

      {submitting ? (
        <View accessibilityLiveRegion="polite" style={styles.saving}>
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.addStudent.registering")} />
          <LocalizedText style={styles.detail}>{t("admin.addStudent.registering")}</LocalizedText>
        </View>
      ) : (
        <AdminButton title={t("admin.addStudent.register")} icon="school-outline" onPress={handleSubmit} wide />
      )}
    </ScrollView>
  );
}

const WARNING_TEXT = "#7A5A00";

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
  successTitle: { color: COLORS.navy, fontSize: 24, fontWeight: "800", textAlign: "center" },
  studentCard: { gap: 14 },
  studentRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  studentBody: { flex: 1, gap: 3 },
  studentName: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  status: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginTop: 4 },
  statusPending: { backgroundColor: "#FFF4D6" },
  statusApproved: { backgroundColor: COLORS.successLight },
  statusText: { fontSize: 11, fontWeight: "800" },
  numberBox: { backgroundColor: COLORS.lightTeal, borderRadius: 12, padding: 12, gap: 4 },
  numberLabel: { color: COLORS.teal, fontSize: 12, fontWeight: "800" },
  number: { color: COLORS.navy, fontSize: 22, fontWeight: "800", letterSpacing: 1 },
  copyRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 4 },
  copyNote: { color: COLORS.success, fontSize: 13, fontWeight: "700" },
  buttons: { gap: 10 },
});
