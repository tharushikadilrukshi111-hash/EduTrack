// Shared look for the admin screens (same palette as StudentDashboard)
export const COLORS = {
  navy: "#173B64",
  teal: "#078692",
  lightTeal: "#E3F3F4",
  background: "#F4F7FB",
  border: "#DEE7EF",
  white: "#FFFFFF",
  muted: "#5E6E84",
  heroText: "#E4EEF8",
  skeleton: "#E6ECF3",
  danger: "#B52C40",
  dangerLight: "#FFF0F1",
  success: "#1E7A44",
  successLight: "#E3F4EA",
};

// Each role has its own icon and badge colors, so roles are easy to tell apart
export const ROLE_STYLES = {
  student: { icon: "school-outline", color: "#078692", background: "#E3F3F4" },
  teacher: { icon: "easel-outline", color: "#173B64", background: "#E6EEF8" },
  parent: { icon: "people-outline", color: "#9A5B00", background: "#FFF3DF" },
  admin: { icon: "shield-checkmark-outline", color: "#6B3FA0", background: "#F1E9FA" },
};

export function roleStyle(role) {
  return ROLE_STYLES[role] || { icon: "person-outline", color: COLORS.muted, background: COLORS.background };
}

// "Nimal Perera" -> "NP", "Kamala" -> "K", "" -> "?"
export function initialsOf(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = (word) => Array.from(word)[0].toUpperCase();
  return words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
}

// Morning before 12:00, afternoon before 17:00, evening after that
export function greetingKey(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "admin.greetingMorning";
  if (hour < 17) return "admin.greetingAfternoon";
  return "admin.greetingEvening";
}
