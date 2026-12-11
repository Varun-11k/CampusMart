const test = require('node:test')
const assert = require('node:assert/strict')
const User = require('../models/User')
const Product = require('../models/Product')
const ProductView = require('../models/ProductView')
const growthController = require('../controllers/adminGrowthController')

test('growth date ranges use inclusive UTC calendar days', () => {
    const now = new Date('2025-03-15T12:30:00.000Z')
    const range = growthController.parseGrowthRange({ range: '7d' }, now)

    assert.equal(range.error, undefined)
    assert.equal(range.start.toISOString(), '2025-03-09T00:00:00.000Z')
    assert.equal(range.end.toISOString(), '2025-03-16T00:00:00.000Z')
    assert.equal(range.days, 7)
    assert.equal(range.todayStart.toISOString(), '2025-03-15T00:00:00.000Z')
    assert.equal(range.weekStart.toISOString(), '2025-03-08T12:30:00.000Z')
})

test('custom growth ranges reject impossible, reversed, and future dates', () => {
    const now = new Date('2025-03-15T12:30:00.000Z')

    assert.ok(growthController.parseGrowthRange({ range: 'custom', from: '2025-02-30', to: '2025-03-01' }, now).error)
    assert.ok(growthController.parseGrowthRange({ range: 'custom', from: '2025-03-02', to: '2025-03-01' }, now).error)
    assert.ok(growthController.parseGrowthRange({ range: 'custom', from: '2025-03-14', to: '2025-03-16' }, now).error)
})

test('date parameters are accepted only for custom growth ranges', () => {
    const range = growthController.parseGrowthRange({
        range: '30d',
        from: '2025-02-01',
        to: '2025-02-15',
    }, new Date('2025-03-15T12:30:00.000Z'))

    assert.match(range.error, /only with the custom range/)
})

test('user search defaults to active students and rejects partial signup dates', () => {
    const parsed = growthController.parseUserListQuery({ page: '1', limit: '25' })
    assert.deepEqual(parsed.filter, { role: 'student', deactivatedAt: null })

    const invalid = growthController.parseUserListQuery({ from: '2025-01-01' })
    assert.match(invalid.error, /valid signup date range/)
})

test('daily series fills missing UTC dates with zero counts', () => {
    const series = growthController.fillDailySeries(
        new Date('2025-03-01T00:00:00.000Z'),
        3,
        [{ date: '2025-03-02', count: 4 }],
    )

    assert.deepEqual(series, [
        { date: '2025-03-01', count: 0 },
        { date: '2025-03-02', count: 4 },
        { date: '2025-03-03', count: 0 },
    ])
})

test('analytics rejects repeated college parameters instead of dropping the filter', async () => {
    const response = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this },
        json(body) { this.body = body; return this },
    }

    await growthController.getGrowthAnalytics({ query: { college: ['North', 'South'] } }, response, (error) => { throw error })

    assert.equal(response.statusCode, 400)
    assert.equal(response.body.success, false)
})

test('analytics response separates college options from in-range registrations', async () => {
    const originals = {
        userCount: User.countDocuments,
        userAggregate: User.aggregate,
        productCount: Product.countDocuments,
        productDistinct: Product.distinct,
        productAggregate: Product.aggregate,
        productViewAggregate: ProductView.aggregate,
    }
    User.countDocuments = async () => 0
    User.aggregate = async (pipeline) => {
        if (pipeline.some((stage) => stage.$facet)) return [{}]
        const group = pipeline.find((stage) => stage.$group)?.$group || {}
        if (Object.hasOwn(group, 'totalUsers')) return [{ _id: 'Test Campus', totalUsers: 5 }]
        if (Object.hasOwn(group, 'registrations')) return [{ _id: 'Test Campus', registrations: 2 }]
        return []
    }
    Product.countDocuments = async () => 0
    Product.distinct = async () => []
    Product.aggregate = async (pipeline) => pipeline.some((stage) => Object.hasOwn(stage.$group || {}, 'total'))
        ? [{ total: 0, active: 0, sold: 0, archived: 0, averageActivePrice: null }]
        : []
    ProductView.aggregate = async () => []

    try {
        const response = {
            statusCode: 200,
            body: null,
            status(code) { this.statusCode = code; return this },
            json(body) { this.body = body; return this },
        }
        await growthController.getGrowthAnalytics({
            query: { range: 'today', college: '__analytics-contract-test__' },
        }, response, (error) => { throw error })

        assert.equal(response.statusCode, 200)
        assert.deepEqual(response.body.analytics.colleges, [{ name: 'Test Campus' }])
        assert.deepEqual(response.body.analytics.collegeGrowth, [{ name: 'Test Campus', registrations: 2 }])
    } finally {
        User.countDocuments = originals.userCount
        User.aggregate = originals.userAggregate
        Product.countDocuments = originals.productCount
        Product.distinct = originals.productDistinct
        Product.aggregate = originals.productAggregate
        ProductView.aggregate = originals.productViewAggregate
    }
})
