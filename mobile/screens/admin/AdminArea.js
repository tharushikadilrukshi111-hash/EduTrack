import React, { useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import AdminHomeScreen from "./AdminHomeScreen";
import AdminUserListScreen from "./AdminUserListScreen";
import AdminCreateUserScreen from "./AdminCreateUserScreen";
import AdminEditUserScreen from "./AdminEditUserScreen";
import AdminProfileScreen from "./AdminProfileScreen";
import AdminInsightsScreen from "./AdminInsightsScreen";
import AdminAddStudentScreen from "./AdminAddStudentScreen";
import ParentArea, { ADMIN_PARENT_PAGES } from "../parents/ParentArea";
import AdminTabBar, { ADMIN_TABS } from "./AdminTabBar";
import { COLORS } from "./adminTheme";

// Every App.js page value that belongs to the admin area
export const ADMIN_PAGES = ["dashboard", "adminUsers", "adminInsights", "adminProfile", "adminCreateUser", "adminAddStudent", "adminEditUser",
  ...Object.values(ADMIN_PARENT_PAGES)];

// Chooses the admin screen for App.js's "page" and remembers small bits of
// admin-only state (list filter, selected user, where Back should return to).
// Navigation itself is still App.js's page state: onNavigate is setPage.
export default function AdminArea({ page, user, onNavigate, onLogout, onUserUpdated }) {
  const [listFilter, setListFilter] = useState({});
  const [selectedUser, setSelectedUser] = useState(null);
  const [returnPage, setReturnPage] = useState("dashboard");

  function openUsers(filter = {}) {
    setListFilter(filter);
    onNavigate("adminUsers");
  }

  function openCreate() {
    setReturnPage(page);
    onNavigate("adminCreateUser");
  }

  function openAddStudent() {
    setReturnPage(page);
    onNavigate("adminAddStudent");
  }

  function openEdit(item) {
    setSelectedUser(item);
    setReturnPage(page);
    onNavigate("adminEditUser");
  }

  // The Users tab always opens the full, unfiltered list
  function openTab(target) {
    if (target === "adminUsers") openUsers({});
    else onNavigate(target);
  }

  let content;
  if (page === "adminUsers") {
    content = (
      // A new filter gives a fresh list that starts with that filter
      <AdminUserListScreen
        key={JSON.stringify(listFilter)}
        initialFilters={listFilter}
        onCreateUser={openCreate}
        onSelectUser={openEdit}
      />
    );
  } else if (Object.values(ADMIN_PARENT_PAGES).includes(page)) {
    // Shared with teachers; Back from the parent list returns to admin Home
    content = (
      <ParentArea page={page} pages={ADMIN_PARENT_PAGES} onNavigate={onNavigate} onExit={() => onNavigate("dashboard")} />
    );
  } else if (page === "adminInsights") {
    content = <AdminInsightsScreen />;
  } else if (page === "adminProfile") {
    content = <AdminProfileScreen user={user} onLogout={onLogout} onUserUpdated={onUserUpdated} />;
  } else if (page === "adminCreateUser") {
    content = <AdminCreateUserScreen onDone={() => onNavigate(returnPage)} />;
  } else if (page === "adminAddStudent") {
    content = <AdminAddStudentScreen onDone={() => onNavigate(returnPage)} />;
  } else if (page === "adminEditUser") {
    content = (
      <AdminEditUserScreen
        key={selectedUser?.id}
        user={selectedUser}
        currentUserId={user?.id}
        onBack={() => onNavigate(returnPage)}
      />
    );
  } else {
    content = (
      <AdminHomeScreen
        user={user}
        onOpenUsers={openUsers}
        onCreateUser={openCreate}
        onAddStudent={openAddStudent}
        onSelectUser={openEdit}
        onOpenParents={() => onNavigate(ADMIN_PARENT_PAGES.list)}
        onOpenInsights={() => onNavigate("adminInsights")}
      />
    );
  }

  const showTabs = ADMIN_TABS.some((tab) => tab.page === page);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        edges={Platform.OS === "ios" ? [] : ["top", "bottom", "left", "right"]}
        style={styles.screen}
      >
        {content}
        {showTabs && <AdminTabBar page={page} onNavigate={openTab} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
});
