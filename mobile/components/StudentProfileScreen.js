import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useLanguage } from "../context/LanguageContext";
import {
  getStudentProfile, photoError, removeStudentPhoto, updateStudentProfile, uploadStudentPhoto, validateProfile,
} from "../api/studentProfile";
import { LocalizedText, LocalizedTextInput } from "./LocalizedTypography";

const navy = "#102B46";
const teal = "#006B70";
const white = "#FFFFFF";
const muted = "#425973";

function Action({ label, icon, onPress, disabled, variant = "primary" }) {
  const color = variant === "primary" ? white : variant === "danger" ? "#9A343F" : teal;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.action, styles[variant], (pressed || disabled) && styles.dim]}>
      {icon && <Ionicons name={icon} size={18} color={color} accessible={false} />}
      <LocalizedText style={[styles.actionText, { color }]}>{label}</LocalizedText>
    </Pressable>
  );
}

function Detail({ icon, label, value }) {
  if (!value) return null;
  return (
    <View style={styles.detail}>
      <View style={styles.detailIcon}><Ionicons name={icon} size={19} color={teal} accessible={false} /></View>
      <View style={styles.detailText}>
        <LocalizedText style={styles.label}>{label}</LocalizedText>
        <LocalizedText selectable style={styles.value}>{value}</LocalizedText>
      </View>
    </View>
  );
}

