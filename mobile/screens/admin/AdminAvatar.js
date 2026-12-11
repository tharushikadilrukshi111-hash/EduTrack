import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { initialsOf, roleStyle } from "./adminTheme";

// Round avatar with the user's initials, colored by role.
// With "source" (an Image source, e.g. from api/profile.js photoSource) it shows the photo instead.
export default function AdminAvatar({ name, role, size = 44, source }) {
  const { color, background } = roleStyle(role);
  if (source) {
    return (
      <Image
        source={source}
        accessible={false}
        resizeMode="cover"
        style={[styles.photo, { width: size, height: size, borderRadius: size / 2, backgroundColor: background }]}
      />
    );
  }
  return (
    <View
      accessible={false}
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: background },
      ]}
    >
      <Text style={[styles.initials, { color, fontSize: Math.round(size * 0.38) }]}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center" },
  initials: { fontWeight: "800" },
  photo: { overflow: "hidden" },
});
