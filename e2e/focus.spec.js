// Where the keyboard is: every control of both apps shows the ring of docs/design.md (3px, V2/F2), the pickers of the top bar included (their
// <select> is invisible and clipped by its label, so the label draws the ring), and a field in error keeps its red edge while it has the focus.
import { randomUUID } from 'node:crypto'
import { test, expect, he, en, adminSignIn, allowConsoleErrors, SAMPLE_POINT, SCREEN_TITLES } from './fixtures.js'

/** Presses Tab until `locator` holds the focus (at most `max` presses): the focus reaches it the way a keyboard user's does, so :focus-visible matches. */
async function tabTo(page, locator, max = 40) {
  for (let i = 0; i < max; i++) {
    if (await locator.evaluate((el) => el === el.ownerDocument.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(locator, `Tab reached it in ${max} presses`).toBeFocused()
}

const ring = (el) => {
  const style = getComputedStyle(el)
  return { style: style.outlineStyle, width: style.outlineWidth }
}

test.describe('the pickers of the provider app', () => {
  test('the label of each shows the ring on keyboard focus', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: he['login.title'] })).toBeVisible()
    for (const label of [he['theme.label'], he['lang.label']]) {
      const picker = page.getByLabel(label)
      await tabTo(page, picker)
      const outline = await picker.evaluate((el) => {
        const style = getComputedStyle(el.closest('label'))
        return { style: style.outlineStyle, width: style.outlineWidth }
      })
      expect(outline, `the picker "${label}" has a ring`).toEqual({ style: 'solid', width: '3px' })
    }
  })

  test('a choice made after a click lets go of the focus, so no ring stays round the icon', async ({ page }) => {
    await page.goto('/')
    const picker = page.getByLabel(he['lang.label'])
    await picker.click() // Chromium keeps :focus-visible on a select that was clicked
    await picker.selectOption('en')
    await expect(page.getByRole('heading', { name: en['login.title'] })).toBeVisible()
    await expect(page.getByLabel(en['lang.label'])).not.toBeFocused()
    expect(await page.getByLabel(en['lang.label']).evaluate((el) => getComputedStyle(el.closest('label')).outlineStyle), 'no ring').toBe('none')
  })

  test('a choice with the keyboard keeps the focus on the picker', async ({ page }) => {
    await page.goto('/')
    await tabTo(page, page.getByLabel(he['lang.label']))
    await page.getByLabel(he['lang.label']).selectOption('en')
    await expect(page.getByRole('heading', { name: en['login.title'] })).toBeVisible()
    await expect(page.getByLabel(en['lang.label'])).toBeFocused()

    await tabTo(page, page.getByLabel(en['theme.label']))
    await page.getByLabel(en['theme.label']).selectOption('dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByLabel(en['theme.label'])).toBeFocused()
  })
})

