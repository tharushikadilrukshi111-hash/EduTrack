import React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useLanguage } from "../context/LanguageContext";
import { LocalizedText } from "./LocalizedTypography";
import LanguageSettings from "./LanguageSettings";
import StudentProfileScreen from "./StudentProfileScreen";
import StudentTextAction from "./StudentTextAction";

const tabs = [
  { page: "dashboard", label: "home", icon: "⌂" },
  { page: "myClasses", label: "classes", icon: "▤" },
  { page: "myQuizzes", label: "quizzes", icon: "✓" },
  { page: "studentProgress", label: "progress", icon: "▥" },
  { page: "studentProfile", label: "profile", icon: "○" },
];

export default function StudentDashboard({
  student, page, onNavigate, onBack, onLogout, onNameChange, onMyClasses, onMyQRCard, onLearningMaterials, children,
}) {
  const { t } = useLanguage();
  const name = student?.name || t("dashboard.defaultUser");
  const progressCards = (
    <View style={styles.progressGrid}>
      {["quizActivity", "quizScores"].map((metric) => (
        <View key={metric} style={[styles.card, styles.metric]}>
          <Text accessible={false} style={styles.metricMark}>—</Text>
          <LocalizedText style={styles.cardTitle}>{t(`studentHome.${metric}`)}</LocalizedText>
          <LocalizedText style={styles.detail}>{t("login.comingSoon")}</LocalizedText>
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={Platform.OS === "ios" ? [] : ["top", "bottom", "left", "right"]} style={styles.screen}>
        {page === "studentProfile" ? (
          <KeyboardAvoidingView style={styles.scroll} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
              <StudentTextAction back label={t("student.back")} onPress={onBack} />
              <StudentProfileScreen key={student?.id} onLogout={onLogout} onNameChange={onNameChange} />
            </ScrollView>
          </KeyboardAvoidingView>
        ) : (
        <ScrollView key={page} style={styles.scroll} contentContainerStyle={styles.content}>
          {page !== "dashboard" && <StudentTextAction back label={t("student.back")} onPress={onBack} />}
          {page === "dashboard" && (
            <>
              <View style={styles.header}>
                <Text style={styles.brand}>EDUTRACK</Text>
                <LocalizedText accessibilityRole="header" style={styles.title}>
                  {t("dashboard.welcome", { name })}
                </LocalizedText>
                <LanguageSettings />
              </View>
              <View style={styles.hero}>
                <LocalizedText accessibilityRole="header" style={styles.heroTitle}>{t("studentHome.nextStep")}</LocalizedText>
                <LocalizedText style={styles.heroDetail}>{t("studentHome.nextStepDescription")}</LocalizedText>
                <TouchableOpacity style={styles.heroButton} onPress={onMyClasses} accessibilityRole="button">
                  <LocalizedText style={styles.linkText}>{t("student.myClasses")}</LocalizedText>
                </TouchableOpacity>
              </View>
              <View style={styles.section}>
                <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>{t("studentHome.learningProgress")}</LocalizedText>
                {progressCards}
              </View>
              <View style={styles.section}>
                <LocalizedText accessibilityRole="header" style={styles.sectionTitle}>{t("studentHome.continueLearning")}</LocalizedText>
                {[
                    ["materials.title", onLearningMaterials],
                    ["student.myQRCard", onMyQRCard],
                    ["studentHome.quizzes", () => onNavigate("myQuizzes")],
                  ].map(([label, action]) => (
                  <TouchableOpacity key={label} style={[styles.card, styles.action]} onPress={action}
                    accessibilityRole="button" accessibilityLabel={t(label)}>
                    <LocalizedText style={styles.actionTitle}>{t(label)}</LocalizedText>
                    <Text accessible={false} style={styles.linkText}>›</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
          {page === "myClasses" && children}
          {page === "myQuizzes" && children}
          {page === "studentProgress" && (
            <View style={styles.section}>
              <LocalizedText accessibilityRole="header" style={styles.title}>{t("studentHome.learningProgress")}</LocalizedText>
              <LocalizedText style={styles.detail}>{t("studentHome.progressDescription")}</LocalizedText>
              {progressCards}
            </View>
          )}
        </ScrollView>
        )}
        <View style={styles.tabBar} accessibilityRole="tablist">
          {tabs.map((tab) => {
            const selected = page === tab.page;
            const label = t(`studentHome.${tab.label}`);
            return (
              <TouchableOpacity key={tab.page} accessibilityRole="tab" accessibilityLabel={label}
                accessibilityState={{ selected }} onPress={() => onNavigate(tab.page)}
                style={[styles.tab, selected && styles.selectedTab]}>
                <Text accessible={false} style={[styles.tabIcon, selected && styles.activeText]}>{tab.icon}</Text>
                <LocalizedText style={[styles.tabLabel, selected && styles.activeText]}>{label}</LocalizedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const navy = "#173B64";
const teal = "#067580";
const muted = "#536781";

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  scroll: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, gap: 22 },
  header: { gap: 6 },
  brand: { color: teal, fontSize: 12, fontWeight: "800", letterSpacing: 1.5 },
  title: { color: navy, fontSize: 28, fontWeight: "800" },
  hero: { backgroundColor: navy, borderRadius: 22, padding: 20, gap: 10 },
  heroTitle: { color: "#FFFFFF", fontSize: 22, fontWeight: "800" },
  heroDetail: { color: "#E4EEF8", fontSize: 15 },
  heroButton: { alignSelf: "flex-start", minHeight: 48, justifyContent: "center", backgroundColor: "#FFFFFF",
    borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8, marginTop: 4 },
  section: { gap: 10 },
  sectionTitle: { color: navy, fontSize: 20, fontWeight: "800" },
  progressGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  card: { backgroundColor: "#FFFFFF", borderColor: "#DEE7EF", borderWidth: 1, borderRadius: 16, padding: 14, gap: 4 },
  metric: { flexGrow: 1, flexBasis: 130 },
  metricMark: { color: teal, fontSize: 22, fontWeight: "800" },
  cardTitle: { color: navy, fontSize: 15, fontWeight: "700" },
  detail: { color: muted, fontSize: 14 },
  action: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  actionTitle: { color: navy, fontSize: 16, fontWeight: "700", flexShrink: 1 },
  linkText: { color: teal, fontSize: 15, fontWeight: "700" },
  tabBar: { flexShrink: 0, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderColor: "#DEE7EF",
    flexDirection: "row", justifyContent: "center", padding: 6, gap: 2 },
  tab: { flex: 1, maxWidth: 135, minHeight: 52, borderRadius: 12, justifyContent: "center",
    alignItems: "center", paddingVertical: 4, paddingHorizontal: 2 },
  selectedTab: { backgroundColor: "#E3F3F4" },
  tabIcon: { color: muted, fontSize: 20 },
  tabLabel: { color: muted, fontSize: 12, fontWeight: "700", textAlign: "center" },
  activeText: { color: teal },
});
