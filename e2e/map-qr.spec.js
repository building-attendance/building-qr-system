// The map and the QR image of the committee app, rendered by the production build.
//
// Two components default-import a CommonJS or UMD package: `import L from 'leaflet'` (src/admin/MapPicker.jsx) and
// `import QRCode from 'qrcode'` (src/admin/qr.js). How a bundler turns that import into a default export is what changes
// between Vite major versions, and a broken one shows only when the component runs: the unit tests never load either
// package, and no other spec opens the point form or the QR dialog. So these tests render both on the real bundle.
import { test, expect, SAMPLE_POINT, POINTS, adminSignIn, allowConsoleErrors, chooseFromMenu } from './fixtures.js'

// A 1x1 transparent PNG: the answer to every image that the map would fetch from the internet.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/**
 * Answers the tiles of the map locally, so that no test depends on a server outside this machine: they come from
 * OpenStreetMap's one address (the URL in MapPicker.jsx). The pin is drawn by the page (an SVG in its HTML), so there is
 * nothing to answer for it. Returns the URLs of the tiles that it answered and the host of every request that the page
 * made (a data: URL has none).
 */
async function stubMapImages(page) {
  const tiles = []
  const hosts = []
  page.on('request', (request) => hosts.push(new URL(request.url()).hostname))
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    tiles.push(route.request().url())
    return route.fulfill({ contentType: 'image/png', body: PIXEL })
  })
  return { tiles, hosts }
}

test.beforeEach(async ({ page }) => {
  // The sign-in screen asks /api/admin/me before anyone is signed in: the browser notes that 401 as a console error.
  allowConsoleErrors(page, /status of 401/)
})

/** The tile of the seeded point "לובי": its actions are in the menu of its "more" button. */
const lobbyTile = (page) => page.getByRole('article').filter({ hasText: 'לובי' })

const MAP = { name: 'מפה לסימון מיקום הנקודה' }
const PIN = { name: 'סיכת הנקודה' }
const PLACE_HINT = 'לחצו על המפה כדי לסמן איפה הנקודה. העיגול הוא הרדיוס שבו נחשבת נוכחות.'
const MOVE_HINT = 'כדי להזיז את הסיכה, גררו אותה. העיגול הוא הרדיוס שבו נחשבת נוכחות.'

/** Lets a click that would move the pin by mistake reach the form: the fields are read after it. */
const settleClick = (page) => page.waitForTimeout(300)

/** The middle of a locator's box, in the page's CSS pixels. */
async function middleOf(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The scroll position of the nearest box around `locator` that scrolls (the dialog's body). */
const scrollerTop = (locator) => locator.evaluate((el) => {
  let box = el.parentElement
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  return box ? Math.round(box.scrollTop) : -1
})

/**
 * One finger down at `from`, moved to `to` in ten steps, resting before it lifts so that nothing flings (Chromium only: the CDP
 * touch events of e2e/admin.spec.js, which this emulation turns into a real touch with the browser's own scrolling).
 */
async function fingerDrag(page, from, to) {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x, y: at.y }] })
  await touch('touchStart', from)
  for (let step = 1; step <= 10; step++) {
    await touch('touchMove', { x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 })
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(200)
  await touch('touchEnd', to)
  await cdp.detach()
}

/** Leaves a form that holds changes without saving them: Esc asks, and "close without saving" closes. */
async function discard(page, dialog) {
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'לסגור בלי לשמור?' }).getByRole('button', { name: 'סגירה בלי לשמור' }).click()
  await expect(dialog).toHaveCount(0)
}

