import * as SecureStore from "expo-secure-store";
import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";

const API_URL = process.env.EXPO_PUBLIC_API_URL;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const photoTypes = ["image/jpeg", "image/png", "image/webp"];
const profilePath = "/api/student/profile";

export function photoError(asset) {
  if (asset.fileSize > MAX_PHOTO_BYTES) return "photoTooLarge";
  if (asset.mimeType && asset.mimeType !== "application/octet-stream" &&
      !photoTypes.includes(asset.mimeType)) return "invalidPhoto";
  return null;
}

export function validateProfile({ name, phone }) {
  if (!name.trim() || name.trim().length > 100 ||
      Array.from(name.trim()).some(letter => letter.charCodeAt(0) < 32 || letter.charCodeAt(0) === 127)) {
    return "invalidName";
  }
  if (phone.trim() && !/^\+?[0-9]{7,15}$/.test(phone.trim())) return "invalidPhone";
  return null;
}

async function request(path, { json, form, ...options } = {}) {
  if (!API_URL) throw new Error("auth.apiNotConfigured");
  const token = await SecureStore.getItemAsync("edutrack_token");
  if (!token) throw new Error("auth.noSavedSession");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  if (json) headers["Content-Type"] = "application/json";
  const url = `${API_URL.replace(/\/+$/, "")}${profilePath}${path}`;
  const send = form ? expoFetch : fetch;
  let response;
  try {
    response = await send(url, { ...options, headers, body: json ? JSON.stringify(json) : form });
  } catch (error) {
    if (!form || options.signal?.aborted) throw error;
    throw new Error("studentProfile.photoConnection");
  }
  if (response.status === 401) throw new Error("auth.sessionExpired");
  if (response.status === 403) throw new Error("studentProfile.accessDenied");
  const data = await response.json().catch(() => null);
  if (form && response.status === 413) throw new Error("studentProfile.photoTooLarge");
  if (form && response.status === 404 && !data?.code) throw new Error("studentProfile.photoEndpoint");
  if (form && response.status >= 500) throw new Error("studentProfile.photoSaveFailed");
  if (!response.ok) throw new Error(data?.code ? `studentProfile.${data.code}` : "studentProfile.requestFailed");
  if (typeof data?.name !== "string" || !data.name.trim() || data.role !== "student" ||
      typeof data.registrationNumber !== "string" || !data.registrationNumber.trim()) {
    throw new Error(form ? "studentProfile.photoUnconfirmed" : "studentProfile.requestFailed");
  }
  if (form && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]/.test(data.photo)) {
    throw new Error("studentProfile.photoUnconfirmed");
  }
  return data;
}

export const getStudentProfile = signal => request("", { signal });
export const updateStudentProfile = (changes, signal) => request("", { method: "PATCH", json: changes, signal });
export const removeStudentPhoto = signal => request("/photo", { method: "DELETE", signal });

export async function uploadStudentPhoto(asset, signal) {
  let file;
  let size;
  try {
    // Expo SDK 58 fetch serializes File/Blob parts, but rejects React Native URI descriptors.
    file = asset.file ?? new File(asset.uri);
    size = file.size;
    if (file.exists === false || !size) throw new Error();
  } catch {
    throw new Error("studentProfile.photoUnreadable");
  }
  const problem = photoError({ fileSize: size, mimeType: asset.mimeType });
  if (problem) throw new Error(`studentProfile.${problem}`);
  const form = new FormData();
  form.append("photo", file);
  return request("/photo", { method: "PUT", form, signal });
}
