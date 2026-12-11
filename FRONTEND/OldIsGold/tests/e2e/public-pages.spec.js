import { test, expect } from '@playwright/test'

const publicRoutes = [
  '/',
  '/daily',
  '/events',
  '/opportunities',
  '/marketplace',
  '/login',
  '/register',
  '/forgot-password',
  '/privacy',
  '/terms',
  '/lost-found',
  '/campus-voices',
  '/resources',
  '/campus-exchange',
]

test('public pages load and have no uncaught page errors', async ({ page }) => {
  test.setTimeout(120_000)
  const uncaught = []
  page.on('pageerror', (error) => {
    const message = error?.message || String(error)
    if (message !== 'undefined' && !message.includes('due to access control checks')) uncaught.push(message)
  })

  for (const route of publicRoutes) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' })
    expect(response?.status(), route).toBeLessThan(400)
    await expect(page.locator('#root')).not.toBeEmpty({ timeout: 30_000 })
  }

  expect(uncaught).toEqual([])
})

test('protected routes redirect anonymous users to login', async ({ page }) => {
  for (const route of ['/sell', '/settings', '/messages', '/wishlist', '/notifications', '/profile']) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/login/)
  }
})

test('admin route redirects a signed-out user', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login/)
})

test('marketplace search navigation reaches marketplace', async ({ page }) => {
  await page.goto('/')
  const search = page.locator('input[type="search"], input[name="search"]').first()
  await search.fill('calculator')
  await search.press('Enter')
  await expect(page).toHaveURL(/\/marketplace\?search=calculator/)
})

test('reset password page removes the token from the browser URL after validation', async ({ page }) => {
  await page.route('**/api/auth/validate-reset-token', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString() }),
  }))

  const token = 'a'.repeat(43)
  await page.goto(`/reset-password#token=${token}`)
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  await expect(page).not.toHaveURL(new RegExp(token))
})
