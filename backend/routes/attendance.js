const express = require('express');
const mongoose = require('mongoose');

const Attendance = require('../models/Attendance');
const { ATTENDANCE_STATUSES } = require('../models/Attendance');
const Class = require('../models/Class');
const Student = require('../models/Student');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sriLankaDay, isCalendarDay, isFutureDay } = require('../utils/attendanceDates');
const { countStatuses, readRange, studentReport } = require('../utils/attendanceReport');
const { identifyStudent } = require('../utils/qrIdentify');

const router = express.Router();

router.use(requireAuth);

const MAX_RECORDS = 500;
const MAX_NOTE = 200;

function checkId(req, res, value) {
  if (!mongoose.isValidObjectId(value)) {
    res.status(400).json({ message: 'Invalid id.' });
    return false;
  }
  return true;
}

// Loads the class from :classId and checks who may use it.
// Reading: the class's own teacher or any admin. Marking: only the class's own teacher.
// Sends the error and returns null when the request cannot go on.
async function loadClass(req, res, { mark = false } = {}) {
  if (!checkId(req, res, req.params.classId)) return null;

  const cls = await Class.findById(req.params.classId).select('name subject teacherId studentIds isActive');

  if (!cls) {
    res.status(404).json({ message: 'Class not found.' });
    return null;
  }

  const ownTeacher = req.user.role === 'teacher' && String(cls.teacherId) === req.user.sub;
  if (!ownTeacher && (mark || req.user.role !== 'admin')) {
    res.status(403).json({ message: 'Access denied' });
    return null;
  }

  if (mark && !cls.isActive) {
    res.status(409).json({ message: 'This class is not active.' });
    return null;
  }

  return cls;
}

// A day from the request: a real "YYYY-MM-DD" day, and (when marking) not after today in Sri Lanka
function readDay(value, { allowFuture = false } = {}) {
  const day = typeof value === 'string' ? value.trim() : value;

  if (!isCalendarDay(day)) {
    return { error: 'Date must be a real day in YYYY-MM-DD format.' };
  }
  if (!allowFuture && isFutureDay(day)) {
    return { error: 'Date cannot be in the future.' };
  }
  return { day };
}

const isEnrolled = (cls, studentId) => cls.studentIds.some(id => String(id) === String(studentId));

function formatClass(cls) {
  return { id: cls.id, name: cls.name, subject: cls.subject };
}

// id -> { registrationNumber, name } for the given student ids
async function studentDetails(ids) {
  const students = await Student.find({ _id: { $in: ids } })
    .select('registrationNumber userId')
    .populate('userId', 'name');

  return new Map(students.map(s => [String(s._id), {
    registrationNumber: s.registrationNumber,
    name: s.userId && s.userId.name ? s.userId.name : null
  }]));
}

const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || '')) ||
  String(a.registrationNumber || '').localeCompare(String(b.registrationNumber || ''));

// The class list for one day. Every enrolled student is listed; one with no
// record shows marked: false and status: null. A student marked that day who
// has since left the class is still listed, with enrolled: false.
async function classDay(cls, date) {
  const records = await Attendance.find({ classId: cls._id, date })
    .select('studentId status method note updatedAt');

  const recordFor = new Map(records.map(r => [String(r.studentId), r]));
  const ids = [...new Set([...cls.studentIds.map(String), ...recordFor.keys()])];
  const details = await studentDetails(ids);

  const students = ids.map(id => {
    const record = recordFor.get(id);
    const student = details.get(id) || {};
    return {
      studentId: id,
      registrationNumber: student.registrationNumber || null,
      name: student.name || null,
      enrolled: isEnrolled(cls, id),
      marked: Boolean(record),
      status: record ? record.status : null,
      method: record ? record.method : null,
      note: record && record.note ? record.note : null,
      markedAt: record ? record.updatedAt : null
    };
  }).sort(byName);

  return {
    class: formatClass(cls),
    date,
    summary: {
      ...countStatuses(records),
      notMarked: students.filter(s => !s.marked).length,
      total: students.length
    },
    students
  };
}

// Checks the { records: [{ studentId, status, note? }] } list for a session.
// Returns { records } or { error, studentIds? }.
function readRecords(list, cls) {
  if (!Array.isArray(list) || list.length === 0) {
    return { error: 'Provide records: a list of { studentId, status }.' };
  }
  if (list.length > MAX_RECORDS) {
    return { error: `At most ${MAX_RECORDS} records can be saved at once.` };
  }

  const seen = new Set();
  const notEnrolled = [];
  const records = [];

  for (const item of list) {
    const { studentId, status, note } = item || {};

    if (!mongoose.isValidObjectId(studentId)) {
      return { error: 'Each record needs a valid studentId.' };
    }
    if (seen.has(String(studentId))) {
      return { error: 'A student appears more than once.', studentIds: [String(studentId)] };
    }
    seen.add(String(studentId));

    if (!ATTENDANCE_STATUSES.includes(status)) {
      return { error: `Status must be one of: ${ATTENDANCE_STATUSES.join(', ')}.` };
    }
    if (note !== undefined && note !== null && (typeof note !== 'string' || note.trim().length > MAX_NOTE)) {
      return { error: `Note must be text of at most ${MAX_NOTE} characters.` };
    }
    if (!isEnrolled(cls, studentId)) {
      notEnrolled.push(String(studentId));
      continue;
    }

    records.push({ studentId: String(studentId), status, note: typeof note === 'string' ? note.trim() : '' });
  }

  if (notEnrolled.length) {
    return { error: 'Only students enrolled in this class can be marked.', studentIds: notEnrolled };
  }

  return { records };
}

