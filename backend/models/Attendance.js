const mongoose = require('mongoose');
const { isCalendarDay } = require('../utils/attendanceDates');

const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'];
const ATTENDANCE_METHODS = ['manual', 'qr'];

// One record per student, per class, per day
const attendanceSchema = new mongoose.Schema(
  {
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: [true, 'Class is required']
    },

    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'Student is required']
    },

    // The day only, in Sri Lanka time, as "YYYY-MM-DD"
    date: {
      type: String,
      required: [true, 'Date is required'],
      trim: true,
      validate: {
        validator: isCalendarDay,
        message: 'Date must be a real day in YYYY-MM-DD format'
      }
    },

    status: {
      type: String,
      enum: {
        values: ATTENDANCE_STATUSES,
        message: 'Status must be present, absent, late or excused'
      },
      required: [true, 'Status is required']
    },

    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Marked by is required']
    },

    method: {
      type: String,
      enum: {
        values: ATTENDANCE_METHODS,
        message: 'Method must be manual or qr'
      },
      default: 'manual'
    },

    note: {
      type: String,
      trim: true,
      maxlength: [200, 'Note cannot be longer than 200 characters']
    }
  },
  {
    timestamps: true
  }
);

attendanceSchema.index({ classId: 1, studentId: 1, date: 1 }, { unique: true });
// A student's own history (and a parent's view of it), newest first
attendanceSchema.index({ studentId: 1, date: -1 });

const Attendance = mongoose.model('Attendance', attendanceSchema);

module.exports = Attendance;
module.exports.ATTENDANCE_STATUSES = ATTENDANCE_STATUSES;
module.exports.ATTENDANCE_METHODS = ATTENDANCE_METHODS;
