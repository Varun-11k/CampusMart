const mongoose = require('mongoose')
const User = require('../models/User')
const Product = require('../models/Product')
const ProductView = require('../models/ProductView')
const Wishlist = require('../models/Wishlist')
const Message = require('../models/Message')
const DailyCheckIn = require('../models/DailyCheckIn')
const QuizAttempt = require('../models/QuizAttempt')
const AdminAuditLog = require('../models/AdminAuditLog')
const { disconnectUserSockets } = require('../services/authSessionService')

const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_WINDOW_DAYS = 60
const RETENTION_OFFSETS = [1, 7, 14, 30]
const analyticsCache = new Map()

function utcDay(date) {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

function parseIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
    const parsed = new Date(`${value}T00:00:00.000Z`)
    if (Number.isNaN(parsed.getTime())) return null
    return parsed.toISOString().slice(0, 10) === value ? parsed : null
}

function parseGrowthRange(query = {}, now = new Date()) {
    const currentDay = utcDay(now)
    const rangeName = query.range || '30d'
    let start
    let end

    if (rangeName === 'custom') {
        start = parseIsoDate(query.from)
        const to = parseIsoDate(query.to)
        if (!start || !to || to < start || to > currentDay) return { error: 'Choose a valid custom date range up to today.' }
        end = new Date(to.getTime() + DAY_MS)
    } else {
        if (query.from !== undefined || query.to !== undefined) return { error: 'Use from and to only with the custom range.' }
        const rangeDays = { today: 1, '7d': 7, '30d': 30, '90d': 90, '365d': 365 }
        if (!Object.hasOwn(rangeDays, rangeName) && rangeName !== 'year') {
            return { error: 'range must be today, 7d, 30d, 90d, 365d, year, or custom.' }
        }
        start = rangeName === 'year'
            ? new Date(Date.UTC(now.getUTCFullYear(), 0, 1))
            : new Date(currentDay.getTime() - (rangeDays[rangeName] - 1) * DAY_MS)
        end = new Date(currentDay.getTime() + DAY_MS)
    }

    const days = Math.round((end.getTime() - start.getTime()) / DAY_MS)
    if (days < 1 || days > 366) return { error: 'Date ranges must be between 1 and 366 days.' }
    const asOf = new Date(Math.min(end.getTime(), now.getTime()))
    const asOfDay = utcDay(asOf)

    return {
        name: rangeName,
        start,
        end,
        days,
        previousStart: new Date(start.getTime() - days * DAY_MS),
        previousEnd: start,
        now,
        todayStart: new Date(end.getTime() - DAY_MS),
        weekStart: new Date(asOf.getTime() - 7 * DAY_MS),
        monthStart: new Date(asOf.getTime() - 30 * DAY_MS),
        asOf,
        retentionStart: new Date(asOfDay.getTime() - RETENTION_WINDOW_DAYS * DAY_MS),
    }
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function userFilterForCollege(college) {
    return college ? { 'account.college': college } : {}
}

function activitySource(collection, dateField, userField, kind, from, to, extraMatch = {}) {
    return {
        $unionWith: {
            coll: collection,
            pipeline: [
                { $match: { [dateField]: { $gte: from, $lt: to }, [userField]: { $ne: null }, ...extraMatch } },
                { $project: { _id: 0, user: `$${userField}`, activityAt: `$${dateField}`, kind: { $literal: kind } } },
            ],
        },
    }
}

function buildActivityPipeline(range, college) {
    const from = new Date(Math.min(range.start.getTime(), range.previousStart.getTime(), range.monthStart.getTime(), range.retentionStart.getTime()))
    const to = range.end
    const dateMatch = { $gte: from, $lt: to }

    return [
        { $match: { createdAt: dateMatch, seller: { $ne: null } } },
        { $project: { _id: 0, user: '$seller', activityAt: '$createdAt', kind: { $literal: 'listing_created' } } },
        activitySource(ProductView.collection.name, 'lastViewedAt', 'user', 'product_view', from, to),
        activitySource(Wishlist.collection.name, 'createdAt', 'user', 'wishlist_added', from, to),
        activitySource(Message.collection.name, 'createdAt', 'sender', 'message_sent', from, to),
        activitySource(DailyCheckIn.collection.name, 'checkedInAt', 'user', 'daily_checkin', from, to),
        activitySource(QuizAttempt.collection.name, 'submittedAt', 'user', 'quiz_attempt', from, to),
        activitySource(User.collection.name, 'createdAt', '_id', 'signup', from, to, { role: 'student' }),
        { $match: { user: { $ne: null }, activityAt: { $type: 'date' } } },
        {
            $lookup: {
                from: User.collection.name,
                localField: 'user',
                foreignField: '_id',
                as: 'account',
            },
        },
        { $unwind: '$account' },
        { $match: { 'account.role': 'student', 'account.deactivatedAt': null, ...userFilterForCollege(college) } },
        {
            $project: {
                user: 1,
                kind: 1,
                activityAt: 1,
                createdAt: '$account.createdAt',
                college: '$account.college',
                day: { $dateTrunc: { date: '$activityAt', unit: 'day', timezone: 'UTC' } },
            },
        },
        {
            $facet: {
                trend: [
                    { $match: { day: { $gte: range.start, $lt: range.end } } },
                    { $group: { _id: { day: '$day', user: '$user' } } },
                    { $group: { _id: '$_id.day', activeUsers: { $sum: 1 } } },
                    { $project: { _id: 0, date: { $dateToString: { format: '%Y-%m-%d', date: '$_id', timezone: 'UTC' } }, activeUsers: 1 } },
                    { $sort: { date: 1 } },
                ],
                activePeriods: [
                    { $match: { activityAt: { $gte: new Date(Math.min(range.previousStart.getTime(), range.monthStart.getTime())), $lt: range.end } } },
                    {
                        $group: {
                            _id: '$user',
                            current: { $max: { $cond: [{ $and: [{ $gte: ['$activityAt', range.start] }, { $lt: ['$activityAt', range.end] }] }, 1, 0] } },
                            previous: { $max: { $cond: [{ $and: [{ $gte: ['$activityAt', range.previousStart] }, { $lt: ['$activityAt', range.previousEnd] }] }, 1, 0] } },
                            activeToday: { $max: { $cond: [{ $gte: ['$activityAt', range.todayStart] }, 1, 0] } },
                            activeWeek: { $max: { $cond: [{ $gte: ['$activityAt', range.weekStart] }, 1, 0] } },
                            activeMonth: { $max: { $cond: [{ $gte: ['$activityAt', range.monthStart] }, 1, 0] } },
                            newUser: { $max: { $cond: [{ $gte: ['$createdAt', range.start] }, 1, 0] } },
                        },
                    },
                    {
                        $group: {
                            _id: null,
                            current: { $sum: '$current' },
                            previous: { $sum: '$previous' },
                            activeToday: { $sum: '$activeToday' },
                            activeWeek: { $sum: '$activeWeek' },
                            activeMonth: { $sum: '$activeMonth' },
                            newActive: { $sum: { $cond: [{ $eq: ['$current', 1] }, '$newUser', 0] } },
                        },
                    },
                ],
                actionCounts: [
                    { $match: { day: { $gte: range.start, $lt: range.end } } },
                    { $group: { _id: '$kind', count: { $sum: 1 } } },
                    { $project: { _id: 0, action: '$_id', count: 1 } },
                ],
                collegeActivity: [
                    { $match: { day: { $gte: range.start, $lt: range.end }, college: { $nin: ['', null] } } },
                    { $group: { _id: { college: '$college', user: '$user' } } },
                    { $group: { _id: '$_id.college', activeUsers: { $sum: 1 } } },
                    { $sort: { activeUsers: -1, _id: 1 } },
                    { $limit: 10 },
                ],
                retention: [
                    { $match: { createdAt: { $gte: range.retentionStart, $lt: range.now } } },
                    {
                        $addFields: {
                            cohortDay: { $dateTrunc: { date: '$createdAt', unit: 'day', timezone: 'UTC' } },
                        },
                    },
                    {
                        $addFields: {
                            dayOffset: { $dateDiff: { startDate: '$cohortDay', endDate: '$day', unit: 'day', timezone: 'UTC' } },
                        },
                    },
                    { $match: { dayOffset: { $in: RETENTION_OFFSETS } } },
                    {
                        $group: {
                            _id: {
                                cohort: { $dateToString: { format: '%Y-%m-%d', date: '$cohortDay', timezone: 'UTC' } },
                                offset: '$dayOffset',
                                user: '$user',
                            },
                        },
                    },
                    { $group: { _id: { cohort: '$_id.cohort', offset: '$_id.offset' }, retainedUsers: { $sum: 1 } } },
                    { $project: { _id: 0, cohort: '$_id.cohort', offset: '$_id.offset', retainedUsers: 1 } },
                ],
            },
        },
    ]
}

function buildDailyTrendPipeline(from, to, college, dateField = 'createdAt', extraMatch = {}) {
    const pipeline = [
        { $match: { [dateField]: { $gte: from, $lt: to }, ...extraMatch } },
    ]
    if (college && dateField !== 'createdAt') {
        pipeline.push(
            { $lookup: { from: User.collection.name, localField: 'user', foreignField: '_id', as: 'account' } },
            { $unwind: '$account' },
            { $match: { 'account.college': college, 'account.role': 'student', 'account.deactivatedAt': null } },
        )
    }
    if (college && dateField === 'createdAt' && extraMatch.role) {
        pipeline.push({ $match: { college } })
    }
    if (college && dateField === 'createdAt' && extraMatch.seller) {
        pipeline.push({ $match: { college } })
    }
    pipeline.push(
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${dateField}`, timezone: 'UTC' } }, count: { $sum: 1 } } },
        { $project: { _id: 0, date: '$_id', count: 1 } },
        { $sort: { date: 1 } },
    )
    return pipeline
}

function fillDailySeries(from, days, values) {
    const byDate = new Map(values.map((item) => [item.date, item.count]))
    return Array.from({ length: days }, (_, index) => {
        const date = new Date(from.getTime() + index * DAY_MS).toISOString().slice(0, 10)
        return { date, count: byDate.get(date) || 0 }
    })
}

function makeInsights({ registrationChange, listingChange, viewCount, activeUsers, collegeActivity }) {
    const insights = []
    if (registrationChange > 0) {
        insights.push({
            title: 'Registration growth is positive',
            supportingMetric: `${registrationChange} more new registrations than the previous period`,
            comparison: 'Selected period vs previous period',
            suggestedAction: 'Review the channels and onboarding steps that are producing the increase.',
        })
    } else if (registrationChange < 0) {
        insights.push({
            title: 'Registrations declined',
            supportingMetric: `${Math.abs(registrationChange)} fewer new registrations than the previous period`,
            comparison: 'Selected period vs previous period',
            suggestedAction: 'Check the registration funnel and recent campus outreach activity.',
        })
    }
    if (activeUsers > 0 && collegeActivity.length && collegeActivity[0].activeUsers < activeUsers) {
        const leadingCollege = collegeActivity[0]
        insights.push({
            title: 'Engagement is concentrated by college',
            supportingMetric: `${leadingCollege._id} has ${leadingCollege.activeUsers} active users`,
            comparison: 'Selected period; based on recorded meaningful actions',
            suggestedAction: 'Compare campus onboarding and marketplace availability across colleges.',
        })
    }
    if (!insights.length) {
        insights.push({
            title: 'More activity is needed for growth insights',
            supportingMetric: 'No meaningful period-over-period change could be established from the available records.',
            comparison: 'Selected period vs previous period',
            suggestedAction: 'Continue tracking registrations, listings, product views, and marketplace communication.',
        })
    }
    if (listingChange > 0 && viewCount === 0) {
        insights.push({
            title: 'Listings grew without tracked product views',
            supportingMetric: `${listingChange} more listings than the previous period and no tracked views`,
            comparison: 'Selected period vs previous period',
            suggestedAction: 'Check listing discovery and ensure view tracking is enabled on product pages.',
        })
    }
    return insights
}

function cacheGet(key) {
    const item = analyticsCache.get(key)
    if (!item || item.expiresAt <= Date.now()) {
        analyticsCache.delete(key)
        return null
    }
    return item.value
}

function cacheSet(key, value) {
    if (analyticsCache.size >= 24) analyticsCache.delete(analyticsCache.keys().next().value)
    analyticsCache.set(key, { value, expiresAt: Date.now() + 30_000 })
}

async function getGrowthAnalytics(req, res, next) {
    const range = parseGrowthRange(req.query)
    if (range.error) return res.status(400).json({ success: false, message: range.error })
    if (req.query.college !== undefined && typeof req.query.college !== 'string') {
        return res.status(400).json({ success: false, message: 'college must be a string.' })
    }
    const college = typeof req.query.college === 'string' ? req.query.college.trim() : ''
    if (college.length > 120) return res.status(400).json({ success: false, message: 'college must be 120 characters or fewer.' })
    const cacheKey = JSON.stringify({ range: range.name, start: range.start.toISOString(), end: range.end.toISOString(), college })
    const cached = cacheGet(cacheKey)
    if (cached) return res.json(cached)

    try {
        const studentFilter = { role: 'student', ...(college ? { college } : {}) }
        const activeProductFilter = {
            status: { $in: ['available', 'reserved'] },
            $or: [{ moderationStatus: 'active' }, { moderationStatus: { $exists: false } }],
            ...(college ? { college } : {}),
        }
        const previousProductMatch = {
            createdAt: { $gte: range.previousStart, $lt: range.previousEnd },
            ...(college ? { college } : {}),
        }
        const currentProductMatch = {
            createdAt: { $gte: range.start, $lt: range.end },
            ...(college ? { college } : {}),
        }
        const currentUserMatch = { ...studentFilter, createdAt: { $gte: range.start, $lt: range.end } }
        const previousUserMatch = { ...studentFilter, createdAt: { $gte: range.previousStart, $lt: range.previousEnd } }
        const [
            totalUsers,
            verifiedUsers,
            newUsers,
            previousNewUsers,
            productSummary,
            activeSellers,
            currentListings,
            previousListings,
            providerStats,
            registrationRaw,
            listingsRaw,
            activityRaw,
            cohortRaw,
            collegeStats,
            newCollegeStats,
            categories,
            topProducts,
            dbState,
        ] = await Promise.all([
            User.countDocuments(studentFilter),
            User.countDocuments({ ...studentFilter, isVerified: true }),
            User.countDocuments(currentUserMatch),
            User.countDocuments(previousUserMatch),
            Product.aggregate([
                { $match: college ? { college } : {} },
                {
                    $group: {
                        _id: null,
                        total: { $sum: 1 },
                        active: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['available', 'reserved']] }, { $or: [{ $eq: ['$moderationStatus', 'active'] }, { $eq: [{ $type: '$moderationStatus' }, 'missing'] }] }] }, 1, 0] } },
                        sold: { $sum: { $cond: [{ $eq: ['$status', 'sold'] }, 1, 0] } },
                        archived: { $sum: { $cond: [{ $eq: ['$status', 'archived'] }, 1, 0] } },
                        averageActivePrice: { $avg: { $cond: [{ $and: [{ $in: ['$status', ['available', 'reserved']] }, { $or: [{ $eq: ['$moderationStatus', 'active'] }, { $eq: [{ $type: '$moderationStatus' }, 'missing'] }] }] }, '$price', null] } },
                    },
                },
            ]),
            Product.distinct('seller', activeProductFilter).then((sellers) => sellers.length),
            Product.countDocuments(currentProductMatch),
            Product.countDocuments(previousProductMatch),
            User.aggregate([
                { $match: studentFilter },
                { $unwind: { path: '$authProviders', preserveNullAndEmptyArrays: true } },
                { $group: { _id: { $ifNull: ['$authProviders', 'unknown'] }, users: { $sum: 1 } } },
                { $project: { _id: 0, provider: '$_id', users: 1 } },
            ]),
            User.aggregate(buildDailyTrendPipeline(range.start, range.end, college, 'createdAt', { role: 'student' })),
            Product.aggregate(buildDailyTrendPipeline(range.start, range.end, college, 'createdAt', college ? { seller: { $exists: true } } : {})),
            Product.aggregate(buildActivityPipeline(range, college)),
            User.aggregate([
                {
                    $match: {
                        role: 'student',
                        createdAt: { $gte: range.retentionStart, $lt: range.asOf },
                        ...(college ? { college } : {}),
                    },
                },
                { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, size: { $sum: 1 } } },
                { $project: { _id: 0, date: '$_id', size: 1 } },
                { $sort: { date: 1 } },
            ]),
            User.aggregate([
                { $match: { ...studentFilter, ...(college ? {} : { college: { $type: 'string', $ne: '' } }) } },
                { $group: { _id: '$college', totalUsers: { $sum: 1 } } },
                { $sort: { totalUsers: -1, _id: 1 } },
                { $limit: 100 },
            ]),
            User.aggregate([
                { $match: { $and: [currentUserMatch, { college: { $type: 'string', $ne: '' } }] } },
                { $group: { _id: '$college', registrations: { $sum: 1 } } },
                { $sort: { registrations: -1, _id: 1 } },
                { $limit: 100 },
            ]),
            Product.aggregate([
                { $match: { createdAt: { $gte: range.start, $lt: range.end }, ...(college ? { college } : {}) } },
                { $group: { _id: '$category', listings: { $sum: 1 } } },
                { $sort: { listings: -1, _id: 1 } },
                { $limit: 8 },
                { $project: { _id: 0, category: '$_id', listings: 1 } },
            ]),
            ProductView.aggregate([
                { $match: { lastViewedAt: { $gte: range.start, $lt: range.end } } },
                { $lookup: { from: Product.collection.name, localField: 'product', foreignField: '_id', as: 'product' } },
                { $unwind: '$product' },
                ...(college ? [{ $match: { 'product.college': college } }] : []),
                { $group: { _id: '$product._id', title: { $first: '$product.title' }, category: { $first: '$product.category' }, uniqueViewRecords: { $sum: 1 } } },
                { $sort: { uniqueViewRecords: -1 } },
                { $limit: 8 },
                { $project: { _id: 0, productId: '$_id', title: 1, category: 1, uniqueViewRecords: 1 } },
            ]),
            Promise.resolve(mongoose.connection.readyState === 1 ? 'connected' : 'unavailable'),
        ])

        const activity = activityRaw?.[0] || {}
        const periods = activity.activePeriods?.[0] || {}
        const actionCounts = Object.fromEntries((activity.actionCounts || []).map((item) => [item.action, item.count]))
        const cohortSizes = new Map((cohortRaw || []).map((item) => [item.date, item.size]))
        const cohortRetention = new Map()
        for (const item of activity.retention || []) {
            const existing = cohortRetention.get(item.cohort) || {}
            existing[`day${item.offset}`] = item.retainedUsers
            cohortRetention.set(item.cohort, existing)
        }
        const asOfDay = utcDay(range.asOf)
        const cohorts = Array.from(cohortSizes.entries())
            .slice(-30)
            .map(([date, size]) => {
                const cohortDate = parseIsoDate(date)
                const retained = cohortRetention.get(date) || {}
                return {
                    date,
                    size,
                    day1: cohortDate && asOfDay >= new Date(cohortDate.getTime() + 2 * DAY_MS) ? Math.min(retained.day1 || 0, size) : null,
                    day7: cohortDate && asOfDay >= new Date(cohortDate.getTime() + 8 * DAY_MS) ? Math.min(retained.day7 || 0, size) : null,
                    day14: cohortDate && asOfDay >= new Date(cohortDate.getTime() + 15 * DAY_MS) ? Math.min(retained.day14 || 0, size) : null,
                    day30: cohortDate && asOfDay >= new Date(cohortDate.getTime() + 31 * DAY_MS) ? Math.min(retained.day30 || 0, size) : null,
                }
            })
        const activityTrend = fillDailySeries(range.start, range.days, activity.trend || [])
        const registrationTrend = fillDailySeries(range.start, range.days, registrationRaw || [])
        const listingTrend = fillDailySeries(range.start, range.days, listingsRaw || [])
        const activeListingCount = productSummary?.[0]?.active || 0
        const colleges = (collegeStats || [])
            .filter((item) => typeof item._id === 'string' && item._id.trim())
            .map((item) => ({ name: item._id, totalUsers: item.totalUsers }))
        const collegeGrowth = (newCollegeStats || [])
            .filter((item) => typeof item._id === 'string' && item._id.trim())
            .map((item) => ({ name: item._id, registrations: item.registrations }))
        const uniqueViews = actionCounts.product_view || 0
        const currentActive = periods.current || 0
        const previousActive = periods.previous || 0
        const returningUsers = Math.max(0, currentActive - (periods.newActive || 0))
        const retentionRate = (offset) => {
            const eligible = cohorts.filter((cohort) => cohort[`day${offset}`] !== null && cohort.size > 0)
            const size = eligible.reduce((total, cohort) => total + cohort.size, 0)
            const retained = eligible.reduce((total, cohort) => total + cohort[`day${offset}`], 0)
            return size ? Math.round((retained / size) * 1000) / 10 : null
        }
        const summary = {
            range: { name: range.name, from: range.start.toISOString().slice(0, 10), to: new Date(range.end.getTime() - DAY_MS).toISOString().slice(0, 10), timezone: 'UTC' },
            users: {
                total: totalUsers,
                verified: verifiedUsers,
                unverified: Math.max(0, totalUsers - verifiedUsers),
                newInPeriod: newUsers,
                newPreviousPeriod: previousNewUsers,
                activeToday: periods.activeToday || 0,
                dau: periods.activeToday || 0,
                wau: periods.activeWeek || 0,
                mau: periods.activeMonth || 0,
                activeInPeriod: currentActive,
                activePreviousPeriod: previousActive,
                returningInPeriod: returningUsers,
                returningPercent: currentActive ? Math.round((returningUsers / currentActive) * 1000) / 10 : null,
                retention: {
                    day1: retentionRate(1),
                    day7: retentionRate(7),
                    day14: retentionRate(14),
                    day30: retentionRate(30),
                },
                providers: providerStats,
            },
            colleges: colleges.map(({ name }) => ({ name })),
            collegeGrowth,
            marketplace: {
                totalListings: productSummary?.[0]?.total || 0,
                activeListings: activeListingCount,
                sellerMarkedSoldListings: productSummary?.[0]?.sold || 0,
                archivedListings: productSummary?.[0]?.archived || 0,
                activeSellers,
                averageActiveAskingPrice: productSummary?.[0]?.averageActivePrice ?? null,
                newListingsInPeriod: currentListings,
                newListingsPreviousPeriod: previousListings,
                uniqueProductViewRecords: uniqueViews,
                wishlistAdds: actionCounts.wishlist_added || 0,
                messagesSent: actionCounts.message_sent || 0,
                dailyCheckIns: actionCounts.daily_checkin || 0,
                quizAttempts: actionCounts.quiz_attempt || 0,
                categories,
                mostViewedProducts: topProducts,
                collegeActivity: activity.collegeActivity || [],
            },
            trends: { registrations: registrationTrend, listings: listingTrend, activeUsers: activityTrend },
            cohorts,
            insights: makeInsights({
                registrationChange: newUsers - previousNewUsers,
                listingChange: currentListings - previousListings,
                viewCount: uniqueViews,
                activeUsers: currentActive,
                collegeActivity: activity.collegeActivity || [],
            }),
            platformHealth: { database: dbState },
            capabilities: {
                orders: false,
                revenue: false,
                referralTracking: false,
                loginSessions: false,
                sessionDuration: false,
                searchTracking: false,
                authFailureMetrics: false,
                emailDeliveryMetrics: false,
                apiErrorMetrics: false,
                acquisitionSource: false,
            },
            definitions: {
                activeUsers: 'Distinct non-suspended student accounts with at least one recorded signup, listing, tracked product view, wishlist addition, message, check-in, or quiz attempt during the window. Background API requests are not counted.',
                productViews: 'Unique user-listing records last updated during the selected period; this is not a raw impression count.',
                retention: 'UTC signup-day cohorts. Day N counts a cohort member with a meaningful recorded action on calendar day N after signup. Immature cohorts are omitted from the aggregate rate.',
                transactionValue: 'CampusMart does not record paid orders or payments. Seller-marked sold listings and product conversations are activity signals, not verified transactions or revenue.',
            },
        }
        const payload = { success: true, analytics: summary }
        cacheSet(cacheKey, payload)
        return res.json(payload)
    } catch (error) {
        return next(error)
    }
}

function parseUserListQuery(query = {}) {
    const page = Number(query.page || 1)
    const limit = Number(query.limit || 25)
    if (!Number.isInteger(page) || page < 1 || page > 100_000) return { error: 'page must be a positive integer.' }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return { error: 'limit must be between 1 and 100.' }

    const filter = {}
    if (query.college !== undefined) {
        if (typeof query.college !== 'string' || query.college.trim().length > 120) return { error: 'college must be 120 characters or fewer.' }
        if (query.college.trim()) filter.college = query.college.trim()
    }
    if (query.role !== undefined) {
        if (!['student', 'admin'].includes(query.role)) return { error: 'role must be student or admin.' }
        filter.role = query.role
    } else {
        filter.role = 'student'
    }
    if (query.provider !== undefined) {
        if (!['password', 'google'].includes(query.provider)) return { error: 'provider must be password or google.' }
        filter.authProviders = query.provider
    }
    if (query.verified !== undefined) {
        if (!['true', 'false'].includes(query.verified)) return { error: 'verified must be true or false.' }
        filter.isVerified = query.verified === 'true'
    }
    if (query.status !== undefined) {
        if (!['active', 'suspended', 'all'].includes(query.status)) return { error: 'status must be active, suspended, or all.' }
        if (query.status === 'active') filter.deactivatedAt = null
        if (query.status === 'suspended') filter.deactivatedAt = { $ne: null }
    } else {
        filter.deactivatedAt = null
    }
    if (query.search !== undefined) {
        if (typeof query.search !== 'string' || query.search.trim().length > 100) return { error: 'search must be 100 characters or fewer.' }
        const term = query.search.trim()
        if (term) {
            if (term.includes('@')) filter.email = term.toLowerCase()
            else filter.$text = { $search: term }
        }
    }
    if (query.from !== undefined || query.to !== undefined) {
        const from = parseIsoDate(query.from)
        const to = parseIsoDate(query.to)
        if (!from || !to || to < from || (to.getTime() - from.getTime()) / DAY_MS > 365) {
            return { error: 'Provide a valid signup date range of at most 366 days.' }
        }
        filter.createdAt = { $gte: from, $lt: new Date(to.getTime() + DAY_MS) }
    }
    return { page, limit, filter }
}

function buildLastActivityPipeline(userIds) {
    const rangeFilter = (userField) => ({ [userField]: { $in: userIds } })
    return [
        { $match: rangeFilter('seller') },
        { $project: { _id: 0, user: '$seller', activityAt: '$createdAt' } },
        {
            $unionWith: {
                coll: ProductView.collection.name,
                pipeline: [{ $match: rangeFilter('user') }, { $project: { _id: 0, user: 1, activityAt: '$lastViewedAt' } }],
            },
        },
        {
            $unionWith: {
                coll: Wishlist.collection.name,
                pipeline: [{ $match: rangeFilter('user') }, { $project: { _id: 0, user: 1, activityAt: '$createdAt' } }],
            },
        },
        {
            $unionWith: {
                coll: Message.collection.name,
                pipeline: [{ $match: rangeFilter('sender') }, { $project: { _id: 0, user: '$sender', activityAt: '$createdAt' } }],
            },
        },
        {
            $unionWith: {
                coll: DailyCheckIn.collection.name,
                pipeline: [{ $match: rangeFilter('user') }, { $project: { _id: 0, user: 1, activityAt: '$checkedInAt' } }],
            },
        },
        {
            $unionWith: {
                coll: QuizAttempt.collection.name,
                pipeline: [{ $match: rangeFilter('user') }, { $project: { _id: 0, user: 1, activityAt: '$submittedAt' } }],
            },
        },
        { $match: { user: { $in: userIds }, activityAt: { $type: 'date' } } },
        { $group: { _id: '$user', lastActiveAt: { $max: '$activityAt' } } },
    ]
}

async function listUsers(req, res, next) {
    const parsed = parseUserListQuery(req.query)
    if (parsed.error) return res.status(400).json({ success: false, message: parsed.error })
    try {
        const skip = (parsed.page - 1) * parsed.limit
        const [users, total] = await Promise.all([
            User.find(parsed.filter)
                .select('name email college role isVerified createdAt +authProviders +deactivatedAt')
                .sort({ createdAt: -1, _id: -1 })
                .skip(skip)
                .limit(parsed.limit)
                .lean(),
            User.countDocuments(parsed.filter),
        ])
        const ids = users.map((user) => user._id)
        const [listingCounts, lastActivity] = ids.length
            ? await Promise.all([
                Product.aggregate([
                    { $match: { seller: { $in: ids } } },
                    { $group: { _id: '$seller', count: { $sum: 1 } } },
                ]),
                Product.aggregate(buildLastActivityPipeline(ids)),
            ])
            : [[], []]
        const listingsByUser = new Map(listingCounts.map((item) => [item._id.toString(), item.count]))
        const activityByUser = new Map(lastActivity.map((item) => [item._id.toString(), item.lastActiveAt]))
        const data = users.map((user) => ({
            id: user._id,
            name: user.name,
            email: user.email,
            college: user.college,
            role: user.role,
            verified: Boolean(user.isVerified),
            createdAt: user.createdAt,
            suspended: Boolean(user.deactivatedAt),
            signInProviders: (user.authProviders || []).filter((provider) => ['password', 'google'].includes(provider)),
            listingCount: listingsByUser.get(user._id.toString()) || 0,
            lastActiveAt: activityByUser.get(user._id.toString()) || null,
        }))
        return res.json({
            success: true,
            users: data,
            pagination: { page: parsed.page, limit: parsed.limit, total, pages: Math.ceil(total / parsed.limit) },
        })
    } catch (error) {
        return next(error)
    }
}

async function updateUserStatus(req, res, next) {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid user ID.' })
    const body = req.body || {}
    const hasStatus = Object.hasOwn(body, 'status')
    const hasVerification = Object.hasOwn(body, 'verified')
    if (Object.keys(body).some((field) => !['status', 'verified', 'reason'].includes(field))
        || hasStatus === hasVerification
        || (hasStatus && !['active', 'suspended'].includes(body.status))
        || (hasVerification && body.verified !== true)) {
        return res.status(400).json({ success: false, message: 'Provide status (active or suspended) or verified: true, with an optional reason.' })
    }
    if (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.trim().length < 8 || body.reason.length > 500)) {
        return res.status(400).json({ success: false, message: 'Reason must be between 8 and 500 characters.' })
    }
    if (req.params.id === req.user._id.toString()) return res.status(400).json({ success: false, message: 'Administrators cannot change their own account status here.' })

    try {
        const target = await User.findById(req.params.id).select('email role isVerified +deactivatedAt')
        if (!target) return res.status(404).json({ success: false, message: 'User not found.' })
        const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
        if (target.role !== 'student' || target.email?.toLowerCase() === adminEmail) {
            return res.status(403).json({ success: false, message: 'This account cannot be changed through student account management.' })
        }
        const verifying = hasVerification
        const suspending = !verifying && body.status === 'suspended'
        if (verifying && target.isVerified) {
            return res.status(409).json({ success: false, message: 'Account is already verified.' })
        }
        if (!verifying && Boolean(target.deactivatedAt) === suspending) {
            return res.status(409).json({ success: false, message: `Account is already ${body.status}.` })
        }

        const audit = await AdminAuditLog.create({
            actor: req.user._id,
            targetUser: target._id,
            action: verifying ? 'verify_user' : suspending ? 'suspend_user' : 'restore_user',
            reason: body.reason?.trim() || '',
            outcome: 'initiated',
        })
        try {
            const updated = await User.findOneAndUpdate(
                verifying
                    ? { _id: target._id, role: 'student', isVerified: false }
                    : { _id: target._id, role: 'student', deactivatedAt: suspending ? null : { $ne: null } },
                verifying
                    ? { $set: { isVerified: true } }
                    : { $set: { deactivatedAt: suspending ? new Date() : null }, $inc: { tokenVersion: 1 } },
                { new: true },
            ).select('name email college role isVerified createdAt +deactivatedAt')
            if (!updated) {
                await AdminAuditLog.updateOne({ _id: audit._id }, { $set: { outcome: 'failed' } })
                return res.status(409).json({ success: false, message: 'Account changed; refresh the user list and try again.' })
            }
            await AdminAuditLog.updateOne({ _id: audit._id }, { $set: { outcome: 'succeeded' } })
            if (suspending) disconnectUserSockets(updated._id)
            return res.json({
                success: true,
                user: {
                    id: updated._id,
                    name: updated.name,
                    email: updated.email,
                    college: updated.college,
                    role: updated.role,
                    verified: Boolean(updated.isVerified),
                    createdAt: updated.createdAt,
                    suspended: Boolean(updated.deactivatedAt),
                },
            })
        } catch (error) {
            await AdminAuditLog.updateOne({ _id: audit._id }, { $set: { outcome: 'failed' } })
            throw error
        }
    } catch (error) {
        return next(error)
    }
}

module.exports = {
    getGrowthAnalytics,
    listUsers,
    updateUserStatus,
    parseGrowthRange,
    parseUserListQuery,
    buildActivityPipeline,
    buildDailyTrendPipeline,
    fillDailySeries,
    makeInsights,
    escapeRegex,
}
