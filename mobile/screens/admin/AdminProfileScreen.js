import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { clearPhotoCache, getProfile, photoSource, removePhoto, saveLanguage, uploadPhoto } from "../../api/profile";
import AdminAvatar from "./AdminAvatar";
import AdminButton from "./AdminButton";
import { AdminNotice, RoleBadge } from "./AdminParts";
import ChangePasswordScreen from "./ChangePasswordScreen";
import ProfileEditScreen from "./ProfileEditScreen";
import ProfileSettings from "./ProfileSettings";
import { COLORS } from "./adminTheme";

// Square crop and medium quality keep a phone photo well under the 2 MB limit
export const PICKER_OPTIONS = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.6 };

// The picker is loaded only when a photo option is used (it is a native module)
const imagePicker = () => require("expo-image-picker");

// "2026-03-01T04:00:00Z" -> "1 Mar 2026" (the day in Sri Lanka time)
export function memberSince(iso, t) {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const day = new Date(time + 330 * 60000);
  return `${day.getUTCDate()} ${t(`admin.monthsShort.m${day.getUTCMonth() + 1}`)} ${day.getUTCFullYear()}`;
}

// Profile tab for admins and parents: photo, details, children (parents) and settings.
// "user" is the signed-in user from App.js; it fills the header until the profile loads,
// and keeps Settings and Log out usable even if loading fails.
// onUserUpdated (optional) gets { name } after a name change, so App.js can update the Home greeting.
export default function AdminProfileScreen({ user, onLogout, onUserUpdated }) {
  const { t, language, setLanguage } = useLanguage();
  const [profile, setProfile] = useState(null);
  const [photo, setPhoto] = useState(null); // Image source, or null for initials
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { type, key } or { type, message }
  const [editing, setEditing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [languageError, setLanguageError] = useState(false);
  const requestId = useRef(0);
  const languageBusy = useRef(false);

  async function showProfile(next) {
    setProfile(next);
    if (next.hasPhoto) {
      // null when the photo cannot be downloaded, so the initials show
      setPhoto(await photoSource(next.id, next.photoUpdatedAt));
    } else {
      setPhoto(null);
      await clearPhotoCache(next.id);
    }
  }

  async function load(isRefresh = false) {
    const id = ++requestId.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const next = await getProfile();
      if (id !== requestId.current) return;
      await showProfile(next);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err?.message || t("profile.loadFailed"));
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    load();
    // Ignore any answer that arrives after this screen closes
    return () => {
      requestId.current += 1;
    };
  }, []);

  // The language changes on screen at once (and is saved on this phone),
  // then it is saved to the account with PATCH /api/users/me/language.
  // Tapping the chosen language again retries after a failed save.
  async function chooseLanguage(code) {
    if (languageBusy.current || (code === language && !languageError)) return;
    languageBusy.current = true;
    setLanguageSaving(true);
    setLanguageError(false);
    try {
      const savedHere = await setLanguage(code);
      await saveLanguage(code);
      setLanguageError(!savedHere);
    } catch {
      setLanguageError(true);
    } finally {
      languageBusy.current = false;
      setLanguageSaving(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setConfirmingLogout(false);
    setLoggingOut(true);
    try {
      // App.js shows an alert itself if the saved session cannot be removed
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  // Ask for permission, open the camera or gallery, then upload the square photo
  async function pickPhoto(fromCamera) {
    setMenuOpen(false);
    setNotice(null);
    try {
      const picker = imagePicker();
      const permission = fromCamera
        ? await picker.requestCameraPermissionsAsync()
        : await picker.requestMediaLibraryPermissionsAsync();
      if (!permission?.granted) {
        setNotice({ type: "error", key: fromCamera ? "profile.cameraDenied" : "profile.galleryDenied" });
        return;
      }

      const result = fromCamera
        ? await picker.launchCameraAsync(PICKER_OPTIONS)
        : await picker.launchImageLibraryAsync(PICKER_OPTIONS);
      const asset = result?.canceled ? null : result?.assets?.[0];
      if (!asset) return;

      setPhotoBusy(true);
      const { photoUpdatedAt } = await uploadPhoto(asset);
      await showProfile({ ...profile, hasPhoto: true, photoUpdatedAt });
      setNotice({ type: "success", key: "profile.photoSaved" });
    } catch (err) {
      setNotice(err?.code === "tooLarge"
        ? { type: "error", key: "profile.photoTooLarge" }
        : { type: "error", message: photoError(err) });
    } finally {
      setPhotoBusy(false);
    }
  }

  // A known server error in the user's language; otherwise the server's own
  // (English) message in English, or the general message in Sinhala
  function photoError(err) {
    if (err?.messageKey) return t(err.messageKey);
    return (language === "en" && err?.message) || t("profile.photoFailed");
  }

  async function deletePhoto() {
    setMenuOpen(false);
    setNotice(null);
    setPhotoBusy(true);
    try {
      await removePhoto();
      await showProfile({ ...profile, hasPhoto: false, photoUpdatedAt: null });
      setNotice({ type: "success", key: "profile.photoRemoved" });
    } catch (err) {
      setNotice({ type: "error", message: photoError(err) });
    } finally {
      setPhotoBusy(false);
    }
  }

  if (changingPassword) {
    return (
      <ChangePasswordScreen
        onCancel={() => setChangingPassword(false)}
        onChanged={() => {
          setChangingPassword(false);
          setNotice({ type: "success", key: "profile.password.changed" });
        }}
      />
    );
  }

  if (editing && profile) {
    return (
      <ProfileEditScreen
        profile={profile}
        onCancel={() => setEditing(false)}
        onSaved={(next) => {
          setEditing(false);
          setNotice({ type: "success", key: "profile.saved" });
          showProfile(next);
          onUserUpdated?.({ name: next.name });
        }}
      />
    );
  }

  const name = profile?.name || user?.name || t("dashboard.defaultUser");
  const role = profile?.role || user?.role || "admin";
  const email = profile ? profile.email : user?.identifier;
  const showSkeleton = loading && !profile;

  const details = profile
    ? [
        { id: "email", icon: "mail-outline", label: t("login.email"), value: profile.email || t("profile.notAdded") },
        { id: "phone", icon: "call-outline", label: t("profile.phone"), value: profile.phone || t("profile.notAdded") },
        { id: "since", icon: "calendar-outline", label: t("profile.memberSince"), value: memberSince(profile.createdAt, t) || "—" },
      ]
    : [];

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} colors={[COLORS.teal]} tintColor={COLORS.teal} />
      }
    >
      <LocalizedText accessibilityRole="header" style={styles.title}>{t("admin.tabProfile")}</LocalizedText>

      {/* Header: photo (tap to change), name, role and email */}
      <View style={[styles.card, styles.identity]}>
        <TouchableOpacity
          onPress={() => setMenuOpen((open) => !open)}
          disabled={!profile || photoBusy}
          accessibilityRole="button"
          accessibilityLabel={t("profile.changePhoto")}
          accessibilityHint={t("profile.photoHint")}
          accessibilityState={{ disabled: !profile || photoBusy, expanded: menuOpen }}
        >
          <AdminAvatar name={name} role={role} size={88} source={photo} />
          <View style={styles.cameraBadge}>
            {photoBusy ? (
              <ActivityIndicator size="small" color={COLORS.white} accessibilityLabel={t("profile.savingPhoto")} />
            ) : (
              <Ionicons name="camera" size={16} color={COLORS.white} accessible={false} />
            )}
          </View>
        </TouchableOpacity>
        <LocalizedText style={styles.name}>{name}</LocalizedText>
        <RoleBadge role={role} label={t(`roles.${role}`)} />
        {!!email && <LocalizedText style={styles.email}>{email}</LocalizedText>}
      </View>

      {/* Photo options */}
      {menuOpen && (
        <View style={[styles.card, styles.menu]} accessibilityLabel={t("profile.photoOptions")}>
          <AdminButton title={t("profile.takePhoto")} icon="camera-outline" onPress={() => pickPhoto(true)} light wide />
          <AdminButton title={t("profile.chooseGallery")} icon="images-outline" onPress={() => pickPhoto(false)} light wide />
          {profile?.hasPhoto && (
            <AdminButton title={t("profile.removePhoto")} icon="trash-outline" onPress={deletePhoto} variant="danger" wide />
          )}
          <AdminButton title={t("common.cancel")} onPress={() => setMenuOpen(false)} light wide />
        </View>
      )}

      {photoBusy && (
        <LocalizedText style={styles.muted} accessibilityLiveRegion="polite">{t("profile.savingPhoto")}</LocalizedText>
      )}
      {!!notice && (
        <AdminNotice type={notice.type} message={notice.key ? t(notice.key) : notice.message} />
      )}

      {/* Loading failed: Retry, while Settings and Log out below still work */}
      {!!error && (
        <AdminNotice title={t("profile.loadFailed")} message={error}>
          <View style={styles.retry}>
            <AdminButton title={t("common.retry")} icon="refresh" variant="danger" onPress={() => load(!!profile)} />
          </View>
        </AdminNotice>
      )}

      {showSkeleton && (
        <View style={styles.card} accessibilityLabel={t("profile.loading")} accessibilityLiveRegion="polite">
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.row, i > 0 && styles.divider]}>
              <View style={[styles.skeleton, styles.skeletonIcon]} />
              <View style={styles.rowBody}>
                <View style={[styles.skeleton, styles.skeletonShort]} />
                <View style={[styles.skeleton, styles.skeletonLine]} />
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Account details */}
      {profile && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>{t("profile.accountDetails")}</LocalizedText>
            <TouchableOpacity
              style={styles.editLink}
              onPress={() => setEditing(true)}
              accessibilityRole="button"
              accessibilityLabel={t("profile.editProfile")}
            >
              <Ionicons name="create-outline" size={16} color={COLORS.teal} accessible={false} />
              <LocalizedText style={styles.editText}>{t("profile.editProfile")}</LocalizedText>
            </TouchableOpacity>
          </View>
          <View style={styles.card}>
            {details.map((row, i) => (
              <View key={row.id} style={[styles.row, i > 0 && styles.divider]} accessible accessibilityLabel={`${row.label}: ${row.value}`}>
                <View style={styles.rowIcon}>
                  <Ionicons name={row.icon} size={20} color={COLORS.teal} accessible={false} />
                </View>
                <View style={styles.rowBody}>
                  <LocalizedText style={styles.rowLabel}>{row.label}</LocalizedText>
                  <LocalizedText style={styles.rowValue}>{row.value}</LocalizedText>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* My children (parents only) */}
      {profile?.role === "parent" && (
        <View style={styles.section}>
          <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>{t("profile.myChildren")}</LocalizedText>
          <View style={styles.card}>
            {(profile.children || []).length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={26} color={COLORS.muted} accessible={false} />
                <LocalizedText style={styles.emptyText}>{t("profile.noChildren")}</LocalizedText>
              </View>
            ) : (
              profile.children.map((child, i) => (
                <View
                  key={child.id || child.registrationNumber}
                  style={[styles.row, i > 0 && styles.divider]}
                  accessible
                  accessibilityLabel={`${child.name || "—"}, ${t("profile.childNumber", { number: child.registrationNumber })}`}
                >
                  <AdminAvatar name={child.name} role="student" size={40} />
                  <View style={styles.rowBody}>
                    <LocalizedText style={styles.rowValue}>{child.name || "—"}</LocalizedText>
                    <LocalizedText style={styles.rowLabel}>
                      {t("profile.childNumber", { number: child.registrationNumber })}
                    </LocalizedText>
                  </View>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      <ProfileSettings
        languageSaving={languageSaving}
        languageError={languageError}
        onChooseLanguage={chooseLanguage}
        onChangePassword={() => {
          setNotice(null);
          setChangingPassword(true);
        }}
        helpOpen={helpOpen}
        onToggleHelp={() => setHelpOpen((open) => !open)}
        confirmingLogout={confirmingLogout}
        loggingOut={loggingOut}
        onLogoutPress={() => setConfirmingLogout(true)}
        onConfirmLogout={handleLogout}
        onCancelLogout={() => setConfirmingLogout(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, paddingBottom: 32, gap: 14 },
  title: { color: COLORS.navy, fontSize: 28, fontWeight: "800", marginBottom: 4 },
  card: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
  },
  identity: { alignItems: "center", paddingVertical: 20, gap: 8 },
  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.teal,
    borderWidth: 2,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { color: COLORS.navy, fontSize: 20, fontWeight: "800", textAlign: "center", marginTop: 4 },
  email: { color: COLORS.muted, fontSize: 14 },
  menu: { paddingVertical: 12, gap: 8 },
  muted: { color: COLORS.muted, fontSize: 13, textAlign: "center" },
  retry: { marginTop: 10, alignSelf: "flex-start" },
  section: { gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: COLORS.navy, fontSize: 17, fontWeight: "800" },
  editLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingLeft: 12 },
  editText: { color: COLORS.teal, fontSize: 14, fontWeight: "700" },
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
  rowBody: { flex: 1, gap: 2 },
  rowLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  rowValue: { color: COLORS.navy, fontSize: 15, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: 20, gap: 6 },
  emptyText: { color: COLORS.muted, fontSize: 14, textAlign: "center" },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonIcon: { width: 38, height: 38, borderRadius: 10 },
  skeletonShort: { width: "30%", height: 10 },
  skeletonLine: { width: "60%", height: 14 },
});
