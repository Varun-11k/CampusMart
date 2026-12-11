const express = require('express')
const rateLimit = require('express-rate-limit')
const {
    getOverview,
    getReports,
    getReport,
    updateReport,
    getProducts,
    moderateProduct,
    getUser,
} = require('../controllers/adminController')
const adminMiddleware = require('../middleware/adminMiddleware')
const engagementController = require('../controllers/engagementController')
const productCategoryController = require('../controllers/productCategoryController')
const campusVoiceController = require('../controllers/campusVoiceController')
const streakController = require('../controllers/streakController')
const dailyQuizController = require('../controllers/dailyQuizController')
const campusDiscoveryController = require('../controllers/campusDiscoveryController')
const adminGrowthController = require('../controllers/adminGrowthController')

const router = express.Router()
const growthAnalyticsLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many analytics requests. Please try again shortly.' },
})

router.use(adminMiddleware)
router.get('/overview', getOverview)
router.get('/growth', growthAnalyticsLimiter, adminGrowthController.getGrowthAnalytics)
router.get('/growth/users', growthAnalyticsLimiter, adminGrowthController.listUsers)
router.patch('/growth/users/:id', growthAnalyticsLimiter, adminGrowthController.updateUserStatus)
router.get('/campus-voices', campusVoiceController.listAdminPosts)
router.put('/campus-voices/:id/moderation', campusVoiceController.moderateAdminPost)
router.get('/reports', getReports)
router.get('/reports/:id', getReport)
router.put('/reports/:id', updateReport)
router.get('/products', getProducts)
router.put('/products/:id/moderation', moderateProduct)
router.get('/categories', productCategoryController.listAdminCategories)
router.post('/categories', productCategoryController.createCategory)
router.put('/categories/:id', productCategoryController.updateCategory)
router.get('/users/:id', getUser)
router.post('/coupons', engagementController.createCoupon)
router.post('/challenges', engagementController.createChallenge)
router.get('/streak/analytics', streakController.getAdminAnalytics)
router.get('/streak/rewards', streakController.listAdminRewards)
router.put('/streak/rewards/:milestone', streakController.updateAdminReward)
router.get('/streak/freezes', streakController.listFreezeSettings)
router.post('/streak/freezes/:userId', streakController.applyFreeze)
router.post('/daily-quiz', dailyQuizController.createQuiz)
router.post('/events', campusDiscoveryController.createEvent)
router.post('/opportunities', campusDiscoveryController.createOpportunity)
router.put('/events/:id', campusDiscoveryController.updateEvent)
router.delete('/events/:id', campusDiscoveryController.deleteEvent)
router.put('/opportunities/:id', campusDiscoveryController.updateOpportunity)
router.delete('/opportunities/:id', campusDiscoveryController.deleteOpportunity)

module.exports = router