test('the point form shows the app\'s pin and the circle at the point, and only a drag of the pin moves them', async ({ page, browserName }) => {
  const { tiles, hosts } = await stubMapImages(page)
  await adminSignIn(page, 'points')
  await chooseFromMenu(lobbyTile(page), 'עריכה')
  const dialog = page.getByRole('dialog', { name: 'עריכת נקודה: לובי' })

  // The map has no accessible markup of its own beyond the label that MapPicker gives it. The class names below are
  // Leaflet's, the only handle on what the library drew: the container, the loaded tiles and the radius circle.
  const map = dialog.getByRole('application', MAP)
  await expect(map).toHaveClass(/leaflet-container/) // L.map ran on the element
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeAttached() // the tile layer asked for tiles and drew them
  const ring = map.locator('svg path.leaflet-interactive')
  await expect(ring).toHaveCount(1) // the check-in radius, drawn by L.circle
  await map.evaluate((el) => el.scrollIntoView({ block: 'center' })) // the whole map in sight, where the mouse and a finger can reach it

  // The pin is the app's own, drawn by the page: a button that the keyboard reaches, named by its title, 44 px or more each way (T1),
  // in the theme's primary colour, and so is the circle. A finger on it drags the pin, not the page.
  const pin = map.getByRole('button', PIN)
  await expect(pin).toHaveCount(1)
  await expect(pin.locator('img')).toHaveCount(0) // no picture: nothing to fetch or bundle
  const look = await pin.evaluate((el) => {
    const primary = getComputedStyle(el).color
    const path = el.querySelector('svg path')
    return {
      primary,
      fill: path && getComputedStyle(path).fill,
      ring: getComputedStyle(document.querySelector('.leaflet-overlay-pane path')).stroke,
      touchAction: getComputedStyle(el).touchAction,
      styled: el.innerHTML.includes('style='), // the Content-Security-Policy refuses a style attribute in HTML text
    }
  })
  // the theme's primary colour as the browser computes it, read from an element that takes it (set through the CSSOM, which the policy allows)
  const rgb = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--w-primary)'
    document.querySelector('.a-app').append(probe)
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  })
  expect(look).toEqual({ primary: rgb, fill: rgb, ring: rgb, touchAction: 'none', styled: false })
  const pinBox = await pin.boundingBox()
  expect(Math.min(pinBox.width, pinBox.height), 'the pin is a 44 px target').toBeGreaterThanOrEqual(44)

  // A finger that starts on the map scrolls the form (both projects are touch screens with a coarse pointer): Leaflet's touch-action
  // for a map that also pans by one finger is `none`.
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the project has a coarse pointer').toBe(true)
  expect(await map.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-x pan-y')

  // the form fields hold the coordinates of the point, the same ones the pin stands at
  const lat = dialog.getByLabel('קו רוחב')
  const lng = dialog.getByLabel('קו אורך')
  await expect(lat).toHaveValue(String(SAMPLE_POINT.lat))
  await expect(lng).toHaveValue(String(SAMPLE_POINT.lng))
  await expect(dialog.getByText(MOVE_HINT)).toBeVisible()

  // a click on the map of a point that has its pin moves nothing (D13): the pin decides where visits are accepted
  const size = await map.boundingBox()
  await map.click({ position: { x: size.width * 0.25, y: size.height * 0.25 } })
  await settleClick(page)
  await expect(lat).toHaveValue(String(SAMPLE_POINT.lat))
  await expect(lng).toHaveValue(String(SAMPLE_POINT.lng))

  // a drag of the pin with a mouse moves it, and the fields follow at the end of the drag
  const before = await middleOf(pin)
  await page.mouse.move(before.x, before.y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) await page.mouse.move(before.x + step * 4, before.y + step * 3)
  await page.mouse.up()
  await expect(lat).not.toHaveValue(String(SAMPLE_POINT.lat))
  await expect(lng).not.toHaveValue(String(SAMPLE_POINT.lng))
  // still the same neighbourhood: the map is zoomed in on the point, so a drag inside it is metres away, not degrees
  expect(Math.abs(Number(await lat.inputValue()) - SAMPLE_POINT.lat)).toBeLessThan(0.01)
  expect(Math.abs(Number(await lng.inputValue()) - SAMPLE_POINT.lng)).toBeLessThan(0.01)
  await expect(pin).toHaveCount(1)
  await expect.poll(async () => (await pin.boundingBox()).x).not.toBe(pinBox.x)

  if (browserName === 'chromium') {
    // A finger that starts on the map, away from the pin, scrolls the dialog's body and moves nothing. (Playwright's mobile WebKit can
    // send no touch drag, only taps: there the computed touch-action above is the proof.)
    await map.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const moved = { lat: await lat.inputValue(), lng: await lng.inputValue() }
    const top = await scrollerTop(map)
    const box = await map.boundingBox()
    const start = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.8 }
    await fingerDrag(page, start, { x: start.x, y: start.y - 150 })
    await expect.poll(() => scrollerTop(map), { message: 'a finger that starts on the map scrolls the dialog' }).toBeGreaterThan(top)
    await expect(lat).toHaveValue(moved.lat)
    await expect(lng).toHaveValue(moved.lng)

    // and a finger on the pin drags the pin, not the dialog
    const scrolled = await scrollerTop(map)
    const from = await middleOf(pin)
    await fingerDrag(page, from, { x: from.x - 40, y: from.y + 30 })
    await expect(lat, 'a finger drags the pin').not.toHaveValue(moved.lat)
    await expect(lng).not.toHaveValue(moved.lng)
    expect(await scrollerTop(map), 'the dialog stayed where it was').toBe(scrolled)
  }

  // the tiles were requested from OpenStreetMap's one address (answered here, none came from the internet), and the page
  // loaded nothing from cdnjs
  expect(tiles.length, 'tiles were requested').toBeGreaterThan(0)
  expect(tiles.every((url) => new URL(url).hostname === 'tile.openstreetmap.org'), 'every tile came from tile.openstreetmap.org').toBe(true)
  expect(hosts, 'the tiles were requested from tile.openstreetmap.org').toContain('tile.openstreetmap.org')
  expect(hosts, 'nothing was requested from cdnjs').not.toContain('cdnjs.cloudflare.com')

  // leave without saving: the other specs rely on the point staying where the seed put it
  await discard(page, dialog)
})

