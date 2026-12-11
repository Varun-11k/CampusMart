const mongoose = require('mongoose')

const dailyCheckInSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    checkInDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    checkedInAt: { type: Date, required: true, default: Date.now },
}, { timestamps: true })

dailyCheckInSchema.index({ user: 1, checkInDate: 1 }, { unique: true })
dailyCheckInSchema.index({ checkInDate: 1, user: 1 })
dailyCheckInSchema.index({ checkedInAt: 1, user: 1 })

module.exports = mongoose.model('DailyCheckIn', dailyCheckInSchema)
