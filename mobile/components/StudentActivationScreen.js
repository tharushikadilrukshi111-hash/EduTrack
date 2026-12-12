import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useLanguage } from "../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "./LocalizedTypography";
import PasswordInput from "./PasswordInput";
import StudentTextAction from "./StudentTextAction";

export default function StudentActivationScreen({ apiUrl, onBack, onActivated }) {
  const { t } = useLanguage();
  const [registrationNumber, setRegistration] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  useEffect(() => () => {
    const controller = request.current;
    request.current = null;
    controller?.abort();
  }, []);

  async function activate() {
    if (request.current) return;
    const registration = registrationNumber.trim().toUpperCase();
    if (!/^EDU-\d{4}-\d{4,}$/.test(registration) || !/^[A-Za-z0-9_-]{22}$/.test(code.trim()) || password.length < 8) {
      setError("invalidDetails");
      return;
    }
    if (password !== confirmation) {
      setError("mismatch");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      if (!apiUrl) throw new Error();
      const response = await fetch(`${apiUrl}/api/auth/student-activation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationNumber: registration, code: code.trim(), password }),
        signal: controller.signal,
      });
      if (request.current !== controller) return;
      if (response.ok) onActivated(registration);
      else setError(response.status === 403 ? "unavailable" : response.status === 400 ? "invalidDetails" : "failed");
    } catch {
      if (request.current === controller) setError("failed");
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <View style={styles.form}>
      <StudentTextAction back label={t("login.studentTitle")} onPress={onBack} />
      <LocalizedText accessibilityRole="header" style={styles.title}>{t("activation.title")}</LocalizedText>
      <LocalizedText style={styles.description}>{t("activation.instructions")}</LocalizedText>
      <LocalizedTextInput style={styles.input} placeholder={t("login.registrationNumber")}
        accessibilityLabel={t("login.registrationNumber")} value={registrationNumber} onChangeText={setRegistration}
        autoCapitalize="characters" autoCorrect={false} maxLength={40} editable={!busy} />
      <LocalizedTextInput style={styles.input} placeholder={t("activation.code")}
        accessibilityLabel={t("activation.code")} value={code} onChangeText={setCode}
        autoCapitalize="none" autoCorrect={false} maxLength={64} editable={!busy} />
      <PasswordInput style={styles.input} placeholder={t("login.password")}
        accessibilityLabel={t("login.password")} value={password} onChangeText={setPassword} editable={!busy} />
      <PasswordInput style={styles.input} placeholder={t("activation.confirm")}
        accessibilityLabel={t("activation.confirm")} value={confirmation} onChangeText={setConfirmation} editable={!busy} />
      <LocalizedText style={styles.description}>{t("login.passwordHint")}</LocalizedText>
      {!!error && <LocalizedText accessibilityLiveRegion="polite" style={styles.error}>{t(`activation.${error}`)}</LocalizedText>}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} disabled={busy}
        style={[styles.button, busy && styles.busy]} onPress={activate}>
        <LocalizedText style={styles.buttonLabel}>{t(busy ? "common.loading" : "activation.submit")}</LocalizedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  title: { color: "#173B64", fontSize: 25, fontWeight: "800" },
  description: { color: "#536781", fontSize: 14 },
  input: { minHeight: 49, paddingHorizontal: 13, borderWidth: 1, borderColor: "#DEE7EF", borderRadius: 10, backgroundColor: "#FFFFFF" },
  error: { color: "#B52C40", fontSize: 14 },
  button: { minHeight: 48, padding: 12, borderRadius: 10, backgroundColor: "#067580", justifyContent: "center", alignItems: "center" },
  buttonLabel: { color: "#FFFFFF", fontWeight: "700" },
  busy: { opacity: 0.7 },
});
