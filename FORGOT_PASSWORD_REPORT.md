# Forgot Password Implementation Report

## Files Involved

- Backend implementation: `BACKEND/services/authEmailService.js`, `BACKEND/services/authTokenService.js`, `BACKEND/controllers/authController.js`, `BACKEND/routes/authRoutes.js`, and `BACKEND/models/AuthToken.js`.
- Configuration and tests: `BACKEND/.env.example`, `BACKEND/tests/authEmailService.test.js`, `BACKEND/tests/passwordResetFlow.test.js`, and `BACKEND/tests/authSecurity.test.js`.
- Frontend: `FRONTEND/OldIsGold/src/pages/Login.jsx`, `FRONTEND/OldIsGold/src/pages/ForgotPassword.jsx`, `FRONTEND/OldIsGold/src/pages/ResetPassword.jsx`, `FRONTEND/OldIsGold/src/components/AuthField.jsx`, `FRONTEND/OldIsGold/src/services/api.js`, and `FRONTEND/OldIsGold/src/premium-ui.css`.
- Browser regression: `FRONTEND/OldIsGold/tests/e2e/public-pages.spec.js`.
- This setup/test report: `FORGOT_PASSWORD_REPORT.md`.

## Backend APIs

- `POST /api/auth/forgot-password`
- `POST /api/auth/validate-reset-token`
- `POST /api/auth/reset-password`

## Security Behavior

- Reset tokens are cryptographically random, stored only as SHA-256 hashes, expire after 15 minutes, and are one-time use.
- Previous unused reset tokens are invalidated when a new reset is requested.
- Forgot-password responses are deliberately generic for registered and unregistered emails.
- Password reset and forgot-password requests are rate-limited.
- Reset passwords require at least 8 characters.
- Successful reset passwords are bcrypt-hashed and invalidate existing JWT sessions.
- Raw reset tokens are never logged or stored.
- Password reset email uses Brevo SMTP through Nodemailer and includes both branded HTML and plain-text alternatives; the SMTP URL remains supported for existing deployments when `SMTP_HOST` is unset.
- The reset page removes the token fragment from the browser URL after capturing it.

## Database

No migration or new table is required. The flow reuses the existing `AuthToken` model, including its hashed-token field and expiry index. Expiry is also checked in the validation and atomic-consumption queries, so an expired token is rejected even before the TTL cleanup removes its record.

## Required Environment Variables

For Brevo SMTP:

```env
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-brevo-smtp-login
SMTP_PASSWORD=your-brevo-smtp-key
EMAIL_FROM=CampusMart <noreply@your-domain>
FRONTEND_URL=https://your-campusmart-domain
```

Without Brevo SMTP credentials (or an existing SMTP URL configuration) and `FRONTEND_URL`, no email is sent. The public response remains generic to prevent account enumeration; the backend logs a configuration or delivery failure without logging recipient details or reset tokens.

## Brevo Setup

1. Create a Brevo account and verify the sender/domain you intend to use.
2. Generate or retrieve the SMTP login and SMTP key in Brevo's SMTP settings (the SMTP key is not the account password).
3. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, and `FRONTEND_URL` in the backend environment.
4. Restart the backend.

## Testing

- Invalid reset token rejected.
- Unregistered forgot-password email returned the generic success response.
- Invalid reset password and mismatched confirmation rejected.
- Real MongoDB reset token validated successfully.
- Real password reset updated the account.
- Reusing the reset link was rejected.
- New password login succeeded.
- Old password login was rejected.
- Demo buyer password was restored after testing.
- Current backend suite: 137 passed, 0 failed.
- Current desktop/mobile Playwright suite: 10 passed.
- Frontend production build passed.
- SMTP settings, HTML/text delivery, failure handling, token cleanup, and rate limiting were tested with controlled test doubles. A live Brevo email was not sent during these checks; configure credentials and use a designated test mailbox to verify external delivery.
- The Playwright run emitted expected Vite proxy connection warnings for API requests because the backend was not running during the frontend-only browser suite.
