const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const router = express.Router();
const codeDigest = (code) => crypto.createHash('sha256').update(code).digest('hex');

router.post('/', async (req, res) => {
  const { registrationNumber, code, password } = req.body || {};
  if (typeof registrationNumber !== 'string' || !/^EDU-\d{4}-\d{4,}$/i.test(registrationNumber.trim()) ||
      registrationNumber.length > 40 || typeof code !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(code.trim()) ||
      code.length > 64 || typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ code: 'invalidDetails' });
  }

  const filter = {
    identifier: registrationNumber.trim().toUpperCase(),
    role: 'student',
    'studentActivation.status': 'approved',
    'studentActivation.codeDigest': codeDigest(code.trim()),
    'studentActivation.expiresAt': { $gt: new Date() }
  };
  try {
    // Verify the high-entropy secret before spending CPU on password hashing.
    if (!await User.exists(filter)) return res.status(403).json({ code: 'unavailable' });
    const passwordHash = await bcrypt.hash(password, 12);
    filter['studentActivation.expiresAt'] = { $gt: new Date() };
    const result = await User.updateOne(filter, {
      $set: { passwordHash, 'studentActivation.status': 'activated' },
      $unset: { 'studentActivation.codeDigest': '', 'studentActivation.expiresAt': '' }
    });
    if (!result.modifiedCount) return res.status(403).json({ code: 'unavailable' });
    return res.json({ code: 'activated' });
  } catch (error) {
    console.error('Student activation failed:', error.name);
    return res.status(500).json({ code: 'failed' });
  }
});

module.exports = { router, codeDigest };
