// Student QR codes: build and check the signed payload, and find the student
// it belongs to. Shared by routes/qr.js (identify) and routes/attendance.js (QR marking).
const crypto = require('crypto');

const Student = require('../models/Student');

const PREFIX = 'EDUTRACK';

// Signature stops people from forging a QR from a guessed registration number
function sign(registrationNumber) {
  return crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(registrationNumber)
    .digest('hex')
    .slice(0, 16);
}

function buildPayload(registrationNumber) {
  return `${PREFIX}:${registrationNumber}:${sign(registrationNumber)}`;
}

// Returns the registration number if the payload is valid, otherwise null
function parsePayload(payload) {
  if (typeof payload !== 'string') return null;

  const parts = payload.trim().split(':');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;

  const [, registrationNumber, signature] = parts;
  const expected = Buffer.from(sign(registrationNumber));
  const given = Buffer.from(signature);

  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return null;
  }

  return registrationNumber;
}

// Finds a student from { qrPayload } or a typed { registrationNumber }.
// Returns { student } (with the user's name and email), or { status, message } to send back.
async function identifyStudent({ qrPayload, registrationNumber } = {}) {
  let regNo = null;

  if (qrPayload !== undefined) {
    regNo = parsePayload(qrPayload);

    if (!regNo) {
      return { status: 400, message: 'Invalid or tampered QR code.' };
    }
  } else if (typeof registrationNumber === 'string' && registrationNumber.trim()) {
    regNo = registrationNumber.trim().toUpperCase();
  } else {
    return { status: 400, message: 'Provide qrPayload or registrationNumber.' };
  }

  const student = await Student.findOne({ registrationNumber: regNo })
    .populate('userId', 'name email');

  if (!student) {
    return { status: 404, message: 'Student not found.' };
  }

  return { student };
}

module.exports = { buildPayload, parsePayload, identifyStudent };
