
const express = require('express');
const mongoose = require('mongoose');

const Quiz = require('../models/Quiz');
const Class = require('../models/Class');
const Student = require('../models/Student');
const Result = require('../models/Result');

const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);


// GET /api/quizzes/student
// Get published quizzes for the logged-in student's active classes

router.get('/student', requireRole('student'), async (req, res) => {
  try {
    const student = await Student.findOne({
      userId: req.user.sub
    }).select('_id');

    if (!student) {
      return res.status(404).json({
        message: 'Student profile not found.'
      });
    }

    const classes = await Class.find({
      studentIds: student._id,
      isActive: true
    }).select('_id name subject');

    if (classes.length === 0) {
      return res.status(200).json({
        count: 0,
        quizzes: []
      });
    }

    const classIds = classes.map(cls => cls._id);

    const quizzes = await Quiz.find({
      classId: { $in: classIds },
      isPublished: true,
      $or: [
        { dueDate: null },
        { dueDate: { $gt: new Date() } }
      ]
    })
      .select(
        'title description classId questions totalMarks dueDate maxAttempts createdAt'
      )
      .populate('classId', 'name subject')
      .sort({ createdAt: -1 })
      .lean();

    const safeQuizzes = quizzes.map(quiz => ({
      id: quiz._id,
      title: quiz.title,
      description: quiz.description,
      class: quiz.classId,
      questions: quiz.questions.map(question => ({
        id: question._id,
        questionText: question.questionText,
        options: question.options,
        marks: question.marks
      })),
      totalMarks: quiz.totalMarks,
      dueDate: quiz.dueDate,
      maxAttempts: quiz.maxAttempts,
      createdAt: quiz.createdAt
    }));

    return res.status(200).json({
      count: safeQuizzes.length,
      quizzes: safeQuizzes
    });

  } catch (error) {
    console.error('Student quiz listing error:', error.message);

    return res.status(500).json({
      message: 'Unable to retrieve quizzes.'
    });
  }
});


// GET /api/quizzes - Get all quizzes created by teacher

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


// POST /api/quizzes - Create a quiz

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

    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.trim().length > 150
    ) {
      return res.status(400).json({
        message: 'A valid quiz title is required.'
      });
    }

    if (!mongoose.isValidObjectId(classId)) {
      return res.status(400).json({
        message: 'Invalid class ID.'
      });
    }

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

    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({
        message: 'At least one question is required.'
      });
    }

    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      return res.status(400).json({
        message: 'Maximum attempts must be a positive whole number.'
      });
    }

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

      if (options.length < 2 || options.some(option => !option)) {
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

    const totalMarks = normalizedQuestions.reduce(
      (total, question) => total + question.marks,
      0
    );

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

router.post('/:id/publish', requireRole('teacher'), async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: 'Invalid quiz ID.'
      });
    }

    const quiz = await Quiz.findOne({
      _id: id,
      createdBy: req.user.sub
    });

    if (!quiz) {
      return res.status(404).json({
        message: 'Quiz not found or access denied.'
      });
    }

    if (quiz.isPublished) {
      return res.status(200).json({
        message: 'Quiz is already published.',
        isPublished: true
      });
    }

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

    if (quiz.dueDate && quiz.dueDate <= new Date()) {
      return res.status(400).json({
        message: 'Quiz due date has already passed.'
      });
    }

    if (!quiz.questions || quiz.questions.length === 0) {
      return res.status(400).json({
        message: 'Quiz must contain at least one question.'
      });
    }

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


// POST /api/quizzes/:id/submit

