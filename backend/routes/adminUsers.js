const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const User = require('../models/User');
const { recentMonths, statsPipeline, buildUserStats } = require('../utils/userStats');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

const ROLES = ['student', 'teacher', 'parent', 'admin'];
// Students are registered at POST /api/students, which also creates their profile
const CREATABLE_ROLES = ['teacher', 'parent', 'admin'];
const PAGE_SIZE = 50;

router.use(requireAuth, requireRole('admin'));

function generatePassword() {
  return crypto.randomBytes(9).toString('base64url').slice(0, 10);
}

function checkName(name) {
  return typeof name === 'string' && name.trim() && name.trim().length <= 100
    ? null
    : 'Name is required (maximum 100 characters).';
}

function checkEmail(email) {
  return typeof email === 'string' && /^\S+@\S+\.\S+$/.test(email.trim())
    ? null
    : 'A valid email address is required.';
}

function checkPassword(password) {
  return typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72
    ? null
    : 'Password must be 8 to 72 characters.';
}

function formatUser(user) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    identifier: user.identifier,
    email: user.email,
    isActive: user.isActive !== false,
    createdAt: user.createdAt
  };
}

// Sends the error response and returns null when the user cannot be loaded
async function loadUser(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ message: 'Invalid user id.' });
    return null;
  }

  const user = await User.findById(req.params.id);

  if (!user) {
    res.status(404).json({ message: 'User not found.' });
    return null;
  }

  return user;
}

function handleError(res, label, error) {
  if (error.code === 11000) {
    return res.status(409).json({ message: 'A user with this email already exists.' });
  }

  if (error.name === 'ValidationError') {
    return res.status(400).json({ message: error.message });
  }

  console.error(`${label} error:`, error.message);
  return res.status(500).json({ message: 'Server error. Try again later.' });
}

// GET /api/admin/users?role=&active=&search=&page= - list users
router.get('/', async (req, res) => {
  try {
    const { role, active, search } = req.query;
    const filter = {};

    if (role !== undefined) {
      if (!ROLES.includes(role)) {
        return res.status(400).json({ message: 'Invalid role filter.' });
      }
      filter.role = role;
    }

    // $ne also matches older accounts saved before isActive existed
    if (active === 'true') filter.isActive = { $ne: false };
    if (active === 'false') filter.isActive = false;

    if (typeof search === 'string' && search.trim()) {
      const safe = search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = { $regex: safe, $options: 'i' };
      filter.$or = [{ name: match }, { email: match }, { identifier: match }];
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
    ]);

    res.json({
      total,
      page,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      count: users.length,
      users: users.map(formatUser)
    });
  } catch (error) {
    handleError(res, 'List users', error);
  }
});

// GET /api/admin/users/stats - numbers for the dashboard charts.
// Registered before /:id, otherwise "stats" would be read as a user id.
router.get('/stats', async (req, res) => {
  try {
    const { months, since } = recentMonths();
    const [facet] = await User.aggregate(statsPipeline(since));
    res.json(buildUserStats(facet, months));
  } catch (error) {
    handleError(res, 'User stats', error);
  }
});

// GET /api/admin/users/:id - one user
router.get('/:id', async (req, res) => {
  try {
    const user = await loadUser(req, res);
    if (user) res.json({ user: formatUser(user) });
  } catch (error) {
    handleError(res, 'Get user', error);
  }
});

// POST /api/admin/users - create a teacher, parent or admin
router.post('/', async (req, res) => {
  try {
    const { name, email, role, password } = req.body || {};

    if (!CREATABLE_ROLES.includes(role)) {
      return res.status(400).json({
        message: 'Role must be teacher, parent or admin. Register students from the student screen.'
      });
    }

    const generated = password === undefined || password === '';
    const problem = checkName(name) || checkEmail(email) ||
      (generated ? null : checkPassword(password));

    if (problem) {
      return res.status(400).json({ message: problem });
    }

    const cleanEmail = email.trim().toLowerCase();

    if (await User.exists({ $or: [{ email: cleanEmail }, { identifier: cleanEmail }] })) {
      return res.status(409).json({ message: 'A user with this email already exists.' });
    }

    const plainPassword = generated ? generatePassword() : password;

    const user = await User.create({
      name: name.trim(),
      role,
      identifier: cleanEmail,
      email: cleanEmail,
      passwordHash: await bcrypt.hash(plainPassword, 12)
    });

    const response = { message: 'User created.', user: formatUser(user) };
    // Shown only once, when the system generated the password
    if (generated) response.temporaryPassword = plainPassword;

    res.status(201).json(response);
  } catch (error) {
    handleError(res, 'Create user', error);
  }
});

// PATCH /api/admin/users/:id - edit name, email or password (roles belong to EDU-85)
router.patch('/:id', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    if (name === undefined && email === undefined && password === undefined) {
      return res.status(400).json({ message: 'Provide a name, email or password to update.' });
    }

    const problem =
      (name === undefined ? null : checkName(name)) ||
      (email === undefined ? null : checkEmail(email)) ||
      (password === undefined ? null : checkPassword(password));

    if (problem) {
      return res.status(400).json({ message: problem });
    }

    const user = await loadUser(req, res);
    if (!user) return;

    if (name !== undefined) user.name = name.trim();

    if (email !== undefined) {
      const cleanEmail = email.trim().toLowerCase();
      const taken = await User.exists({
        _id: { $ne: user._id },
        $or: [{ email: cleanEmail }, { identifier: cleanEmail }]
      });

      if (taken) {
        return res.status(409).json({ message: 'A user with this email already exists.' });
      }

      user.email = cleanEmail;
      // Students sign in with their registration number, everyone else with their email
      if (user.role !== 'student') user.identifier = cleanEmail;
    }

    if (password !== undefined) user.passwordHash = await bcrypt.hash(password, 12);

    await user.save();

    res.json({ message: 'User updated.', user: formatUser(user) });
  } catch (error) {
    handleError(res, 'Update user', error);
  }
});

// PATCH /api/admin/users/:id/status - deactivate or reactivate
router.patch('/:id/status', async (req, res) => {
  try {
    const { isActive } = req.body || {};

    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive must be true or false.' });
    }

    const user = await loadUser(req, res);
    if (!user) return;

    // Also guarantees that at least one active admin always remains
    if (!isActive && user.id === req.user.sub) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }

    user.isActive = isActive;
    await user.save();

    res.json({
      message: isActive ? 'User reactivated.' : 'User deactivated.',
      user: formatUser(user)
    });
  } catch (error) {
    handleError(res, 'Update status', error);
  }
});

module.exports = router;
module.exports.checks = { checkName, checkPassword };
