const mongoose = require('mongoose')
const DailyCheckIn = require('../models/DailyCheckIn')
const UserStreak = require('../models/UserStreak')
const StreakReward = require('../models/StreakReward')
const StreakFreeze = require('../models/StreakFreeze')
const Badge = require('../models/Badge')
const UserBadge = require('../models/UserBadge')
const { awardPoints } = require('./pointsService')
const { createAndEmitNotification } = require('./notificationService')

const DEFAULT_REWARDS = [
    { milestoneDays: 1, rewardCoins: 5, badgeName: 'First Check-In' },
    { milestoneDays: 2, rewardCoins: 5, badgeName: '' },
    { milestoneDays: 3, rewardCoins: 10, badgeName: '3-Day Starter' },
    { milestoneDays: 5, rewardCoins: 20, badgeName: '' },
    { milestoneDays: 7, rewardCoins: 50, badgeName: '7-Day Streak Master' },
    { milestoneDays: 14, rewardCoins: 100, badgeName: '14-Day Consistency Champion' },
    { milestoneDays: 30, rewardCoins: 300, badgeName: '30-Day Legend' },
    { milestoneDays: 60, rewardCoins: 0, badgeName: '60-Day Dedicated Student' },
    { milestoneDays: 100, rewardCoins: 0, badgeName: '100-Day Campus Champion' },
]

const BADGE_DEFINITIONS = {
    'First Check-In': ['✦', 'Checked in for the first time.', 'First successful daily check-in'],
    '3-Day Starter': ['3', 'Maintained a 3-day streak.', 'Reached a 3-day streak'],
    '7-Day Streak Master': ['7', 'Maintained a 7-day streak.', 'Reached a 7-day streak'],
    '14-Day Consistency Champion': ['14', 'Maintained a 14-day streak.', 'Reached a 14-day streak'],
    '30-Day Legend': ['30', 'Maintained a 30-day streak.', 'Reached a 30-day streak'],
    '60-Day Dedicated Student': ['60', 'Maintained a 60-day streak.', 'Reached a 60-day streak'],
    '100-Day Campus Champion': ['100', 'Maintained a 100-day streak.', 'Reached a 100-day streak'],
}

function isValidTimezone(timezone) {
    if (typeof timezone !== 'string' || timezone.length > 80) return false
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date())
        return true
    } catch {
        return false
    }
}

function dateKeyInTimezone(date = new Date(), timezone = 'Asia/Kolkata') {
    const zone = isValidTimezone(timezone) ? timezone : 'Asia/Kolkata'
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date)
    const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
    return `${values.year}-${values.month}-${values.day}`
}

