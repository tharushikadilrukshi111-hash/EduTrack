import { apiRequest } from "./apiRequest";

// Parent account management (EDU-82), for teachers and admins.
// Backend: backend/routes/parents.js, mounted at /api/parents.

// The backend accepts at most this many registration numbers when creating a parent
export const MAX_CHILDREN_AT_CREATE = 10;

// Cleans registration numbers the same way the backend does:
// trims spaces, upper-cases, and drops blanks and repeats
export function cleanRegistrationNumbers(values) {
  const cleaned = [];
  for (const value of values || []) {
    const reg = String(value ?? "").trim().toUpperCase();
    if (reg && !cleaned.includes(reg)) cleaned.push(reg);
  }
  return cleaned;
}

function childrenOf(data) {
  if (!data || !Array.isArray(data.children)) {
    throw new Error("Unexpected response from the server.");
  }
  return data.children;
}

// List parents, newest first, each with { id, name, email, children: [{ id, registrationNumber }] }
export async function getParents() {
  const data = await apiRequest("/api/parents");
  if (!data || !Array.isArray(data.parents)) {
    throw new Error("Unexpected response from the server.");
  }
  return data.parents;
}

// Create a parent and link students by registration number.
// No password is ever sent, so the server always generates a temporary one
// and returns it once as temporaryPassword.
export async function createParent({ name, email, registrationNumbers = [] }) {
  // Returns { message, parent: { id, name, email }, children, temporaryPassword }
  return apiRequest("/api/parents", {
    method: "POST",
    body: JSON.stringify({
      name,
      email,
      registrationNumbers: cleanRegistrationNumbers(registrationNumbers),
    }),
  });
}

// Link one more student to a parent. Returns the parent's children after the change.
export async function linkChild(parentId, registrationNumber) {
  const [reg = ""] = cleanRegistrationNumbers([registrationNumber]);
  const data = await apiRequest(`/api/parents/${encodeURIComponent(parentId)}/children`, {
    method: "POST",
    body: JSON.stringify({ registrationNumber: reg }),
  });
  return childrenOf(data);
}

// Unlink a student from a parent. Returns the parent's children after the change.
export async function unlinkChild(parentId, studentId) {
  const data = await apiRequest(
    `/api/parents/${encodeURIComponent(parentId)}/children/${encodeURIComponent(studentId)}`,
    { method: "DELETE" }
  );
  return childrenOf(data);
}
