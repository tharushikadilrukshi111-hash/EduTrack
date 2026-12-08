@'
const express = require('express');
const mongoose = require('mongoose');

const Student = require('../models/Student');
const Result = require('../models/Result');
const Payment = require('../models/Payment');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Everything here is for logged-in parents and is read-only
router.use(requireAuth, requireRole('parent'));

// A parent can only open students who are linked to them
async function getLinkedStudent(req, res) {
  const { studentId } = req.params;

  if (!mongoose.isValidObjectId(studentId)) {
    res.status(400).json({ message: 'Invalid student id.' });
    return null;
  }

  const student = await Student.findOne({ _id: studentId, parentId: req.user.sub });

  if (!student) {
    res.status(403).json({ message: 'Access denied' });
    return null;
  }

  return student;
}

const round1 = n => Math.round(n * 10) / 10;
const round2 = n => Math.round(n * 100) / 100;

// GET /api/parent/children - my children
router.get('/children', async (req, res) => {
  try {
    const children = await Student.find({ parentId: req.user.sub })
      .populate('userId', 'name email')
      .sort({ registrationNumber: 1 });

    res.json({
      count: children.length,
      children: children.map(s => ({
        id: s.id,
        name: s.userId ? s.userId.name : null,
        email: s.userId ? s.userId.email : null,
        registrationNumber: s.registrationNumber,
        dateOfBirth: s.dateOfBirth
      }))
    });
  } catch (error) {
    console.error('Parent children error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/parent/children/:studentId/results - quiz marks of my child
router.get('/children/:studentId/results', async (req, res) => {
  try {
    const student = await getLinkedStudent(req, res);
    if (!student) return;

    const results = await Result.find({ studentId: student._id })
      .populate('quizId', 'title')
      .sort({ submittedAt: -1 })
      .limit(100);

    const items = results.map(r => ({
      id: r.id,
      quizId: r.quizId ? r.quizId.id : null,
      quizTitle: r.quizId ? r.quizId.title : null,
      score: r.score,
      totalMarks: r.totalMarks,
      percentage: round1((r.score / r.totalMarks) * 100),
      submittedAt: r.submittedAt
    }));

    const averagePercentage = items.length
      ? round1(items.reduce((sum, i) => sum + i.percentage, 0) / items.length)
      : null;

    res.json({
      student: { id: student.id, registrationNumber: student.registrationNumber },
      count: items.length,
      averagePercentage,
      results: items
    });
  } catch (error) {
    console.error('Parent results error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/parent/children/:studentId/payments - payment status of my child
router.get('/children/:studentId/payments', async (req, res) => {
  try {
    const student = await getLinkedStudent(req, res);
    if (!student) return;

    const payments = await Payment.find({ studentId: student._id })
      .populate('classId', 'name subject')
      .sort({ paymentDate: -1 })
      .limit(100);

    const items = payments.map(p => ({
      id: p.id,
      className: p.classId ? p.classId.name : null,
      subject: p.classId ? p.classId.subject : null,
      amount: p.amount,
      status: p.status,
      paymentMethod: p.paymentMethod,
      paymentDate: p.paymentDate
    }));

    const totalPaid = items
      .filter(i => i.status === 'completed')
      .reduce((sum, i) => sum + i.amount, 0);

    res.json({
      student: { id: student.id, registrationNumber: student.registrationNumber },
      count: items.length,
      totalPaid: round2(totalPaid),
      pendingCount: items.filter(i => i.status === 'pending').length,
      payments: items
    });
  } catch (error) {
    console.error('Parent payments error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
'@ | Set-Content -Path routes\parent.js -Encoding utf8