test.describe('the committee app', () => {
  // The sign-in screen asks /api/admin/me before anyone is signed in: the browser notes that 401 as a console error.
  test.beforeEach(({ page }) => allowConsoleErrors(page, /status of 401/))

  test('an icon button shows the ring on keyboard focus', async ({ page }) => {
    await adminSignIn(page, 'points')
    const button = page.getByRole('button', { name: 'הדפסת כל השלטים' })
    await tabTo(page, button)
    expect(await button.evaluate(ring)).toEqual({ style: 'solid', width: '3px' })
  })

  test('a field in error keeps the danger colour of its edge while it has the focus', async ({ page }) => {
    await adminSignIn(page, 'points')
    await page.getByRole('button', { name: 'נקודה חדשה', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
    const name = dialog.getByLabel('שם הנקודה')
    await name.press('Enter') // submits the form with no name
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toBeFocused()
    const { edge, danger } = await name.evaluate((el) => {
      const probe = el.ownerDocument.createElement('i')
      probe.style.color = 'var(--w-danger)'
      el.parentElement.append(probe)
      const danger = getComputedStyle(probe).color
      probe.remove()
      return { edge: getComputedStyle(el).borderTopColor, danger }
    })
    expect(edge, 'the red edge shows with the focus on the field').toBe(danger)
  })
})

// WCAG 2.4.11: on a phone the sticky top row (.a-top) is over the top of the page and the floating tab bar over its bottom, and a control that
// the keyboard focuses must not stand under either. The bottom is the scroll padding of the root and the top the scroll margin of the controls
// of the main column (src/admin/admin.css): this is the test of both, at the phone of the committee's pictures. A text field needs more in WebKit,
// whoever moves the focus to it (the keyboard, or the code after a refused save): `revealField` in src/pages/AdminApp.jsx, the last tests here.
test.describe('what the keyboard focuses on a phone is clear of the top row and the tab bar', () => {
  test.beforeEach(({ page }) => allowConsoleErrors(page, /status of 401/))

  const POINTS_MADE = 12 // enough cards for the Points screen to be about three screens tall at 360 x 640
  const PRESSES = 80 // the cards have four or five controls each, so this reaches the other end with room to spare

  /** Where the focus is, written for a failure message, and the room it has: its box, the top row's bottom, the tab bar's top. */
  const whereFocus = (page) => page.evaluate(async () => {
    // the scroll of a focus may land some frames after the key in WebKit: wait until the page has stood still for ten frames
    for (let still = 0, last = -1, frames = 0; still < 10 && frames < 200; frames++) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      still = window.scrollY === last ? still + 1 : 0
      last = window.scrollY
    }
    const el = document.activeElement
    const box = el.getBoundingClientRect()
    const name = el.getAttribute('aria-label') || el.labels?.[0]?.textContent.trim() || el.textContent.trim().slice(0, 40) || el.tagName
    return {
      name: `<${el.tagName.toLowerCase()}> "${name}"`,
      inMain: !!el.closest('.a-main'),
      inBar: !!el.closest('.a-tabbar'),
      top: box.top, bottom: box.bottom,
      rowBottom: document.querySelector('.a-top').getBoundingClientRect().bottom,
      barTop: document.querySelector('.a-tabbar').getBoundingClientRect().top,
      scrollY: window.scrollY,
      hit: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el,
    }
  })

  /** The focused control is wholly between the top row and the tab bar: both bounds on every press, whichever way the walk goes. */
  const expectClear = (at, press) => {
    const where = `press ${press}: ${at.name} (top ${at.top}, bottom ${at.bottom}, scrolled ${at.scrollY}px)`
    expect(at.top, `${where} is wholly below the top row, which ends at ${at.rowBottom}`).toBeGreaterThanOrEqual(at.rowBottom)
    expect(at.bottom, `${where} is wholly above the tab bar, which starts at ${at.barTop}`).toBeLessThanOrEqual(at.barTop)
  }

  /**
   * Makes the Points screen long and runs `check` on it. `name` is a building name that only this page is answered with (page.route: the shared
   * building is never changed, other specs read it and run at the same time); `textScale` sets the root font size, as a person's larger text
   * does, after the page has loaded.
   */
  async function withLongPoints(page, check, { name, textScale } = {}) {
    const tag = randomUUID().slice(0, 6)
    await page.setViewportSize({ width: 360, height: 640 })
    if (name) {
      await page.route('**/api/admin/building', async (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        const response = await route.fetch()
        const json = await response.json()
        await route.fulfill({ response, json: { ...json, building: { ...json.building, name } } })
      })
    }
    await adminSignIn(page, 'settings') // not the Points: the app keeps the list it loaded, and the points below do not exist yet
    const made = []
    try {
      for (let n = 1; n <= POINTS_MADE; n++) {
        const created = await page.request.post('/api/admin/points', { data: { name: `נקודת מקלדת ${n} ${tag}`, lat: SAMPLE_POINT.lat, lng: SAMPLE_POINT.lng, gps_mode: 'none' } })
        expect(created.ok(), `point ${n} was made`).toBe(true)
        made.push((await created.json()).point)
      }
      await page.goto('/admin#points')
      await expect(page.getByRole('heading', { level: 1, name: SCREEN_TITLES.points, exact: true })).toBeVisible()
      await expect(page.getByText(`נקודת מקלדת ${POINTS_MADE} ${tag}`)).toBeVisible()
      await expect(page.getByRole('status').filter({ hasText: 'טוען' })).toHaveCount(0)
      if (textScale) await page.evaluate((scale) => { document.documentElement.style.fontSize = `${scale * 100}%` }, textScale)
      expect(await page.evaluate(() => document.documentElement.scrollHeight), 'the list is long enough to scroll').toBeGreaterThan(640 * 2)
      await check()
    } finally {
      for (const point of made) await page.request.delete(`/api/admin/points/${point.id}`, { data: {} })
    }
  }

  /** From the end of the page, Shift+Tab up through every control of the list: each one stands clear of the top row and the tab bar. */
  async function walkUp(page) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.evaluate(() => { document.activeElement?.blur() })
    let inMain = 0
    let lowestScroll = Infinity
    for (let press = 1; press <= PRESSES; press++) {
      await page.keyboard.press('Shift+Tab')
      const at = await whereFocus(page)
      if (!at.inMain) {
        if (inMain > 0) break // the focus went on past the first control of the page (the row's own buttons)
        continue // the tab bar, which the walk up starts from
      }
      inMain += 1
      lowestScroll = Math.min(lowestScroll, at.scrollY)
      expectClear(at, press)
    }
    expect(inMain, 'the walk went through the controls of the list').toBeGreaterThan(POINTS_MADE)
    expect(lowestScroll, 'the walk came back up the page').toBeLessThan(200)
  }

  test('Shift+Tab up a long list never leaves a control under the top row', async ({ page }) => {
    await withLongPoints(page, () => walkUp(page))
  })

  // The row is as tall as its text, which grows with the text size (rem), and its name stops at two lines. With the one-line seed name the account
  // button (44px) sets its height, so only a long name shows the room that the margin must have. The name is 80 characters, the most the API takes.
  test('Shift+Tab up a long list clears a top row of two lines of the name at a larger text size', async ({ page }) => {
    await withLongPoints(page, async () => {
      const row = await page.locator('.a-top').evaluate((el) => el.getBoundingClientRect().height)
      expect(row, 'the row is taller than the margin of the default text size (98 + 12px), so the name is two lines and the text is larger').toBeGreaterThan(110)
      await walkUp(page)
    }, { name: 'ש'.repeat(80), textScale: 1.25 })
  })

  test('Tab down a long list never leaves a control under the tab bar', async ({ page }) => {
    await withLongPoints(page, async () => {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.evaluate(() => { document.activeElement?.blur() })
      let inMain = 0
      let highestScroll = 0
      for (let press = 1; press <= PRESSES; press++) {
        await page.keyboard.press('Tab')
        const at = await whereFocus(page)
        if (!at.inMain) {
          if (inMain > 0) break // the focus went on to the tab bar, past the last control of the page
          continue // the row's own buttons, which the walk down starts from
        }
        inMain += 1
        highestScroll = Math.max(highestScroll, at.scrollY)
        expectClear(at, press)
      }
      expect(inMain, 'the walk went through the controls of the list').toBeGreaterThan(POINTS_MADE)
      expect(highestScroll, 'the walk went down the page').toBeGreaterThan(640)
    })
  })

  /** Opens the Settings screen and gives the text fields of its building form. At the page's end the first of them are above the screen. */
  async function openBuildingForm(page) {
    await page.setViewportSize({ width: 360, height: 640 })
    await adminSignIn(page, 'settings')
    const field = (label) => page.getByLabel(label, { exact: true })
    const fields = { name: field('שם הבניין'), address: field('כתובת הבניין'), contact: field('פרטי קשר לפניות בנושא פרטיות') }
    await expect(fields.name).toBeVisible()
    return fields
  }
  /** Scrolls on to the end of the page, as a person does, once the scroll of the last focus is over (it comes a frame after the focus). */
  async function toTheEnd(page) {
    await whereFocus(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  }

  test('a refused save shows the refused field clear of the top row', async ({ page }) => {
    const { name } = await openBuildingForm(page)
    await name.fill('בניין\tהדוגמה') // a character that cannot be saved: the server is not asked, and the shared building keeps its name
    await toTheEnd(page)
    const start = await name.evaluate((el) => document.querySelector('.a-top').getBoundingClientRect().bottom - el.getBoundingClientRect().top)
    expect(start, 'the field starts above the end of the row').toBeGreaterThan(0)
    await page.getByRole('button', { name: 'שמירה', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'השם מכיל תווים שאי אפשר לשמור' })).toBeVisible()
    await expect(name).toBeFocused()
    const at = await whereFocus(page)
    expectClear(at, 'the refusal')
    expect(at.hit, 'the field is what stands at its centre, and nothing over it').toBe(true)
  })

  test('Shift+Tab to a text field never leaves it under the top row', async ({ page }) => {
    const { name, address, contact } = await openBuildingForm(page)
    for (const [from, to] of [[contact, address], [address, name]]) {
      await from.focus()
      await toTheEnd(page) // the person has scrolled on since
      await page.keyboard.press('Shift+Tab')
      await expect(to).toBeFocused()
      expectClear(await whereFocus(page), 'Shift+Tab')
    }
  })

  test('a refused save in a dialog shows the whole refused field, and the page behind stays where it is', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await adminSignIn(page, 'points')
    await page.getByRole('button', { name: 'נקודה חדשה', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
    const name = dialog.getByLabel('שם הנקודה')
    await expect(name).toBeFocused()
    await page.evaluate(() => window.scrollTo(0, 120))
    const behind = await page.evaluate(() => window.scrollY)
    expect(behind, 'the page behind can scroll').toBeGreaterThan(0)
    await dialog.getByLabel('רדיוס (מטרים)').focus() // the other end of the form
    await dialog.getByRole('button', { name: 'שמירה' }).click()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toBeFocused()
    await whereFocus(page) // waits for the scroll to end
    const { top, edge, scrollY } = await name.evaluate((el) => {
      let box = el.parentElement
      while (box.scrollHeight <= box.clientHeight || getComputedStyle(box).overflowY === 'visible') box = box.parentElement // what scrolls the form
      return { top: el.getBoundingClientRect().top, edge: box.getBoundingClientRect().top, scrollY: window.scrollY }
    })
    expect(top, `the field is wholly under the head of the dialog, which ends at ${edge}`).toBeGreaterThanOrEqual(edge)
    expect(scrollY, 'the page behind the dialog did not move').toBe(behind)
  })
})