test('a new point\'s map opens on the building\'s points, a click places the pin, and a second click does not move it', async ({ page }) => {
  await stubMapImages(page)
  await adminSignIn(page, 'points')
  await page.getByRole('button', { name: 'נקודה חדשה' }).click()
  const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
  const map = dialog.getByRole('application', MAP)
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeAttached()

  // the hint, then "my location now", then the map, then the coordinates: a phone shows how to place the pin before the map
  const hint = dialog.getByText(PLACE_HINT)
  const locate = dialog.getByRole('button', { name: 'המיקום שלי כעת' })
  const lat = dialog.getByLabel('קו רוחב')
  const lng = dialog.getByLabel('קו אורך')
  const tops = await Promise.all([hint, locate, map, lat].map(async (l) => (await l.boundingBox()).y))
  expect(tops, 'hint, my location now, map, coordinates, from the top').toEqual([...tops].sort((a, b) => a - b))
  // the first view is only a view: the fields stay empty and there is no pin
  await expect(lat).toHaveValue('')
  await expect(lng).toHaveValue('')
  await expect(map.getByRole('button', PIN)).toHaveCount(0)

  // a click in the middle of the first view lands among the building's points (the seed puts them in one place), not on the fallback
  // centre in Tel Aviv: the view opened on them
  await map.click()
  await expect(lat).not.toHaveValue('')
  const points = (await (await page.request.get('/api/admin/points')).json()).points.filter((p) => p.lat != null && p.lng != null)
  expect(points.length, 'the building has points with a pin').toBeGreaterThan(0)
  const at = { lat: Number(await lat.inputValue()), lng: Number(await lng.inputValue()) }
  const near = 0.001 // about 100 m
  expect(at.lat).toBeGreaterThan(Math.min(...points.map((p) => p.lat)) - near)
  expect(at.lat).toBeLessThan(Math.max(...points.map((p) => p.lat)) + near)
  expect(at.lng).toBeGreaterThan(Math.min(...points.map((p) => p.lng)) - near)
  expect(at.lng).toBeLessThan(Math.max(...points.map((p) => p.lng)) + near)
  await expect(map.getByRole('button', PIN)).toHaveCount(1)
  await expect(dialog.getByText(MOVE_HINT)).toBeVisible()

  // the pin is there now: another click does not move it
  const size = await map.boundingBox()
  await map.click({ position: { x: size.width * 0.2, y: size.height * 0.2 } })
  await settleClick(page)
  await expect(lat).toHaveValue(String(at.lat))
  await expect(lng).toHaveValue(String(at.lng))

  await discard(page, dialog)
})

