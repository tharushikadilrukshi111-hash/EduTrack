import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import ParentListScreen from "./ParentListScreen";
import ParentCreateScreen from "./ParentCreateScreen";
import ParentDetailScreen from "./ParentDetailScreen";
import { COLORS } from "../admin/adminTheme";

// The App.js page names for the three parent screens, for each role that uses them
export const TEACHER_PARENT_PAGES = { list: "parentList", create: "parentCreate", detail: "parentDetail" };
export const ADMIN_PARENT_PAGES = { list: "adminParents", create: "adminParentCreate", detail: "adminParentDetail" };

// Parent management for teachers AND admins (EDU-82).
// "pages" says which App.js page names this role uses; navigation is still App.js's page state.
// It remembers which parent is open, so the detail screen survives page changes.
export default function ParentArea({ page, pages, onNavigate, onExit }) {
  const [selected, setSelected] = useState(null);

  let content;
  if (page === pages.create) {
    content = <ParentCreateScreen onDone={() => onNavigate(pages.list)} />;
  } else if (page === pages.detail) {
    content = (
      <ParentDetailScreen
        key={selected?.id}
        parent={selected}
        onBack={() => onNavigate(pages.list)}
        onChildrenChange={(children) => setSelected((old) => (old ? { ...old, children } : old))}
      />
    );
  } else {
    content = (
      <ParentListScreen
        onBack={onExit}
        onCreate={() => onNavigate(pages.create)}
        onSelect={(parent) => {
          setSelected(parent);
          onNavigate(pages.detail);
        }}
      />
    );
  }

  return <View style={styles.screen}>{content}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
});
