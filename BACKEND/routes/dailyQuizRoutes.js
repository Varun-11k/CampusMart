const express = require('express')
const protect = require('../middleware/authMiddleware')
const dailyQuizController = require('../controllers/dailyQuizController')

const router = express.Router()

const optionalAuth = (req, res, next) => req.headers.authorization ? protect(req, res, next) : next()

router.get('/today', optionalAuth, dailyQuizController.getToday)
router.get('/history', protect, dailyQuizController.getHistory)
router.post('/:id/attempt', protect, dailyQuizController.submitAttempt)

module.exports = router
