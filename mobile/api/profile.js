import { API_URL, apiRequest, authHeader } from "./apiRequest";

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

// Upload a picked photo (an expo-image-picker asset). Returns { photoUpdatedAt }.
// A photo that is too large fails with error.code "tooLarge", before or after sending.
export async function uploadPhoto(asset) {
  if (asset?.fileSize > MAX_PHOTO_BYTES) {
    throw Object.assign(new Error("Photo is too large."), { code: "tooLarge" });
  }

  const type = asset.mimeType === "image/png" ? "image/png" : "image/jpeg";
  const name = type === "image/png" ? "photo.png" : "photo.jpg";
  const form = new FormData();
  // On the web the picker gives a real File; on phones FormData takes { uri, name, type }
  if (asset.file) form.append("photo", asset.file, name);
  else form.append("photo", { uri: asset.uri, name, type });

  try {
    const data = await apiRequest("/api/profile/photo", { method: "PUT", body: form });
    if (!data?.photoUpdatedAt) throw new Error("Unexpected response from the server.");
    return { photoUpdatedAt: data.photoUpdatedAt };
  } catch (error) {
    if (error?.status === 413) error.code = "tooLarge";
    throw error;
  }
}

export async function removePhoto() {
  return apiRequest("/api/profile/photo", { method: "DELETE" });
}

// An <Image> source for a user's photo that sends the sign-in header.
// "version" (photoUpdatedAt) changes the address after every upload, so a new
// photo shows straight away instead of an old cached one.
export async function photoSource(userId, version) {
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  return {
    uri: `${API_URL}/api/profile/photo/${encodeURIComponent(userId)}${query}`,
    headers: await authHeader(),
  };
}
