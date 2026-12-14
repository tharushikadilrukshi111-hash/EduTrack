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
  const classFor = await classesById(classIds);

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

  const perClass = summarizeByClass(records, classIds, classFor);

  return { from: range.from, to: range.to, summary: summarize(records), classes: perClass, records };
}

// Map of class id -> { name, subject } for the given ids
async function classesById(classIds) {
  const classes = await Class.find({ _id: { $in: classIds } }).select('name subject');
  return new Map(classes.map(c => [String(c._id), c]));
}

// One summary per class, sorted by class name. records carry classId as a string.
function summarizeByClass(records, classIds, classFor) {
  return classIds.map(id => {
    const cls = classFor.get(id);
    return {
      classId: id,
      className: cls ? cls.name : null,
      subject: cls ? cls.subject : null,
      ...summarize(records.filter(r => r.classId === id))
    };
  }).sort((a, b) => String(a.className || '').localeCompare(String(b.className || '')));
}

const MIN_STATS_MONTHS = 1;
const MAX_STATS_MONTHS = 6;
const DEFAULT_STATS_MONTHS = 3;

// Reads ?months= as a whole number from 1 to 6 (default 3). Returns { months } or { error }.
function readMonths(value) {
  if (value === undefined) return { months: DEFAULT_STATS_MONTHS };
  const text = typeof value === 'string' ? value.trim() : '';
  const months = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!(months >= MIN_STATS_MONTHS && months <= MAX_STATS_MONTHS)) {
    return { error: `Choose months from ${MIN_STATS_MONTHS} to ${MAX_STATS_MONTHS}.` };
  }
  return { months };
}

// The last `months` calendar months up to this one in Sri Lanka time, oldest first, as "YYYY-MM"
function monthsUpTo(today, months) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const list = [];
  for (let back = months - 1; back >= 0; back -= 1) {
    const date = new Date(Date.UTC(year, month - back, 1));
    list.push(date.toISOString().slice(0, 7));
  }
  return list;
}

// One student's attendance statistics for the charts: from the first day of the month
// `months - 1` months ago up to today (Sri Lanka time), with ?months=1..6 (default 3).
// Returns { error } or { months, from, to, summary, monthly, classes }.
// monthly has every month in the range, oldest first, even months with no records.
async function studentStats(studentId, query = {}, { now = new Date() } = {}) {
  const read = readMonths(query.months);
  if (read.error) return { error: read.error };

  const to = sriLankaDay(now);
  const monthList = monthsUpTo(to, read.months);
  const from = `${monthList[0]}-01`;

  const found = await Attendance.find({ studentId, date: { $gte: from, $lte: to } })
    .select('classId date status');
  const records = found.map(r => ({ classId: String(r.classId), date: r.date, status: r.status }));

  const classIds = [...new Set(records.map(r => r.classId))];
  const classFor = await classesById(classIds);

  const monthly = monthList.map(month => ({
    month,
    ...summarize(records.filter(r => r.date.startsWith(`${month}-`)))
  }));

  return {
    months: read.months,
    from,
    to,
    summary: summarize(records),
    monthly,
    classes: summarizeByClass(records, classIds, classFor)
  };
}

module.exports = {
  MAX_RANGE_DAYS, DEFAULT_RANGE_DAYS, MAX_STATS_MONTHS, DEFAULT_STATS_MONTHS,
  countStatuses, summarize, readRange, readMonths, monthsUpTo, studentReport, studentStats
};
