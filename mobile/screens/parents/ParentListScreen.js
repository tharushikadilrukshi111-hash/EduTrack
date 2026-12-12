import React, { useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, TouchableOpacity, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText, LocalizedTextInput } from "../../components/LocalizedTypography";
import { getParents } from "../../api/parents";
import AdminButton from "../admin/AdminButton";
import AdminAvatar from "../admin/AdminAvatar";
import { AdminHeader, AdminNotice } from "../admin/AdminParts";
import { COLORS } from "../admin/adminTheme";

// The backend returns at most this many parents (newest first)
export const PARENT_LIST_LIMIT = 100;

// Matches name, email or any linked registration number (the list is small, so this runs on the phone)
export function filterParents(parents, query) {
  const q = query.trim().toLowerCase();
  if (!q) return parents;
  return parents.filter((p) =>
    [p.name, p.email, ...(p.children || []).map((c) => c.registrationNumber)]
      .some((value) => String(value || "").toLowerCase().includes(q))
  );
}

// Parents with their linked children. Used by both teachers and admins.
export default function ParentListScreen({ onBack, onCreate, onSelect }) {
  const { t } = useLanguage();
  const [parents, setParents] = useState([]);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const requestId = useRef(0);

  async function load(isRefresh = false) {
    const id = ++requestId.current;
    if (isRefresh) setRefreshing(true);
    else setStatus("loading");
    setError("");

    try {
      const list = await getParents();
      if (id !== requestId.current) return;
      setParents(list);
      setStatus("ready");
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err?.message || t("parents.loadFailed"));
      // After a failed refresh the old list stays on screen
      if (!isRefresh) setStatus("error");
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
    };
  }, []);

  const shown = filterParents(parents, query);

  function renderParent({ item }) {
    const children = item.children || [];
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => onSelect(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${t("parents.childCount", { count: children.length })}`}
        accessibilityHint={t("parents.openHint")}
      >
        <AdminAvatar name={item.name} role="parent" />
        <View style={styles.cardBody}>
          <LocalizedText style={styles.name} numberOfLines={1}>{item.name}</LocalizedText>
          <LocalizedText style={styles.detail} numberOfLines={1}>{item.email}</LocalizedText>
          {children.length ? (
            <View style={styles.chips}>
              {children.map((child) => (
                <View key={child.id} style={styles.chip}>
                  <Ionicons name="school-outline" size={12} color={COLORS.teal} accessible={false} />
                  <LocalizedText style={styles.chipText}>{child.registrationNumber}</LocalizedText>
                </View>
              ))}
            </View>
          ) : (
            <LocalizedText style={styles.noChildren}>{t("parents.noChildrenShort")}</LocalizedText>
          )}
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLORS.muted} accessible={false} />
      </TouchableOpacity>
    );
  }

  function renderEmpty() {
    if (status === "loading") {
      return (
        <View accessibilityLiveRegion="polite">
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.card}>
              <View style={[styles.skeleton, styles.skeletonAvatar]} />
              <View style={styles.cardBody}>
                <View style={[styles.skeleton, styles.skeletonLine]} />
                <View style={[styles.skeleton, styles.skeletonShort]} />
              </View>
            </View>
          ))}
          <LocalizedText style={styles.centerText}>{t("parents.loading")}</LocalizedText>
        </View>
      );
    }

    if (status === "error") {
      return (
        <AdminNotice title={t("parents.loadFailed")} message={error}>
          <View style={styles.noticeAction}>
            <AdminButton title={t("common.retry")} icon="refresh" variant="danger" onPress={() => load()} />
          </View>
        </AdminNotice>
      );
    }

    // No parents at all, or none match the search
    const searching = parents.length > 0;
    return (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <Ionicons name={searching ? "search-outline" : "people-outline"} size={26} color={COLORS.teal} accessible={false} />
        </View>
        <LocalizedText style={styles.emptyTitle}>
          {t(searching ? "parents.noMatches" : "parents.empty")}
        </LocalizedText>
        <LocalizedText style={styles.centerText}>
          {t(searching ? "parents.noMatchesHint" : "parents.emptyHint")}
        </LocalizedText>
        {!searching && (
          <View style={styles.noticeAction}>
            <AdminButton title={t("parents.addParent")} icon="person-add-outline" onPress={onCreate} />
          </View>
        )}
      </View>
    );
  }

  function renderFooter() {
    if (status !== "ready" || shown.length === 0) return null;
    return (
      <View style={styles.footer}>
        {!!error && <AdminNotice title={t("parents.loadFailed")} message={error} />}
        <LocalizedText style={styles.centerText}>
          {t("parents.showing", { shown: shown.length, total: parents.length })}
        </LocalizedText>
        {parents.length >= PARENT_LIST_LIMIT && (
          <LocalizedText style={styles.centerText}>
            {t("parents.limitNote", { limit: PARENT_LIST_LIMIT })}
          </LocalizedText>
        )}
      </View>
    );
  }

  const header = (
    <View style={styles.headerArea}>
      <AdminHeader
        title={t("parents.title")}
        subtitle={t("parents.subtitle")}
        onBack={onBack}
        right={<AdminButton title={t("parents.addParent")} icon="person-add-outline" onPress={onCreate} />}
      />
      {status === "ready" && parents.length > 0 && (
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={COLORS.muted} accessible={false} />
          <LocalizedTextInput
            style={styles.searchInput}
            placeholder={t("parents.searchPlaceholder")}
            placeholderTextColor={COLORS.muted}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t("parents.searchPlaceholder")}
          />
          {!!query && (
            <TouchableOpacity
              style={styles.clear}
              onPress={() => setQuery("")}
              accessibilityRole="button"
              accessibilityLabel={t("admin.clear")}
            >
              <Ionicons name="close-circle" size={20} color={COLORS.muted} accessible={false} />
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={status === "ready" ? shown : []}
      keyExtractor={(item) => item.id}
      renderItem={renderParent}
      ListHeaderComponent={header}
      ListEmptyComponent={renderEmpty()}
      ListFooterComponent={renderFooter()}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      keyboardShouldPersistTaps="handled"
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, minHeight: 0, backgroundColor: COLORS.background },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, paddingBottom: 28 },
  headerArea: { gap: 16, marginBottom: 16 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    paddingLeft: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  searchInput: { flex: 1, height: 48, color: COLORS.navy, fontSize: 15 },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 76,
    padding: 14,
    marginBottom: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  cardBody: { flex: 1, gap: 3 },
  name: { color: COLORS.navy, fontSize: 16, fontWeight: "800" },
  detail: { color: COLORS.muted, fontSize: 13 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: COLORS.lightTeal,
  },
  chipText: { color: COLORS.teal, fontSize: 11, fontWeight: "800" },
  noChildren: { color: COLORS.muted, fontSize: 12, fontStyle: "italic", marginTop: 4 },
  skeleton: { backgroundColor: COLORS.skeleton, borderRadius: 8 },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
  skeletonLine: { width: "70%", height: 12 },
  skeletonShort: { width: "40%", height: 12, marginTop: 6 },
  centerText: { color: COLORS.muted, fontSize: 13, textAlign: "center", marginTop: 4 },
  empty: { alignItems: "center", paddingVertical: 32, gap: 6 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.lightTeal,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: { color: COLORS.navy, fontSize: 16, fontWeight: "800", textAlign: "center" },
  noticeAction: { marginTop: 10 },
  footer: { gap: 8, paddingTop: 6 },
});
