const mongoose = require('mongoose')

const userStreakSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    currentStreak: { type: Number, required: true, default: 0, min: 0 },
    longestStreak: { type: Number, required: true, default: 0, min: 0 },
    totalCheckIns: { type: Number, required: true, default: 0, min: 0 },
    lastCheckInDate: { type: String, default: null, match: /^$|^\d{4}-\d{2}-\d{2}$/ },
}, { timestamps: true })

module.exports = mongoose.model('UserStreak', userStreakSchema)
