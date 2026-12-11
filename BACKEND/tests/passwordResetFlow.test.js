const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const nodemailer = require('nodemailer')
const User = require('../models/User')
const AuthToken = require('../models/AuthToken')
const authController = require('../controllers/authController')
const { hashToken, PASSWORD_RESET_TTL_MS } = require('../services/authTokenService')

const smtpEnvironmentKeys = ['EMAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_URL', 'FRONTEND_URL', 'JWT_SECRET']

function response() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this },
        json(body) { this.body = body; return this },
    }
}

function withEnvironment(callback) {
    const original = Object.fromEntries(smtpEnvironmentKeys.map((key) => [key, process.env[key]]))
    Object.assign(process.env, {
        EMAIL_FROM: 'CampusMart <noreply@example.edu>',
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: 'test-smtp-login',
        SMTP_PASSWORD: 'test-smtp-key',
        FRONTEND_URL: 'https://campus.example.edu',
        JWT_SECRET: 'test-only-jwt-secret-with-at-least-32-characters',
    })
    return Promise.resolve()
        .then(callback)
        .finally(() => {
            for (const [key, value] of Object.entries(original)) {
                if (value === undefined) delete process.env[key]
                else process.env[key] = value
            }
        })
}

test('registered and unknown emails receive the same generic response; only the registered address gets a hashed-token email', async () => withEnvironment(async () => {
    const originalFindOne = User.findOne
    const originalDeleteMany = AuthToken.deleteMany
    const originalCreate = AuthToken.create
    const originalCreateTransport = nodemailer.createTransport
    let storedToken
    let sentMessage
    let lookupResult = {
        _id: 'user-id',
        name: 'Campus Student',
        email: 'student@example.edu',
        deactivatedAt: null,
    }
    User.findOne = (filter) => {
        assert.deepEqual(filter, { email: 'student@example.edu' })
        return { select: async () => lookupResult }
    }
    AuthToken.deleteMany = async () => ({ deletedCount: 0 })
    AuthToken.create = async (document) => {
        storedToken = document
        return document
    }
    nodemailer.createTransport = () => ({
        sendMail: async (message) => { sentMessage = message },
    })

    try {
        const registeredResponse = response()
        await authController.forgotPassword({ body: { email: ' Student@Example.edu ' } }, registeredResponse)
        assert.equal(registeredResponse.statusCode, 200)
        assert.deepEqual(registeredResponse.body, {
            success: true,
            message: 'If an account matches that email, password reset instructions will be sent.',
        })
        assert.equal(sentMessage.to, 'student@example.edu')
        assert.match(sentMessage.html, /CampusMart/)
        assert.match(sentMessage.html, /expires in 15 minutes/)

        const token = sentMessage.text.match(/reset-password#token=([A-Za-z0-9_-]+)/)?.[1]
        assert.ok(token)
        assert.equal(storedToken.purpose, 'password-reset')
        assert.equal(storedToken.tokenHash, hashToken(token))
        assert.equal(storedToken.tokenHash.includes(token), false)
        assert.ok(storedToken.expiresAt.getTime() <= Date.now() + PASSWORD_RESET_TTL_MS)
        assert.ok(storedToken.expiresAt.getTime() > Date.now())

        lookupResult = null
        const unknownResponse = response()
        await authController.forgotPassword({ body: { email: 'student@example.edu' } }, unknownResponse)
        assert.deepEqual(unknownResponse.body, registeredResponse.body)
        assert.equal(sentMessage.to, 'student@example.edu')
    } finally {
        User.findOne = originalFindOne
        AuthToken.deleteMany = originalDeleteMany
        AuthToken.create = originalCreate
        nodemailer.createTransport = originalCreateTransport
    }
}))

test('SMTP failures invalidate the issued reset token and keep the public response generic', async () => withEnvironment(async () => {
    const originalFindOne = User.findOne
    const originalDeleteMany = AuthToken.deleteMany
    const originalCreate = AuthToken.create
    const originalCreateTransport = nodemailer.createTransport
    const originalConsoleError = console.error
    const deletedPurposes = []
    let loggedValues = []
    User.findOne = () => ({
        select: async () => ({
            _id: 'user-id',
            name: 'Campus Student',
            email: 'student@example.edu',
            deactivatedAt: null,
        }),
    })
    AuthToken.deleteMany = async (filter) => {
        deletedPurposes.push(filter.purpose)
        return { deletedCount: 1 }
    }
    AuthToken.create = async (document) => document
    nodemailer.createTransport = () => ({
        sendMail: async () => {
            const error = new Error('test SMTP failure')
            error.code = 'ETIMEDOUT'
            throw error
        },
    })
    console.error = (...values) => { loggedValues = values }

    try {
        const result = response()
        await authController.forgotPassword({ body: { email: 'student@example.edu' } }, result)
        assert.equal(result.statusCode, 200)
        assert.deepEqual(result.body, {
            success: true,
            message: 'If an account matches that email, password reset instructions will be sent.',
        })
        assert.deepEqual(deletedPurposes, ['password-reset', 'password-reset'])
        assert.deepEqual(loggedValues, [
            'CampusMart password reset email delivery failed',
            { code: 'ETIMEDOUT', responseCode: undefined },
        ])
    } finally {
        User.findOne = originalFindOne
        AuthToken.deleteMany = originalDeleteMany
        AuthToken.create = originalCreate
        nodemailer.createTransport = originalCreateTransport
        console.error = originalConsoleError
    }
}))

test('reset updates the bcrypt password, invalidates sessions, rejects token reuse, and allows only the new password to log in', async () => withEnvironment(async () => {
    const originalFindOne = User.findOne
    const originalFindOneAndUpdate = User.findOneAndUpdate
    const originalDeleteMany = AuthToken.deleteMany
    const originalConsume = AuthToken.findOneAndUpdate
    const token = 'r'.repeat(43)
    const user = {
        _id: { toString: () => 'user-id' },
        name: 'Campus Student',
        email: 'student@example.edu',
        college: 'Example College',
        password: await bcrypt.hash('old-password', 4),
        authProviders: ['password'],
        tokenVersion: 2,
        deactivatedAt: null,
        isVerified: true,
    }
    let tokenAvailable = true
    let capturedUpdate
    User.findOne = () => ({ select: async () => user })
    User.findOneAndUpdate = (filter, update) => {
        assert.deepEqual(filter, { _id: 'user-id', deactivatedAt: null })
        capturedUpdate = update
        Object.assign(user, update.$set)
        user.tokenVersion += update.$inc.tokenVersion
        return { select: async () => user }
    }
    AuthToken.findOneAndUpdate = async (filter, update) => {
        assert.equal(filter.tokenHash, hashToken(token))
        assert.equal(filter.purpose, 'password-reset')
        assert.equal(filter.usedAt, null)
        assert.ok(filter.expiresAt.$gt instanceof Date)
        assert.ok(update.$set.usedAt instanceof Date)
        if (!tokenAvailable) return null
        tokenAvailable = false
        return { user: 'user-id' }
    }
    AuthToken.deleteMany = async () => ({ deletedCount: 1 })

    try {
        const resetResponse = response()
        await authController.resetPassword({
            body: { token, password: 'new-password-2026', confirmPassword: 'new-password-2026' },
        }, resetResponse, (error) => { throw error })
        assert.equal(resetResponse.statusCode, 200)
        assert.equal(resetResponse.body.success, true)
        assert.equal(await bcrypt.compare('new-password-2026', user.password), true)
        assert.equal(capturedUpdate.$inc.tokenVersion, 1)

        const reusedResponse = response()
        await authController.resetPassword({
            body: { token, password: 'another-password', confirmPassword: 'another-password' },
        }, reusedResponse, (error) => { throw error })
        assert.equal(reusedResponse.statusCode, 400)

        const newLoginResponse = response()
        await authController.login({
            body: { email: 'student@example.edu', password: 'new-password-2026' },
        }, newLoginResponse, (error) => { throw error })
        assert.equal(newLoginResponse.body.success, true)

        const oldLoginResponse = response()
        await authController.login({
            body: { email: 'student@example.edu', password: 'old-password' },
        }, oldLoginResponse, (error) => { throw error })
        assert.equal(oldLoginResponse.statusCode, 401)
    } finally {
        User.findOne = originalFindOne
        User.findOneAndUpdate = originalFindOneAndUpdate
        AuthToken.deleteMany = originalDeleteMany
        AuthToken.findOneAndUpdate = originalConsume
    }
}))

test('expired, malformed, weak-password, and mismatched-password reset attempts are rejected', async () => {
    const originalFindOne = AuthToken.findOne
    const originalFindOneAndUpdate = AuthToken.findOneAndUpdate
    AuthToken.findOne = (filter) => {
        assert.equal(filter.purpose, 'password-reset')
        assert.equal(filter.usedAt, null)
        assert.ok(filter.expiresAt.$gt instanceof Date)
        return { select: async () => null }
    }
    AuthToken.findOneAndUpdate = async () => null

    try {
        const invalidTokenResponse = response()
        await authController.validateResetToken({ body: { token: 'x'.repeat(43) } }, invalidTokenResponse)
        assert.equal(invalidTokenResponse.statusCode, 400)

        const mismatchResponse = response()
        await authController.resetPassword({
            body: { token: 'x'.repeat(43), password: 'strong-pass-2026', confirmPassword: 'different-pass-2026' },
        }, mismatchResponse, (error) => { throw error })
        assert.equal(mismatchResponse.statusCode, 400)
        assert.equal(mismatchResponse.body.errors.confirmPassword, 'Passwords do not match.')

        const weakResponse = response()
        await authController.resetPassword({
            body: { token: 'x'.repeat(43), password: 'short', confirmPassword: 'short' },
        }, weakResponse, (error) => { throw error })
        assert.equal(weakResponse.statusCode, 400)
        assert.match(weakResponse.body.errors.password, /at least 8 characters/)

        const expiredResponse = response()
        await authController.resetPassword({
            body: { token: 'x'.repeat(43), password: 'strong-pass-2026', confirmPassword: 'strong-pass-2026' },
        }, expiredResponse, (error) => { throw error })
        assert.equal(expiredResponse.statusCode, 400)
    } finally {
        AuthToken.findOne = originalFindOne
        AuthToken.findOneAndUpdate = originalFindOneAndUpdate
    }
})

test('forgot-password requests are rate-limited without exposing email existence', async () => {
    const app = require('../app')
    const server = await new Promise((resolve) => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
    })
    const baseUrl = `http://127.0.0.1:${server.address().port}`

    try {
        const responses = []
        for (let attempt = 0; attempt < 6; attempt += 1) {
            responses.push(await fetch(`${baseUrl}/api/auth/forgot-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: 'invalid' }),
            }))
        }
        assert.equal(responses.slice(0, 5).every((item) => item.status === 200), true)
        assert.equal(responses[5].status, 429)
    } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
})
