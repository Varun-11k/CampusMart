const mongoose = require('mongoose')
const DailyQuiz = require('../models/DailyQuiz')
const QuizAttempt = require('../models/QuizAttempt')
const { awardPoints } = require('../services/pointsService')
const { isAuthorizedAdmin } = require('../middleware/adminMiddleware')

const categories = ['Programming', 'General Knowledge', 'Aptitude', 'Technology', 'Campus Trivia', 'Interview Preparation']
const difficulties = ['easy', 'medium', 'hard']

function dateKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: process.env.CAMPUS_TIMEZONE || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date)
    const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
    return `${values.year}-${values.month}-${values.day}`
}

function publicQuiz(quiz, attempt = null) {
    return {
        _id: quiz._id,
        title: quiz.title,
        category: quiz.category,
        difficulty: quiz.difficulty,
        scheduledDate: quiz.scheduledDate,
        durationSeconds: quiz.durationSeconds,
        rewardPoints: quiz.rewardPoints,
        questionCount: quiz.questions.length,
        questions: attempt ? undefined : quiz.questions.map((question) => ({
            _id: question._id,
            prompt: question.prompt,
            options: question.options.map((option) => option.text),
        })),
        attempted: Boolean(attempt),
        attempt: attempt ? { score: attempt.score, totalQuestions: attempt.totalQuestions, submittedAt: attempt.submittedAt } : null,
    }
}

async function getToday(req, res, next) {
    try {
        const quiz = await DailyQuiz.findOne({ scheduledDate: dateKey(), status: 'active' }).lean()
        if (!quiz) return res.json({ success: true, quiz: null })
        const attempt = req.user ? await QuizAttempt.findOne({ quiz: quiz._id, user: req.user._id }).lean() : null
        res.json({ success: true, quiz: publicQuiz(quiz, attempt) })
    } catch (error) { next(error) }
}

async function getHistory(req, res, next) {
    try {
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20))
        const attempts = await QuizAttempt.find({ user: req.user._id }).sort({ submittedAt: -1 }).limit(limit).populate('quiz', 'title category difficulty scheduledDate').lean()
        res.json({ success: true, attempts })
    } catch (error) { next(error) }
}

async function submitAttempt(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid quiz ID' })
        const quiz = await DailyQuiz.findOne({ _id: req.params.id, status: 'active' })
        if (!quiz) return res.status(404).json({ success: false, message: 'Daily quiz not found or closed' })
        if (quiz.scheduledDate !== dateKey()) {
            return res.status(409).json({ success: false, message: 'This quiz is not scheduled for today' })
        }

        const now = new Date()
        const startedAt = req.body?.startedAt ? new Date(req.body.startedAt) : new Date(now.getTime() - 1000)
        if (!Number.isFinite(startedAt.getTime()) || startedAt > now) {
            return res.status(400).json({ success: false, message: 'Invalid quiz start time' })
        }
        if ((now.getTime() - startedAt.getTime()) > quiz.durationSeconds * 1000) {
            return res.status(409).json({ success: false, message: 'The quiz time has expired' })
        }

        const existing = await QuizAttempt.findOne({ quiz: quiz._id, user: req.user._id }).lean()
        if (existing) return res.status(409).json({ success: false, message: 'You have already submitted this quiz' })

        const answers = req.body?.answers
        if (!Array.isArray(answers) || answers.length !== quiz.questions.length) {
            return res.status(400).json({ success: false, message: `Submit exactly ${quiz.questions.length} answers` })
        }

        let score = 0
        const normalizedAnswers = []
        const resultDetails = []
        for (const answer of answers) {
            if (!answer || !mongoose.isValidObjectId(answer.questionId) || !Number.isInteger(answer.selectedIndex) || answer.selectedIndex < 0) {
                return res.status(400).json({ success: false, message: 'Every answer needs a valid question and option index' })
            }
            const question = quiz.questions.find((item) => item._id.toString() === answer.questionId)
            if (!question || answer.selectedIndex >= question.options.length) {
                return res.status(400).json({ success: false, message: 'Answer contains an unknown question or option' })
            }
            const correct = answer.selectedIndex === question.correctIndex
            if (correct) score++
            normalizedAnswers.push({ questionId: question._id, selectedIndex: answer.selectedIndex })
            resultDetails.push({
                questionId: question._id,
                correct,
                correctIndex: question.correctIndex,
                selectedIndex: answer.selectedIndex,
                explanation: question.explanation || '',
            })
        }

        let attempt
        try {
            attempt = await QuizAttempt.create({
                quiz: quiz._id,
                user: req.user._id,
                answers: normalizedAnswers,
                score,
                totalQuestions: quiz.questions.length,
                startedAt,
                submittedAt: now,
                awardedPoints: 0,
            })
        } catch (error) {
            if (error.code === 11000) return res.status(409).json({ success: false, message: 'You have already submitted this quiz' })
            throw error
        }

        const awardedPoints = score > 0 ? await awardPoints({
            user: req.user._id,
            action: 'daily_quiz',
            points: quiz.rewardPoints,
            referenceType: 'DailyQuiz',
            referenceId: quiz._id,
            description: `Scored ${score}/${quiz.questions.length} on ${quiz.title}`,
        }) : false
        if (awardedPoints) {
            attempt.awardedPoints = quiz.rewardPoints
            await attempt.save()
        }

        res.status(201).json({
            success: true,
            score,
            totalQuestions: quiz.questions.length,
            awardedPoints: awardedPoints ? quiz.rewardPoints : 0,
            details: resultDetails,
        })
    } catch (error) { next(error) }
}

