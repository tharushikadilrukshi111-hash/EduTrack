
const express = require('express');
const mongoose = require('mongoose');

const Quiz = require('../models/Quiz');
const Class = require('../models/Class');

const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);


// GET /api/quizzes - Get all quizzes created by the logged-in teacher
router.get('/', requireRole('teacher'), async (req, res) => {
  try {
    const quizzes = await Quiz.find({
      createdBy: req.user.sub
    })
      .populate('classId', 'name subject isActive')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      count: quizzes.length,
      quizzes
    });

  } catch (error) {
    console.error('Get teacher quizzes error:', error.message);

    res.status(500).json({
      message: 'Unable to retrieve quizzes.'
    });
  }
});


// POST /api/quizzes - Create a quiz (teacher only)
router.post('/', requireRole('teacher'), async (req, res) => {
  try {
    const {
      title,
      description,
      classId,
      questions,
      dueDate,
      maxAttempts = 1
    } = req.body || {};

    // Validate title
    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.trim().length > 150
    ) {
      return res.status(400).json({
        message: 'A valid quiz title is required.'
      });
    }

    // Validate class ID
    if (!mongoose.isValidObjectId(classId)) {
      return res.status(400).json({
        message: 'Invalid class ID.'
      });
    }

    // Validate description
    if (
      description !== undefined &&
      (
        typeof description !== 'string' ||
        description.trim().length > 500
      )
    ) {
      return res.status(400).json({
        message: 'Description must not exceed 500 characters.'
      });
    }

    // Validate questions
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({
        message: 'At least one question is required.'
      });
    }

    // Validate maximum attempts
    if (
      !Number.isInteger(maxAttempts) ||
      maxAttempts < 1
    ) {
      return res.status(400).json({
        message: 'Maximum attempts must be a positive whole number.'
      });
    }

    // Validate due date
    let parsedDueDate;

    if (dueDate !== undefined && dueDate !== null && dueDate !== '') {
      parsedDueDate = new Date(dueDate);

      if (
        Number.isNaN(parsedDueDate.getTime()) ||
        parsedDueDate <= new Date()
      ) {
        return res.status(400).json({
          message: 'Due date must be a valid future date.'
        });
      }
    }

    // Verify that the class belongs to this teacher
    const classExists = await Class.findOne({
      _id: classId,
      teacherId: req.user.sub,
      isActive: true
    }).select('_id');

    if (!classExists) {
      return res.status(404).json({
        message: 'Active class not found or you do not own this class.'
      });
    }

    // Validate and normalize each question
    const normalizedQuestions = [];

    for (let i = 0; i < questions.length; i++) {
      const question = questions[i];

      if (
        !question ||
        typeof question.questionText !== 'string' ||
        !question.questionText.trim()
      ) {
        return res.status(400).json({
          message: `Question ${i + 1}: Question text is required.`
        });
      }

      if (!Array.isArray(question.options)) {
        return res.status(400).json({
          message: `Question ${i + 1}: Options must be an array.`
        });
      }

      const options = question.options.map(option =>
        typeof option === 'string' ? option.trim() : ''
      );

      if (
        options.length < 2 ||
        options.some(option => !option)
      ) {
        return res.status(400).json({
          message: `Question ${i + 1}: At least two non-empty options are required.`
        });
      }

      const uniqueOptions = new Set(
        options.map(option => option.toLowerCase())
      );

      if (uniqueOptions.size !== options.length) {
        return res.status(400).json({
          message: `Question ${i + 1}: Duplicate options are not allowed.`
        });
      }

      const correctAnswer =
        typeof question.correctAnswer === 'string'
          ? question.correctAnswer.trim()
          : '';

      if (!options.includes(correctAnswer)) {
        return res.status(400).json({
          message: `Question ${i + 1}: Correct answer must match one of the options.`
        });
      }

      const marks = Number(question.marks);

      if (!Number.isFinite(marks) || marks < 1) {
        return res.status(400).json({
          message: `Question ${i + 1}: Marks must be at least 1.`
        });
      }

      normalizedQuestions.push({
        questionText: question.questionText.trim(),
        options,
        correctAnswer,
        marks
      });
    }

    // Calculate total marks on the server
    const totalMarks = normalizedQuestions.reduce(
      (total, question) => total + question.marks,
      0
    );

    // Create quiz as a draft
    const quiz = await Quiz.create({
      title: title.trim(),
      description: description?.trim() || '',
      classId,
      questions: normalizedQuestions,
      totalMarks,
      createdBy: req.user.sub,
      dueDate: parsedDueDate,
      maxAttempts
    });

    res.status(201).json({
      message: 'Quiz created successfully as a draft.',
      quiz
    });

  } catch (error) {
    if (
      error.name === 'ValidationError' ||
      error.name === 'CastError'
    ) {
      const message = Object.values(error.errors || {})
        .map(item => item.message)
        .join(' ');

      return res.status(400).json({
        message: message || 'Invalid quiz data.'
      });
    }

    console.error('Create quiz error:', error.message);

    res.status(500).json({
      message: 'Server error. Try again later.'
    });
  }
});

 // POST /api/quizzes/:id/publish
 // Publish a quiz created by the logged-in teacher

router.post('/:id/publish', requireRole('teacher'), async (req, res) => {
  try {
    const { id } = req.params;

    // Validate quiz ID
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: 'Invalid quiz ID.'
      });
    }

    // Find quiz belonging to this teacher
    const quiz = await Quiz.findOne({
      _id: id,
      createdBy: req.user.sub
    });

    if (!quiz) {
      return res.status(404).json({
        message: 'Quiz not found or access denied.'
      });
    }

    // Prevent duplicate publishing
    if (quiz.isPublished) {
      return res.status(200).json({
        message: 'Quiz is already published.',
        isPublished: true
      });
    }

    // Verify class ownership and active status
    const classExists = await Class.findOne({
      _id: quiz.classId,
      teacherId: req.user.sub,
      isActive: true
    }).select('_id');

    if (!classExists) {
      return res.status(403).json({
        message: 'You cannot publish a quiz for this class.'
      });
    }

    // Verify due date
    if (quiz.dueDate && quiz.dueDate <= new Date()) {
      return res.status(400).json({
        message: 'Quiz due date has already passed.'
      });
    }

    // Verify questions
    if (!quiz.questions || quiz.questions.length === 0) {
      return res.status(400).json({
        message: 'Quiz must contain at least one question.'
      });
    }

    // Publish quiz
    quiz.isPublished = true;

    await quiz.save();

    return res.status(200).json({
      message: 'Quiz published successfully.',
      quiz: {
        id: quiz._id,
        title: quiz.title,
        isPublished: quiz.isPublished,
        totalMarks: quiz.totalMarks,
        dueDate: quiz.dueDate
      }
    });

  } catch (error) {
    console.error('Publish quiz error:', error.message);

    return res.status(500).json({
      message: 'Unable to publish quiz.'
    });
  }
});

module.exports = router;
