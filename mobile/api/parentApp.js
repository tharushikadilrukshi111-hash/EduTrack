import { apiRequest } from "./apiRequest";

// The parent's own app (EDU-81): read-only data about the parent's linked children.
// Backend: backend/routes/parent.js. Only a signed-in parent may call these, and only
// for their own children; any other child gets 403 "Access denied.".

const BASE = "/api/parent/children";
const BAD_REPLY = "Unexpected response from the server.";

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

function childPath(studentId, part) {
  if (!studentId) throw new Error("No child selected.");
  return `${BASE}/${encodeURIComponent(studentId)}/${part}`;
}

// The parent's linked children: [{ id, name, email, registrationNumber, dateOfBirth }]
export async function getMyChildren() {
  const data = await apiRequest(BASE);
  if (!Array.isArray(data?.children)) throw new Error(BAD_REPLY);
  return data.children;
}

// One child's quiz marks, newest first.
// averagePercentage is null when the child has no results yet (not 0).
export async function getChildResults(studentId) {
  const data = await apiRequest(childPath(studentId, "results"));
  if (!Array.isArray(data?.results) || !(data.averagePercentage === null || isNumber(data.averagePercentage))) {
    throw new Error(BAD_REPLY);
  }
  return {
    count: data.results.length,
    averagePercentage: data.averagePercentage,
    results: data.results,
  };
}

// One child's payments, newest first. totalPaid counts completed payments only.
export async function getChildPayments(studentId) {
  const data = await apiRequest(childPath(studentId, "payments"));
  if (!Array.isArray(data?.payments) || !isNumber(data.totalPaid) || !isNumber(data.pendingCount)) {
    throw new Error(BAD_REPLY);
  }
  return {
    count: data.payments.length,
    totalPaid: data.totalPaid,
    pendingCount: data.pendingCount,
    payments: data.payments,
  };
}
