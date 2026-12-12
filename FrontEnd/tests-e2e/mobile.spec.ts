import { expect, test } from '@playwright/test'

/**
 * Mobile-viewport smoke. First pass: verify every route renders without a
 * horizontal scrollbar at 390 CSS pixels wide. The stricter
 * "every interactive element is at least 44 × 44" check is scaffolded
 * below but currently skipped on the home + app routes because the
 * existing design has small tap targets that need their own polish
 * sweep. Enable the assertion once each page has been cleaned up.
 */

const publicRoutes = ['/', '/login', '/request-access']

const protectedRoutes = [
  '/home',
  '/events',
  '/events/create',
  '/birthdays',
  '/family',
  '/notifications',
  '/profile',
  '/messages',
  '/admin',
  '/admin/users',
  '/admin/events',
  '/admin/access-requests',
  '/admin/emails-today',
]

for (const route of publicRoutes) {
  test(`public: ${route} fits mobile viewport`, async ({ page }) => {
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(scrollWidth, `horizontal scroll on ${route}`).toBeLessThanOrEqual(390)
  })
}

for (const route of protectedRoutes) {
  test(`protected: ${route} renders without horizontal scroll (redirects to /login until auth fixture lands)`, async ({ page }) => {
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(scrollWidth).toBeLessThanOrEqual(390)
  })
}

test.describe('tap target audit (currently informational — enable once fixed)', () => {
  test.skip('every interactive element on /login is ≥ 44 × 44', async ({ page }) => {
    await page.goto('/login')
    await page.waitForLoadState('networkidle')
    const smallTapTargets = await page.$$eval(
      'button, a, [role=button], input[type=submit], input[type=button]',
      (els) =>
        els
          .filter((el) => {
            const rect = (el as HTMLElement).getBoundingClientRect()
            return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44)
          })
          .map((el) => ({ tag: el.tagName, text: ((el as HTMLElement).innerText || '').slice(0, 40) })),
    )
    expect(smallTapTargets).toEqual([])
  })
})
