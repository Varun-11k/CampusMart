const test = require('node:test')
const assert = require('node:assert/strict')
const nodemailer = require('nodemailer')
const { getMailConfig, sendAccountEmail } = require('../services/authEmailService')

const smtpEnvironmentKeys = ['EMAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_URL']

function withBrevoConfig(callback) {
    const originalEnvironment = Object.fromEntries(smtpEnvironmentKeys.map((key) => [key, process.env[key]]))
    for (const key of smtpEnvironmentKeys) delete process.env[key]
    Object.assign(process.env, {
        EMAIL_FROM: 'CampusMart <noreply@example.edu>',
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: 'test-smtp-login',
        SMTP_PASSWORD: 'test-smtp-key',
    })
    return Promise.resolve()
        .then(callback)
        .finally(() => {
            for (const [key, value] of Object.entries(originalEnvironment)) {
                if (value === undefined) delete process.env[key]
                else process.env[key] = value
            }
        })
}

test('Brevo SMTP configuration uses the configured host, port, secure flag, and credentials', () => withBrevoConfig(() => {
    const originalCreateTransport = nodemailer.createTransport
    let transportOptions
    nodemailer.createTransport = (options) => {
        transportOptions = options
        return { sendMail: async () => ({}) }
    }

    try {
        const config = getMailConfig()
        assert.equal(config.provider, 'smtp')
        assert.equal(config.from, 'CampusMart <noreply@example.edu>')
        assert.deepEqual(transportOptions, {
            host: 'smtp-relay.brevo.com',
            port: 587,
            secure: false,
            auth: { user: 'test-smtp-login', pass: 'test-smtp-key' },
        })
    } finally {
        nodemailer.createTransport = originalCreateTransport
    }
}))

test('SMTP account emails include the branded HTML and text alternatives', () => withBrevoConfig(async () => {
    const originalCreateTransport = nodemailer.createTransport
    let sentMessage
    nodemailer.createTransport = () => ({
        sendMail: async (message) => { sentMessage = message },
    })

    try {
        const delivered = await sendAccountEmail({
            email: 'student@example.edu',
            subject: 'Reset your CampusMart password',
            text: 'Plain text reset link',
            html: '<main>Branded reset link</main>',
        })
        assert.equal(delivered, true)
        assert.equal(sentMessage.to, 'student@example.edu')
        assert.equal(sentMessage.text, 'Plain text reset link')
        assert.equal(sentMessage.html, '<main>Branded reset link</main>')
    } finally {
        nodemailer.createTransport = originalCreateTransport
    }
}))

test('SMTP delivery failures are rejected for the caller to handle', () => withBrevoConfig(async () => {
    const originalCreateTransport = nodemailer.createTransport
    nodemailer.createTransport = () => ({
        sendMail: async () => { throw new Error('test SMTP failure') },
    })

    try {
        await assert.rejects(sendAccountEmail({
            email: 'student@example.edu',
            subject: 'Reset your CampusMart password',
            text: 'Reset link',
        }), /test SMTP failure/)
    } finally {
        nodemailer.createTransport = originalCreateTransport
    }
}))
