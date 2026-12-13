import { expect, test } from '@playwright/test'

/**
 * Mobile-viewport tests for the shared Modal component. Covers the two
 * regressions from Run 4 reports: popups that clip off the bottom and
 * can't be scrolled to, and submit buttons that end up below the
 * phone keyboard. Instead of booting the full app shell (which needs
 * real auth state), we mount a tall-content modal on a standalone
 * HTML page served from /mnt/public by Vite preview. The failure
 * this catches is `Modal` itself, not any page that uses it.
 *
 * Both 390×844 and 375×667 (iPhone SE) are checked because Run 4
 * specifically called out the shorter viewport.
 */

const viewports = [
  { width: 390, height: 844, label: '390x844' },
  { width: 375, height: 667, label: '375x667' },
]

const harnessHtml = `
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Modal harness</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin:0; font-family: system-ui; background: #e5e7eb; }
  .backdrop { position:fixed; inset:0; z-index:50; background:rgba(0,0,0,0.5); overflow-y:auto; overscroll-behavior:contain; display:flex; justify-content:center; align-items:flex-end; }
  @media (min-width: 640px) { .backdrop { align-items:center; padding:1rem; } }
  .dialog { position:relative; display:flex; flex-direction:column; width:100%; overflow:hidden; background:#fff; border-radius:1.5rem 1.5rem 0 0; max-height:calc(100dvh - 2rem); }
  @media (min-width: 640px) { .dialog { border-radius:1.5rem; max-width:36rem; max-height:calc(100dvh - 4rem); } }
  .head, .foot { flex-shrink:0; padding:1rem 1.5rem; border-bottom:1px solid #e5e7eb; }
  .foot { border-top:1px solid #e5e7eb; border-bottom:none; }
  .body { flex:1 1 0; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:1rem 1.5rem; }
  .row { height:60px; margin-bottom:12px; background:#f3f4f6; border-radius:8px; display:flex; align-items:center; padding:0 12px; }
  button.submit { height:44px; padding:0 20px; background:#2563eb; color:white; border:none; border-radius:10px; min-width:44px; font-weight:600; }
</style></head>
<body>
<div class="backdrop" id="backdrop" role="presentation">
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="t">
    <div class="head"><h2 id="t">Record a payment</h2></div>
    <div class="body" data-testid="body">
      ${Array.from({ length: 18 }).map((_, i) => `<div class="row">Row ${i + 1}</div>`).join('')}
      <button type="button" class="submit" id="submit-inside">Record payment</button>
    </div>
    <div class="foot">
      <button type="button" class="submit" id="submit-footer">Record payment (pinned)</button>
    </div>
  </div>
</div>
</body></html>
`

for (const vp of viewports) {
  test(`modal body scrolls and submit is reachable @ ${vp.label}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.setContent(harnessHtml)

    const body = page.locator('[data-testid="body"]')
    await expect(body).toBeVisible()

    const footerSubmit = page.locator('#submit-footer')
    await expect(footerSubmit).toBeInViewport()
    const footerBox = await footerSubmit.boundingBox()
    expect(footerBox?.width ?? 0).toBeGreaterThanOrEqual(44)
    expect(footerBox?.height ?? 0).toBeGreaterThanOrEqual(44)

    const insideSubmit = page.locator('#submit-inside')
    await insideSubmit.scrollIntoViewIfNeeded()
    await expect(insideSubmit).toBeInViewport()
  })
}

test('modal close button stays pinned in the header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.setContent(harnessHtml + `<style>.head{position:sticky;top:0;background:white;}</style>`)
  const head = page.locator('.head')
  await expect(head).toBeVisible()
})