test('a new point saved without a pin gets the location error: the first view of the map is never a location', async ({ page }) => {
  await stubMapImages(page)
  await adminSignIn(page, 'points')
  await page.getByRole('button', { name: 'נקודה חדשה' }).click()
  const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
  await expect(dialog.getByRole('application', MAP).locator('img.leaflet-tile-loaded').first()).toBeAttached()
  await dialog.getByLabel('שם הנקודה').fill('נקודה בלי סיכה')
  await dialog.getByRole('button', { name: 'שמירה' }).click()
  await expect(dialog.getByText('נקודה צריכה מיקום במפה.')).toBeVisible()
  await expect(dialog.getByLabel('קו רוחב')).toHaveValue('')
  await discard(page, dialog)
})

test('a new point\'s map opens on the bounds of points that stand apart: its middle is their middle', async ({ page }) => {
  await stubMapImages(page)
  // The seed puts every point in one place: here the list that the screen reads moves one of them about 450 m north-east, so that the
  // first view has to fit two places (the points in the database are not changed).
  const apart = { lat: SAMPLE_POINT.lat + 0.004, lng: SAMPLE_POINT.lng + 0.004 }
  await page.route('**/api/admin/points', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    const json = await response.json()
    json.points[0] = { ...json.points[0], ...apart }
    return route.fulfill({ response, json })
  })
  await adminSignIn(page, 'points')
  await page.getByRole('button', { name: 'נקודה חדשה' }).click()
  const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
  const map = dialog.getByRole('application', MAP)
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeAttached()
  await page.waitForTimeout(300) // the map fits the points again once the dialog has its size (120 ms after it opens)
  await map.click()
  const lat = Number(await dialog.getByLabel('קו רוחב').inputValue())
  const lng = Number(await dialog.getByLabel('קו אורך').inputValue())
  const middle = { lat: (SAMPLE_POINT.lat + apart.lat) / 2, lng: (SAMPLE_POINT.lng + apart.lng) / 2 }
  expect(Math.abs(lat - middle.lat), 'the middle of the view is the middle of the two places').toBeLessThan(0.0005)
  expect(Math.abs(lng - middle.lng)).toBeLessThan(0.0005)
  await discard(page, dialog)
})

test.describe('with a mouse (a fine pointer)', () => {
  test.use({ hasTouch: false, isMobile: false })

  test('the map still pans by a drag of its background, and that moves no pin', async ({ page }) => {
    await stubMapImages(page)
    await adminSignIn(page, 'points')
    await chooseFromMenu(lobbyTile(page), 'עריכה')
    const dialog = page.getByRole('dialog', { name: 'עריכת נקודה: לובי' })
    const map = dialog.getByRole('application', MAP)
    await expect(map.locator('img.leaflet-tile-loaded').first()).toBeAttached()
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches), 'the context has a fine pointer').toBe(true)
    await expect(map).toHaveClass(/leaflet-grab/) // Leaflet's mark of a map that pans by a drag

    const pin = map.getByRole('button', PIN)
    await map.evaluate((el) => el.scrollIntoView({ block: 'center' })) // the whole map in sight, where the mouse can reach it
    const before = await pin.boundingBox()
    const box = await map.boundingBox()
    const start = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.8 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    for (let step = 1; step <= 10; step++) await page.mouse.move(start.x + step * 6, start.y - step * 6)
    await page.mouse.up()
    await expect.poll(async () => (await pin.boundingBox()).x, { message: 'the map panned, and the pin with it' }).not.toBe(before.x)
    await expect(dialog.getByLabel('קו רוחב')).toHaveValue(String(SAMPLE_POINT.lat))
    await expect(dialog.getByLabel('קו אורך')).toHaveValue(String(SAMPLE_POINT.lng))
    await dialog.getByRole('button', { name: 'ביטול' }).click()
    await expect(dialog).toHaveCount(0)
  })
})

