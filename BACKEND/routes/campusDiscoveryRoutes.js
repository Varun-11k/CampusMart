const express = require('express')
const protect = require('../middleware/authMiddleware')
const controller = require('../controllers/campusDiscoveryController')

const router = express.Router()
const optionalAuth = (req, res, next) => req.headers.authorization ? protect(req, res, next) : next()

router.get('/events', controller.listEvents)
router.get('/events/:id', optionalAuth, controller.getEvent)
router.post('/events/:id/register', protect, controller.registerEvent)
router.delete('/events/:id/register', protect, controller.cancelEventRegistration)
router.get('/opportunities', controller.listOpportunities)
router.get('/opportunities/:id', controller.getOpportunity)

module.exports = router