// POST /api/attendance/classes/:classId/sessions - the class's teacher marks a day
// Body: { date: "YYYY-MM-DD", records: [{ studentId, status, note? }] }
// Marking the same day again updates each student's record instead of adding one.
router.post('/classes/:classId/sessions', requireRole('teacher'), async (req, res) => {
  try {
    const cls = await loadClass(req, res, { mark: true });
    if (!cls) return;

    const body = req.body || {};
    const { day, error: dayError } = readDay(body.date);
    if (dayError) return res.status(400).json({ message: dayError });

    const { records, error, studentIds } = readRecords(body.records, cls);
    if (error) return res.status(400).json({ message: error, ...(studentIds ? { studentIds } : {}) });

    const result = await Attendance.bulkWrite(records.map(record => {
      const update = { $set: { status: record.status, markedBy: req.user.sub, method: 'manual' } };
      // A new mark replaces the old one, so an empty note clears the old note
      if (record.note) update.$set.note = record.note;
      else update.$unset = { note: '' };

      return {
        updateOne: {
          filter: { classId: cls._id, studentId: record.studentId, date: day },
          update,
          upsert: true
        }
      };
    }), { ordered: false });

    res.json({
      message: 'Attendance saved.',
      created: result.upsertedCount,
      updated: result.matchedCount,
      ...(await classDay(cls, day))
    });
  } catch (error) {
    console.error('Mark attendance error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// POST /api/attendance/classes/:classId/qr - mark one student present today (Sri Lanka time)
// Body: { qrPayload } from the student's QR code, or { registrationNumber } typed by the teacher.
// The student is found with the same identify logic as POST /api/qr/identify.
router.post('/classes/:classId/qr', requireRole('teacher'), async (req, res) => {
  try {
    const cls = await loadClass(req, res, { mark: true });
    if (!cls) return;

    const body = req.body || {};
    const found = await identifyStudent({ qrPayload: body.qrPayload, registrationNumber: body.registrationNumber });
    if (!found.student) return res.status(found.status).json({ message: found.message });

    const student = found.student;
    if (!isEnrolled(cls, student._id)) {
      return res.status(400).json({ message: 'This student is not enrolled in this class.' });
    }

    const date = sriLankaDay();
    const filter = { classId: cls._id, studentId: student._id, date };
    const before = await Attendance.findOne(filter).select('status');
    const method = body.qrPayload !== undefined ? 'qr' : 'manual';

    await Attendance.updateOne(filter, {
      $set: { status: 'present', markedBy: req.user.sub, method }
    }, { upsert: true });

    res.json({
      message: 'Marked present.',
      date,
      status: 'present',
      method,
      alreadyPresent: Boolean(before && before.status === 'present'),
      previousStatus: before ? before.status : null,
      student: {
        id: student.id,
        registrationNumber: student.registrationNumber,
        name: student.userId && student.userId.name ? student.userId.name : null
      }
    });
  } catch (error) {
    console.error('QR attendance error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/attendance/me?from=&to=&classId= - a student's own attendance
// (default the last 30 days, at most 92), with a summary and a summary per class
router.get('/me', requireRole('student'), async (req, res) => {
  try {
    const student = await Student.findOne({ userId: req.user.sub }).select('registrationNumber');

    if (!student) {
      return res.status(404).json({ message: 'Student profile not found.' });
    }

    const report = await studentReport(student._id, req.query);
    if (report.error) return res.status(400).json({ message: report.error });

    res.json({
      student: { id: student.id, registrationNumber: student.registrationNumber },
      ...report
    });
  } catch (error) {
    console.error('Own attendance error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/attendance/classes/:classId/history?from=YYYY-MM-DD&to=YYYY-MM-DD (at most 92 days)
router.get('/classes/:classId/history', requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const cls = await loadClass(req, res);
    if (!cls) return;

    const range = readRange(req.query);
    if (range.error) return res.status(400).json({ message: range.error });

    const records = await Attendance.find({ classId: cls._id, date: { $gte: range.from, $lte: range.to } })
      .select('studentId date status method note updatedAt')
      .sort({ date: 1 });

    const details = await studentDetails([...new Set(records.map(r => String(r.studentId)))]);
    const rows = records.map(r => {
      const student = details.get(String(r.studentId)) || {};
      return {
        date: r.date,
        studentId: String(r.studentId),
        registrationNumber: student.registrationNumber || null,
        name: student.name || null,
        status: r.status,
        method: r.method,
        note: r.note || null,
        markedAt: r.updatedAt
      };
    }).sort((a, b) => a.date.localeCompare(b.date) || byName(a, b));

    res.json({
      class: formatClass(cls),
      from: range.from,
      to: range.to,
      count: rows.length,
      summary: countStatuses(records),
      records: rows
    });
  } catch (error) {
    console.error('Attendance history error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/attendance/classes/:classId?date=YYYY-MM-DD - the class list for one day (default today)
router.get('/classes/:classId', requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const cls = await loadClass(req, res);
    if (!cls) return;

    const { day, error } = req.query.date === undefined
      ? { day: sriLankaDay() }
      : readDay(req.query.date, { allowFuture: true });
    if (error) return res.status(400).json({ message: error });

    res.json(await classDay(cls, day));
  } catch (error) {
    console.error('Class attendance error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
