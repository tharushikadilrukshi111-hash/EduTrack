const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const multer = require('multer');

const User = require('../models/User');
const Student = require('../models/Student');
const ProfilePhoto = require('../models/ProfilePhoto');
const { requireAuth } = require('../middleware/auth');
// The same name and password rules as admin user management
const { checkName, checkPassword } = require('./adminUsers').checks;

const router = express.Router();

// Every profile route is for the signed-in user (any role)
router.use(requireAuth);

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const EDITABLE_FIELDS = ['name', 'phone'];

// The first bytes of a file tell its real type, whatever its name or label says
function photoType(buffer) {
  if (!buffer || buffer.length < 8) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, i) => buffer[i] === byte)) return 'image/png';
  return null;
}

// Kept in memory (at most 2 MB), checked, then saved in ProfilePhoto
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1 }
});

function handlePhotoUpload(req, res, next) {
  upload.single('photo')(req, res, error => {
    if (!error) return next();

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Photo is too large. Maximum size is 2 MB.' });
    }

    if (error instanceof multer.MulterError) {
      return res.status(400).json({ message: 'Send one photo in the "photo" field.' });
    }

    console.error('Photo upload error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  });
}

async function buildProfile(userId) {
  const user = await User.findById(userId).select('name email phone role createdAt');
  if (!user) return null;

  const photo = await ProfilePhoto.findOne({ userId }).select('updatedAt');

  const profile = {
    id: user.id,
    name: user.name,
    email: user.email || null,
    phone: user.phone || null,
    role: user.role,
    createdAt: user.createdAt,
    hasPhoto: Boolean(photo),
    photoUpdatedAt: photo ? photo.updatedAt : null
  };

  // Parents also see the children linked to them
  if (user.role === 'parent') {
    const children = await Student.find({ parentId: userId })
      .select('registrationNumber userId')
      .populate('userId', 'name')
      .sort({ registrationNumber: 1 });

    profile.children = children.map(s => ({
      id: s.id,
      name: s.userId && s.userId.name ? s.userId.name : null,
      registrationNumber: s.registrationNumber
    }));
  }

  return profile;
}

// GET /api/profile - my profile
router.get('/', async (req, res) => {
  try {
    const profile = await buildProfile(req.user.sub);

    if (!profile) {
      return res.status(404).json({ message: 'User not found.' });
    }

    res.json({ profile });
  } catch (error) {
    console.error('Get profile error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// PATCH /api/profile - change my name and/or phone (an empty phone removes it)
router.patch('/', async (req, res) => {
  try {
    const body = req.body || {};
    const others = Object.keys(body).filter(key => !EDITABLE_FIELDS.includes(key));

    if (others.length) {
      return res.status(400).json({ message: 'Only name and phone can be changed here.' });
    }
    if (body.name === undefined && body.phone === undefined) {
      return res.status(400).json({ message: 'Provide a name or phone to update.' });
    }

    const update = { $set: {}, $unset: {} };

    if (body.name !== undefined) {
      const problem = checkName(body.name);
      if (problem) return res.status(400).json({ message: problem });
      update.$set.name = body.name.trim();
    }

    if (body.phone !== undefined) {
      if (body.phone === null || body.phone === '') {
        update.$unset.phone = '';
      } else if (typeof body.phone !== 'string' || !PHONE_PATTERN.test(body.phone.trim())) {
        return res.status(400).json({ message: 'Please provide a valid phone number.' });
      } else {
        update.$set.phone = body.phone.trim();
      }
    }

    // MongoDB refuses an empty $set or $unset, so leave out the one not used
    for (const op of ['$set', '$unset']) if (!Object.keys(update[op]).length) delete update[op];

    const user = await User.findByIdAndUpdate(req.user.sub, update, { runValidators: true, returnDocument: 'after' })
      .select('_id');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    res.json({ message: 'Profile updated.', profile: await buildProfile(req.user.sub) });
  } catch (error) {
    console.error('Update profile error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// PUT /api/profile/photo - upload or replace my photo (multipart field "photo", JPEG or PNG, max 2 MB)
router.put('/photo', handlePhotoUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Send one photo in the "photo" field.' });
    }

    const contentType = photoType(req.file.buffer);
    if (!contentType) {
      return res.status(400).json({ message: 'Photo must be a JPEG or PNG image.' });
    }

    const photo = await ProfilePhoto.findOneAndUpdate(
      { userId: req.user.sub },
      { $set: { data: req.file.buffer, contentType } },
      { upsert: true, runValidators: true, returnDocument: 'after' }
    ).select('updatedAt');

    res.json({ message: 'Photo saved.', hasPhoto: true, photoUpdatedAt: photo.updatedAt });
  } catch (error) {
    console.error('Save photo error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// DELETE /api/profile/photo - remove my photo
router.delete('/photo', async (req, res) => {
  try {
    const result = await ProfilePhoto.deleteOne({ userId: req.user.sub });
    res.json({ message: 'Photo removed.', removed: result.deletedCount > 0, hasPhoto: false });
  } catch (error) {
    console.error('Remove photo error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// GET /api/profile/photo/:userId - the photo itself, for its owner or an admin
router.get('/photo/:userId', async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: 'Invalid user id.' });
    }
    if (userId !== req.user.sub && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied' });
    }

    const photo = await ProfilePhoto.findOne({ userId }).select('data contentType updatedAt');

    if (!photo) {
      return res.status(404).json({ message: 'No photo.' });
    }

    res.set({
      'Content-Type': photo.contentType,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Last-Modified': new Date(photo.updatedAt).toUTCString()
    });
    res.send(photo.data);
  } catch (error) {
    console.error('Get photo error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

// POST /api/profile/password - change my password (EDU-72)
// Body: { currentPassword, newPassword }. A wrong current password changes nothing.
router.post('/password', async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ message: 'Enter your current password.' });
    }

    const problem = checkPassword(newPassword);
    if (problem) return res.status(400).json({ message: problem });

    const user = await User.findById(req.user.sub).select('passwordHash');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    if (newPassword === currentPassword || await bcrypt.compare(newPassword, user.passwordHash)) {
      return res.status(400).json({ message: 'New password must be different from the current password.' });
    }

    await User.updateOne({ _id: user._id }, { $set: { passwordHash: await bcrypt.hash(newPassword, 12) } });

    res.json({ message: 'Password changed.' });
  } catch (error) {
    console.error('Change password error:', error.message);
    res.status(500).json({ message: 'Server error. Try again later.' });
  }
});

module.exports = router;
module.exports.photoType = photoType;
