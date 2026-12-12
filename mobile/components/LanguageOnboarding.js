import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useLanguage } from "../context/LanguageContext";
import { SUPPORTED_LANGUAGES } from "../localization/i18n";
import { LocalizedText } from "./LocalizedTypography";
import { SinhalaText } from "./SinhalaTypography";

export default function LanguageOnboarding() {
  const { t, savedLanguage, onboardingStatus, restorePreferences, completeOnboarding } = useLanguage();
  const [choice, setChoice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const submitting = useRef(false);
  const selected = choice ?? savedLanguage;
  const readFailed = onboardingStatus === "error";
  const disabled = saving || (!readFailed && !selected);
  const actionLabel = saving ? "common.loading" : readFailed || saveFailed ? "common.retry" : "common.continue";

  async function confirm() {
    if (!selected || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setSaveFailed(false);
    const saved = await completeOnboarding(selected);
    submitting.current = false;
    if (!saved) {
      setSaving(false);
      setSaveFailed(true);
    }
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Text style={styles.brand}>EDUTRACK</Text>
          <LocalizedText accessibilityRole="header" style={styles.title}>{t("language.welcome")}</LocalizedText>
          {onboardingStatus === "loading" ? (
            <ActivityIndicator color="#078692" accessibilityLabel={t("common.loading")} />
          ) : (
            <>
              {readFailed ? (
                <LocalizedText accessibilityLiveRegion="polite" style={styles.error}>{t("language.readFailure")}</LocalizedText>
              ) : (
                <>
                  <LocalizedText style={styles.description}>{t("language.choose")}</LocalizedText>
                  <View style={styles.choices}>
                    {SUPPORTED_LANGUAGES.map((code) => {
                      const active = selected === code;
                      const label = t(code === "si" ? "language.sinhala" : "language.english");
                      return (
                        <Pressable key={code} accessibilityRole="radio" accessibilityLabel={label}
                          accessibilityState={{ checked: active, disabled: saving }} disabled={saving}
                          onPress={() => setChoice(code)} style={[styles.option, active && styles.selected]}>
                          <SinhalaText enabled={code === "si"} weight="bold" style={styles.optionLabel}>{label}</SinhalaText>
                          <View style={[styles.radio, active && styles.radioSelected]} />
                        </Pressable>
                      );
                    })}
                  </View>
                  {saveFailed && (
                    <LocalizedText accessibilityLiveRegion="polite" style={styles.error}>{t("language.onboardingSaveFailure")}</LocalizedText>
                  )}
                </>
              )}
              <Pressable accessibilityRole="button" disabled={disabled}
                accessibilityState={{ busy: saving, disabled }}
                onPress={readFailed ? restorePreferences : confirm} style={[styles.continue, disabled && styles.inactive]}>
                <LocalizedText style={styles.continueLabel}>{t(actionLabel)}</LocalizedText>
              </Pressable>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  scroll: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", width: "100%", maxWidth: 460, alignSelf: "center", padding: 24, gap: 16 },
  brand: { color: "#067580", fontWeight: "800", letterSpacing: 1.5 },
  title: { color: "#173B64", fontSize: 30, fontWeight: "800" },
  description: { color: "#536781", fontSize: 16 },
  choices: { gap: 10 },
  option: { minHeight: 64, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: "#DEE7EF",
    backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  selected: { borderColor: "#078692", backgroundColor: "#E3F3F4" },
  optionLabel: { flexShrink: 1, color: "#173B64", fontSize: 18, fontWeight: "700" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: "#536781" },
  radioSelected: { borderWidth: 6, borderColor: "#078692", backgroundColor: "#FFFFFF" },
  continue: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: "#067580", justifyContent: "center", alignItems: "center" },
  inactive: { backgroundColor: "#536781" },
  continueLabel: { color: "#FFFFFF", fontSize: 16, fontWeight: "700", textAlign: "center" },
  error: { color: "#B52C40", fontSize: 14 },
});
