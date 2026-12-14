
const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },

    selectedAnswer: {
      type: String,
      trim: true
    },

    isCorrect: {
      type: Boolean,
      default: false
    },

    marksAwarded: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true
    },

    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      required: true
    },

attemptNumber: {
  type: Number,
  required: true,
  default: 1,
  min: 1,
  validate: {
    validator: Number.isInteger,
    message: 'Attempt number must be a whole number'
  }
},

    answers: {
      type: [answerSchema],
      default: []
    },

    score: {
  type: Number,
  required: true,
  min: 0,
  validate: {
    validator: function (value) {
      return value <= this.totalMarks;
    },
    message: 'Score cannot exceed total marks'
  }
},

totalMarks: {
  type: Number,
  required: true,
  min: 1
},

// Teacher approval status
approvalStatus: {
  type: String,
  enum: ['pending', 'approved'],
  default: 'pending'
},

// Teacher who approved the result
approvedBy: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'User',
  default: null
},

// Approval date
approvedAt: {
  type: Date,
  default: null
},

    submittedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

resultSchema.index({ studentId: 1, submittedAt: -1 });
resultSchema.index({ quizId: 1 });
resultSchema.index({ studentId: 1, quizId: 1, submittedAt: -1 });
resultSchema.index(
  { quizId: 1, studentId: 1, attemptNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      attemptNumber: { $exists: true }
    }
  }
);
resultSchema.index({ quizId: 1, approvalStatus: 1 });
module.exports = mongoose.model('Result', resultSchema);
