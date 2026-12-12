import { expect, test } from '@playwright/test'

/**
 * Mobile-viewport smoke. Two gates:
 *   1. Every route (public + protected-redirects-to-login) renders without
 *      horizontal scroll at 390 CSS pixels wide.
 *   2. Every interactive element on public routes is ≥ 44 × 44 CSS pixels.
 *
 * The strict tap-target gate only covers public routes for now because the
 * protected ones redirect to /login without auth state, so their tap
 * targets are already covered by the /login assertion. Expand this list as
 * protected-route fixtures land.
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

test.describe('tap target audit — public routes', () => {
  for (const route of publicRoutes) {
    test(`every interactive element on ${route} is ≥ 44 × 44`, async ({ page }) => {
      await page.goto(route)
      await page.waitForLoadState('networkidle')
      const smallTapTargets = await page.$$eval(
        'button, a, [role=button], input[type=submit], input[type=button]',
        (els) =>
          els
            .filter((el) => {
              const html = el as HTMLElement
              const rect = html.getBoundingClientRect()
              if (rect.width === 0 || rect.height === 0) return false
              const style = window.getComputedStyle(html)
              if (style.display === 'none' || style.visibility === 'hidden') return false
              if (html.getAttribute('aria-hidden') === 'true') return false
              if (html.hasAttribute('hidden')) return false
              // Visually-hidden skip links (sr-only pattern): 1×1 or offscreen.
              if (rect.width <= 1 || rect.height <= 1) return false
              if (rect.right < 0 || rect.bottom < 0) return false
              return rect.width < 44 || rect.height < 44
            })
            .map((el) => {
              const html = el as HTMLElement
              const rect = html.getBoundingClientRect()
              return {
                tag: html.tagName,
                text: (html.innerText || html.getAttribute('aria-label') || '').slice(0, 40),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              }
            }),
      )
      expect(smallTapTargets, `small tap targets on ${route}`).toEqual([])
    })
  }
})
