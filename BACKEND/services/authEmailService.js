const nodemailer = require('nodemailer')

function getMailConfig() {
    const from = process.env.EMAIL_FROM
    if (!from) return null

    const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: pass } = process.env
    if (host) {
        if (!user || !pass) return null

        const port = Number(process.env.SMTP_PORT || 587)
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be a valid port')

        return {
            from,
            provider: 'smtp',
            transport: nodemailer.createTransport({
                host,
                port,
                secure: process.env.SMTP_SECURE === 'true',
                auth: { user, pass },
            }),
        }
    }

    if (process.env.SMTP_URL) {
        return { from, provider: 'smtp', transport: nodemailer.createTransport(process.env.SMTP_URL) }
    }

    return null
}

async function sendAccountEmail({ email, subject, text, html }) {
    const config = getMailConfig()
    if (!config) return false
    await config.transport.sendMail({ from: config.from, to: email, subject, text, html })
    return true
}

function buildFrontendLink(path, token) {
    const base = process.env.FRONTEND_URL
    if (!base) return null
    const url = new URL(path, base)
    url.hash = new URLSearchParams({ token }).toString()
    return url.toString()
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
    })[character])
}

function buildPasswordResetEmail({ name, resetUrl }) {
    const safeName = escapeHtml(name || 'CampusMart student')
    const safeUrl = escapeHtml(resetUrl)
    const html = `<!doctype html><html><body style="margin:0;background:#f3f6f4;font-family:Arial,sans-serif;color:#17382b"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden"><tr><td style="padding:24px;background:#1f684b;color:#ffffff"><strong style="font-size:22px">CampusMart</strong></td></tr><tr><td style="padding:32px 28px"><p>Hi ${safeName},</p><p>We received a request to reset your CampusMart password.</p><p style="text-align:center;margin:28px 0"><a href="${safeUrl}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#287654;color:#ffffff;text-decoration:none;font-weight:bold">Reset my password</a></p><p>This link expires in 15 minutes and can be used once.</p><p style="color:#68756f;font-size:13px">If you did not request this, ignore this email. Your password will not change.</p></td></tr></table></td></tr></table></body></html>`
    const text = `Hi ${name || 'CampusMart student'},\n\nWe received a request to reset your CampusMart password.\n\nReset your password: ${resetUrl}\n\nThis link expires in 15 minutes and can be used once.\n\nIf you did not request this, ignore this email. Your password will not change.`
    return { html, text }
}

module.exports = { sendAccountEmail, buildFrontendLink, getMailConfig, buildPasswordResetEmail }
