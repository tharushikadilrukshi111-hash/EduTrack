import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../../context/LanguageContext";
import {
  LocalizedText,
  LocalizedTextInput,
} from "../../components/LocalizedTypography";
import { getUsers } from "../../api/adminUsers";
import AdminButton from "./AdminButton";
import AdminAvatar from "./AdminAvatar";
import { AdminHeader, AdminNotice, RoleBadge, StatusBadge } from "./AdminParts";
import { COLORS, roleStyle } from "./adminTheme";

// "" means "all roles"
export const ROLE_FILTERS = ["", "student", "teacher", "parent", "admin"];

// undefined means "any status"
export const STATUS_FILTERS = [undefined, true, false];

// Admin user list with search, role filter and active/inactive label
// initialFilters lets the dashboard open the list already filtered, e.g. { active: false }
export default function AdminUserListScreen({ onBack, onCreateUser, onSelectUser, initialFilters = {} }) {
  const { t } = useLanguage();

  // What the admin is typing, and the filters actually sent to the server
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState({
    search: "",
    role: initialFilters.role || "",
    active: initialFilters.active,
  });

  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  // Ignores old responses when the filters change before a request finishes
  const requestId = useRef(0);

  async function loadUsers(activeFilters, nextPage = 1) {
    const id = ++requestId.current;
    const firstPage = nextPage === 1;

    if (firstPage) setStatus("loading");
    else setLoadingMore(true);
    setError("");

    try {
      const data = await getUsers({ ...activeFilters, page: nextPage });
      if (id !== requestId.current) return;

      if (!data || !Array.isArray(data.users)) {
        throw new Error(t("admin.loadFailed"));
      }

      setUsers((previous) => {
        if (firstPage) return data.users;
        // Skip users already shown (a new user can shift the pages)
        const shown = new Set(previous.map((user) => user.id));
        return [...previous, ...data.users.filter((user) => !shown.has(user.id))];
      });
      setTotal(Number.isInteger(data.total) ? data.total : data.users.length);
      setPage(Number.isInteger(data.page) ? data.page : nextPage);
      setPages(Number.isInteger(data.pages) ? data.pages : 1);
      setStatus("ready");
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err?.message || t("admin.loadFailed"));
      if (firstPage) {
        setUsers([]);
        setStatus("error");
      }
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }

  // Reload from page 1 whenever the applied filters change
  useEffect(() => {
    loadUsers(filters, 1);
    return () => {
      requestId.current += 1;
    };
  }, [filters]);

  function applySearch() {
    setFilters({ ...filters, search: searchText.trim() });
  }

  function clearSearch() {
    setSearchText("");
    setFilters({ ...filters, search: "" });
  }

  function chooseRole(role) {
    setFilters({ ...filters, search: searchText.trim(), role });
  }

  function chooseStatus(active) {
    setFilters({ ...filters, search: searchText.trim(), active });
  }

  function statusName(active) {
    if (active === undefined) return t("admin.allStatuses");
    return t(active ? "admin.active" : "admin.inactive");
  }

  function roleName(role) {
    return t(role ? `admin.roleNames.${role}` : "admin.allRoles");
  }


  function renderUser({ item }) {
    const active = item.isActive !== false;
    const login = item.identifier || item.email || "";

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => onSelectUser?.(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${roleName(item.role)}, ${statusName(active)}`}
        accessibilityHint={t("admin.editHint")}
      >
        <AdminAvatar name={item.name} role={item.role} />
        <View style={styles.cardBody}>
          <LocalizedText style={styles.name} numberOfLines={1}>{item.name}</LocalizedText>
          {!!login && <LocalizedText style={styles.detail} numberOfLines={1}>{login}</LocalizedText>}
          {!!item.email && item.email !== login && (
            <LocalizedText style={styles.detail} numberOfLines={1}>{item.email}</LocalizedText>
          )}
          <View style={styles.badges}>
            <RoleBadge role={item.role} />
            <StatusBadge active={active} />
          </View>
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
          <LocalizedText style={styles.centerText}>{t("admin.loadingUsers")}</LocalizedText>
        </View>
      );
    }

    if (status === "error") {
      return (
        <AdminNotice title={t("admin.loadFailed")} message={error}>
          <View style={styles.noticeAction}>
            <AdminButton
              title={t("common.retry")}
              icon="refresh"
              variant="danger"
              onPress={() => loadUsers(filters, 1)}
            />
          </View>
        </AdminNotice>
      );
    }

    return (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <Ionicons name="search-outline" size={26} color={COLORS.teal} accessible={false} />
        </View>
        <LocalizedText style={styles.emptyTitle}>{t("admin.noUsers")}</LocalizedText>
        <LocalizedText style={styles.centerText}>{t("admin.noUsersHint")}</LocalizedText>
      </View>
    );
  }

  function renderFooter() {
    if (status !== "ready" || users.length === 0) return null;

    return (
      <View style={styles.footer}>
        <LocalizedText style={styles.centerText}>
          {t("admin.showing", { shown: users.length, total })}
        </LocalizedText>
        {!!error && <LocalizedText style={styles.errorText}>{error}</LocalizedText>}
        {loadingMore ? (
          <ActivityIndicator color={COLORS.teal} accessibilityLabel={t("admin.loadingUsers")} />
        ) : (
          page < pages && (
            <AdminButton
              title={t(error ? "common.retry" : "admin.loadMore")}
              icon={error ? "refresh" : "chevron-down"}
              light
              onPress={() => loadUsers(filters, page + 1)}
            />
          )
        )}
      </View>
    );
  }

  // One row of filter chips; "icon" is optional
  function renderChips(options, selectedValue, nameOf, onChoose, iconOf) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {options.map((value) => {
          const selected = selectedValue === value;
          const icon = iconOf?.(value);
          return (
            <TouchableOpacity
              key={String(value)}
              style={[styles.chip, selected && styles.chipSelected]}
              onPress={() => onChoose(value)}
              accessibilityRole="button"
              accessibilityLabel={nameOf(value)}
              accessibilityState={{ selected }}
            >
              {!!icon && (
                <Ionicons name={icon} size={14} color={selected ? COLORS.white : COLORS.navy} accessible={false} />
              )}
              <LocalizedText style={[styles.chipText, selected && styles.chipTextSelected]}>
                {nameOf(value)}
              </LocalizedText>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );
  }

  // Search and filters scroll together with the list, so small phones see more users
  const header = (
    <View style={styles.headerArea}>
      <AdminHeader
        title={t("admin.usersTitle")}
        subtitle={t("admin.usersSubtitle")}
        onBack={onBack}
        right={<AdminButton title={t("admin.addUser")} icon="person-add-outline" onPress={onCreateUser} />}
      />

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={COLORS.muted} accessible={false} />
          <LocalizedTextInput
            style={styles.searchInput}
            placeholder={t("admin.searchPlaceholder")}
            placeholderTextColor={COLORS.muted}
            value={searchText}
            onChangeText={setSearchText}
            onSubmitEditing={applySearch}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t("admin.searchPlaceholder")}
          />
          {(!!searchText || !!filters.search) && (
            <TouchableOpacity
              style={styles.clear}
              onPress={clearSearch}
              accessibilityRole="button"
              accessibilityLabel={t("admin.clear")}
            >
              <Ionicons name="close-circle" size={20} color={COLORS.muted} accessible={false} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          style={styles.searchButton}
          onPress={applySearch}
          accessibilityRole="button"
          accessibilityLabel={t("admin.search")}
        >
          <Ionicons name="arrow-forward" size={20} color={COLORS.white} accessible={false} />
        </TouchableOpacity>
      </View>

      <View style={styles.filterGroup}>
        <LocalizedText style={styles.label}>{t("admin.filterRole")}</LocalizedText>
        {renderChips(ROLE_FILTERS, filters.role, roleName, chooseRole, (role) => role ? roleStyle(role).icon : "apps-outline")}
      </View>
      <View style={styles.filterGroup}>
        <LocalizedText style={styles.label}>{t("admin.filterStatus")}</LocalizedText>
        {renderChips(STATUS_FILTERS, filters.active, statusName, chooseStatus)}
      </View>
    </View>
  );

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={status === "ready" ? users : []}
      keyExtractor={(item) => item.id}
      renderItem={renderUser}
      ListHeaderComponent={header}
      ListEmptyComponent={renderEmpty()}
      ListFooterComponent={renderFooter()}
      keyboardShouldPersistTaps="handled"
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, minHeight: 0 },
  content: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 20, paddingBottom: 28 },
  headerArea: { gap: 16, marginBottom: 16 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  searchBox: {
    flex: 1,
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
  searchButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.teal,
    alignItems: "center",
    justifyContent: "center",
  },
  filterGroup: { gap: 8 },
  label: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  chips: { flexDirection: "row", gap: 8, paddingRight: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  chipSelected: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { color: COLORS.navy, fontSize: 13, fontWeight: "700" },
  chipTextSelected: { color: COLORS.white },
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
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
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
  emptyTitle: { color: COLORS.navy, fontSize: 16, fontWeight: "800" },
  noticeAction: { marginTop: 10 },
  footer: { alignItems: "center", gap: 10, paddingTop: 6 },
  errorText: { color: COLORS.danger, fontSize: 13, textAlign: "center" },
});
