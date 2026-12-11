const mongoose = require('mongoose')
const CampusEvent = require('../models/CampusEvent')
const EventRegistration = require('../models/EventRegistration')
const StudentOpportunity = require('../models/StudentOpportunity')

const eventCategories = ['College Festival', 'Workshop', 'Hackathon', 'Competition', 'Sports', 'Seminar', 'Club Activity', 'Cultural']
const opportunityCategories = ['Internship', 'Part-time Job', 'Scholarship', 'Hackathon', 'Freelance', 'Placement', 'Competition']

function safePage(req) { return Math.max(1, Math.min(1000, Number.parseInt(req.query.page, 10) || 1)) }
function safeLimit(req) { return Math.max(1, Math.min(50, Number.parseInt(req.query.limit, 10) || 12)) }
function validUrl(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) } catch { return false } }

async function listEvents(req, res, next) {
    try {
        const page = safePage(req); const limit = safeLimit(req)
        const filter = { status: 'published', endAt: { $gte: new Date() } }
        if (eventCategories.includes(req.query.category)) filter.category = req.query.category
        const [events, total] = await Promise.all([
            CampusEvent.find(filter).sort({ startAt: 1 }).skip((page - 1) * limit).limit(limit).lean(),
            CampusEvent.countDocuments(filter),
        ])
        res.json({ success: true, events, pagination: { page, limit, total, pages: Math.ceil(total / limit) } })
    } catch (error) { next(error) }
}

async function getEvent(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid event ID' })
        const event = await CampusEvent.findOne({ _id: req.params.id, status: 'published' }).lean()
        if (!event) return res.status(404).json({ success: false, message: 'Event not found' })
        const registration = req.user ? await EventRegistration.findOne({ event: event._id, user: req.user._id }).lean() : null
        res.json({ success: true, event, registrationStatus: registration?.status === 'registered' ? 'registered' : 'none' })
    } catch (error) { next(error) }
}

async function registerEvent(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid event ID' })
        const event = await CampusEvent.findById(req.params.id)
        if (!event || event.status !== 'published') return res.status(404).json({ success: false, message: 'Event not found' })
        const now = new Date()
        if (event.registrationDeadline <= now) return res.status(409).json({ success: false, message: 'The registration deadline has passed' })
        const [registeredCount, existing] = await Promise.all([
            EventRegistration.countDocuments({ event: event._id, status: 'registered' }),
            EventRegistration.findOne({ event: event._id, user: req.user._id }),
        ])
        if (existing) {
            if (existing.status === 'registered') return res.status(409).json({ success: false, message: 'You are already registered' })
            existing.status = 'registered'
            await existing.save()
            return res.json({ success: true, registrationStatus: 'registered' })
        }
        if (registeredCount >= event.capacity) return res.status(409).json({ success: false, message: 'The event is full' })
        await EventRegistration.create({ event: event._id, user: req.user._id, status: 'registered' })
        res.status(201).json({ success: true, registrationStatus: 'registered' })
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: 'You are already registered' })
        next(error)
    }
}

async function cancelEventRegistration(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid event ID' })
        const registration = await EventRegistration.findOneAndUpdate(
            { event: req.params.id, user: req.user._id, status: 'registered' },
            { $set: { status: 'cancelled' } },
            { new: true }
        )
        if (!registration) return res.status(404).json({ success: false, message: 'Active registration not found' })
        res.json({ success: true, registrationStatus: 'none' })
    } catch (error) { next(error) }
}

async function listOpportunities(req, res, next) {
    try {
        const page = safePage(req); const limit = safeLimit(req)
        const filter = { status: 'approved', deadline: { $gte: new Date() } }
        if (opportunityCategories.includes(req.query.category)) filter.category = req.query.category
        const [opportunities, total] = await Promise.all([
            StudentOpportunity.find(filter).sort({ deadline: 1 }).skip((page - 1) * limit).limit(limit).lean(),
            StudentOpportunity.countDocuments(filter),
        ])
        res.json({ success: true, opportunities, pagination: { page, limit, total, pages: Math.ceil(total / limit) } })
    } catch (error) { next(error) }
}

async function getOpportunity(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid opportunity ID' })
        const opportunity = await StudentOpportunity.findOneAndUpdate(
            { _id: req.params.id, status: 'approved' },
            { $inc: { views: 1 } },
            { new: true }
        ).lean()
        if (!opportunity) return res.status(404).json({ success: false, message: 'Opportunity not found' })
        res.json({ success: true, opportunity })
    } catch (error) { next(error) }
}

async function createEvent(req, res, next) {
    try {
        const body = req.body || {}
        const allowed = ['title', 'description', 'category', 'venue', 'bannerUrl', 'startAt', 'endAt', 'registrationDeadline', 'capacity', 'status']
        if (Object.keys(body).some((key) => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'Unsupported event fields' })
        const startAt = new Date(body.startAt); const endAt = new Date(body.endAt); const registrationDeadline = new Date(body.registrationDeadline)
        if (typeof body.title !== 'string' || body.title.trim().length < 3 || body.title.trim().length > 160 ||
            typeof body.description !== 'string' || body.description.trim().length < 10 || body.description.trim().length > 3000 ||
            !eventCategories.includes(body.category) || typeof body.venue !== 'string' || !body.venue.trim() ||
            !Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || !Number.isFinite(registrationDeadline.getTime()) ||
            endAt <= startAt || registrationDeadline > startAt ||
            (body.capacity !== undefined && (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 100000))) {
            return res.status(400).json({ success: false, message: 'Invalid event configuration' })
        }
        if (body.bannerUrl && (typeof body.bannerUrl !== 'string' || !validUrl(body.bannerUrl))) {
            return res.status(400).json({ success: false, message: 'Banner URL must be an HTTP or HTTPS URL' })
        }
        const event = await CampusEvent.create({
            title: body.title.trim(), description: body.description.trim(), category: body.category,
            venue: body.venue.trim(), bannerUrl: body.bannerUrl?.trim() || '', startAt, endAt,
            registrationDeadline, capacity: body.capacity ?? 100,
            status: body.status === 'draft' ? 'draft' : 'published', author: req.user._id,
        })
        res.status(201).json({ success: true, event })
    } catch (error) { next(error) }
}

