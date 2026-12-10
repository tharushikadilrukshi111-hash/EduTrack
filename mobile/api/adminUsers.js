
import * as SecureStore from "expo-secure-store";

const API_URL = process.env.EXPO_PUBLIC_API_URL;

// Roles an admin can create here (students are registered from the student screen)
export const CREATABLE_ROLES = ["teacher", "parent", "admin"];

// Common function for authenticated API requests
async function apiRequest(path, options = {}) {
  if (!API_URL) {
    throw new Error("API URL is not configured.");
  }

  const token = await SecureStore.getItemAsync("edutrack_token");

  if (!token) {
    throw new Error("Please sign in again.");
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  // Some server errors are not JSON, so fall back to an empty object
  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    throw new Error("Session expired. Please sign in again.");
  }

  if (response.status === 403) {
    throw new Error("Access denied.");
  }

  if (!response.ok) {
    throw new Error(data.message || "API request failed.");
  }

  return data;
}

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
