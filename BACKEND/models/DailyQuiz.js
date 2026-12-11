const mongoose = require('mongoose')

const quizOptionSchema = new mongoose.Schema({
    text: { type: String, required: true, trim: true, maxlength: 160 },
}, { _id: false })

const quizQuestionSchema = new mongoose.Schema({
    prompt: { type: String, required: true, trim: true, maxlength: 500 },
    options: { type: [quizOptionSchema], required: true, validate: [(value) => value.length >= 2 && value.length <= 6, 'A question needs 2 to 6 options'] },
    correctIndex: { type: Number, required: true, min: 0 },
    explanation: { type: String, trim: true, maxlength: 500, default: '' },
}, { _id: true })

const dailyQuizSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, required: true, enum: ['Programming', 'General Knowledge', 'Aptitude', 'Technology', 'Campus Trivia', 'Interview Preparation'] },
    difficulty: { type: String, required: true, enum: ['easy', 'medium', 'hard'], default: 'medium' },
    scheduledDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    durationSeconds: { type: Number, required: true, min: 30, max: 3600, default: 300 },
    questions: { type: [quizQuestionSchema], required: true, validate: [(value) => value.length >= 1 && value.length <= 20, 'A quiz needs 1 to 20 questions'] },
    status: { type: String, enum: ['draft', 'active', 'closed'], default: 'active', index: true },
    rewardPoints: { type: Number, required: true, min: 0, max: 10000, default: 20 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

dailyQuizSchema.index({ scheduledDate: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'active' } })
dailyQuizSchema.index({ category: 1, scheduledDate: -1 })

module.exports = mongoose.model('DailyQuiz', dailyQuizSchema)
