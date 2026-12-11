const mongoose = require('mongoose')
const DailyCheckIn = require('../models/DailyCheckIn')
const UserStreak = require('../models/UserStreak')
const StreakReward = require('../models/StreakReward')
const StreakFreeze = require('../models/StreakFreeze')
const streakService = require('../services/streakService')

function safeLimit(value, fallback = 30) {
    const parsed = Number.parseInt(value, 10)
    return Number.isInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : fallback
}

async function getStatus(req, res, next) {
    try {
        res.json({ success: true, ...(await streakService.getStreakStatus(req.user)) })
    } catch (error) { next(error) }
}

async function checkIn(req, res, next) {
    try {
        if (Object.keys(req.body || {}).length) {
            return res.status(400).json({ success: false, message: 'Check-in does not accept client-supplied reward or streak values.' })
        }
        res.json({ success: true, ...(await streakService.submitCheckIn(req.user)) })
    } catch (error) { next(error) }
}

async function getCalendar(req, res, next) {
    try {
        const year = Number(req.query.year)
        const month = Number(req.query.month)
        res.json({ success: true, ...(await streakService.getCalendar(req.user, Number.isFinite(year) ? year : undefined, Number.isFinite(month) ? month : undefined)) })
    } catch (error) { next(error) }
}

async function getHistory(req, res, next) {
    try {
        res.json({ success: true, ...(await streakService.getHistory(req.user, safeLimit(req.query.limit))) })
    } catch (error) { next(error) }
}

async function getMilestones(req, res, next) {
    try {
        res.json({ success: true, ...(await streakService.getMilestones(req.user)) })
    } catch (error) { next(error) }
}

async function getRewardHistory(req, res, next) {
    try {
        res.json({ success: true, ...(await streakService.getRewardHistory(req.user, safeLimit(req.query.limit))) })
    } catch (error) { next(error) }
}

async function getLeaderboard(req, res, next) {
    try {
        const period = ['weekly', 'monthly', 'all'].includes(req.query.period) ? req.query.period : 'all'
        const rows = await streakService.getLeaderboard(period)
        res.json({
            success: true,
            period,
            leaderboard: rows.map((row, index) => ({
                rank: index + 1,
                user: row.user ? { _id: row.user._id, name: row.user.name, profileImage: row.user.profileImage, college: row.user.college } : null,
                currentStreak: row.currentStreak,
                longestStreak: row.longestStreak,
                totalCheckIns: row.totalCheckIns,
                periodCheckIns: row.periodCheckIns,
            })),
        })
    } catch (error) { next(error) }
}

async function listAdminRewards(req, res, next) {
    try {
        await streakService.getMilestones(req.user)
        const rewards = await StreakReward.find().sort({ milestoneDays: 1 }).lean()
        res.json({ success: true, rewards })
    } catch (error) { next(error) }
}

async function updateAdminReward(req, res, next) {
    try {
        const milestoneDays = Number(req.params.milestone)
        const rewardCoins = Number(req.body?.rewardCoins)
        const badgeName = typeof req.body?.badgeName === 'string' ? req.body.badgeName.trim().slice(0, 80) : ''
        const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined
        if (!Number.isInteger(milestoneDays) || milestoneDays < 1 || milestoneDays > 3650 ||
            !Number.isInteger(rewardCoins) || rewardCoins < 0 || rewardCoins > 100000 ||
            Object.keys(req.body || {}).some((key) => !['rewardCoins', 'badgeName', 'isActive'].includes(key))) {
            return res.status(400).json({ success: false, message: 'Invalid streak reward configuration.' })
        }
        const update = { rewardCoins, badgeName }
        if (isActive !== undefined) update.isActive = isActive
        const reward = await StreakReward.findOneAndUpdate(
            { milestoneDays },
            { $set: update },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        )
        res.json({ success: true, reward })
    } catch (error) { next(error) }
}

async function getAdminAnalytics(req, res, next) {
    try {
        const today = new Date()
        const todayPrefix = today.toISOString().slice(0, 10)
        const [totalCheckIns, dailyCheckIns, streaks, rewards, freezes] = await Promise.all([
            DailyCheckIn.countDocuments(),
            DailyCheckIn.countDocuments({ checkInDate: todayPrefix }),
            UserStreak.aggregate([
                { $group: { _id: null, longestStreak: { $max: '$longestStreak' }, averageCurrentStreak: { $avg: '$currentStreak' }, users: { $sum: 1 } } },
            ]),
            StreakReward.aggregate([
                { $match: { isActive: true } },
                { $group: { _id: null, configuredMilestones: { $sum: 1 }, configuredCoins: { $sum: '$rewardCoins' } } },
            ]),
            StreakFreeze.countDocuments(),
        ])
        res.json({
            success: true,
            analytics: {
                totalCheckIns,
                todaysCheckIns: dailyCheckIns,
                longestStreak: streaks[0]?.longestStreak || 0,
                averageCurrentStreak: Number((streaks[0]?.averageCurrentStreak || 0).toFixed(2)),
                trackedUsers: streaks[0]?.users || 0,
                configuredMilestones: rewards[0]?.configuredMilestones || 0,
                configuredCoins: rewards[0]?.configuredCoins || 0,
                activeFreezes: freezes,
            },
        })
    } catch (error) { next(error) }
}

async function listFreezeSettings(req, res, next) {
    try {
        res.json({ success: true, freezes: await StreakFreeze.find().sort({ createdAt: -1 }).limit(100).lean() })
    } catch (error) { next(error) }
}

async function applyFreeze(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.userId)) {
            return res.status(400).json({ success: false, message: 'Invalid user ID.' })
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body?.protectedDate || '')) {
            return res.status(400).json({ success: false, message: 'A valid protected date is required.' })
        }
        const freeze = await StreakFreeze.findOneAndUpdate(
            { user: req.params.userId, protectedDate: req.body.protectedDate },
            { $setOnInsert: { user: req.params.userId, protectedDate: req.body.protectedDate } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        )
        res.status(201).json({ success: true, freeze })
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: 'That date is already protected.' })
        next(error)
    }
}

module.exports = {
    getStatus,
    checkIn,
    getCalendar,
    getHistory,
    getMilestones,
    getRewardHistory,
    getLeaderboard,
    listAdminRewards,
    updateAdminReward,
    getAdminAnalytics,
    listFreezeSettings,
    applyFreeze,
}
