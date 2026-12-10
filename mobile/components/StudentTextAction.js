import React from "react";
import { StyleSheet, TouchableOpacity } from "react-native";
import { LocalizedText } from "./LocalizedTypography";

export default function StudentTextAction({ label, onPress, back = false, disabled = false }) {
  if (typeof onPress !== "function") return null;

  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} style={styles.action}>
      <LocalizedText style={styles.label}>{back ? `‹ ${label}` : label}</LocalizedText>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", minHeight: 48, justifyContent: "center" },
  label: { color: "#078692", fontSize: 14, fontWeight: "700" },
});
