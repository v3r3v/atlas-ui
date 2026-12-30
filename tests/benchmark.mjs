import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { createScheduler, allDays } from '../packages/gantt/dist/index.js'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(13500)
page.on('pageerror', (e) => console.error(e.message))
const ready = async () => page.locator('.ag-scroll[data-busy=false] .ag-row').first().waitFor()
try {
  await page.goto('http://127.0.0.1:5177/')
  await ready()
  for (const [option, n] of [
    [4, 1000],
    [5, 10000],
    [6, 100000],
  ]) {
    const tasks = Array.from({ length: n }, (_, i) => ({
      id: 't' + i,
      name: 'Activity ' + i,
      start: 20818 + (i % 10),
      duration: 2,
      progress: 0,
      links: i % 8 ? [{ from: 't' + (i - 1), type: 'FS', lag: 0 }] : [],
    }))
    const p = { tasks, auto: true, name: 'Test', calendar: allDays(), baselines: [], markers: [] }
    const schedule = createScheduler(),
      start = performance.now()
    const first = schedule(p),
      cold = Math.round(performance.now() - start)
    const edit = performance.now()
    const updated = schedule({ ...p, tasks: [{ ...tasks[0], duration: 4 }, ...tasks.slice(1)] })
    const recalc = Math.round(performance.now() - edit)
    assert.equal(updated.recomputed, 8)
    assert.equal(updated.rows.get('t7').end, first.rows.get('t7').end + 2)
    const before = performance.now()
    await page.getByLabel('Project example').selectOption(String(option))
    await page
      .locator('.ag-footer b')
      .filter({ hasText: new RegExp('^' + n.toLocaleString('en-US') + '$') })
      .waitFor()
    await ready()
    const load = Math.round(performance.now() - before)
    const count = await page.locator('.ag-row').count()
    assert.ok(count < 40)
    const scroll = await page.locator('.ag-scroll').evaluate(async (el) => {
      const start = performance.now()
      el.scrollTop = el.scrollHeight - el.clientHeight
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      return Math.round(performance.now() - start)
    })
    await page.locator('[data-pos="' + (n - 1) + '"]').waitFor()
    const b = await page
      .locator('.ag-bar')
      .evaluateAll((els) =>
        els
          .map((e) => e.getBoundingClientRect().toJSON())
          .find((b) => b.x > 448 && b.x + b.width < 1370 && b.y > 305 && b.y < 790),
      )
    if (!b) throw Error('Expected a task bar')
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    // Capture drop to committed UI inside Chrome, excluding automation polling delays.
    await page.locator('.ag-top [aria-label="Undo"]').evaluate((button) => {
      if (!button.disabled) throw Error('Expected a fresh schedule')
      window.commitLatency = new Promise((resolve) => {
        window.addEventListener(
          'pointerup',
          () => {
            const start = performance.now()
            const observer = new MutationObserver(() => {
              if (button.disabled) return
              observer.disconnect()
              resolve(Math.round(performance.now() - start))
            })
            observer.observe(button, { attributes: true, attributeFilter: ['disabled'] })
          },
          { once: true, capture: true },
        )
      })
    })
    await page.mouse.down()
    const drag = performance.now()
    await page.mouse.move(b.x + b.width / 2 + 36, b.y + b.height / 2, { steps: 12 })
    await page.mouse.up()
    await page.locator('.ag-top [aria-label="Undo"]:enabled').waitFor()
    const saved = Math.round(performance.now() - drag)
    const drop = await page.evaluate(() => window.commitLatency)
    console.log(JSON.stringify({ n, cold, recalc, load, count, scroll, saved, drop }))
  }
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-280))
  throw e
} finally {
  await browser.close()
}
