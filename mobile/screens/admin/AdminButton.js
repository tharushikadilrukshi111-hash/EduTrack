import React from "react";
import { StyleSheet, TouchableOpacity } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LocalizedText } from "../../components/LocalizedTypography";
import { COLORS } from "./adminTheme";

// Colors for each look: "primary" (teal), "light" (white) and "danger" (red outline)
const VARIANTS = {
  primary: { background: COLORS.teal, border: COLORS.teal, text: COLORS.white },
  light: { background: COLORS.white, border: COLORS.border, text: COLORS.navy },
  danger: { background: COLORS.white, border: COLORS.danger, text: COLORS.danger },
};

// Button shared by the admin screens, with an optional Ionicons icon.
// "light" is kept as a shortcut for variant="light".
export default function AdminButton({
  title,
  onPress,
  icon,
  variant,
  light = false,
  disabled = false,
  wide = false,
}) {
  const look = VARIANTS[variant || (light ? "light" : "primary")];

  return (
    <TouchableOpacity
      style={[
        styles.button,
        { backgroundColor: look.background, borderColor: look.border },
        wide && styles.wide,
        disabled && styles.disabled,
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
    >
      {!!icon && <Ionicons name={icon} size={18} color={look.text} accessible={false} />}
      <LocalizedText style={[styles.text, { color: look.text }]}>{title}</LocalizedText>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  wide: { alignSelf: "stretch" },
  disabled: { opacity: 0.55 },
  text: { fontSize: 15, fontWeight: "700" },
});
