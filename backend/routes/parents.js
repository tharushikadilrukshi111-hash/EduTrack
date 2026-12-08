@'
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const User = require('../models/User');
const Student = require('../models/Student');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Parent account management is for teachers and admins only
router.use(requireAuth, requireRole('teacher', 'admin'));

function generatePassword() {
  return crypto.randomBytes(9).toString('base64url').slice(0, 10);
}

function validateParentInput({ name, email, password }) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return 'Name is required (maximum 100 characters).';
  }

  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) {
    return 'A valid email address is required.';
  }

  if (password !== undefined && password !== '') {
    if (typeof password !== 'string' || password.length < 8) {
      return 'Password must be at least 8 characters.';
    }
  }

  return null;
}

// Returns an array of clean registration numbers, or null if the input is invalid
function normaliseRegNumbers(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) return null;

  const cleaned = [];

  for (const item of value) {
    if (typeof item !== 'string') return null;
    const reg = item.trim().toUpperCase();
    if (reg && !cleaned.includes(reg)) cleaned.push(reg);
  }

  return cleaned;
}

// Finds the students and checks that none is linked to a different parent
async function findLinkableStudents(regNumbers, parentId) {
  if (!regNumbers.length) return { students: [] };

  const students = await Student.find({ registrationNumber: { $in: regNumbers } });
  const found = new Set(students.map(s => s.registrationNumber));
  const missing = regNumbers.filter(reg => !found.has(reg));

  if (missing.length) {
    return { status: 404, error: `Student not found: ${missing.join(', ')}` };
  }

  const taken = students.find(
    s => s.parentId && String(s.parentId) !== String(parentId || '')
  );

  if (taken) {
    return {
      status: 409,
      error: `Student ${taken.registrationNumber} is already linked to another parent.`
    };
  }

  return { students };
}

function formatChildren(students) {
  return students.map(s => ({ id: s.id, registrationNumber: s.registrationNumber }));
}

// POST /api/parents - create a parent account and optionally link students
router.post('/', async (req, res) => {
  let createdUser = null;

  try {
    const body = req.body || {};
    const problem = validateParentInput(body);

    if (problem) {
      return res.status(400).json({ message: problem });
    }

    const regNumbers = normaliseRegNumbers(body.registrationNumbers);

    if (regNumbers === null) {
      return res.status(400).json({
        message: 'registrationNumbers must be a list of up to 10 registration numbers.'
      });
    }

    const email = body.email.trim().toLowerCase();

    if (await User.exists({ $or: [{ email }, { identifier: email }] })) {
      return res.status(409).json({ message: 'A user with this email already exists.' });
    }

    const check = await findLinkableStudents(regNumbers, null);

    if (check.error) {
      return res.status(check.status).json({ message: check.error });
    }

    const generated = !body.password;
    const plainPassword = generated ? generatePassword() : body.password;
    const passwordHash = await bcrypt.hash(plainPassword, 12);

    createdUser = await User.create({
      name: body.name.trim(),
      role: 'parent',
      identifier: email,
      email,
      passwordHash
    });

    if (check.students.length) {
      await Student.updateMany(
        { _id: { $in: check.students.map(s => s._id) } },
        { $set: { parentId: createdUser._id } }
      );
    }

    const response = {
      message: 'Parent account created.',
      parent: { id: createdUser.id, name: createdUser.name, email: createdUser.email },
      children: formatChildren(check.students)
    };

    // Shown only once, when the system generated the password
    if (generated) {
      response.temporaryPassword = plainPassword;
    }

    res.status(201).json(response);
  } catch (error) {
    if (createdUser) {
      await User.deleteOne({ _id: createdUser._id }).catch(() => {});
    }

    if (error.code === 11000) {
      return res.status(409).json({ message: 'A user with this email already exists.' });
    }

    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }

    console.error('Create parent error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/parents - list parents with their children
router.get('/', async (req, res) => {
  try {
    const parents = await User.find({ role: 'parent' })
      .select('name email')
      .sort({ createdAt: -1 })
      .limit(100);

    const students = await Student.find({
      parentId: { $in: parents.map(p => p._id) }
    }).select('parentId registrationNumber');

    res.json({
      count: parents.length,
      parents: parents.map(p => ({
        id: p.id,
        name: p.name,
        email: p.email,
        children: formatChildren(
          students.filter(s => String(s.parentId) === String(p._id))
        )
      }))
    });
  } catch (error) {
    console.error('List parents error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// POST /api/parents/:parentId/children - link another student to a parent
router.post('/:parentId/children', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.parentId)) {
      return res.status(400).json({ message: 'Invalid parent id.' });
    }

    const parent = await User.findOne({ _id: req.params.parentId, role: 'parent' });

    if (!parent) {
      return res.status(404).json({ message: 'Parent not found.' });
    }

    const { registrationNumber } = req.body || {};
    const regNumbers = normaliseRegNumbers([registrationNumber]);

    if (!regNumbers || !regNumbers.length) {
      return res.status(400).json({ message: 'A registrationNumber is required.' });
    }

    const check = await findLinkableStudents(regNumbers, parent._id);

    if (check.error) {
      return res.status(check.status).json({ message: check.error });
    }

    await Student.updateOne(
      { _id: check.students[0]._id },
      { $set: { parentId: parent._id } }
    );

    const children = await Student.find({ parentId: parent._id })
      .select('registrationNumber');

    res.json({ message: 'Student linked.', children: formatChildren(children) });
  } catch (error) {
    console.error('Link child error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// DELETE /api/parents/:parentId/children/:studentId - unlink a student
router.delete('/:parentId/children/:studentId', async (req, res) => {
  try {
    const { parentId, studentId } = req.params;

    if (!mongoose.isValidObjectId(parentId) || !mongoose.isValidObjectId(studentId)) {
      return res.status(400).json({ message: 'Invalid id.' });
    }

    const student = await Student.findOneAndUpdate(
      { _id: studentId, parentId },
      { $set: { parentId: null } },
      { returnDocument: 'after' }
    );

    if (!student) {
      return res.status(404).json({ message: 'Link not found.' });
    }

    const children = await Student.find({ parentId }).select('registrationNumber');

    res.json({ message: 'Student unlinked.', children: formatChildren(children) });
  } catch (error) {
    console.error('Unlink child error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
'@ | Set-Content -Path routes\parents.js -Encoding utf8