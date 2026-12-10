import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "../../components/LocalizedTypography";
import { cleanRegistrationNumbers, linkChild, unlinkChild } from "../../api/parents";
import AdminButton from "../admin/AdminButton";
import AdminAvatar from "../admin/AdminAvatar";
import { AdminHeader, AdminNotice, RoleBadge } from "../admin/AdminParts";
import { COLORS } from "../admin/adminTheme";

// One parent: who they are, their linked children, and linking or unlinking a child.
// Every change is confirmed first. onChildrenChange tells ParentArea about the new list.
export default function ParentDetailScreen({ parent, onBack, onChildrenChange }) {
  const { t } = useLanguage();
  const [children, setChildren] = useState(parent?.children || []);
  const [regNumber, setRegNumber] = useState("");
  // What is running: "link", a student id while unlinking, or null
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null); // { key } or { message }
  const [success, setSuccess] = useState(null); // { key, reg }
  const running = useRef(false);

  // Empty state: nothing was selected (for example after the app reloaded)
  if (!parent) {
    return (
      <View style={styles.content}>
        <AdminHeader title={t("parents.detailTitle")} onBack={onBack} />
        <View style={styles.empty}>
          <Ionicons name="person-outline" size={32} color={COLORS.muted} accessible={false} />
          <LocalizedText style={styles.emptyTitle}>{t("parents.noParentSelected")}</LocalizedText>
        </View>
      </View>
    );
  }

  // Runs one change at a time and shows the result
  async function run(kind, request, successKey, reg) {
    if (running.current) return false;
    running.current = true;
    setBusy(kind);
    setError(null);
    setSuccess(null);
    try {
      const next = await request();
      setChildren(next);
      onChildrenChange?.(next);
      setSuccess({ key: successKey, reg });
      return true;
    } catch (err) {
      setError(err?.message ? { message: err.message } : { key: "parents.changeFailed" });
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  function confirmLink() {
    const [reg] = cleanRegistrationNumbers([regNumber]);
    if (!reg) {
      setSuccess(null);
      setError({ key: "parents.childRequired" });
      return;
    }
    if (children.some((child) => child.registrationNumber === reg)) {
      setSuccess(null);
      setError({ key: "parents.alreadyLinkedHere" });
      return;
    }
    Alert.alert(
      t("parents.linkTitle"),
      t("parents.linkMessage", { reg, name: parent.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("parents.link"),
          onPress: async () => {
            const ok = await run("link", () => linkChild(parent.id, reg), "parents.linked", reg);
            if (ok) setRegNumber("");
          },
        },
      ]
    );
  }

  function confirmUnlink(child) {
    Alert.alert(
      t("parents.unlinkTitle"),
      t("parents.unlinkMessage", { reg: child.registrationNumber, name: parent.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("parents.unlink"),
          style: "destructive",
          onPress: () =>
            run(child.id, () => unlinkChild(parent.id, child.id), "parents.unlinked", child.registrationNumber),
        },
      ]
    );
  }

  const disabled = busy !== null;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AdminHeader title={t("parents.detailTitle")} onBack={onBack} backDisabled={disabled} />

      <View style={[styles.card, styles.identity]}>
        <AdminAvatar name={parent.name} role="parent" size={56} />
        <View style={styles.identityBody}>
          <LocalizedText style={styles.identityName}>{parent.name}</LocalizedText>
          <LocalizedText style={styles.detail}>{parent.email}</LocalizedText>
          <RoleBadge role="parent" />
        </View>
      </View>

      {!!error && (
        <AdminNotice title={t("parents.changeFailed")} message={error.key ? t(error.key) : error.message} />
      )}
      {!!success && <AdminNotice type="success" title={t(success.key, { reg: success.reg })} />}

      {/* Linked children */}
      <View style={styles.card}>
        <View style={styles.sectionHead}>
          <View style={styles.sectionIcon}>
            <Ionicons name="school-outline" size={18} color={COLORS.teal} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.cardTitle}>
            {t("parents.linkedChildren")}
          </LocalizedText>
          <View style={styles.countPill}>
            <LocalizedText style={styles.countText}>{children.length}</LocalizedText>
          </View>
        </View>

        {children.length === 0 ? (
          <LocalizedText style={styles.small}>{t("parents.noChildren")}</LocalizedText>
        ) : (
          children.map((child, i) => (
            <View key={child.id} style={[styles.childRow, i > 0 && styles.divider]}>
              <View style={styles.childIcon}>
                <Ionicons name="school-outline" size={18} color={COLORS.teal} accessible={false} />
              </View>
              <LocalizedText style={styles.childReg}>{child.registrationNumber}</LocalizedText>
              {busy === child.id ? (
                <ActivityIndicator color={COLORS.danger} accessibilityLabel={t("admin.saving")} />
              ) : (
                <TouchableOpacity
                  style={[styles.unlink, disabled && styles.disabledButton]}
                  onPress={() => confirmUnlink(child)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={t("parents.unlinkLabel", { reg: child.registrationNumber })}
                  accessibilityState={{ disabled }}
                >
                  <Ionicons name="unlink-outline" size={16} color={COLORS.danger} accessible={false} />
                  <LocalizedText style={styles.unlinkText}>{t("parents.unlink")}</LocalizedText>
                </TouchableOpacity>
              )}
            </View>
          ))
        )}
      </View>

      {/* Link another child */}
      <View style={styles.card}>
        <View style={styles.sectionHead}>
          <View style={styles.sectionIcon}>
            <Ionicons name="link-outline" size={18} color={COLORS.teal} accessible={false} />
          </View>
          <LocalizedText accessibilityRole="header" style={styles.cardTitle}>{t("parents.linkSection")}</LocalizedText>
        </View>
        <LocalizedText style={styles.small}>{t("parents.linkHelp")}</LocalizedText>
        <View style={styles.field}>
          <Ionicons name="school-outline" size={18} color={COLORS.muted} accessible={false} />
          <LocalizedTextInput
            style={styles.input}
            placeholder="ET-2026-0142"
            placeholderTextColor={COLORS.muted}
            value={regNumber}
            onChangeText={setRegNumber}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!disabled}
            accessibilityLabel={t("parents.registrationNumber")}
          />
        </View>
        <View style={styles.action}>
          <AdminButton title={t("parents.linkStudent")} icon="link-outline" onPress={confirmLink} disabled={disabled} />
          {busy === "link" && (
            <View style={styles.busy} accessibilityLiveRegion="polite">
              <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.saving")} />
              <LocalizedText style={styles.detail}>{t("admin.saving")}</LocalizedText>
            </View>
          )}
        </View>
      </View>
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
  identity: { flexDirection: "row", alignItems: "center", gap: 14 },
  identityBody: { flex: 1, gap: 4 },
  identityName: { color: COLORS.navy, fontSize: 18, fontWeight: "800" },
  detail: { color: COLORS.muted, fontSize: 13 },
  small: { color: COLORS.muted, fontSize: 13, marginTop: 10, lineHeight: 19 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { flex: 1, color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  countPill: {
    minWidth: 28,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
  },
  countText: { color: COLORS.teal, fontWeight: "800" },
  childRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 60 },
  divider: { borderTopWidth: 1, borderColor: COLORS.border },
  childIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
  },
  childReg: { flex: 1, color: COLORS.navy, fontSize: 15, fontWeight: "800" },
  unlink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: COLORS.white,
  },
  disabledButton: { opacity: 0.5 },
  unlinkText: { color: COLORS.danger, fontSize: 13, fontWeight: "800" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    marginTop: 12,
    paddingLeft: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  input: { flex: 1, height: 48, color: COLORS.navy, fontSize: 15 },
  action: { marginTop: 14, gap: 8 },
  busy: { flexDirection: "row", alignItems: "center", gap: 8 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 32 },
  emptyTitle: { color: COLORS.navy, fontSize: 16, fontWeight: "700", textAlign: "center" },
});