async function createOpportunity(req, res, next) {
    try {
        const body = req.body || {}
        const allowed = ['title', 'description', 'organization', 'eligibility', 'applicationUrl', 'category', 'deadline', 'status']
        if (Object.keys(body).some((key) => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'Unsupported opportunity fields' })
        const deadline = new Date(body.deadline)
        if (typeof body.title !== 'string' || body.title.trim().length < 3 || body.title.trim().length > 160 ||
            typeof body.description !== 'string' || body.description.trim().length < 10 || body.description.trim().length > 3000 ||
            typeof body.organization !== 'string' || body.organization.trim().length < 2 || body.organization.trim().length > 160 ||
            !opportunityCategories.includes(body.category) || !validUrl(body.applicationUrl) ||
            !Number.isFinite(deadline.getTime()) || deadline <= new Date()) {
            return res.status(400).json({ success: false, message: 'Invalid opportunity configuration' })
        }
        const opportunity = await StudentOpportunity.create({
            title: body.title.trim(), description: body.description.trim(), organization: body.organization.trim(),
            eligibility: typeof body.eligibility === 'string' ? body.eligibility.trim().slice(0, 1000) : '',
            applicationUrl: body.applicationUrl.trim(), category: body.category, deadline,
            status: body.status === 'draft' ? 'draft' : 'approved', author: req.user._id,
        })
        res.status(201).json({ success: true, opportunity })
    } catch (error) { next(error) }
}

async function updateEvent(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid event ID' })
        const event = await CampusEvent.findById(req.params.id)
        if (!event) return res.status(404).json({ success: false, message: 'Event not found' })
        const body = req.body || {}
        const allowed = ['title', 'description', 'category', 'venue', 'bannerUrl', 'startAt', 'endAt', 'registrationDeadline', 'capacity', 'status']
        if (Object.keys(body).some((key) => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'Unsupported event fields' })
        if (body.title !== undefined) event.title = body.title
        if (body.description !== undefined) event.description = body.description
        if (body.category !== undefined) event.category = body.category
        if (body.venue !== undefined) event.venue = body.venue
        if (body.bannerUrl !== undefined) {
            if (!validUrl(body.bannerUrl) && body.bannerUrl !== '') return res.status(400).json({ success: false, message: 'Banner URL must be HTTP or HTTPS' })
            event.bannerUrl = body.bannerUrl
        }
        if (body.startAt !== undefined) event.startAt = new Date(body.startAt)
        if (body.endAt !== undefined) event.endAt = new Date(body.endAt)
        if (body.registrationDeadline !== undefined) event.registrationDeadline = new Date(body.registrationDeadline)
        if (body.capacity !== undefined) event.capacity = body.capacity
        if (body.status !== undefined && ['draft', 'published', 'cancelled'].includes(body.status)) event.status = body.status
        await event.save()
        res.json({ success: true, event })
    } catch (error) { next(error) }
}

async function deleteEvent(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid event ID' })
        const event = await CampusEvent.findByIdAndUpdate(req.params.id, { $set: { status: 'cancelled' } }, { new: true })
        if (!event) return res.status(404).json({ success: false, message: 'Event not found' })
        res.json({ success: true, event })
    } catch (error) { next(error) }
}

async function updateOpportunity(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid opportunity ID' })
        const opportunity = await StudentOpportunity.findById(req.params.id)
        if (!opportunity) return res.status(404).json({ success: false, message: 'Opportunity not found' })
        const body = req.body || {}
        const allowed = ['title', 'description', 'organization', 'eligibility', 'applicationUrl', 'category', 'deadline', 'status']
        if (Object.keys(body).some((key) => !allowed.includes(key))) return res.status(400).json({ success: false, message: 'Unsupported opportunity fields' })
        if (body.applicationUrl !== undefined && !validUrl(body.applicationUrl)) return res.status(400).json({ success: false, message: 'Application URL must be HTTP or HTTPS' })
        for (const key of allowed) if (body[key] !== undefined) opportunity[key] = body[key]
        await opportunity.save()
        res.json({ success: true, opportunity })
    } catch (error) { next(error) }
}

async function deleteOpportunity(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid opportunity ID' })
        const opportunity = await StudentOpportunity.findByIdAndUpdate(req.params.id, { $set: { status: 'rejected' } }, { new: true })
        if (!opportunity) return res.status(404).json({ success: false, message: 'Opportunity not found' })
        res.json({ success: true, opportunity })
    } catch (error) { next(error) }
}

module.exports = { listEvents, getEvent, registerEvent, cancelEventRegistration, listOpportunities, getOpportunity, createEvent, createOpportunity, updateEvent, deleteEvent, updateOpportunity, deleteOpportunity }
