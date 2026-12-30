import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('.qa', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1470, height: 900 } })
p.setDefaultTimeout(7000)
const origin = 'http://127.0.0.1:5177'
const errors = [],
  pages = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (new URL(r.url()).origin !== origin) errors.push(r.url().slice(0, 90))
  if (r.url().endsWith('/page')) pages.push(r.postDataJSON())
})
const ready = () => p.locator('[role=grid][aria-busy=false] [data-index="0"]').waitFor()
const btn = (name) => p.getByRole('button', { name, exact: true })
const cell = (i, j) => p.locator('[data-index="' + i + '"] .at-cell').nth(j)
const snap = (name) => p.screenshot({ path: '.qa/' + name + '.png', animations: 'disabled' })
try {
  await p.goto(origin + '/#playground')
  await ready()
  await btn('Next page').click()
  await cell(0, 0).filter({ hasText: '#0000101' }).waitFor()
  assert.equal(pages.filter((q) => q.offset === 100).length, 1)
  assert.ok(pages.find((q) => q.offset === 100).after)
  await btn('Status options').click()
  await btn('Filter by values').click()
  await p.getByRole('checkbox', { name: 'Pending' }).check()
  await p.getByRole('checkbox', { name: 'In transit' }).check()
  await snap('values')
  await btn('Apply values').click()
  await ready()
  assert.ok(
    (await p.locator('.at-line-row .badge').allTextContents()).every((x) =>
      ['Pending', 'In transit'].includes(x),
    ),
  )
  assert.equal(await p.evaluate(() => JSON.stringify(localStorage).includes('Pending')), false)
  await btn('Units options').click()
  await btn('Conditional formatting').click()
  await p.getByLabel('Value', { exact: true }).fill('1')
  await btn('amber').click()
  await btn('Apply rules').click()
  await p.locator('.at-line-row [data-tone="amber"]').first().waitFor()
  await btn('Customer options').click()
  await btn('Fit to content').click()
  await btn('Fullscreen').click()
  await p.locator('.at-focus').waitFor()
  await btn('Exit fullscreen').click()
  await p.locator('.at-focus').waitFor({ state: 'hidden' })
  await btn('Table tools').click()
  await btn('Audit history').click()
  await p.locator('.at-event').first().waitFor()
  await p.keyboard.press('Escape')
  console.log('Cursor prefetch, value filters, formatting, autofit, fullscreen and audit panel OK')
  // Hold one rejected edit to inspect both the optimistic paint and the rollback.
  const previous = await cell(0, 6).innerText()
  const response = Promise.withResolvers()
  await p.route('**/api/edit', async (route) => {
    await response.promise
    await route.fulfill({ status: 409, json: { error: 'Concurrent change' } })
  })
  await cell(0, 6).dblclick()
  await p.getByLabel('Edit Units').fill('543')
  await p.getByLabel('Edit Units').press('Enter')
  try {
    await cell(0, 6).filter({ hasText: '543' }).waitFor()
    await p.locator('.at-state').filter({ hasText: 'Saving' }).waitFor()
  } finally {
    response.resolve()
  }
  await p.locator('.at-notice').filter({ hasText: 'Concurrent change' }).waitFor()
  await ready()
  assert.equal(await cell(0, 6).innerText(), previous)
  console.log('Optimistic paint and stale edit rollback OK')
  await p.goto(origin + '/#sheet')
  await p.locator('.at-tabs [aria-pressed=true]').filter({ hasText: 'Spreadsheet' }).waitFor()
  await ready()
  await cell(0, 6).click()
  await p.keyboard.press('Shift+ArrowDown')
  await p.keyboard.press('Shift+ArrowDown')
  assert.match(await p.locator('.at-stats').innerText(), /Count 3.*Sum 69.*Avg 23.*Min 12.*Max 34/)
  await snap('stats')
  await p.keyboard.press('Control+d')
  await cell(2, 6).filter({ hasText: '12' }).waitFor()
  await btn('Undo').click()
  await cell(2, 6).filter({ hasText: '34' }).waitFor()
  await cell(0, 6).click()
  await p.locator('.at-fill').dragTo(cell(3, 6))
  await cell(3, 6).filter({ hasText: '12' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Range statistics, keyboard fill, undo and drag handle OK')
} catch (err) {
  await snap('sheet-failure')
  console.log(errors)
  throw err
} finally {
  await browser.close()
}
