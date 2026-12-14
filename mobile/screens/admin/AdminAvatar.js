import React, { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { initialsOf, roleStyle } from "./adminTheme";

// Round avatar with the user's initials, colored by role.
// With "source" (an Image source, e.g. from api/profile.js photoSource) it shows the photo instead.
export default function AdminAvatar({ name, role, size = 44, source }) {
  if (source) return <AvatarPhoto name={name} role={role} size={size} source={source} />;
  return initials(name, role, size);
}

// The photo; if it cannot be shown (a broken or missing file), the initials instead
function AvatarPhoto({ name, role, size, source }) {
  const [failedUri, setFailedUri] = useState(null);
  if (failedUri === source.uri) return initials(name, role, size);
  const { background } = roleStyle(role);
  return (
    <Image
      source={source}
      accessible={false}
      resizeMode="cover"
      onError={() => setFailedUri(source.uri)}
      style={[styles.photo, { width: size, height: size, borderRadius: size / 2, backgroundColor: background }]}
    />
  );
}

function initials(name, role, size) {
  const { color, background } = roleStyle(role);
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
