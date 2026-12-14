// Demo attendance for one student, so the parent Attendance tab has something to show
// before the teacher attendance screen is built.
//
// Usage (from the backend folder):
//   node scripts/seed-demo-attendance.js <registrationNumber> [days]
//   npm run seed:attendance -- <registrationNumber> [days]
//
// days is 1 to 92 (default 60). For every active class the student is enrolled in, it marks
// each weekday (Monday to Friday) of the last `days` days up to today, in Sri Lanka time.
// Records are upserted on classId + studentId + date, so running it again creates no duplicates.
// Note: a day that already has a mark for that class is overwritten with the demo status.
const crypto = require('crypto');
const mongoose = require('mongoose');

const Student = require('../models/Student');
const Class = require('../models/Class');
const Attendance = require('../models/Attendance');
const { sriLankaDay } = require('../utils/attendanceDates');
const { MAX_RANGE_DAYS } = require('../utils/attendanceReport');

const DEFAULT_DAYS = 60;
const DAY = 86400000;
const USAGE = 'Usage: node scripts/seed-demo-attendance.js <registrationNumber> [days]  (days 1 to 92, default 60)';

// Reads the command line arguments. Returns { registrationNumber, days } or { error }.
function parseArgs(args) {
  const [registration, daysText] = args;
  const registrationNumber = typeof registration === 'string' ? registration.trim().toUpperCase() : '';
  if (!registrationNumber) return { error: USAGE };

  if (daysText === undefined) return { registrationNumber, days: DEFAULT_DAYS };
  const days = /^\d+$/.test(daysText) ? Number(daysText) : NaN;
  if (!(days >= 1 && days <= MAX_RANGE_DAYS)) {
    return { error: `days must be a whole number from 1 to ${MAX_RANGE_DAYS}.\n${USAGE}` };
  }
  return { registrationNumber, days };
}

// The weekdays (Monday to Friday) of the last `days` days up to today in Sri Lanka, oldest first
function weekdaysBack(days, now = new Date()) {
  const list = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const day = sriLankaDay(new Date(now.getTime() - back * DAY));
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) list.push(day);
  }
  return list;
}

// A realistic status for one student, class and day: about 80% present, 10% late,
// 7% absent and 3% excused. It comes from a hash, so running the script again gives the same mix.
function demoStatus(studentId, classId, day) {
  const hash = crypto.createHash('sha256').update(`${studentId}|${classId}|${day}`).digest();
  const roll = hash.readUInt32BE(0) / 0x100000000;
  if (roll < 0.80) return 'present';
  if (roll < 0.90) return 'late';
  if (roll < 0.97) return 'absent';
  return 'excused';
}

// The bulkWrite upserts: one per class and weekday, marked by the class teacher
function buildOperations(studentId, classes, days) {
  return classes.flatMap(cls => days.map(day => ({
    updateOne: {
      filter: { classId: cls._id, studentId, date: day },
      update: {
        $set: { status: demoStatus(String(studentId), String(cls._id), day), markedBy: cls.teacherId, method: 'manual' },
        $unset: { note: '' }
      },
      upsert: true
    }
  })));
}

// Marks the demo attendance (the database must already be connected).
// Returns { error } without changing anything, or a summary.
async function seedDemoAttendance({ registrationNumber, days }, { now = new Date() } = {}) {
  const student = await Student.findOne({ registrationNumber }).select('_id registrationNumber');
  if (!student) {
    return { error: `No student with registration number ${registrationNumber}. Nothing was changed.` };
  }

  const classes = await Class.find({ studentIds: student._id, isActive: true }).select('_id name teacherId');
  if (classes.length === 0) {
    return { error: `${registrationNumber} is not enrolled in any active class. Nothing was changed.` };
  }

  const weekdays = weekdaysBack(days, now);
  const operations = buildOperations(student._id, classes, weekdays);
  const result = operations.length ? await Attendance.bulkWrite(operations, { ordered: false }) : null;
  const created = result ? result.upsertedCount : 0;
  const updated = result ? result.modifiedCount : 0;

  return {
    registrationNumber,
    classes: classes.map(cls => cls.name),
    from: weekdays[0] || null,
    to: weekdays[weekdays.length - 1] || null,
    weekdays: weekdays.length,
    records: operations.length,
    created,
    updated,
    unchanged: operations.length - created - updated
  };
}

function summaryText(summary) {
  return [
    `Demo attendance for ${summary.registrationNumber}`,
    `Classes (${summary.classes.length}): ${summary.classes.join(', ')}`,
    `Weekdays: ${summary.weekdays}${summary.from ? ` (${summary.from} to ${summary.to}, Sri Lanka time)` : ''}`,
    `Records: ${summary.records} - created ${summary.created}, updated ${summary.updated}, unchanged ${summary.unchanged}`
  ].join('\n');
}

// Runs the script: returns the exit code. connect and log can be replaced in tests.
async function main(args, {
  log = console.log,
  logError = console.error,
  loadEnv = () => require('dotenv').config(),
  connect = uri => mongoose.connect(uri),
  disconnect = () => mongoose.disconnect(),
  now = new Date()
} = {}) {
  const options = parseArgs(args);
  if (options.error) {
    logError(options.error);
    return 1;
  }

  loadEnv();
  if (!process.env.MONGODB_URI) {
    logError('MONGODB_URI is not set. Check the backend .env file.');
    return 1;
  }

  await connect(process.env.MONGODB_URI);
  try {
    const summary = await seedDemoAttendance(options, { now });
    if (summary.error) {
      logError(summary.error);
      return 1;
    }
    log(summaryText(summary));
    return 0;
  } finally {
    await disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then(code => { process.exitCode = code; })
    .catch(async error => {
      console.error(error.message);
      await mongoose.disconnect().catch(() => {});
      process.exitCode = 1;
    });
}

module.exports = { DEFAULT_DAYS, parseArgs, weekdaysBack, demoStatus, buildOperations, seedDemoAttendance, summaryText, main };
