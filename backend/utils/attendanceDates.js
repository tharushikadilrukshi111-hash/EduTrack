// Attendance days are plain "YYYY-MM-DD" strings in Sri Lanka time (UTC+05:30),
// so a class marked at 00:30 in Colombo belongs to that day, not the day before.

const SRI_LANKA_OFFSET_MINUTES = 5 * 60 + 30;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Today's date in Sri Lanka as "YYYY-MM-DD"
function sriLankaDay(now = new Date()) {
  return new Date(now.getTime() + SRI_LANKA_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

// True for a real calendar day written as "YYYY-MM-DD" (so "2026-02-30" is false)
function isCalendarDay(value) {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// True when the day is after today in Sri Lanka ("YYYY-MM-DD" strings sort by date)
function isFutureDay(value, now = new Date()) {
  return value > sriLankaDay(now);
}

// How many days from "from" to "to", counting both (the same day is 1)
function daysInRange(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

module.exports = { SRI_LANKA_OFFSET_MINUTES, sriLankaDay, isCalendarDay, isFutureDay, daysInRange };
