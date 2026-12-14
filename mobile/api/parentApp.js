import { apiRequest } from "./apiRequest";

// The parent's own app (EDU-81): read-only data about the parent's linked children.
// Backend: backend/routes/parent.js. Only a signed-in parent may call these, and only
// for their own children; any other child gets 403 "Access denied.".

const BASE = "/api/parent/children";
const BAD_REPLY = "Unexpected response from the server.";

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isPercent = (value) => value === null || isNumber(value);
// { present, absent, late, excused, total, percentage } from the attendance endpoints
const isAttendanceSummary = (s) =>
  ["present", "absent", "late", "excused", "total"].every((key) => isNumber(s?.[key])) && isPercent(s.percentage);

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

// One child's attendance days (EDU-101), newest first. Backend: backend/routes/parentAttendance.js.
// range is { from, to } as "YYYY-MM-DD" (at most 92 days); without it the server uses the last 30 days.
// Reply: { from, to, summary, classes, records: [{ date, classId, className, subject, status, method, note }] }
export async function getChildAttendance(studentId, range = {}) {
  const query = range.from && range.to
    ? `?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
    : "";
  const data = await apiRequest(childPath(studentId, "attendance") + query);
  if (!Array.isArray(data?.records) || !Array.isArray(data.classes) || !isAttendanceSummary(data.summary)) {
    throw new Error(BAD_REPLY);
  }
  return { from: data.from, to: data.to, summary: data.summary, classes: data.classes, records: data.records };
}

// One child's attendance statistics for the charts (EDU-105), for the last 1 to 6 calendar months.
// Reply: { months, from, to, summary, monthly: [{ month: "YYYY-MM", ...counts }], classes: [{ className, ...counts }] }
// Percentages are null when there are no records (not 0).
export async function getChildAttendanceStats(studentId, months = 3) {
  const data = await apiRequest(`${childPath(studentId, "attendance/stats")}?months=${encodeURIComponent(months)}`);
  if (
    !isAttendanceSummary(data?.summary) ||
    !Array.isArray(data.monthly) || !data.monthly.every((m) => typeof m?.month === "string" && isAttendanceSummary(m)) ||
    !Array.isArray(data.classes) || !data.classes.every(isAttendanceSummary)
  ) {
    throw new Error(BAD_REPLY);
  }
  return { months: data.months, from: data.from, to: data.to, summary: data.summary, monthly: data.monthly, classes: data.classes };
}
