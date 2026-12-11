const test = require('node:test')
const assert = require('node:assert/strict')
const CampusEvent = require('../models/CampusEvent')
const EventRegistration = require('../models/EventRegistration')
const StudentOpportunity = require('../models/StudentOpportunity')

test('campus events validate categories and registration uniqueness', () => {
    const event = new CampusEvent({
        title: 'Campus Hackathon',
        description: 'A full campus technology competition.',
        category: 'Hackathon',
        venue: 'Main Hall',
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 3 * 86400000),
        registrationDeadline: new Date(Date.now() + 43200000),
        author: '507f1f77bcf86cd799439011',
    })
    assert.equal(event.validateSync(), undefined)

    const index = EventRegistration.schema.indexes().find(([keys]) => keys.event === 1 && keys.user === 1)
    assert.ok(index)
    assert.equal(index[1].unique, true)
})

test('student opportunities validate approved category and external URL fields', () => {
    const opportunity = new StudentOpportunity({
        title: 'Frontend Internship',
        description: 'Build responsive student-facing interfaces.',
        organization: 'Campus Lab',
        applicationUrl: 'https://example.com/apply',
        category: 'Internship',
        deadline: new Date(Date.now() + 7 * 86400000),
        author: '507f1f77bcf86cd799439011',
    })
    assert.equal(opportunity.validateSync(), undefined)
})
