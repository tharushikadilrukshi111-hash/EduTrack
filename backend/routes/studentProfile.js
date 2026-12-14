const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const User = require('../models/User');
const Student = require('../models/Student');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
const maxPhotoBytes = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxPhotoBytes + 1, fields: 0, files: 1, parts: 2 }
}).single('photo');
const photoTypes = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function fail(res, status, code) {
  return res.status(status).json({ code });
}

router.use(requireAuth, requireRole('student'), async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const [user, student] = await Promise.all([
    User.findOne({ _id: req.user.sub, role: 'student', isActive: { $ne: false } })
      .select('name email role isActive studentActivation.status'),
    Student.findOne({ userId: req.user.sub }).select('registrationNumber phone +profilePhoto')
  ]);
  if (!user || (user.studentActivation && user.studentActivation.status !== 'activated')) {
    return fail(res, 403, 'accessDenied');
  }
  if (!student) return fail(res, 404, 'profileMissing');
  req.profileUser = user;
  req.profileStudent = student;
  next();
});

function sendProfile(req, res) {
  const user = req.profileUser;
  const student = req.profileStudent;
  res.json({
    name: user.name,
    role: user.role,
    email: user.email,
    registrationNumber: student.registrationNumber,
    phone: student.phone,
    status: user.isActive === true ? 'active' : undefined,
    photo: student.profilePhoto
      ? `data:image/jpeg;base64,${student.profilePhoto.toString('base64')}`
      : null
  });
}

router.get('/', sendProfile);

router.patch('/', async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !Object.keys(body).length || Object.keys(body).some(key => key !== 'name' && key !== 'phone')) {
    return fail(res, 400, 'invalidFields');
  }
  const { name, phone } = body;
  if ('name' in body && (typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
      /[\u0000-\u001f\u007f]/.test(name.trim()))) return fail(res, 400, 'invalidName');
  if ('phone' in body && (typeof phone !== 'string' ||
      (phone.trim() && !/^\+?[0-9]{7,15}$/.test(phone.trim())))) return fail(res, 400, 'invalidPhone');

  const user = req.profileUser;
  const student = req.profileStudent;
  const nextPhone = phone?.trim() || undefined;
  const phoneChanged = 'phone' in body && nextPhone !== student.phone;
  const studentFilter = { _id: student._id, userId: req.user.sub };
  const phoneUpdate = value => value === undefined ? { $unset: { phone: 1 } } : { $set: { phone: value } };
  let phoneWrite;
  if (phoneChanged) {
    phoneWrite = await Student.findOneAndUpdate(
      { ...studentFilter, phone: student.phone ?? null }, phoneUpdate(nextPhone),
      { runValidators: true, returnDocument: 'after' }
    );
    if (!phoneWrite) return fail(res, 409, 'profileConflict');
  }
  let conflict = false;
  try {
    if ('name' in body && name.trim() !== user.name) {
      const result = await User.updateOne(
        { _id: req.user.sub, role: 'student', isActive: { $ne: false }, name: user.name },
        { $set: { name: name.trim() } },
        { runValidators: true }
      );
      conflict = !result.matchedCount;
      if (!conflict) user.name = name.trim();
    }
    if (phoneChanged && !conflict) student.phone = nextPhone;
  } finally {
    // Standalone MongoDB has no multi-document transactions. Restore a phone
    // write after a failed name update unless a newer write took precedence.
    if (phoneWrite && student.phone !== nextPhone) {
      await Student.updateOne(
        { ...studentFilter, phone: nextPhone ?? null, updatedAt: phoneWrite.updatedAt },
        phoneUpdate(student.phone)
      );
    }
  }
  if (conflict) return fail(res, 409, 'profileConflict');
  sendProfile(req, res);
});

router.put('/photo', (req, res, next) => {
  if (!req.is('multipart/form-data')) return fail(res, 415, 'photoUploadInvalid');
  upload(req, res, error => {
    if (error?.code === 'LIMIT_FILE_SIZE' || req.file?.size > maxPhotoBytes) {
      return fail(res, 413, 'photoTooLarge');
    }
    if (error || !req.file) return fail(res, 400, 'photoUploadInvalid');
    next();
  });
}, async (req, res) => {
  let photo;
  try {
    const image = sharp(req.file.buffer, { limitInputPixels: 40_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    const expectedType = photoTypes[format];
    if (!expectedType || pages > 1 ||
        ![expectedType, 'application/octet-stream'].includes(req.file.mimetype)) {
      return fail(res, 400, 'invalidPhoto');
    }
    photo = await image.rotate().resize(512, 512, { fit: 'cover', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return fail(res, 400, 'invalidPhoto');
  }
  const result = await Student.updateOne(
    { _id: req.profileStudent._id, userId: req.user.sub }, { $set: { profilePhoto: photo } }
  );
  if (!result.matchedCount) return fail(res, 404, 'profileMissing');
  req.profileStudent.profilePhoto = photo;
  sendProfile(req, res);
});

router.delete('/photo', async (req, res) => {
  const result = await Student.updateOne(
    { _id: req.profileStudent._id, userId: req.user.sub }, { $unset: { profilePhoto: 1 } }
  );
  if (!result.matchedCount) return fail(res, 404, 'profileMissing');
  req.profileStudent.profilePhoto = undefined;
  sendProfile(req, res);
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  return fail(res, 500, 'requestFailed');
});

module.exports = router;
