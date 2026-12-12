const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const User = require('../models/User');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { requireAuth, requireRole } = require('../middleware/auth');
const { codeDigest } = require('./studentActivation');

const router = express.Router();

// Student management is for teachers and admins (admin: any student)
router.use(requireAuth, requireRole('teacher', 'admin'));

async function nextRegistrationNumber() {
  const year = new Date().getFullYear();

  const counter = await Counter.findOneAndUpdate(
    { _id: `student-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );

  return `EDU-${year}-${String(counter.seq).padStart(4, '0')}`;
}

function validateStudentInput({ name, email, dateOfBirth, phone, password }) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return 'Name is required (maximum 100 characters).';
  }

  if (email !== undefined && email !== '') {
    if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return 'Please provide a valid email address.';
    }
  }

  if (dateOfBirth !== undefined && dateOfBirth !== '') {
    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime()) || dob > new Date()) {
      return 'Date of birth must be a valid date that is not in the future.';
    }
  }

  if (phone !== undefined && phone !== '') {
    if (typeof phone !== 'string' || !/^\+?[0-9]{7,15}$/.test(phone.trim())) {
      return 'Please provide a valid phone number.';
    }
  }

  if (password !== undefined && password !== '') {
    return 'Students set their password during activation.';
  }

  return null;
}

function formatStudent(student, user, viewer) {
  const activation = user?.studentActivation;
  return {
    id: student.id,
    userId: user ? user.id : student.userId,
    name: user ? user.name : undefined,
    email: user ? user.email : undefined,
    registrationNumber: student.registrationNumber,
    dateOfBirth: student.dateOfBirth,
    phone: student.phone,
    activationStatus: activation?.status ?? (user ? 'activated' : undefined),
    canApprove: Boolean(activation && ['pending', 'approved'].includes(activation.status) &&
      (viewer.role === 'admin' || String(activation.teacherId) === viewer.sub))
  };
}

// POST /api/students - register a new student
router.post('/', async (req, res) => {
  let createdUser = null;

  try {
    const body = req.body || {};
    const problem = validateStudentInput(body);

    if (problem) {
      return res.status(400).json({ message: problem });
    }

    const email = body.email ? body.email.trim().toLowerCase() : undefined;

    if (email && (await User.exists({ email }))) {
      return res.status(409).json({
        message: 'A user with this email already exists.'
      });
    }

    const registrationNumber = await nextRegistrationNumber();

    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 12);

    createdUser = await User.create({
      name: body.name.trim(),
      role: 'student',
      identifier: registrationNumber,
      email,
      passwordHash,
      studentActivation: { status: 'pending', teacherId: req.user.sub }
    });

    const student = await Student.create({
      userId: createdUser._id,
      registrationNumber,
      dateOfBirth: body.dateOfBirth || undefined,
      phone: body.phone ? body.phone.trim() : undefined
    });

    res.status(201).json({
      message: 'Student registered successfully.',
      student: formatStudent(student, createdUser, req.user)
    });
  } catch (error) {
    // Roll back the login account if the student profile failed
    if (createdUser) {
      await User.deleteOne({ _id: createdUser._id }).catch(() => {});
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: 'Duplicate registration number or email. Please try again.'
      });
    }

    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }

    console.error('Register student error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/students - list students (optional ?search=)
router.get('/', async (req, res) => {
  try {
    const filter = {};

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.registrationNumber = { $regex: safe, $options: 'i' };
    }

    const students = await Student.find(filter)
      .populate('userId', 'name email studentActivation.status studentActivation.teacherId')
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({
      count: students.length,
      students: students.map(s => ({
        ...formatStudent(s, s.userId, req.user),
        name: s.userId?.name ?? null,
        email: s.userId?.email ?? null
      }))
    });
  } catch (error) {
    console.error('List students error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

router.post('/:id/approval', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ code: 'invalidDetails' });
  try {
    if (!mongoose.isValidObjectId(req.user.sub) || !await User.exists({ _id: req.user.sub, role: req.user.role })) {
      return res.status(403).json({ code: 'unavailable' });
    }
    const student = await Student.findById(req.params.id).select('userId');
    if (!student) return res.status(404).json({ code: 'unavailable' });
    const code = crypto.randomBytes(16).toString('base64url');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const result = await User.updateOne({
      _id: student.userId,
      role: 'student',
      ...(req.user.role === 'admin' ? {} : { 'studentActivation.teacherId': req.user.sub }),
      'studentActivation.status': { $in: ['pending', 'approved'] }
    }, {
      $set: {
        'studentActivation.status': 'approved',
        'studentActivation.codeDigest': codeDigest(code),
        'studentActivation.expiresAt': expiresAt
      }
    });
    if (!result.modifiedCount) return res.status(403).json({ code: 'unavailable' });
    res.set('Cache-Control', 'no-store').json({ code, expiresAt });
  } catch (error) {
    console.error('Approve student failed:', error.name);
    res.status(500).json({ code: 'failed' });
  }
});

// GET /api/students/:id - one student
router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid student id.' });
    }

    const student = await Student.findById(req.params.id)
      .populate('userId', 'name email studentActivation.status studentActivation.teacherId');

    if (!student) {
      return res.status(404).json({ message: 'Student not found.' });
    }

    res.json({ student: formatStudent(student, student.userId, req.user) });
  } catch (error) {
    console.error('Get student error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
