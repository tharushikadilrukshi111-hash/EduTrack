const mongoose = require('mongoose');

const PHOTO_TYPES = ['image/jpeg', 'image/png'];

// A user's profile photo, kept apart from User so normal user reads stay small.
// One photo per user; uploading again replaces it.
const profilePhotoSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User is required'],
      unique: true
    },

    data: {
      type: Buffer,
      required: [true, 'Photo data is required']
    },

    contentType: {
      type: String,
      enum: {
        values: PHOTO_TYPES,
        message: 'Photo must be a JPEG or PNG image'
      },
      required: [true, 'Photo type is required']
    }
  },
  {
    timestamps: { createdAt: false, updatedAt: true }
  }
);

const ProfilePhoto = mongoose.model('ProfilePhoto', profilePhotoSchema);

module.exports = ProfilePhoto;
module.exports.PHOTO_TYPES = PHOTO_TYPES;
