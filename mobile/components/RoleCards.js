import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../context/LanguageContext";
import { LocalizedText } from "./LocalizedTypography";

const NAVY = "#173B64";
const TEAL = "#078692";

// One entry per role card, in the order they appear
export const ROLE_CARDS = [
  { role: "student", icon: "school-outline", continueKey: "roles.continueStudent" },
  { role: "teacher", icon: "easel-outline", continueKey: "roles.continueTeacher" },
  { role: "parent", icon: "people-outline", continueKey: "roles.continueParent" },
  { role: "admin", icon: "shield-checkmark-outline", continueKey: "roles.continueAdmin" },
];

// The four "choose how you use EduTrack" cards. onChoose receives the role code.
export default function RoleCards({ onChoose }) {
  const { t } = useLanguage();

  return (
    <View>
      {ROLE_CARDS.map(({ role, icon, continueKey }) => (
        <TouchableOpacity
          key={role}
          style={styles.card}
          onPress={() => onChoose(role)}
          accessibilityRole="button"
          accessibilityLabel={t(continueKey)}
          accessibilityHint={t(`roles.${role}Description`)}
        >
          <View style={styles.iconWrap}>
            <Ionicons name={icon} size={26} color={TEAL} accessible={false} />
          </View>
          <View style={styles.body}>
            <LocalizedText style={styles.title}>{t(`roles.${role}`)}</LocalizedText>
            <LocalizedText style={styles.description}>
              {t(`roles.${role}Description`)}
            </LocalizedText>
            <LocalizedText style={styles.link}>{t(continueKey)}</LocalizedText>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 128,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DEE7EF",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
    shadowColor: NAVY,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: "#E3F3F4",
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1 },
  title: { color: NAVY, fontSize: 16, fontWeight: "800" },
  description: { color: "#5E6E84", fontSize: 13, lineHeight: 19, marginTop: 4 },
  link: { color: TEAL, fontSize: 13, fontWeight: "700", marginTop: 10 },
});
