const mongoose = require('mongoose')

const streakRewardSchema = new mongoose.Schema({
    milestoneDays: { type: Number, required: true, unique: true, min: 1, max: 3650 },
    rewardCoins: { type: Number, required: true, min: 0, max: 100000 },
    badgeName: { type: String, trim: true, maxlength: 80, default: '' },
    isActive: { type: Boolean, default: true },
}, { timestamps: true })

module.exports = mongoose.model('StreakReward', streakRewardSchema)
