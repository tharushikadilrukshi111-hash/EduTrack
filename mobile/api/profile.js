import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { API_URL, apiRequest, authHeader, checkReply } from "./apiRequest";

// The server refuses photos over 2 MB
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

function checkProfile(data) {
  const profile = data?.profile;
  if (typeof profile?.id !== "string" || typeof profile.role !== "string") {
    throw new Error("Unexpected response from the server.");
  }
  return profile;
}

// The signed-in user's profile:
// { id, name, email, phone, role, createdAt, hasPhoto, photoUpdatedAt, children? (parents) }
export async function getProfile() {
  return checkProfile(await apiRequest("/api/profile"));
}

// Change name and phone. An empty phone removes it. Returns the updated profile.
export async function updateProfile({ name, phone }) {
  const data = await apiRequest("/api/profile", {
    method: "PATCH",
    body: JSON.stringify({ name: name.trim(), phone: phone.trim() }),
  });
  return checkProfile(data);
}

// Known server answers to a photo upload, shown in the user's language
const PHOTO_ERRORS = [
  [(e) => e.status === 401, "profile.errors.sessionExpired"],
  [(e) => e.status === 403, "profile.errors.accessDenied"],
  [(e) => /JPEG or PNG/i.test(e.message), "profile.errors.photoType"],
  [(e) => /"photo" field/i.test(e.message), "profile.errors.photoMissing"],
  [(e) => e.status >= 500, "profile.errors.server"],
];

// Phones: FileSystem.uploadAsync sends the file from its uri (fetch in this Expo
// version refuses the React Native { uri, name, type } FormData part).
// Web: the picker gives a real File, which goes in a FormData through apiRequest.
async function sendPhoto(asset, type, name) {
  if (Platform.OS === "web") {
    const form = new FormData();
    form.append("photo", asset.file, name);
    return apiRequest("/api/profile/photo", { method: "PUT", body: form });
  }

  if (!API_URL) throw new Error("API URL is not configured.");
  const response = await FileSystem.uploadAsync(`${API_URL}/api/profile/photo`, asset.uri, {
    httpMethod: "PUT",
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: "photo",
    mimeType: type,
    headers: await authHeader(),
  });
  // Same as apiRequest: a reply that is not JSON counts as an empty object
  let data = {};
  try {
    data = JSON.parse(response.body);
  } catch {
    // keep {}
  }
  return checkReply(response.status, data);
}

// Upload a picked photo (an expo-image-picker asset). Returns { photoUpdatedAt }.
// A photo that is too large fails with error.code "tooLarge", before or after sending.
// Other known server errors get error.messageKey, a translation key for the message.
export async function uploadPhoto(asset) {
  if (asset?.fileSize > MAX_PHOTO_BYTES) {
    throw Object.assign(new Error("Photo is too large."), { code: "tooLarge" });
  }

  const type = asset.mimeType === "image/png" ? "image/png" : "image/jpeg";
  const name = type === "image/png" ? "photo.png" : "photo.jpg";

  try {
    const data = await sendPhoto(asset, type, name);
    if (!data?.photoUpdatedAt) throw new Error("Unexpected response from the server.");
    return { photoUpdatedAt: data.photoUpdatedAt };
  } catch (error) {
    if (error?.status === 413) error.code = "tooLarge";
    else if (error) error.messageKey = PHOTO_ERRORS.find(([match]) => match(error))?.[1];
    throw error;
  }
}

export async function removePhoto() {
  return apiRequest("/api/profile/photo", { method: "DELETE" });
}

// Known server answers to a password change, shown in the user's language
const PASSWORD_ERRORS = [
  [(e) => e.status === 401, "profile.errors.sessionExpired"],
  [(e) => /Enter your current password/i.test(e.message), "profile.password.errors.currentRequired"],
  [(e) => /current password is incorrect/i.test(e.message), "profile.password.errors.wrongCurrent"],
  [(e) => /must be different/i.test(e.message), "profile.password.errors.sameAsCurrent"],
  [(e) => /8 to 72 characters/i.test(e.message), "profile.password.errors.length"],
  [(e) => e.status >= 500, "profile.errors.server"],
];

// Change my password (EDU-72). Errors get error.messageKey when the server's answer is known.
export async function changePassword({ currentPassword, newPassword }) {
  try {
    return await apiRequest("/api/profile/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  } catch (error) {
    if (error) error.messageKey = PASSWORD_ERRORS.find(([match]) => match(error))?.[1];
    throw error;
  }
}

// Save my language ("en" or "si") to my account, so it follows me to other devices
export async function saveLanguage(language) {
  const data = await apiRequest("/api/users/me/language", {
    method: "PATCH",
    body: JSON.stringify({ language }),
  });
  if (data?.language !== language) throw new Error("Unexpected response from the server.");
  return data.language;
}

// Cached photo files are named profile-photo-<user>-<version>.img in the cache folder
const PHOTO_PREFIX = "profile-photo-";
const safePart = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, "_");
const photoFileName = (userId, version) => `${PHOTO_PREFIX}${safePart(userId)}-${safePart(version || "photo")}.img`;

// Delete this user's cached photo files, except "keep". Problems here are ignored:
// a leftover cache file does no harm.
export async function clearPhotoCache(userId, keep) {
  const folder = FileSystem.cacheDirectory;
  if (Platform.OS === "web" || !folder) return;
  try {
    const start = `${PHOTO_PREFIX}${safePart(userId)}-`;
    const names = await FileSystem.readDirectoryAsync(folder);
    const old = names.filter((name) => name.startsWith(start) && name !== keep);
    await Promise.all(old.map((name) => FileSystem.deleteAsync(folder + name, { idempotent: true })));
  } catch {
    // ignore
  }
}

// An <Image> source for a user's photo, or null to show the initials.
// Phones: the photo is downloaded with the sign-in header into the cache folder and
// shown from that local file (an Image with headers does not load reliably on Android).
// The file name has the photoUpdatedAt version, so a new photo gets a new file and the
// old file is deleted. The web keeps the initials (Image cannot send the header there).
export async function photoSource(userId, version) {
  const folder = FileSystem.cacheDirectory;
  if (Platform.OS === "web" || !API_URL || !folder) return null;

  const name = photoFileName(userId, version);
  const fileUri = folder + name;
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  try {
    const result = await FileSystem.downloadAsync(
      `${API_URL}/api/profile/photo/${encodeURIComponent(userId)}${query}`,
      fileUri,
      { headers: await authHeader() },
    );
    if (result?.status !== 200) {
      // The file now holds the error reply, not a photo
      await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
      return null;
    }
    await clearPhotoCache(userId, name);
    return { uri: result.uri || fileUri };
  } catch {
    return null;
  }
}
