import React, { useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import ParentHomeScreen from "./ParentHomeScreen";
import AdminProfileScreen from "../admin/AdminProfileScreen";
import AdminTabBar from "../admin/AdminTabBar";
import { COLORS } from "../admin/adminTheme";

// The parent's two tabs; "page" is the App.js page each tab opens
export const PARENT_TABS = [
  { page: "dashboard", label: "admin.tabHome", icon: "home" },
  { page: "parentProfile", label: "admin.tabProfile", icon: "person-circle" },
];

// Every App.js page value that belongs to the parent app
export const PARENT_APP_PAGES = PARENT_TABS.map((tab) => tab.page);

// The signed-in parent's app (EDU-81): Home and Profile tabs.
// Navigation is still App.js's page state (onNavigate is setPage).
// It remembers the chosen child, so going to Profile and back keeps the same child.
export default function ParentAppArea({ page, user, onNavigate, onLogout, onUserUpdated }) {
  const [selectedChildId, setSelectedChildId] = useState(null);

  const content =
    page === "parentProfile" ? (
      <AdminProfileScreen user={user} onLogout={onLogout} onUserUpdated={onUserUpdated} />
    ) : (
      <ParentHomeScreen user={user} selectedChildId={selectedChildId} onSelectChild={setSelectedChildId} />
    );

  return (
    <SafeAreaProvider>
      <SafeAreaView
        edges={Platform.OS === "ios" ? [] : ["top", "bottom", "left", "right"]}
        style={styles.screen}
      >
        {content}
        <AdminTabBar page={page} onNavigate={onNavigate} tabs={PARENT_TABS} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
});
