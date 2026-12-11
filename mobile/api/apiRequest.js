import * as SecureStore from "expo-secure-store";

const API_URL = process.env.EXPO_PUBLIC_API_URL;

export { API_URL };

// The Authorization header for the saved token (also used by images that need sign-in)
export async function authHeader() {
  const token = await SecureStore.getItemAsync("edutrack_token");

  if (!token) {
    throw new Error("Please sign in again.");
  }

  return { Authorization: `Bearer ${token}` };
}

// Shared by the admin and parent API files: adds the saved token and turns
// HTTP errors into readable messages (401 = session expired, 403 = access denied).
// A FormData body (file upload) gets no JSON Content-Type, so fetch can set the boundary.
// Errors carry the HTTP status as error.status.
export async function apiRequest(path, options = {}) {
  if (!API_URL) {
    throw new Error("API URL is not configured.");
  }

  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...(await authHeader()),
    },
  });

  // Some server errors are not JSON, so fall back to an empty object
  const data = await response.json().catch(() => ({}));

  return checkReply(response.status, data);
}

// Turns a reply into its data, or throws a readable error with error.status.
// Also used by uploads that do not go through fetch (FileSystem.uploadAsync).
export function checkReply(status, data) {
  const fail = (message) => Object.assign(new Error(message), { status });

  if (status === 401) {
    throw fail("Session expired. Please sign in again.");
  }

  if (status === 403) {
    throw fail("Access denied.");
  }

  if (status < 200 || status >= 300) {
    throw fail(data?.message || "API request failed.");
  }

  return data;
}