router.post('/:id/submit', requireRole('student'), async (req, res) => {
  try {
    const { id } = req.params;
    const { answers } = req.body || {};

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: 'Invalid quiz ID.'
      });
    }

    if (!Array.isArray(answers)) {
      return res.status(400).json({
        message: 'Answers must be an array.'
      });
    }

    const student = await Student.findOne({
      userId: req.user.sub
    }).select('_id');

    if (!student) {
      return res.status(404).json({
        message: 'Student profile not found.'
      });
    }

    const quiz = await Quiz.findOne({
      _id: id,
      isPublished: true
    });

    if (!quiz) {
      return res.status(404).json({
        message: 'Published quiz not found.'
      });
    }

    const enrolledClass = await Class.findOne({
      _id: quiz.classId,
      studentIds: student._id,
      isActive: true
    }).select('_id');

    if (!enrolledClass) {
      return res.status(403).json({
        message: 'You are not enrolled in this class.'
      });
    }

    if (quiz.dueDate && quiz.dueDate <= new Date()) {
      return res.status(400).json({
        message: 'Quiz deadline has passed.'
      });
    }

    const previousResults = await Result.find({
      quizId: quiz._id,
      studentId: student._id
    }).select('attemptNumber').lean();

    const attemptsUsed = previousResults.length;

    if (attemptsUsed >= quiz.maxAttempts) {
      return res.status(409).json({
        message: 'Maximum quiz attempts reached.'
      });
    }

    const attemptNumber = Math.max(
      0,
      ...previousResults.map(result => result.attemptNumber || 0)
    ) + 1;

    const questionMap = new Map(
      quiz.questions.map(question => [
        question._id.toString(),
        question
      ])
    );

    const answerMap = new Map();

    for (const answer of answers) {
      if (
        !answer ||
        !mongoose.isValidObjectId(answer.questionId) ||
        typeof answer.selectedAnswer !== 'string'
      ) {
        return res.status(400).json({
          message: 'Invalid answer format.'
        });
      }

      const questionId = String(answer.questionId);
      const question = questionMap.get(questionId);

      if (!question) {
        return res.status(400).json({
          message: 'Invalid question ID.'
        });
      }

      if (answerMap.has(questionId)) {
        return res.status(400).json({
          message: 'Duplicate answers are not allowed.'
        });
      }

      const selectedAnswer = answer.selectedAnswer.trim();

      if (
        selectedAnswer &&
        !question.options.includes(selectedAnswer)
      ) {
        return res.status(400).json({
          message: 'Invalid answer option.'
        });
      }

      answerMap.set(questionId, selectedAnswer);
    }

    let score = 0;

    const evaluatedAnswers = quiz.questions.map(question => {
      const selectedAnswer =
        answerMap.get(question._id.toString()) || '';

      const isCorrect =
        selectedAnswer === question.correctAnswer;

      const marksAwarded = isCorrect ? question.marks : 0;

      score += marksAwarded;

      return {
        questionId: question._id,
        selectedAnswer,
        isCorrect,
        marksAwarded
      };
    });

    const result = await Result.create({
      studentId: student._id,
      quizId: quiz._id,
      attemptNumber,
      answers: evaluatedAnswers,
      score,
      totalMarks: quiz.totalMarks,
      approvalStatus: 'pending'
    });

    return res.status(201).json({
      message: 'Quiz submitted successfully.',
      result: {
        id: result._id,
        quizId: result.quizId,
        score: result.score,
        totalMarks: result.totalMarks,
        percentage: Number(
          ((result.score / result.totalMarks) * 100).toFixed(2)
        ),
        attemptNumber: result.attemptNumber,
        attemptsRemaining: Math.max(
          0,
          quiz.maxAttempts - attemptNumber
        ),
        approvalStatus: result.approvalStatus,
        submittedAt: result.submittedAt
      }
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: 'This quiz attempt was already submitted.'
      });
    }

    console.error('Quiz submission error:', error);

    return res.status(500).json({
      message: 'Unable to submit quiz.'
    });
  }
});


// GET /api/quizzes/student/results
// IMPORTANT: This route MUST be before /:id/results

router.get('/student/results', requireRole('student'), async (req, res) => {
  try {
    const student = await Student.findOne({
      userId: req.user.sub
    }).select('_id');

    if (!student) {
      return res.status(404).json({
        message: 'Student profile not found.'
      });
    }

    const results = await Result.find({
      studentId: student._id
    })
      .populate({
        path: 'quizId',
        select: 'title totalMarks classId',
        populate: {
          path: 'classId',
          select: 'name subject'
        }
      })
      .sort({ submittedAt: -1 })
      .lean();

    const formattedResults = results.map(result => ({
      id: result._id,
      quizId: result.quizId?._id,
      quizTitle: result.quizId?.title || 'Quiz unavailable',
      className: result.quizId?.classId?.name || 'Class',
      score: result.score,
      totalMarks: result.totalMarks,
      percentage: Number(
        ((result.score / result.totalMarks) * 100).toFixed(2)
      ),
      attemptNumber: result.attemptNumber,
      approvalStatus: result.approvalStatus,
      submittedAt: result.submittedAt
    }));

    return res.status(200).json({
      count: formattedResults.length,
      results: formattedResults
    });

  } catch (error) {
    console.error('Student quiz results error:', error);

    return res.status(500).json({
      message: 'Unable to retrieve student quiz results.'
    });
  }
});


// GET /api/quizzes/:id/results
// Get results of students who completed a teacher's quiz

