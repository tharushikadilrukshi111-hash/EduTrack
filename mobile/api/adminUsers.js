import { apiRequest } from "./apiRequest";

// Roles an admin can create here (students are registered from the student screen)
export const CREATABLE_ROLES = ["teacher", "parent", "admin"];

// List users. Optional filters: search text, role, active (true/false), page
export async function getUsers({ search = "", role = "", active, page = 1 } = {}) {
  const params = [];

  if (search.trim()) params.push(`search=${encodeURIComponent(search.trim())}`);
  if (role) params.push(`role=${encodeURIComponent(role)}`);
  if (active === true || active === false) params.push(`active=${active}`);
  if (page > 1) params.push(`page=${page}`);

  const query = params.length ? `?${params.join("&")}` : "";

  // Returns { total, page, pages, count, users }
  return apiRequest(`/api/admin/users${query}`);
}

// Numbers for the dashboard charts:
// { total, byRole: { student, teacher, parent, admin }, active, inactive,
//   months: [{ month: "YYYY-MM", student, teacher, parent, admin, total }] } (6 months, oldest first)
export const STATS_ROLES = ["student", "teacher", "parent", "admin"];

export async function getUserStats() {
  const data = await apiRequest("/api/admin/users/stats");
  const count = (value) => Number.isInteger(value) && value >= 0;
  const roleCounts = (item) => !!item && STATS_ROLES.every((role) => count(item[role]));
  const ok =
    count(data?.total) && count(data.active) && count(data.inactive) && roleCounts(data.byRole) &&
    Array.isArray(data.months) && data.months.length > 0 &&
    data.months.every((m) => /^\d{4}-\d{2}$/.test(m?.month) && count(m.total) && roleCounts(m));

  if (!ok) throw new Error("Unexpected response from the server.");
  return data;
}

// Create a teacher, parent or admin.
// Leave password empty to let the server generate one;
// the response then includes temporaryPassword (shown only once).
export async function createUser({ name, email, role, password }) {
  const body = { name, email, role };

  if (password) body.password = password;

  // Returns { message, user, temporaryPassword? }
  return apiRequest("/api/admin/users", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// Edit a user's name, email and/or password. Only the fields given are sent.
export async function updateUser(userId, changes) {
  const body = {};

  if (changes.name !== undefined) body.name = changes.name;
  if (changes.email !== undefined) body.email = changes.email;
  if (changes.password) body.password = changes.password;

  // Returns { message, user }
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

// Deactivate (false) or reactivate (true) a user
export async function setUserStatus(userId, isActive) {
  // Returns { message, user }
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
}
