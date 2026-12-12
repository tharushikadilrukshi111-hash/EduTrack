import { apiRequest } from "./apiRequest";

// Activation codes from the server are 22 letters, digits, "-" or "_"
const CODE_SHAPE = /^[A-Za-z0-9_-]{22}$/;

// Register a student as admin. Empty optional fields are left out.
// Returns the new student: { id, name, email, registrationNumber, activationStatus, ... }
export async function registerStudent({ name, email = "", phone = "", dateOfBirth = "" }) {
  const body = { name: name.trim() };
  if (email.trim()) body.email = email.trim();
  if (phone.trim()) body.phone = phone.trim();
  if (dateOfBirth.trim()) body.dateOfBirth = dateOfBirth.trim();

  const data = await apiRequest("/api/students", { method: "POST", body: JSON.stringify(body) });
  const student = data?.student;
  if (typeof student?.id !== "string" || typeof student.registrationNumber !== "string" || !student.registrationNumber) {
    throw new Error("Unexpected response from the server.");
  }
  return student;
}

// Approve a pending (or approved) student and get a new one-time activation code.
// Returns { code, expiresAt }. The code is never saved by the app.
export async function issueActivationCode(studentId) {
  const data = await apiRequest(`/api/students/${encodeURIComponent(studentId)}/approval`, { method: "POST" });
  if (typeof data?.code !== "string" || !CODE_SHAPE.test(data.code) || Number.isNaN(Date.parse(data.expiresAt))) {
    throw new Error("Unexpected response from the server.");
  }
  return { code: data.code, expiresAt: data.expiresAt };
}