router.get('/:id/results', requireRole('teacher'), async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: 'Invalid quiz ID.'
      });
    }

    const quiz = await Quiz.findOne({
      _id: id,
      createdBy: req.user.sub
    }).select('title totalMarks classId');

    if (!quiz) {
      return res.status(404).json({
        message: 'Quiz not found or access denied.'
      });
    }

    const results = await Result.find({
      quizId: quiz._id
    })
      .populate({
        path: 'studentId',
        select: 'registrationNumber userId',
        populate: {
          path: 'userId',
          select: 'name identifier'
        }
      })
      .sort({ submittedAt: -1 })
      .lean();

    const formattedResults = results.map(result => {
      const student = result.studentId;
      const user = student?.userId;

      return {
        resultId: result._id,
        studentId: student?._id,
        studentName: user?.name || 'Unknown Student',
        registrationNumber: student?.registrationNumber || '',
        identifier: user?.identifier || '',
        score: result.score,
        totalMarks: result.totalMarks,
        percentage: Number(
          ((result.score / result.totalMarks) * 100).toFixed(2)
        ),
        attemptNumber: result.attemptNumber,
        approvalStatus: result.approvalStatus,
        submittedAt: result.submittedAt
      };
    });

    return res.status(200).json({
      quiz: {
        id: quiz._id,
        title: quiz.title,
        totalMarks: quiz.totalMarks
      },
      count: formattedResults.length,
      results: formattedResults
    });

  } catch (error) {
    console.error('Teacher results error:', error);

    return res.status(500).json({
      message: 'Unable to retrieve quiz results.'
    });
  }
});


// PATCH /api/quizzes/results/:resultId/approve

router.patch(
  '/results/:resultId/approve',
  requireRole('teacher'),
  async (req, res) => {
    try {
      const { resultId } = req.params;

      if (!mongoose.isValidObjectId(resultId)) {
        return res.status(400).json({
          message: 'Invalid result ID.'
        });
      }

      const result = await Result.findById(resultId);

      if (!result) {
        return res.status(404).json({
          message: 'Result not found.'
        });
      }

      const quiz = await Quiz.findOne({
        _id: result.quizId,
        createdBy: req.user.sub
      }).select('_id');

      if (!quiz) {
        return res.status(403).json({
          message: 'You cannot approve this result.'
        });
      }

      if (result.approvalStatus === 'approved') {
        return res.status(200).json({
          message: 'Result is already approved.',
          approvalStatus: 'approved'
        });
      }

      result.approvalStatus = 'approved';
      result.approvedBy = req.user.sub;
      result.approvedAt = new Date();

      await result.save();

      return res.status(200).json({
        message: 'Student result approved successfully.',
        result: {
          id: result._id,
          approvalStatus: result.approvalStatus,
          approvedAt: result.approvedAt
        }
      });

    } catch (error) {
      console.error('Result approval error:', error);

      return res.status(500).json({
        message: 'Unable to approve result.'
      });
    }
  }
);


// GET /api/quizzes/results/:resultId/review
// Students can review answers only after teacher approval

router.get(
  '/results/:resultId/review',
  requireRole('student'),
  async (req, res) => {
    try {
      const { resultId } = req.params;

      if (!mongoose.isValidObjectId(resultId)) {
        return res.status(400).json({
          message: 'Invalid result ID.'
        });
      }

      const student = await Student.findOne({
        userId: req.user.sub
      }).select('_id');

      if (!student) {
        return res.status(404).json({
          message: 'Student profile not found.'
        });
      }

      const result = await Result.findOne({
        _id: resultId,
        studentId: student._id
      }).lean();

      if (!result) {
        return res.status(404).json({
          message: 'Result not found.'
        });
      }

      if (result.approvalStatus !== 'approved') {
        return res.status(403).json({
          message: 'Answer review is not yet permitted by your teacher.'
        });
      }

      const quiz = await Quiz.findById(result.quizId)
        .select('title questions totalMarks')
        .lean();

      if (!quiz) {
        return res.status(404).json({
          message: 'Quiz not found.'
        });
      }

      const reviewAnswers = quiz.questions.map(question => {
        const submitted = result.answers.find(
          answer =>
            answer.questionId.toString() === question._id.toString()
        );

        return {
          questionId: question._id,
          questionText: question.questionText,
          options: question.options,
          selectedAnswer: submitted?.selectedAnswer || '',
          correctAnswer: question.correctAnswer,
          isCorrect: submitted?.isCorrect || false,
          marksAwarded: submitted?.marksAwarded || 0,
          totalQuestionMarks: question.marks
        };
      });

      return res.status(200).json({
        quizTitle: quiz.title,
        score: result.score,
        totalMarks: result.totalMarks,
        approvalStatus: result.approvalStatus,
        answers: reviewAnswers
      });

    } catch (error) {
      console.error('Student answer review error:', error);

      return res.status(500).json({
        message: 'Unable to retrieve answer review.'
      });
    }
  }
);

module.exports = router;
