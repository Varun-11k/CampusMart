const mongoose = require('mongoose')

const quizAttemptSchema = new mongoose.Schema({
    quiz: { type: mongoose.Schema.Types.ObjectId, ref: 'DailyQuiz', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    answers: [{ questionId: { type: mongoose.Schema.Types.ObjectId, required: true }, selectedIndex: { type: Number, required: true, min: 0 } }],
    score: { type: Number, required: true, min: 0 },
    totalQuestions: { type: Number, required: true, min: 1 },
    startedAt: { type: Date, required: true },
    submittedAt: { type: Date, required: true, default: Date.now },
    awardedPoints: { type: Number, required: true, min: 0, default: 0 },
}, { timestamps: true })

quizAttemptSchema.index({ quiz: 1, user: 1 }, { unique: true })
quizAttemptSchema.index({ submittedAt: 1, user: 1 })

module.exports = mongoose.model('QuizAttempt', quizAttemptSchema)
