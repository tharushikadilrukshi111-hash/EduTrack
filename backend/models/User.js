
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: 100
    },

    role: {
      type: String,
      enum: ['student', 'teacher', 'parent', 'admin'],
      required: [true, 'User role is required']
    },

    identifier: {
      type: String,
      required: [true, 'Login identifier is required'],
      unique: true,
      trim: true
    },

    email: {
      type: String,
      lowercase: true,
      trim: true,
      sparse: true,
      unique: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address']
    },

    // Optional contact number, same rule as Student.phone (set from /api/profile)
    phone: {
      type: String,
      trim: true,
      match: [/^\+?[0-9]{7,15}$/, 'Please provide a valid phone number']
    },

       passwordHash: {
      type: String,
      required: [true, 'Password hash is required']
    },

    studentActivation: {
      type: new mongoose.Schema({
        teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        status: { type: String, enum: ['pending', 'approved', 'activated'], required: true },
        codeDigest: { type: String, select: false },
        expiresAt: Date
      }, { _id: false }),
      default: undefined
    },

    language: {
      type: String,
      enum: {
        values: ['en', 'si'],
        message: 'Language must be "en" or "si"'
      },
      default: 'en'
    },

    // Deactivated accounts keep their data but cannot sign in
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('User', userSchema);
