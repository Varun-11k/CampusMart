const test = require('node:test')
const assert = require('node:assert/strict')
const DailyCheckIn = require('../models/DailyCheckIn')
const UserStreak = require('../models/UserStreak')
const StreakReward = require('../models/StreakReward')
const StreakFreeze = require('../models/StreakFreeze')
const streakService = require('../services/streakService')

test('streak date keys use the configured timezone instead of browser local time', () => {
    const instant = new Date('2026-11-25T20:30:00Z')
    assert.equal(streakService.dateKeyInTimezone(instant, 'Asia/Kolkata'), '2026-11-26')
    assert.equal(streakService.dateKeyInTimezone(instant, 'America/Los_Angeles'), '2026-11-25')
    assert.equal(streakService.isValidTimezone('Asia/Kolkata'), true)
    assert.equal(streakService.isValidTimezone('Invalid/Timezone'), false)
})

test('streak models enforce unique user dates and user streak ownership', () => {
    const checkInIndex = DailyCheckIn.schema.indexes().find(([keys]) => keys.user === 1 && keys.checkInDate === 1)
    assert.ok(checkInIndex)
    assert.equal(checkInIndex[1].unique, true)

    const streakUserPath = UserStreak.schema.path('user')
    assert.equal(streakUserPath.options.unique, true)

    const rewardPath = StreakReward.schema.path('milestoneDays')
    assert.equal(rewardPath.options.unique, true)

    const freezeIndex = StreakFreeze.schema.indexes().find(([keys]) => keys.user === 1 && keys.protectedDate === 1)
    assert.ok(freezeIndex)
    assert.equal(freezeIndex[1].unique, true)
})

test('streak date boundaries are calendar based and preserve UTC-safe date arithmetic', () => {
    const first = new Date('2026-01-31T18:30:00Z')
    assert.equal(streakService.dateKeyInTimezone(first, 'Asia/Kolkata'), '2026-02-01')
    assert.equal(streakService.dateKeyInTimezone(new Date('2024-02-29T12:00:00Z'), 'UTC'), '2024-02-29')
})