function addCalendarDays(dateKey, amount) {
    const date = new Date(`${dateKey}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() + amount)
    return date.toISOString().slice(0, 10)
}

function differenceInCalendarDays(fromKey, toKey) {
    return Math.round((Date.parse(`${toKey}T12:00:00Z`) - Date.parse(`${fromKey}T12:00:00Z`)) / 86400000)
}

async function ensureDefaultRewards() {
    await Promise.all(DEFAULT_REWARDS.map((reward) =>
        StreakReward.updateOne(
            { milestoneDays: reward.milestoneDays },
            { $setOnInsert: reward },
            { upsert: true }
        )
    ))
}

async function awardMilestoneBadge(userId, badgeName) {
    const definition = BADGE_DEFINITIONS[badgeName]
    if (!definition) return null
    const badge = await Badge.findOneAndUpdate(
        { name: badgeName },
        { $setOnInsert: { name: badgeName, icon: definition[0], description: definition[1], criteria: definition[2], active: true } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    )
    const result = await UserBadge.updateOne(
        { user: userId, badge: badge._id },
        { $setOnInsert: { user: userId, badge: badge._id } },
        { upsert: true }
    )
    return result.upsertedCount ? badge : null
}

async function submitCheckIn(user) {
    await ensureDefaultRewards()
    const timezone = isValidTimezone(user.timezone) ? user.timezone : 'Asia/Kolkata'
    const today = dateKeyInTimezone(new Date(), timezone)
    let checkIn

    try {
        checkIn = await DailyCheckIn.create({ user: user._id, checkInDate: today, checkedInAt: new Date() })
    } catch (error) {
        if (error.code === 11000) {
            const streak = await UserStreak.findOne({ user: user._id }).lean()
            return { alreadyCheckedIn: true, streak: serializeStreak(streak), today, timezone }
        }
        throw error
    }

    const existing = await UserStreak.findOne({ user: user._id }).lean()
    let currentStreak = 1
    if (existing?.lastCheckInDate) {
        const gap = differenceInCalendarDays(existing.lastCheckInDate, today)
        if (gap === 1) {
            currentStreak = existing.currentStreak + 1
        } else if (gap > 1) {
            const missedDate = addCalendarDays(existing.lastCheckInDate, 1)
            const freeze = gap === 2 ? await StreakFreeze.exists({ user: user._id, protectedDate: missedDate }) : null
            currentStreak = freeze ? existing.currentStreak + 1 : 1
        }
    }

    const longestStreak = Math.max(existing?.longestStreak || 0, currentStreak)
    const streak = await UserStreak.findOneAndUpdate(
        { user: user._id },
        {
            $set: { currentStreak, longestStreak, lastCheckInDate: today },
            $inc: { totalCheckIns: 1 },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    )

    const rewards = await StreakReward.find({ milestoneDays: currentStreak, isActive: true }).lean()
    const awarded = []
    for (const reward of rewards) {
        if (reward.rewardCoins > 0) {
            const added = await awardPoints({
                user: user._id,
                action: 'streak_milestone',
                points: reward.rewardCoins,
                referenceType: 'DailyCheckIn',
                referenceId: checkIn._id,
                description: `${reward.milestoneDays}-day streak reward`,
            })
            if (added) awarded.push({ milestoneDays: reward.milestoneDays, rewardCoins: reward.rewardCoins })
        }
        if (reward.badgeName) {
            const badge = await awardMilestoneBadge(user._id, reward.badgeName)
            if (badge) awarded.push({ milestoneDays: reward.milestoneDays, badge: badge.name })
        }
    }

    if (awarded.length) {
        await createAndEmitNotification({
            recipient: user._id,
            type: 'challenge',
            title: 'Streak reward unlocked',
            message: `${awarded.map((item) => item.rewardCoins ? `${item.rewardCoins} Campus Coins` : item.badge).join(' and ')} earned at your ${currentStreak}-day streak.`,
        }).catch(() => {})
    } else if (currentStreak === 3 || currentStreak === 7) {
        await createAndEmitNotification({
            recipient: user._id,
            type: 'challenge',
            title: `${currentStreak}-day streak achieved`,
            message: `You reached a ${currentStreak}-day check-in streak.`,
        }).catch(() => {})
    }

    return { alreadyCheckedIn: false, streak: serializeStreak(streak), today, timezone, awarded }
}

function serializeStreak(streak) {
    return {
        currentStreak: streak?.currentStreak || 0,
        longestStreak: streak?.longestStreak || 0,
        totalCheckIns: streak?.totalCheckIns || 0,
        lastCheckInDate: streak?.lastCheckInDate || null,
    }
}

async function getStreakStatus(user) {
    await ensureDefaultRewards()
    const timezone = isValidTimezone(user.timezone) ? user.timezone : 'Asia/Kolkata'
    const today = dateKeyInTimezone(new Date(), timezone)
    const [streakDoc, checkIn, rewards] = await Promise.all([
        UserStreak.findOne({ user: user._id }).lean(),
        DailyCheckIn.findOne({ user: user._id, checkInDate: today }).lean(),
        StreakReward.find({ isActive: true }).sort({ milestoneDays: 1 }).lean(),
    ])
    const streak = serializeStreak(streakDoc)
    const nextMilestone = rewards.find((reward) => reward.milestoneDays > streak.currentStreak)?.milestoneDays || null
    return {
        timezone,
        today,
        checkedInToday: Boolean(checkIn),
        ...streak,
        nextMilestone,
        rewards: rewards.map((reward) => ({ milestoneDays: reward.milestoneDays, rewardCoins: reward.rewardCoins, badgeName: reward.badgeName })),
    }
}

async function getCalendar(user, year, month) {
    const timezone = isValidTimezone(user.timezone) ? user.timezone : 'Asia/Kolkata'
    const safeYear = Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : new Date().getUTCFullYear()
    const safeMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : new Date().getUTCMonth() + 1
    const prefix = `${safeYear}-${String(safeMonth).padStart(2, '0')}`
    const [checkIns, streakDoc, freezes, rewards] = await Promise.all([
        DailyCheckIn.find({ user: user._id, checkInDate: { $regex: `^${prefix}-` } }).sort({ checkInDate: 1 }).lean(),
        UserStreak.findOne({ user: user._id }).lean(),
        StreakFreeze.find({ user: user._id, protectedDate: { $regex: `^${prefix}-` } }).lean(),
        StreakReward.find({ isActive: true }).sort({ milestoneDays: 1 }).lean(),
    ])
    return {
        year: safeYear,
        month: safeMonth,
        timezone,
        checkInDates: checkIns.map((item) => item.checkInDate),
        freezeDates: freezes.map((item) => item.protectedDate),
        milestones: rewards.map((reward) => ({ milestoneDays: reward.milestoneDays, rewardCoins: reward.rewardCoins, badgeName: reward.badgeName })),
        streak: serializeStreak(streakDoc),
    }
}

async function getHistory(user, limit = 30) {
    const checkIns = await DailyCheckIn.find({ user: user._id }).sort({ checkInDate: -1 }).limit(Math.min(100, Math.max(1, limit))).lean()
    return { checkIns: checkIns.map((item) => ({ checkInDate: item.checkInDate, checkedInAt: item.checkedInAt })) }
}

async function getMilestones(user) {
    await ensureDefaultRewards()
    const rewards = await StreakReward.find({ isActive: true }).sort({ milestoneDays: 1 }).lean()
    return { milestones: rewards }
}

async function getRewardHistory(user, limit = 30) {
    const CampusPointTransaction = require('../models/CampusPointTransaction')
    const transactions = await CampusPointTransaction.find({ user: user._id, action: 'streak_milestone' }).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, limit))).lean()
    return {
        rewards: transactions.map((item) => ({
            id: item._id,
            coins: item.points,
            description: item.description,
            earnedAt: item.createdAt,
        })),
    }
}

async function getLeaderboard(period = 'all') {
    const streakRows = await UserStreak.find({ totalCheckIns: { $gt: 0 } })
        .populate('user', 'name profileImage college')
        .sort({ currentStreak: -1, longestStreak: -1, totalCheckIns: -1 })
        .limit(100)
        .lean()
    if (period === 'weekly' || period === 'monthly') {
        const days = period === 'weekly' ? 7 : 31
        const since = new Date(Date.now() - days * 86400000)
        const activity = await DailyCheckIn.aggregate([
            { $match: { checkedInAt: { $gte: since } } },
            { $group: { _id: '$user', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 100 },
        ])
        const counts = new Map(activity.map((item) => [item._id.toString(), item.count]))
        return streakRows
            .map((row) => ({ ...row, periodCheckIns: counts.get(row.user?._id?.toString()) || 0 }))
            .filter((row) => row.periodCheckIns > 0)
            .sort((a, b) => b.periodCheckIns - a.periodCheckIns)
            .slice(0, 50)
    }
    return streakRows.slice(0, 50)
}

module.exports = {
    submitCheckIn,
    getStreakStatus,
    getCalendar,
    getHistory,
    getMilestones,
    getRewardHistory,
    getLeaderboard,
    isValidTimezone,
    dateKeyInTimezone,
}
