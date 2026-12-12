import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "../context/LanguageContext";
import { LocalizedTextInput } from "./LocalizedTypography";

export default function PasswordInput({ style, ...props }) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  return (
    <View>
      <LocalizedTextInput {...props} style={[style, styles.input]} secureTextEntry={!visible}
        autoCapitalize="none" autoCorrect={false} />
      <Pressable style={styles.toggle} accessibilityRole="button"
        accessibilityLabel={t(visible ? "login.hidePassword" : "login.showPassword")}
        onPress={() => setVisible((previous) => !previous)}>
        <Ionicons name={visible ? "eye-off-outline" : "eye-outline"} size={22} color="#173B64" accessible={false} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { paddingRight: 52 },
  toggle: { position: "absolute", top: 0, bottom: 0, right: 1, width: 48, minHeight: 44,
    alignItems: "center", justifyContent: "center" },
});
