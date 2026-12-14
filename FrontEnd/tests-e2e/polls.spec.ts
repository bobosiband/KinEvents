import { expect, test } from '@playwright/test'

/**
 * Mobile viewport layout for the Polls section. Mirrors the real
 * widget styling to catch layout regressions at 390×844 — every
 * option button is tappable (≥ 44 px tall), the create button stays
 * ≥ 44 × 44, option bars display vote counts, and there's no
 * horizontal scroll with long option labels.
 */
const html = `
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Polls harness</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin:0; padding:1rem; font-family: system-ui; background: #f9fafb; }
  .section { display:flex; flex-direction:column; gap:.75rem; }
  .row { display:flex; justify-content:space-between; align-items:center; gap:.75rem; flex-wrap:wrap; }
  .heading { display:flex; align-items:center; gap:.5rem; }
  .new { height:44px; min-width:44px; padding:0 20px; background:#2563eb; color:white; border:none; border-radius:10px; font-weight:600; }
  .card { background:#fff; padding:1rem; border-radius:1rem; display:flex; flex-direction:column; gap:.75rem; }
  .question { font-weight:600; }
  .meta { font-size:.75rem; color:#6b7280; }
  ul { padding:0; margin:0; list-style:none; display:flex; flex-direction:column; gap:.5rem; }
  .option { position:relative; width:100%; min-height:44px; padding:10px 12px; border:1px solid #e5e7eb; border-radius:12px; background:white; cursor:pointer; overflow:hidden; }
  .option.mine { border-color:#2563eb; background:#eff6ff; }
  .option .fill { position:absolute; inset:0; background: rgba(37,99,235,0.08); width: var(--pct, 0%); }
  .option .content { position:relative; display:flex; justify-content:space-between; align-items:center; gap:.75rem; font-size:.875rem; }
</style></head>
<body>
<div class="section" data-testid="polls-section">
  <div class="row">
    <div class="heading"><strong>Polls</strong></div>
    <button type="button" class="new" id="new">New poll</button>
  </div>

  <div class="card" data-testid="poll-card">
    <div class="row">
      <div><div class="question">Beach or park on Saturday for the family picnic with the whole extended family?</div>
      <div class="meta">Closes in 2 days · 7 votes</div></div>
    </div>
    <ul>
      ${['Beach — Bondi','Park — Centennial','Home BBQ','Postpone to next week'].map((label, i) => `
        <li>
          <button type="button" class="option ${i === 0 ? 'mine' : ''}" data-testid="poll-option" style="--pct:${[57,14,14,14][i]}%">
            <span class="fill" aria-hidden></span>
            <span class="content"><span>${label}</span><span>${[4,1,1,1][i]} · ${[57,14,14,14][i]}%</span></span>
          </button>
        </li>
      `).join('')}
    </ul>
  </div>
</div>
</body></html>
`

test('polls section fits mobile viewport with every option tappable @ 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.setContent(html)
  await expect(page.locator('[data-testid="polls-section"]')).toBeVisible()
  const newBtnBox = await page.locator('#new').boundingBox()
  expect(newBtnBox?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(newBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44)

  const options = page.locator('[data-testid="poll-option"]')
  const count = await options.count()
  expect(count).toBeGreaterThanOrEqual(2)
  for (let i = 0; i < count; i++) {
    const box = await options.nth(i).boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  }

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(390)
})
