const express = require('express');

const { requireAuth, requireRole } = require('../middleware/auth');
const { getLinkedStudent } = require('./parent');
const { studentReport, studentStats } = require('../utils/attendanceReport');

const router = express.Router();

// GET /api/parent/children/:studentId/attendance?from=&to=&classId= - my child's attendance
// Mounted at /api/parent next to routes/parent.js, with the same "linked child only" check.
// Same reply as GET /api/attendance/me (default the last 30 days, at most 92).
router.get('/children/:studentId/attendance', requireAuth, requireRole('parent'), async (req, res) => {
  try {
    const student = await getLinkedStudent(req, res);
    if (!student) return;

    const report = await studentReport(student._id, req.query);
    if (report.error) return res.status(400).json({ message: report.error });

    res.json({
      student: { id: student.id, registrationNumber: student.registrationNumber },
      ...report
    });
  } catch (error) {
    console.error('Parent attendance error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/parent/children/:studentId/attendance/stats?months= - charts for my child's attendance
// months is 1 to 6 (default 3): from the first day of that many calendar months back, up to today
// (Sri Lanka time). Reply: { student, months, from, to, summary, monthly, classes }.
router.get('/children/:studentId/attendance/stats', requireAuth, requireRole('parent'), async (req, res) => {
  try {
    const student = await getLinkedStudent(req, res);
    if (!student) return;

    const stats = await studentStats(student._id, req.query);
    if (stats.error) return res.status(400).json({ message: stats.error });

    res.json({
      student: { id: student.id, registrationNumber: student.registrationNumber },
      ...stats
    });
  } catch (error) {
    console.error('Parent attendance stats error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
