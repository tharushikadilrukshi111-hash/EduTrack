require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const User = require('./models/User');
const { requireAuth, requireRole } = require('./middleware/auth');
const userRoutes = require('./routes/users');
const studentRoutes = require('./routes/students');
const { router: studentActivationRoutes } = require('./routes/studentActivation');
const qrRoutes = require('./routes/qr');
const classRoutes = require('./routes/classes');
const materialRoutes = require('./routes/materials');
const quizRoutes = require('./routes/quizzes');
const parentManageRoutes = require('./routes/parents');
const parentRoutes = require('./routes/parent');
const adminUserRoutes = require('./routes/adminUsers');

const app = express();

app.use(cors());
app.use(express.json({ limit: '20kb' }));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    database: mongoose.connection.readyState === 1
      ? 'connected'
      : 'disconnected'
  });
});

// Login for student, teacher, parent and admin
app.post('/api/auth/login', async (req, res) => {
  try {
    const { role, identifier, password } = req.body || {};

    if (
      !['student', 'teacher', 'parent', 'admin'].includes(role) ||
      typeof identifier !== 'string' ||
      !identifier.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return res.status(400).json({
        message: 'Role, identifier and password are required.'
      });
    }

    const id = identifier.trim();

    const query = role === 'student'
      ? {
          role,
          $or: [
            { identifier: id.toUpperCase() },
            { email: id.toLowerCase() }
          ]
        }
      : {
          role,
          identifier: id.toLowerCase()
        };

    const user = await User.findOne(query);

    if (!user || (role === 'student' && user.studentActivation && user.studentActivation.status !== 'activated') ||
        !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        message: 'Invalid login details. Please check and try again.'
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        message: 'This account has been deactivated. Please contact the administrator.'
      });
    }

    const token = jwt.sign(
      { sub: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        identifier: user.identifier
      }
    });
  } catch (error) {
    console.error('Login error:', error.message);

    res.status(500).json({
      message: 'Server error. Try again later.'
    });
  }
});

// Verify saved JWT and return authenticated user
app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const subject = req.user?.sub;

    if (
      typeof subject !== 'string' ||
      !/^[a-fA-F0-9]{24}$/.test(subject)
    ) {
      return res.status(401).json({
        message: 'Invalid session.'
      });
    }

    const user = await User.findById(subject)
      .select('name role identifier');

    if (!user || !['student', 'teacher', 'parent', 'admin'].includes(user.role)) {
      return res.status(401).json({
        message: 'Account unavailable. Please sign in again.'
      });
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        identifier: user.identifier
      }
    });
  } catch (error) {
    console.error('Session verification error:', error.message);

    res.status(500).json({
      message: 'Server error. Try again later.'
    });
  }
});

// Protected Teacher Dashboard
app.get(
  '/api/teacher/dashboard',
  requireAuth,
  requireRole('teacher'),
  async (req, res) => {
    try {
      const user = await User.findById(req.user.sub)
        .select('name role identifier');

      if (!user) {
        return res.status(404).json({
          message: 'Teacher account not found.'
        });
      }

      res.json({
        user: {
          id: user.id,
          name: user.name,
          role: user.role,
          identifier: user.identifier
        }
      });
    } catch (error) {
      console.error('Teacher dashboard error:', error.message);

      res.status(500).json({
        message: 'Server error. Try again later.'
      });
    }
  }
);

// User settings (language preference)
app.use('/api/users', userRoutes);
app.use('/api/profile', require('./routes/profile'));

// Student registration and management (teacher only)
app.use('/api/students', studentRoutes);
app.use('/api/student/profile', require('./routes/studentProfile'));
app.use('/api/auth/student-activation', studentActivationRoutes);

// QR code generation and student identification
app.use('/api/qr', qrRoutes);

// Class management and enrolment
app.use('/api/classes', classRoutes);
app.use('/api/attendance', require('./routes/attendance'));

// Quiz management
app.use('/api/quizzes', quizRoutes);

// Learning materials upload and download
app.use('/api/materials', materialRoutes);

// Parent accounts (teacher/admin) and parent read-only APIs
app.use('/api/parents', parentManageRoutes);
app.use('/api/parent', require('./routes/parentAttendance'));
app.use('/api/parent', parentRoutes);

// Admin user account management (admin only)
app.use('/api/admin/users', adminUserRoutes);

// Start backend server
async function start() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters.');
  }

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI missing.');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const port = Number(process.env.PORT || 5000);

  app.listen(port, '0.0.0.0', () => {
    console.log(`EduTrack backend running on port ${port}`);
  });
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});
