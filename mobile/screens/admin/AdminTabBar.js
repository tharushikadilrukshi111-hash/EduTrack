import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import { COLORS } from "./adminTheme";

// The four admin tabs; "page" is the App.js page each tab opens
export const ADMIN_TABS = [
  { page: "dashboard", label: "admin.tabHome", icon: "home" },
  { page: "adminUsers", label: "admin.tabUsers", icon: "people" },
  { page: "adminInsights", label: "admin.tabInsights", icon: "stats-chart" },
  { page: "adminProfile", label: "admin.tabProfile", icon: "person-circle" },
];

// Bottom tab bar, styled like the student one.
// "tabs" lets another area (the parent app) show its own tabs with the same look.
export default function AdminTabBar({ page, onNavigate, tabs = ADMIN_TABS }) {
  const { t } = useLanguage();

  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const selected = page === tab.page;
        const label = t(tab.label);
        return (
          <TouchableOpacity
            key={tab.page}
            style={[styles.tab, selected && styles.selectedTab]}
            onPress={() => onNavigate(tab.page)}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
          >
            <Ionicons
              name={selected ? tab.icon : `${tab.icon}-outline`}
              size={22}
              color={selected ? COLORS.teal : COLORS.muted}
              accessible={false}
            />
            <LocalizedText style={[styles.label, selected && styles.selectedLabel]}>
              {label}
            </LocalizedText>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexShrink: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 2,
    padding: 6,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  tab: {
    flex: 1,
    maxWidth: 135,
    minHeight: 52,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  selectedTab: { backgroundColor: COLORS.lightTeal },
  label: { color: COLORS.muted, fontSize: 12, fontWeight: "700", textAlign: "center", marginTop: 2 },
  selectedLabel: { color: COLORS.teal },
});
