const express = require('express')
const protect = require('../middleware/authMiddleware')
const adminMiddleware = require('../middleware/adminMiddleware')
const streakController = require('../controllers/streakController')

const router = express.Router()

router.use(protect)
router.get('/status', streakController.getStatus)
router.post('/check-in', streakController.checkIn)
router.get('/calendar', streakController.getCalendar)
router.get('/history', streakController.getHistory)
router.get('/milestones', streakController.getMilestones)
router.get('/rewards', streakController.getRewardHistory)
router.get('/leaderboard', streakController.getLeaderboard)

module.exports = router
