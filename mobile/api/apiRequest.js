import * as SecureStore from "expo-secure-store";

const API_URL = process.env.EXPO_PUBLIC_API_URL;

// Shared by the admin and parent API files: adds the saved token and turns
// HTTP errors into readable messages (401 = session expired, 403 = access denied)
export async function apiRequest(path, options = {}) {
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
