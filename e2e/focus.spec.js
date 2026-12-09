// Where the keyboard is: every control of both apps shows the ring of docs/design.md (3px, V2/F2), the pickers of the top bar included (their
// <select> is invisible and clipped by its label, so the label draws the ring), and a field in error keeps its red edge while it has the focus.
import { test, expect, he, en, adminSignIn, allowConsoleErrors } from './fixtures.js'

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