export default function StudentProfileScreen({ onLogout, onNameChange }) {
  const { t } = useLanguage();
  const label = key => t(`studentProfile.${key}`);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const lifetime = useRef(null);
  const pending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    getStudentProfile(controller.signal).then(result => {
      if (!controller.signal.aborted) setProfile(result);
    }).catch(error => {
      if (!controller.signal.aborted) setFeedback({ error: true, key: messageKey(error) });
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, []);

  async function run(task, done) {
    if (pending.current || !lifetime.current) return;
    const { signal } = lifetime.current;
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await task(signal);
      if (!signal.aborted) done(result);
    } catch (error) {
      if (!signal.aborted) setFeedback({ error: true, key: messageKey(error) });
    } finally {
      pending.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  function notify(key, error = false) {
    setFeedback({ key: `studentProfile.${key}`, error });
  }

  function save() {
    const problem = validateProfile(form);
    if (problem) return notify(problem, true);
    const changes = {};
    if (form.name.trim() !== profile.name) changes.name = form.name.trim();
    if (form.phone.trim() !== (profile.phone || "")) changes.phone = form.phone.trim();
    if (!Object.keys(changes).length) return setForm(null);
    run(signal => updateStudentProfile(changes, signal), result => {
      setProfile(result);
      onNameChange?.(result.name);
      setForm(null);
      notify("saved");
    });
  }

  function pick() {
    run(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"] }), result => {
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return notify("invalidPhoto", true);
      const problem = photoError(asset);
      if (problem) return notify(problem, true);
      setPreview(asset);
    });
  }

  function finishPhoto(result) {
    setProfile(result);
    setPhotoOpen(false);
    setPreview(null);
  }

  const status = profile?.status === "active" ? label("active") : null;
  const photo = preview?.uri || profile?.photo;
  const initials = profile?.name.trim().split(/\s+/).slice(0, 2)
    .map(word => word.match(/^\p{L}\p{M}*/u)?.[0] || Array.from(word)[0]).join("").toUpperCase();
  const notice = feedback && <LocalizedText accessibilityRole="alert" accessibilityLiveRegion="polite"
    style={[styles.feedback, feedback.error && styles.error]}>{t(feedback.key)}</LocalizedText>;

  return (
    <View style={styles.body}>
      <View style={styles.hero}>
        <View style={styles.halo} />
        <LocalizedText accessibilityRole="header" style={styles.eyebrow}>{t("studentHome.profile")}</LocalizedText>
        {profile && <>
          <View style={styles.avatarFrame}>
            {photo ? <Image source={{ uri: photo }} style={styles.avatarImage}
              accessibilityLabel={label(preview ? "preview" : "photo")} /> :
              <LocalizedText style={styles.initials}>{initials}</LocalizedText>}
            <Pressable accessibilityRole="button" accessibilityLabel={label("photoActions")}
              disabled={busy || Boolean(form)} hitSlop={6} style={styles.camera}
              onPress={() => { setFeedback(null); setPhotoOpen(true); }}>
              <Ionicons name="camera-outline" color={white} size={19} accessible={false} />
            </Pressable>
          </View>
          <LocalizedText style={styles.name}>{profile.name}</LocalizedText>
          {status && <View style={styles.badge}>
            <Ionicons name="checkmark-circle" size={15} color="#9DE8CF" accessible={false} />
            <LocalizedText style={styles.badgeText}>{status}</LocalizedText>
          </View>}
        </>}
      </View>

      {busy && <View style={styles.wait} accessibilityLiveRegion="polite">
        <ActivityIndicator color={teal} />
        <LocalizedText style={styles.label}>{label(profile ? "working" : "loading")}</LocalizedText>
      </View>}
      {!form && !photoOpen && notice}

      {!profile && !busy &&
        <Action label={label("retry")} icon="refresh-outline" onPress={() => run(getStudentProfile, setProfile)} />}

      {profile && photoOpen && <View style={styles.card}>
        <LocalizedText accessibilityRole="header" style={styles.heading}>{label(preview ? "preview" : "photo")}</LocalizedText>
        {notice}
        {preview && <Action label={label("savePhoto")} icon="cloud-upload-outline" disabled={busy}
          onPress={() => run(signal => uploadStudentPhoto(preview, signal), result => {
            finishPhoto(result);
            notify("photoSaved");
          })} />}
        <Action label={label("choosePhoto")} icon="images-outline" onPress={pick} disabled={busy}
          variant={preview ? "secondary" : "primary"} />
        {profile.photo && !preview && <Action label={label("removePhoto")} icon="trash-outline"
          variant="danger" disabled={busy} onPress={() => run(removeStudentPhoto, result => {
            finishPhoto(result);
            notify("photoRemoved");
          })} />}
        <Action label={label("cancel")} variant="secondary" disabled={busy}
          onPress={() => { setPreview(null); setPhotoOpen(false); setFeedback(null); }} />
      </View>}

      {profile && <View style={styles.card}>
        <LocalizedText accessibilityRole="header" style={styles.heading}>{label(form ? "edit" : "personal")}</LocalizedText>
        {form ? <>
          <LocalizedText style={styles.label}>{label("name")}</LocalizedText>
          <LocalizedTextInput accessibilityLabel={label("name")} style={styles.input} value={form.name}
            editable={!busy} maxLength={100} autoComplete="name" autoCapitalize="words"
            onChangeText={name => setForm(current => ({ ...current, name }))} />
          <LocalizedText style={styles.label}>{label("optionalPhone")}</LocalizedText>
          <LocalizedTextInput accessibilityLabel={label("optionalPhone")} style={styles.input} value={form.phone}
            editable={!busy} maxLength={16} keyboardType="phone-pad" autoComplete="tel"
            onChangeText={phone => setForm(current => ({ ...current, phone }))} />
          <LocalizedText style={styles.label}>{label("readOnly")}</LocalizedText>
          <Detail icon="card-outline" label={label("registration")} value={profile.registrationNumber} />
          <Detail icon="school-outline" label={label("role")} value={label("student")} />
          <Detail icon="mail-outline" label={label("email")} value={profile.email} />
          {notice}
          <Action label={label("save")} icon="checkmark-outline" disabled={busy} onPress={save} />
          <Action label={label("cancel")} variant="secondary" disabled={busy}
            onPress={() => { setForm(null); setFeedback(null); }} />
        </> : <>
          <Detail icon="person-outline" label={label("name")} value={profile.name} />
          <Detail icon="card-outline" label={label("registration")} value={profile.registrationNumber} />
          <Detail icon="mail-outline" label={label("email")} value={profile.email} />
          <Detail icon="call-outline" label={label("phone")} value={profile.phone} />
          <Detail icon="shield-checkmark-outline" label={label("status")} value={status} />
          <Action label={label("edit")} icon="create-outline" disabled={busy || photoOpen}
            onPress={() => {
              setFeedback(null);
              setForm({ name: profile.name, phone: profile.phone || "" });
            }} />
        </>}
      </View>}
      <Action label={t("dashboard.logout")} icon="log-out-outline" onPress={onLogout} variant="secondary" />
    </View>
  );
}

function messageKey(error) {
  return /^(auth|studentProfile)\.\w+$/.test(error?.message) ? error.message : "studentProfile.requestFailed";
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  hero: { backgroundColor: navy, overflow: "hidden", borderRadius: 26, alignItems: "center", gap: 12, padding: 24 },
  halo: { position: "absolute", width: 330, height: 330, borderRadius: 165, top: -200,
    backgroundColor: "#15465A", borderWidth: 20, borderColor: "#163E54" },
  eyebrow: { color: "#A9E8DE", fontSize: 15, fontWeight: "700" },
  avatarFrame: { width: 108, height: 108, borderRadius: 54, borderWidth: 3, borderColor: "#B2ECE2",
    backgroundColor: "#D9F3EE", alignItems: "center", justifyContent: "center", marginTop: 4 },
  avatarImage: { width: "100%", height: "100%", borderRadius: 52 },
  initials: { color: "#075B61", fontSize: 34, fontWeight: "800" },
  camera: { position: "absolute", bottom: -3, right: -6, width: 39, height: 39, borderRadius: 20,
    borderWidth: 2, borderColor: white, backgroundColor: teal, alignItems: "center", justifyContent: "center" },
  name: { color: white, fontSize: 26, fontWeight: "800", textAlign: "center" },
  badge: { backgroundColor: "#224E56", borderRadius: 24, flexDirection: "row", alignItems: "center",
    gap: 6, paddingHorizontal: 11, paddingVertical: 5 },
  badgeText: { color: "#C5F3E5", fontWeight: "700", fontSize: 13 },
  card: { backgroundColor: white, borderRadius: 22, padding: 17, gap: 10, borderWidth: 1,
    borderColor: "#DFE8EF", elevation: 2, shadowColor: "#24435A", shadowOpacity: 0.08,
    shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  heading: { color: navy, fontSize: 20, fontWeight: "800", marginBottom: 4 },
  detail: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  detailIcon: { backgroundColor: "#E8F5F4", width: 39, height: 39, borderRadius: 12,
    alignItems: "center", justifyContent: "center" },
  detailText: { flex: 1, gap: 2 },
  label: { color: muted, fontSize: 13, fontWeight: "600" },
  value: { color: navy, fontSize: 16, fontWeight: "700" },
  input: { borderWidth: 1, borderColor: "#A9BFCD", backgroundColor: "#F8FBFD", color: navy,
    borderRadius: 12, minHeight: 50, paddingHorizontal: 12, paddingVertical: 9, fontSize: 16 },
  action: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 9, borderRadius: 13, paddingVertical: 9, paddingHorizontal: 12 },
  actionText: { fontWeight: "700", fontSize: 15, textAlign: "center", flexShrink: 1 },
  primary: { backgroundColor: teal },
  secondary: { backgroundColor: "#E7F3F4" },
  danger: { backgroundColor: "#FCEDEF" },
  dim: { opacity: 0.6 },
  wait: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 9 },
  feedback: { color: "#145849", backgroundColor: "#E3F6EF", borderRadius: 12, padding: 12 },
  error: { color: "#8A2938", backgroundColor: "#FCEDEF" },
});
