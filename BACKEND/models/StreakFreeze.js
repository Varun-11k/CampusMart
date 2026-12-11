const mongoose = require('mongoose')

const streakFreezeSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    protectedDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
}, { timestamps: true })

streakFreezeSchema.index({ user: 1, protectedDate: 1 }, { unique: true })

module.exports = mongoose.model('StreakFreeze', streakFreezeSchema)