async function createQuiz(req, res, next) {
    try {
        if (!isAuthorizedAdmin(req.user)) return res.status(403).json({ success: false, message: 'Admin access required' })
        const body = req.body || {}
        const allowed = ['title', 'category', 'difficulty', 'scheduledDate', 'durationSeconds', 'questions', 'rewardPoints']
        if (Object.keys(body).some((key) => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'Unsupported quiz fields' })
        if (typeof body.title !== 'string' || body.title.trim().length < 3 || body.title.trim().length > 120 ||
            !categories.includes(body.category) || !difficulties.includes(body.difficulty) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(body.scheduledDate || '') ||
            !Number.isInteger(body.durationSeconds) || body.durationSeconds < 30 || body.durationSeconds > 3600 ||
            !Number.isInteger(body.rewardPoints) || body.rewardPoints < 0 || body.rewardPoints > 10000 ||
            !Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 20) {
            return res.status(400).json({ success: false, message: 'Invalid quiz configuration' })
        }
        for (const question of body.questions) {
            if (typeof question.prompt !== 'string' || question.prompt.trim().length < 3 || question.prompt.trim().length > 500 ||
                !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 6 ||
                question.options.some((option) => typeof option !== 'string' || !option.trim() || option.trim().length > 160) ||
                !Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex >= question.options.length ||
                (question.explanation !== undefined && (typeof question.explanation !== 'string' || question.explanation.length > 500))) {
                return res.status(400).json({ success: false, message: 'A quiz question is invalid' })
            }
        }
        const quiz = await DailyQuiz.create({
            title: body.title.trim(),
            category: body.category,
            difficulty: body.difficulty,
            scheduledDate: body.scheduledDate,
            durationSeconds: body.durationSeconds,
            rewardPoints: body.rewardPoints,
            questions: body.questions.map((question) => ({
                prompt: question.prompt.trim(),
                options: question.options.map((option) => ({ text: option.trim() })),
                correctIndex: question.correctIndex,
                explanation: question.explanation?.trim() || '',
            })),
            author: req.user._id,
        })
        res.status(201).json({ success: true, quiz: publicQuiz(quiz) })
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: 'An active quiz already exists for that date' })
        next(error)
    }
}

module.exports = { getToday, getHistory, submitAttempt, createQuiz }
