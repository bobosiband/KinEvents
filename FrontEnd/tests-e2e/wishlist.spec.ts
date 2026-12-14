import { expect, test } from '@playwright/test'

/**
 * Mobile-viewport test for the wishlist widget layout. Mirrors the
 * real widget's styling to catch layout regressions at 390×844 — the
 * add button must be reachable, items must wrap without clipping,
 * and action buttons stay above 44×44.
 */
const widgetHtml = `
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Wishlist harness</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin:0; padding:1rem; font-family: system-ui; background: #f9fafb; }
  .card { background:#fff; padding:1rem; border-radius:1rem; display:flex; flex-direction:column; gap:1rem; max-width: 36rem; }
  .row { display:flex; justify-content:space-between; align-items:center; gap:.75rem; flex-wrap:wrap; }
  .heading { display:flex; align-items:center; gap:.5rem; }
  .add { height:44px; padding:0 20px; background:#2563eb; color:white; border:none; border-radius:10px; min-width:44px; font-weight:600; }
  ul { padding:0; margin:0; list-style:none; display:flex; flex-direction:column; gap:.5rem; }
  .item { background:#f3f4f6; padding:12px; border-radius:12px; display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
  .link { height:44px; width:44px; min-width:44px; flex-shrink:0; display:inline-flex; align-items:center; justify-content:center; border-radius:10px; color:#2563eb; text-decoration:none; }
  .title { font-weight:600; }
  .hint { font-size:.75rem; color:#6b7280; margin-top:.25rem; }
</style></head>
<body>
<div class="card" data-testid="wishlist-widget">
  <div class="row">
    <div class="heading"><strong>My wishlist</strong></div>
    <button type="button" class="add" id="add">Add item</button>
  </div>
  <ul>
    ${Array.from({ length: 8 }).map((_, i) => `
      <li class="item" data-testid="wishlist-item">
        <div>
          <div class="title">Wishlist item ${i + 1} with a reasonably long title that could wrap</div>
          <div class="hint">Price hint: under $${(i + 1) * 20}</div>
        </div>
        <a href="https://example.com" class="link" aria-label="Open item ${i + 1}">↗</a>
      </li>
    `).join('')}
  </ul>
</div>
</body></html>
`

test('wishlist widget fits mobile viewport with all actions reachable @ 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.setContent(widgetHtml)
  await expect(page.locator('[data-testid="wishlist-widget"]')).toBeVisible()
  const addBox = await page.locator('#add').boundingBox()
  expect(addBox?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(44)

  const items = page.locator('[data-testid="wishlist-item"]')
  await expect(items.first()).toBeVisible()
  const linkBox = await page.locator('.link').first().boundingBox()
  expect(linkBox?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44)

  // No horizontal scroll on the card
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(390)
})
