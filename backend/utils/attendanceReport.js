// Attendance reports shared by the teacher history, the student (/api/attendance/me)
// and the parent (/api/parent/children/:studentId/attendance) endpoints.
const mongoose = require('mongoose');

const Attendance = require('../models/Attendance');
const { ATTENDANCE_STATUSES } = require('../models/Attendance');
const Class = require('../models/Class');
const { sriLankaDay, isCalendarDay, daysInRange } = require('./attendanceDates');

const MAX_RANGE_DAYS = 92;
const DEFAULT_RANGE_DAYS = 30;
// Present and late both count as attended
const ATTENDED = ['present', 'late'];

// Counts of each status, e.g. { present: 3, absent: 1, late: 0, excused: 0 }
function countStatuses(records) {
  const counts = Object.fromEntries(ATTENDANCE_STATUSES.map(status => [status, 0]));
  for (const record of records) counts[record.status] += 1;
  return counts;
}

// Counts, total and the attended percentage (one decimal; null when nothing is recorded)
function summarize(records) {
  const counts = countStatuses(records);
  const total = records.length;
  const attended = ATTENDED.reduce((sum, status) => sum + counts[status], 0);
  return {
    ...counts,
    total,
    percentage: total ? Math.round((attended * 1000) / total) / 10 : null
  };
}

// Reads ?from=&to= as a day range (both days included, at most 92 days).
// With required: false, missing dates mean the last 30 days up to today (Sri Lanka time).
// Returns { from, to } or { error }.
function readRange(query = {}, { required = true, now = new Date() } = {}) {
  let { from, to } = query;

  if (!required && from === undefined && to === undefined) {
    to = sriLankaDay(now);
    from = sriLankaDay(new Date(now.getTime() - (DEFAULT_RANGE_DAYS - 1) * 86400000));
  }

  from = typeof from === 'string' ? from.trim() : from;
  to = typeof to === 'string' ? to.trim() : to;

  if (!isCalendarDay(from) || !isCalendarDay(to)) {
    return { error: 'Provide from and to as real days in YYYY-MM-DD format.' };
  }
  if (from > to) {
    return { error: 'The from date must not be after the to date.' };
  }
  if (daysInRange(from, to) > MAX_RANGE_DAYS) {
    return { error: `Choose a range of at most ${MAX_RANGE_DAYS} days.` };
  }
  return { from, to };
}

// One student's attendance for ?from=&to= (default last 30 days) and an optional ?classId=.
// Returns { error } or { from, to, summary, classes, records }, newest first.
async function studentReport(studentId, query = {}) {
  const range = readRange(query, { required: false });
  if (range.error) return { error: range.error };

  const filter = { studentId, date: { $gte: range.from, $lte: range.to } };

  if (query.classId !== undefined) {
    if (!mongoose.isValidObjectId(query.classId)) return { error: 'Invalid class id.' };
    filter.classId = query.classId;
  }

  const found = await Attendance.find(filter)
    .select('classId date status method note');

  const classIds = [...new Set(found.map(r => String(r.classId)))];
  const classes = await Class.find({ _id: { $in: classIds } }).select('name subject');
  const classFor = new Map(classes.map(c => [String(c._id), c]));

  const records = found.map(r => {
    const cls = classFor.get(String(r.classId));
    return {
      date: r.date,
      classId: String(r.classId),
      className: cls ? cls.name : null,
      subject: cls ? cls.subject : null,
      status: r.status,
      method: r.method,
      note: r.note || null
    };
  // Newest first; on the same day, by class name
  }).sort((a, b) => b.date.localeCompare(a.date) || String(a.className || '').localeCompare(String(b.className || '')));

  const perClass = classIds.map(id => {
    const cls = classFor.get(id);
    return {
      classId: id,
      className: cls ? cls.name : null,
      subject: cls ? cls.subject : null,
      ...summarize(records.filter(r => r.classId === id))
    };
  }).sort((a, b) => String(a.className || '').localeCompare(String(b.className || '')));

  return { from: range.from, to: range.to, summary: summarize(records), classes: perClass, records };
}

module.exports = { MAX_RANGE_DAYS, DEFAULT_RANGE_DAYS, countStatuses, summarize, readRange, studentReport };