// The map's stylesheet comes with the map's own file, so it is still loading when the point form is put in the page for the first time.
// Until it arrives WebKit gives the new elements no box, and a text field that takes the focus without a box tells iOS a font size of 0:
// iOS then zooms the page in to its limit (5 times) on the top left corner, and the page stays zoomed (the owner's iPhone, 27/10/2026).
// The browser's own zoom is not something a test can see, so this test holds the stylesheet back and checks what leads to it: the field
// must not take the focus while the stylesheet loads, and it must not have the focus at a moment it has no box. The box is read by a
// ResizeObserver, which reports the layout of each rendering update and does not make one (a size read from the page would make WebKit
// lay the dialog out at once, and hide what is measured). Then the stylesheet arrives and the field gets the focus.
test('the first opening of the point form focuses the name field only after the map stylesheet has loaded', async ({ page }) => {
  await stubMapImages(page)
  let requested
  const asked = new Promise((resolve) => { requested = resolve })
  let release
  const held = new Promise((resolve) => { release = resolve })
  await page.route(/\/assets\/MapPicker-[^/]+\.css$/, async (route) => {
    requested()
    await held
    await route.continue()
  })
  await adminSignIn(page, 'points')
  // Every size that the name field has at a rendering update, from the moment the dialog is put in the page, and whether it had the focus.
  await page.evaluate(() => {
    window.__nameField = []
    const watch = new MutationObserver(() => {
      const label = [...document.querySelectorAll('[role="dialog"] label')].find((l) => l.textContent === 'שם הנקודה')
      if (!label?.control) return
      const field = label.control
      new ResizeObserver(([entry]) => {
        window.__nameField.push({ size: `${entry.contentRect.width}x${entry.contentRect.height}`, focused: document.activeElement === field })
      }).observe(field)
      watch.disconnect()
    })
    watch.observe(document.body, { childList: true, subtree: true })
  })

  await page.getByRole('button', { name: 'נקודה חדשה' }).click()
  await asked
  const whileLoading = await page.evaluate(() => {
    const active = document.activeElement
    return { onDialog: active?.getAttribute('role') === 'dialog', onField: active?.tagName === 'INPUT' }
  })
  expect(whileLoading, 'while the stylesheet loads, the dialog holds the focus and no field has it').toEqual({ onDialog: true, onField: false })

  release()
  const dialog = page.getByRole('dialog', { name: 'נקודה חדשה' })
  await expect(dialog.getByRole('application', { name: 'מפה לסימון מיקום הנקודה' })).toHaveClass(/leaflet-container/)
  await expect(dialog.getByLabel('שם הנקודה')).toBeFocused()
  const sizes = await page.evaluate(() => window.__nameField)
  expect(sizes.length, 'the name field was measured').toBeGreaterThan(0)
  expect(sizes.filter((s) => s.focused && s.size === '0x0'), 'the name field never has the focus without a box').toEqual([])

  await dialog.getByRole('button', { name: 'ביטול' }).click()
  await expect(dialog).toHaveCount(0)
})

test('the QR dialog draws the QR image of the point as a PNG and shows the address it holds', async ({ page }) => {
  await adminSignIn(page, 'points')
  await chooseFromMenu(lobbyTile(page), 'QR והדפסה')
  const dialog = page.getByRole('dialog', { name: 'QR: לובי' })

  // QRCode.toDataURL made the picture: a PNG as a data URL that the browser decoded into pixels
  const qr = dialog.getByRole('img', { name: 'קוד QR של הנקודה לובי' })
  await expect(qr).toHaveAttribute('src', /^data:image\/png;base64,.{100,}/)
  await expect.poll(() => qr.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  // the address that the code holds is printed under it, and it carries the point's own token
  await expect(dialog).toContainText(POINTS.lobby)
  await expect(dialog.getByRole('button', { name: 'הדפסת שלט' })).toBeVisible()
})

test('printing a sign builds the sheet with the name of the point and its QR image, and then asks the browser to print', async ({ page }) => {
  // The browser's print dialog is outside the page and a headless browser has none: count the call instead of making it.
  await page.addInitScript(() => {
    window.__prints = 0
    window.print = () => { window.__prints += 1 }
  })
  await adminSignIn(page, 'points')
  await chooseFromMenu(lobbyTile(page), 'QR והדפסה')
  await page.getByRole('dialog', { name: 'QR: לובי' }).getByRole('button', { name: 'הדפסת שלט' }).click()

  // The sheet is hidden on a screen (it shows only in print), aria-hidden too, so a role or a visible text cannot find it:
  // its own class names are the handle.
  const sign = page.locator('.a-print-only .a-sign')
  await expect(sign).toHaveCount(1)
  await expect(sign.locator('h1')).toHaveText('לובי')
  await expect(sign.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,.{100,}/)
  await expect.poll(() => sign.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(sign.locator('p')).toHaveCount(4) // the instruction in the four languages
  // PrintSheet waits until the images are decoded and only then prints
  await expect.poll(() => page.evaluate(() => window.__prints)).toBe(1)
})
