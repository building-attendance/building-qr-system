// @vitest-environment jsdom
// The provider app's screens, rendered with their real translations: the sign-in flow, the home screen, the screen that waits for the
// position, and the result screens.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { I18nProvider } from '../../src/i18n/index.jsx'
import { LoginView, ResultView, HomeView, WorkingView, TopBar } from '../../src/worker/components.jsx'
import he from '../../src/i18n/he.js'
import { DICTS, LANGS, LANG_STORAGE_KEY } from '../../src/i18n/core.js'
import { tutorialUrl } from '../../src/worker/tutorial.js'
import { api } from '../../src/api/client.js'
import { SAMPLE_PROVIDER_NAMES } from '../../scripts/sample-data.mjs'

vi.mock('../../src/api/client.js', () => ({ api: vi.fn() }))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
})

const withI18n = (ui) => render(<I18nProvider>{ui}</I18nProvider>)

/**
 * The privacy notice's button of the sign-in list and of home, in the language `code`: beside the video link, it opens the short notice in a
 * sheet with the link to the whole of it, the focus on the sheet; the close button, Esc and a tap outside close it, back on the button.
 * Returns the button.
 */
function expectPrivacySheet(code) {
  const words = DICTS[code]
  const video = screen.getByRole('link', { name: words['home.tutorial'] })
  const opener = screen.getByRole('button', { name: words['privacy.title'] })
  expect(opener.parentElement, `${code}: the two links side by side`).toBe(video.parentElement)
  const dismissals = [
    () => fireEvent.click(screen.getByRole('button', { name: words['common.close'] })),
    () => fireEvent.keyDown(document, { key: 'Escape' }),
    () => fireEvent.mouseDown(screen.getByRole('dialog').parentElement),
  ]
  for (const dismiss of dismissals) {
    opener.focus()
    fireEvent.click(opener)
    const sheet = screen.getByRole('dialog', { name: words['privacy.title'] })
    expect(document.activeElement, `${code}: the focus is on the sheet, which a screen reader reads by its title`).toBe(sheet)
    expect(sheet.textContent).toContain(words['login.privacy'])
    expect(screen.getByRole('link', { name: words['privacy.open'] }).getAttribute('href')).toBe('/privacy')
    dismiss()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement, `${code}: the focus is back on the link that opened it`).toBe(opener)
  }
  return opener
}

/**
 * The same sheet, opened as Safari opens it: a tapped or clicked button does not take the focus there (WebKit makes a button focusable
 * by the mouse only in its Linux builds, and jsdom does not focus it either), so the page's body has the focus when the sheet opens.
 * The close button, Esc and a tap outside still give the focus back to the button.
 */
function expectFocusBackWithoutClickFocus() {
  const opener = screen.getByRole('button', { name: he['privacy.title'] })
  const dismissals = [
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: he['common.close'] }))],
    ['Esc', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['a tap outside', () => fireEvent.mouseDown(screen.getByRole('dialog').parentElement)],
  ]
  for (const [how, dismiss] of dismissals) {
    /** @type {HTMLElement} */ (document.activeElement).blur()
    expect(document.activeElement, 'nothing has the focus before the tap').toBe(document.body)
    fireEvent.click(opener)
    expect(document.activeElement, 'the focus is on the sheet').toBe(screen.getByRole('dialog', { name: he['privacy.title'] }))
    dismiss()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement, `${how}: the focus is back on the button that opened the sheet`).toBe(opener)
  }
}
const ploni ={ id: 'p1', contact_name: SAMPLE_PROVIDER_NAMES.cleaner, company: 'ניקיון' }
const almoni = { id: 'p2', contact_name: SAMPLE_PROVIDER_NAMES.gardener, company: 'גינון' }

describe('LoginView', () => {
  const view = (props = {}) => (
    <LoginView providers={{ status: 'ready', providers: [ploni, almoni], reload: () => {} }} pointName="לובי" onSignedIn={() => {}} {...props} />
  )

  it('lists the people and names the scanned point', () => {
    withI18n(view())
    expect(screen.getByRole('heading', { name: he['login.title'] })).toBeTruthy()
    expect(screen.getByRole('button', { name: new RegExp(ploni.contact_name) })).toBeTruthy()
    expect(screen.getByRole('button', { name: new RegExp(almoni.contact_name) })).toBeTruthy()
    expect(screen.getByText(/נקודת סריקה/).textContent).toContain('לובי')
  })

  it('links to the tutorial video from the start on the account list, in every language, between the title and the first account', () => {
    // Written out, so that publishing another language is a deliberate edit here too (src/worker/tutorial.js).
    const FROM_START = 'https://building-attendance.github.io/building-qr-system/video/he/'
    for (const { code } of LANGS) {
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      const { unmount } = withI18n(view())
      try {
        const link = screen.getByRole('link', { name: DICTS[code]['home.tutorial'] })
        expect(link.getAttribute('href'), code).toBe(FROM_START)
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.getAttribute('rel')).toContain('noopener')
        const title = screen.getByRole('heading', { name: DICTS[code]['login.title'] })
        const first = screen.getByRole('button', { name: new RegExp(ploni.contact_name) })
        expect(title.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING, `${code}: after the title`).toBeTruthy()
        expect(link.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING, `${code}: before the first account`).toBeTruthy()
      } finally {
        unmount()
      }
    }
  })

  it('opens the privacy notice in a sheet from beside the video link, above the first account, as home does, in every language', () => {
    // Above the names, so that a list of any length never pushes it out of view before the first sign-in (owner, 28/10/2026).
    for (const { code } of LANGS) {
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      const { unmount } = withI18n(view())
      try {
        const opener = expectPrivacySheet(code)
        const first = screen.getByRole('button', { name: new RegExp(ploni.contact_name) })
        expect(opener.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING, `${code}: before the first account`).toBeTruthy()
        expect(screen.queryByRole('link', { name: DICTS[code]['privacy.open'] }), `${code}: the whole notice is reached through the sheet only`).toBeNull()
      } finally {
        unmount()
      }
    }
  })

  it('gives the focus back to the privacy button when the tap did not focus it, as on an iPhone', () => {
    withI18n(view())
    expectFocusBackWithoutClickFocus()
  })

  it('has no committee link of its own (it is in the top bar)', () => {
    withI18n(view())
    expect(screen.queryByRole('link', { name: he['footer.admin'] })).toBeNull()
  })

  it('leaves the link off the password screen', () => {
    withI18n(view())
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    expect(screen.queryByRole('link', { name: he['home.tutorial'] })).toBeNull()
    expect(screen.queryByRole('button', { name: he['privacy.title'] }), 'nor the privacy button, which the password screen never had').toBeNull()
  })

  it("starts the privacy note with the account's name in every language: a scan keeps the name of the account, not the person's own (owner decision of 15/10/2026)", () => {
    // The sentences are written out here and not read from the dictionaries, which are what this test checks.
    const firstSentence = {
      he: 'בכל סריקה נרשמים שם החשבון, הנקודה והשעה.',
      en: "Each scan records the account's name, the point and the time.",
      ru: 'При каждом сканировании записываются название аккаунта, точка и время.',
      ar: 'عند كل مسح يُسجَّل اسم الحساب والنقطة والوقت.',
    }
    expect(Object.keys(firstSentence).sort()).toEqual(LANGS.map((l) => l.code).sort())
    for (const { code } of LANGS) {
      window.localStorage.setItem('qr.lang', code)
      withI18n(view())
      fireEvent.click(screen.getByRole('button', { name: DICTS[code]['privacy.title'] })) // the note is in the sheet of the privacy button
      // Exactly one element must hold the note's own text, and it must start with the sentence.
      const note = screen.getByText((content) => content.startsWith(firstSentence[code]))
      expect(note.textContent.slice(0, firstSentence[code].length), code).toBe(firstSentence[code])
      cleanup()
    }
  })

  it('shows a friendly message, not an empty list, when no providers are set up yet', () => {
    withI18n(view({ providers: { status: 'ready', providers: [], reload: () => {} } }))
    expect(screen.getByText(he['login.noProviders'])).toBeTruthy()
  })

  it('offers a retry when the list cannot be loaded', () => {
    const reload = vi.fn()
    withI18n(view({ providers: { status: 'error', providers: [], reload } }))
    expect(screen.getByText(he['login.loadError'])).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: he['common.retry'] }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('asks for the password of the person chosen, and keeps them signed in by default', async () => {
    const onSignedIn = vi.fn()
    api.mockResolvedValue({ token: 'qrp_token', provider: ploni })
    withI18n(view({ onSignedIn }))

    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    expect(screen.getByRole('heading', { name: /שלום/ }).textContent).toContain(ploni.contact_name)
    fireEvent.change(screen.getByLabelText(he['login.passwordLabel'], { selector: 'input' }), { target: { value: 'secret-1' } })
    fireEvent.click(screen.getByRole('button', { name: he['login.submit'] }))

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1))
    expect(onSignedIn).toHaveBeenCalledWith({ token: 'qrp_token', provider: ploni }, true)
    expect(api).toHaveBeenCalledWith('/session', expect.objectContaining({ method: 'POST', body: expect.objectContaining({ provider_id: 'p1', password: 'secret-1' }) }))
  })

  it('says the password is wrong, clears the field and gives it the focus back', async () => {
    api.mockRejectedValue(Object.assign(new Error('nope'), { code: 'invalid_credentials', status: 401 }))
    withI18n(view())
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    const field = screen.getByLabelText(he['login.passwordLabel'], { selector: 'input' })
    fireEvent.change(field, { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: he['login.submit'] }))

    // the alert region exists from the start and is filled once the server has answered
    expect(await screen.findByText(he['login.wrong'])).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain(he['login.wrong'])
    expect(field.value).toBe('')
    await waitFor(() => expect(document.activeElement, 'the field, enabled again, has the focus').toBe(field))
  })

  it('keeps the password, and gives the field the focus back, when the sign-in fails for want of signal (design.md F3)', async () => {
    api.mockRejectedValue(Object.assign(new Error('offline'), { transient: true }))
    withI18n(view())
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    const field = screen.getByLabelText(he['login.passwordLabel'], { selector: 'input' })
    fireEvent.change(field, { target: { value: 'secret-1' } })
    fireEvent.click(screen.getByRole('button', { name: he['login.submit'] }))

    expect(await screen.findByText(he['login.network'])).toBeTruthy()
    expect(field.value, 'nothing to type again').toBe('secret-1')
    await waitFor(() => expect(document.activeElement).toBe(field))
  })

  it('leaves "Sign in" enabled with an empty field, and an empty submit says what is missing and keeps the focus on the field (design.md F2)', async () => {
    withI18n(view())
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    const field = screen.getByLabelText(he['login.passwordLabel'], { selector: 'input' })
    const submit = screen.getByRole('button', { name: he['login.submit'] })
    expect(submit.disabled, 'never a faded dead button').toBe(false)

    fireEvent.click(submit)
    expect(await screen.findByText(he['login.empty'])).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain(he['login.empty'])
    expect(api, 'nothing is sent').not.toHaveBeenCalled()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field)

    fireEvent.change(field, { target: { value: 'a' } })
    expect(screen.queryByText(he['login.empty']), 'typing clears it').toBeNull()
  })

  it('says the message in the language the person switches to after it appeared', async () => {
    api.mockRejectedValue(Object.assign(new Error('nope'), { code: 'invalid_credentials', status: 401 }))
    withI18n(<><TopBar />{view()}</>)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    fireEvent.change(screen.getByLabelText(he['login.passwordLabel'], { selector: 'input' }), { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: he['login.submit'] }))
    expect(await screen.findByText(he['login.wrong'])).toBeTruthy()

    fireEvent.change(screen.getByLabelText(he['lang.label']), { target: { value: 'ru' } })
    expect(screen.getByRole('alert').textContent).toContain(DICTS.ru['login.wrong'])
    expect(screen.getByRole('alert').textContent).not.toContain(he['login.wrong'])
  })

  it('can go back to choose someone else', () => {
    withI18n(view())
    fireEvent.click(screen.getByRole('button', { name: new RegExp(ploni.contact_name) }))
    fireEvent.click(screen.getByRole('button', { name: he['login.changeName'] }))
    expect(screen.getByRole('heading', { name: he['login.title'] })).toBeTruthy()
  })
})

describe('ResultView', () => {
  const success = { kind: 'success', scan: { checked_in_at: '2026-10-01T10:00:00Z', point_name: 'לובי' } }
  const show = (result, props = {}) =>
    withI18n(<ResultView result={result} pointName="לובי" provider={ploni} onDone={() => {}} onRetry={() => {}} {...props} />)

  it('confirms a check-in and says who is signed in', () => {
    show(success)
    expect(screen.getByRole('heading', { name: he['checkin.success.title'] })).toBeTruthy()
    expect(screen.getByText(/משתמש:/).parentElement.textContent).toContain(`${ploni.contact_name} ניקיון`)
    expect(screen.getByRole('button', { name: he['checkin.done'] })).toBeTruthy()
  })

  it('says who is signed in on a refusal too, which is when it matters most', () => {
    show({ kind: 'error', code: 'not_assigned' })
    expect(screen.getByText(/משתמש:/).parentElement.textContent).toContain(`${ploni.contact_name} ניקיון`)
  })

  it('titles each known refusal "not recorded", gives its own message under it, and no retry button (trying again cannot help)', () => {
    for (const code of ['not_assigned', 'unknown_code', 'point_inactive', 'invalid_code']) {
      show({ kind: 'error', code })
      expect(screen.getByRole('heading', { name: he['checkin.notRecorded'] }), code).toBeTruthy()
      expect(screen.getByText(he[`error.${code}`]).tagName, `${code}: the message is the text under the title`).toBe('P')
      expect(screen.queryByRole('button', { name: he['checkin.retry'] }), code).toBeNull()
      cleanup()
    }
  })

  it('shows the generic message, with a retry, for a refusal it does not know', () => {
    show({ kind: 'error', code: 'something_new' })
    expect(screen.getByRole('heading', { name: he['checkin.notRecorded'] })).toBeTruthy()
    expect(screen.getByText(he['error.generic'])).toBeTruthy()
    expect(screen.getByRole('button', { name: he['checkin.retry'] })).toBeTruthy()
  })

  it('titles every refusal "not recorded", names the point once, and its button goes back instead of saying "done"', () => {
    const refusals = [
      { kind: 'error', code: 'not_assigned' },
      { kind: 'far', scan: { distance_m: 5600 } },
      { kind: 'needLocation', scan: {}, locationReason: 'denied' },
      { kind: 'needLocation', scan: {}, locationReason: null },
    ]
    for (const result of refusals) {
      const onDone = vi.fn()
      show(result, { onDone })
      expect(screen.getByRole('heading', { name: he['checkin.notRecorded'] }), result.kind).toBeTruthy()
      expect(screen.getAllByText('לובי', { exact: false }), `${result.kind}: the point once, in its chip`).toHaveLength(1)
      expect(document.querySelector('.w-chip--point')?.textContent, result.kind).toBe('לובי')
      expect(screen.queryByRole('button', { name: he['checkin.done'] }), result.kind).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: he['checkin.back'] }))
      expect(onDone, result.kind).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })

  it('says "done" on a visit that was recorded or saved on the phone', () => {
    for (const result of [success, { kind: 'duplicate', scan: { checked_in_at: '2026-10-01T10:00:00Z', point_name: 'לובי' } }, { kind: 'queued', persisted: true, located: true }]) {
      show(result)
      expect(screen.getByRole('button', { name: he['checkin.done'] }), result.kind).toBeTruthy()
      expect(screen.queryByRole('button', { name: he['checkin.back'] }), result.kind).toBeNull()
      cleanup()
    }
  })

  it('offers a retry when the phone is too far, and the retry is wired', () => {
    const onRetry = vi.fn()
    show({ kind: 'far', scan: { distance_m: 5600 } }, { onRetry })
    expect(screen.getByRole('heading', { name: he['checkin.notRecorded'] })).toBeTruthy()
    expect(screen.getByText(he['checkin.far.title'])).toBeTruthy() // the reason, under the title
    fireEvent.click(screen.getByRole('button', { name: he['checkin.retry'] }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('tells a check-in that is only saved on the phone', () => {
    show({ kind: 'queued', persisted: true, located: true })
    expect(screen.getByRole('heading', { name: he['checkin.queued.title'] })).toBeTruthy()
    expect(screen.getByText(he['checkin.queued.body'])).toBeTruthy()
    expect(screen.queryByText(he['checkin.queued.noLocation']), 'a visit with a position has nothing to warn about').toBeNull()
  })

  it('warns that the server may refuse a saved check-in that has no position, in the language of the person', () => {
    show({ kind: 'queued', persisted: true, located: false })
    expect(screen.getByText(he['checkin.queued.body'])).toBeTruthy()
    expect(screen.getByText(he['checkin.queued.noLocation'])).toBeTruthy()
  })

  it('says nothing extra for a saved check-in from before the screen knew about positions (no `located` at all)', () => {
    show({ kind: 'queued', persisted: true })
    expect(screen.queryByText(he['checkin.queued.noLocation'])).toBeNull()
  })

  it('adds the warning to the message of a check-in that could not even be saved on the phone', () => {
    show({ kind: 'queued', persisted: false, located: false })
    expect(screen.getByText(he['checkin.queuedTemp.body'])).toBeTruthy()
    expect(screen.getByText(he['checkin.queued.noLocation'])).toBeTruthy()
  })

  it('says that a saved check-in at a point that requires the location, with no usable position, was not recorded, and what to do, in every language', () => {
    // The server refuses it for certain when it is sent, so "saved on the phone" would hide a lost visit (src/worker/checkIn.js). It is
    // drawn as the refusal "needs the location", with "try again" first, and keeps the "no signal" chip, whether or not the phone kept it.
    for (const { code } of LANGS) {
      const words = DICTS[code]
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      for (const [locationReason, body] of [[null, 'checkin.needLocation.body'], ['timeout', 'checkin.needLocation.body'], ['denied', 'checkin.needLocation.denied']]) {
        for (const persisted of [true, false]) {
          const label = `${code}, ${locationReason}, persisted ${persisted}`
          const onDone = vi.fn()
          const onRetry = vi.fn()
          const result = { kind: 'queued', id: 'a', client_time: '2026-10-01T10:00:00Z', persisted, located: false, refused: true, locationReason }
          const { unmount } = withI18n(<ResultView result={result} pointName="לובי" provider={ploni} onDone={onDone} onRetry={onRetry} />)
          try {
            expect(screen.getByRole('heading', { name: words['checkin.notRecorded'] }), label).toBeTruthy()
            const reason = screen.getByText(words['checkin.needLocation.title'])
            // docs/design.md S2: the screen says what the app did with the scan, after the advice, in the same plain text (not the amber
            // warning): kept on the phone for the committee to see, or, when the phone could not keep it, to leave the app open
            const [kept, other] = persisted ? ['checkin.queued.refusedKept', 'checkin.queuedTemp.body'] : ['checkin.queuedTemp.body', 'checkin.queued.refusedKept']
            const advice = screen.getByText(`${words[body]} ${words[kept]}`)
            expect(advice.className, label).toBe('w-result__body')
            expect(reason.compareDocumentPosition(advice) & Node.DOCUMENT_POSITION_FOLLOWING, `${label}: the reason, then the advice and what was done`).toBeTruthy()
            expect(screen.getByText(words['checkin.queued.chip']), label).toBeTruthy()
            expect(document.querySelector('.w-result--danger'), `${label}: red, as every refusal`).toBeTruthy()
            expect(document.querySelector('.w-result__warning'), `${label}: no amber warning`).toBeNull()
            const text = document.querySelector('.w-result').textContent
            for (const key of ['checkin.queued.title', 'checkin.queued.body', 'checkin.queued.noLocation', other]) {
              expect(text, `${label}: no ${key}`).not.toContain(words[key])
            }
            expect(document.querySelector('.w-stamp'), `${label}: no time, nothing was recorded`).toBeNull()
            expect(screen.queryByRole('button', { name: words['checkin.done'] }), label).toBeNull()
            const retry = screen.getByRole('button', { name: words['checkin.retry'] })
            const back = screen.getByRole('button', { name: words['checkin.back'] })
            expect(retry.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING, `${label}: "try again" first`).toBeTruthy()
            fireEvent.click(retry)
            expect(onRetry, label).toHaveBeenCalledTimes(1)
            fireEvent.click(back)
            expect(onDone, label).toHaveBeenCalledTimes(1)
          } finally {
            unmount()
          }
        }
      }
    }
  })

  it('keeps the warning that the server may refuse it on a saved check-in that is not refused for certain (an unknown or optional point)', () => {
    show({ kind: 'queued', persisted: true, located: false, refused: false, locationReason: 'timeout' })
    expect(screen.getByRole('heading', { name: he['checkin.queued.title'] })).toBeTruthy()
    expect(screen.getByText(he['checkin.queued.noLocation'])).toBeTruthy()
    expect(screen.queryByRole('heading', { name: he['checkin.notRecorded'] })).toBeNull()
    expect(screen.getByRole('button', { name: he['checkin.done'] })).toBeTruthy()
  })

  it('calls onDone from the done button', () => {
    const onDone = vi.fn()
    show(success, { onDone })
    fireEvent.click(screen.getByRole('button', { name: he['checkin.done'] }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

describe('ResultView, the recorded check-in', () => {
  // 10:00 UTC on 1 October 2026 is 13:00 in the building (summer time, UTC+3)
  const scan = (extra = {}) => ({ checked_in_at: '2026-10-01T10:00:00Z', point_name: 'לובי', distance_m: 8, flags: [], ...extra })
  const show = (result) => withI18n(<ResultView result={result} pointName="לובי" provider={ploni} onDone={() => {}} onRetry={() => {}} />)

  it('shows the time large with its day under it, and the point and the person as chips', () => {
    show({ kind: 'success', scan: scan() })
    expect(screen.getByText('13:00').className).toContain('w-stamp__time')
    expect(screen.getByText('01/10/2026')).toBeTruthy()
    expect(screen.getByText('לובי')).toBeTruthy()
    expect(screen.getByText(/משתמש:/).closest('.w-chip')).toBeTruthy()
  })

  it('the "signed in as" chip: the label outside, the name in a box of its own, the company in another on its own line, each with dir="auto", in he and en', () => {
    const provider = { id: 'p1', contact_name: 'John Example', company: 'Cleaning Co' }
    for (const code of ['he', 'en']) {
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      const [label] = DICTS[code]['checkin.asUser'].split('{name}')
      withI18n(<ResultView result={{ kind: 'success', scan: scan() }} pointName="לובי" provider={provider} onDone={() => {}} onRetry={() => {}} />)
      const boxes = [...document.querySelectorAll('.w-chip:not(.w-chip--point) bdi')]
      expect(boxes.map((b) => b.textContent), code).toEqual(['John Example', 'Cleaning Co'])
      for (const box of boxes) {
        expect(box.getAttribute('dir'), code).toBe('auto')
        expect(box.className, code).toBe('w-chip__clamp')
      }
      expect(boxes[0].parentElement.textContent, `${code}: it reads label, name, company`).toBe(`${label}John Example Cleaning Co`)
      expect(boxes[0].parentElement.firstChild.textContent, `${code}: the label is outside the name's box`).toBe(label)
      expect(boxes[0].previousElementSibling.parentElement.className, `${code}: the label and the name are in the same row`).toBe('w-chip__who')
      expect(boxes[0].previousElementSibling.tagName, code).toBe('SPAN')
      expect(boxes[0].contains(boxes[1]) || boxes[1].contains(boxes[0]), code).toBe(false)
      cleanup()
      // A provider with no contact name shows the company alone, in the name's box.
      withI18n(<ResultView result={{ kind: 'success', scan: scan() }} pointName="לובי" provider={{ id: 'p2', contact_name: '', company: 'Cleaning Co' }} onDone={() => {}} onRetry={() => {}} />)
      expect([...document.querySelectorAll('.w-chip:not(.w-chip--point) bdi')].map((b) => b.textContent), `${code}: no contact name`).toEqual(['Cleaning Co'])
      cleanup()
    }
  })

  it('every language has {name} exactly once in the "signed in as" label, so that the chip can cut the template there', () => {
    for (const { code } of LANGS) expect(DICTS[code]['checkin.asUser'].split('{name}'), code).toHaveLength(2)
  })

  it('says the location was verified, with the distance, when the server measured one and flagged nothing', () => {
    show({ kind: 'success', scan: scan() })
    expect(screen.getByText(/המיקום אומת/).textContent).toContain('8')
  })

  it('says nothing about the location when there is no distance, or when the visit carries a flag about the position', () => {
    for (const extra of [{ distance_m: null }, { flags: ['location_unverified'] }, { flags: ['location_outside_radius'] }, { flags: ['location_stale'] }, { flags: undefined, distance_m: undefined }]) {
      show({ kind: 'success', scan: scan(extra) })
      expect(screen.queryByText(/המיקום אומת/), JSON.stringify(extra)).toBeNull()
      cleanup()
    }
  })

  it('still verifies a visit whose flags are not about the position (an offline visit, a clock that was off)', () => {
    show({ kind: 'success', scan: scan({ flags: ['offline_sync', 'clock_skew'] }) })
    expect(screen.getByText(/המיקום אומת/)).toBeTruthy()
  })

  it('shows no time and no day on a refusal: nothing was recorded', () => {
    show({ kind: 'far', scan: { distance_m: 5600 } })
    expect(document.querySelector('.w-stamp')).toBeNull()
    expect(screen.queryByText(/\d{2}\/\d{2}\/\d{4}/)).toBeNull()
  })

  it('puts the time of the phone, and a "no signal" chip, on a check-in that was saved on the phone', () => {
    show({ kind: 'queued', persisted: true, located: true, client_time: '2026-10-01T10:00:00Z' })
    expect(screen.getByText(he['checkin.queued.chip'])).toBeTruthy()
    expect(screen.getByText('13:00')).toBeTruthy()
    expect(document.querySelector('.w-stamp__date'), 'the day is only for a recorded visit').toBeNull()
  })

  it('has the main button last, below the outcome', () => {
    show({ kind: 'success', scan: scan() })
    expect(document.querySelector('.w-result').lastElementChild.className).toBe('w-actions')
  })
})

describe('HomeView', () => {
  const session = { token: 'qrp_token', provider: ploni }
  const visits = [
    { id: 'a', time: '2026-10-01T10:00:00Z', point: 'לובי', pending: false },
    { id: 'b', time: '2026-10-01T09:00:00Z', point: 'חניון', pending: true },
  ]
  const show = (props = {}) =>
    withI18n(<HomeView session={session} visits={visits} pending={0} syncing={false} onSync={() => {}} notice={null} onDismissNotice={() => {}} onSwitch={() => {}} {...props} />)
  const stepsOf = (words) => [1, 2, 3].map((n) => `${n}. ${words[`home.step${n}`]}`)

  it('names the person and the company, and draws three steps on the violet card', () => {
    show()
    expect(screen.getByRole('heading', { name: /שלום/ }).textContent).toContain(ploni.contact_name)
    expect(screen.getByText(ploni.company)).toBeTruthy()
    expect([...document.querySelectorAll('.w-hero .w-step')].map((el) => el.textContent)).toEqual(stepsOf(he))
  })

  it("puts \"switch person\" under the greeting, beside the company and before the violet card, and has no committee link of its own", () => {
    const onSwitch = vi.fn()
    show({ onSwitch })
    const greeting = screen.getByRole('heading', { name: /שלום/ })
    const company = screen.getByText(ploni.company)
    const button = screen.getByRole('button', { name: he['home.switchWorker'] })
    expect(button.parentElement, 'on the line of the company').toBe(company.closest('p').parentElement)
    expect(greeting.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING, 'after the greeting').toBeTruthy()
    expect(button.compareDocumentPosition(document.querySelector('.w-hero')) & Node.DOCUMENT_POSITION_FOLLOWING, 'before the card').toBeTruthy()
    fireEvent.click(button)
    expect(onSwitch).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('link', { name: he['footer.admin'] })).toBeNull()
  })

  it('opens the privacy notice in a sheet beside the video link, and the close button, Esc and a tap outside close it, back on its link', () => {
    for (const { code } of LANGS) {
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      const { unmount } = show()
      try {
        const opener = expectPrivacySheet(code)
        expect(opener.compareDocumentPosition(screen.getByRole('region', { name: DICTS[code]['home.today'] })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      } finally {
        unmount()
      }
    }
  })

  it('gives the focus back to the privacy button when the tap did not focus it, as on an iPhone', () => {
    show()
    expectFocusBackWithoutClickFocus()
  })

  it('links to the whole tutorial video, as the sign-in screen does, in the language of the person, in a new tab, and falls back to Hebrew where a language has no video yet', () => {
    // The addresses are written out, so that publishing another language is a deliberate edit here too (src/worker/tutorial.js).
    const HEBREW_PAGE = 'https://building-attendance.github.io/building-qr-system/video/he/'
    const pages = { he: HEBREW_PAGE, en: HEBREW_PAGE, ru: HEBREW_PAGE, ar: HEBREW_PAGE }
    expect(Object.keys(pages)).toEqual(LANGS.map((l) => l.code))
    for (const lang of LANGS.map((l) => l.code)) {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang)
      const { unmount } = show()
      try {
        const link = screen.getByRole('link', { name: DICTS[lang]['home.tutorial'] })
        expect(link.getAttribute('href'), lang).toBe(pages[lang])
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.getAttribute('rel')).toContain('noopener')
      } finally {
        unmount()
      }
    }
  })

  it('never builds a link to a language that is not published', () => {
    expect(tutorialUrl('he')).toBe('https://building-attendance.github.io/building-qr-system/video/he/')
    expect(tutorialUrl('xx')).toBe(tutorialUrl('he'))
    expect(tutorialUrl(undefined)).toBe(tutorialUrl('he'))
  })

  it("gives each of today's visits a chip: recorded, or waiting to be sent", () => {
    show()
    const rows = [...document.querySelectorAll('.w-visit')]
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('13:00')
    expect(rows[0].querySelector('.w-tag').textContent).toBe(he['home.recorded'])
    expect(rows[0].querySelector('.w-tag').className).toContain('w-tag--ok')
    expect(rows[1].querySelector('.w-tag').textContent).toBe(he['home.pending'])
    expect(rows[1].querySelector('.w-tag').className).not.toContain('w-tag--ok')
  })

  it("shows the three steps and the two chips in every language, from that language's own words", () => {
    for (const { code } of LANGS) {
      window.localStorage.setItem('qr.lang', code)
      show()
      const words = DICTS[code]
      expect([...document.querySelectorAll('.w-hero .w-step')].map((el) => el.textContent), code).toEqual(stepsOf(words))
      expect([...document.querySelectorAll('.w-visit .w-tag')].map((el) => el.textContent), code).toEqual([words['home.recorded'], words['home.pending']])
      cleanup()
    }
  })

  it('keeps the live region in the page when there is nothing to say, and puts the visits that wait in it', () => {
    show()
    const live = document.querySelector('.w-live')
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(live.children).toHaveLength(0)
    cleanup()
    show({ pending: 2 })
    expect(document.querySelector('.w-live').textContent).toContain('2')
  })
})

describe("TopBar, the committee's way in", () => {
  it('is a link to /admin beside the two pickers, named in each language, only on a screen that asks for it', () => {
    for (const { code } of LANGS) {
      window.localStorage.setItem(LANG_STORAGE_KEY, code)
      const { unmount } = withI18n(<TopBar name="בניין הדוגמה" adminEntry />)
      try {
        const link = screen.getByRole('link', { name: DICTS[code]['footer.admin'] })
        expect(link.getAttribute('href'), code).toBe('/admin')
        expect(link.closest('.w-topbar__tools'), `${code}: in the bar, with the pickers`).toBeTruthy()
      } finally {
        unmount()
      }
    }
    withI18n(<TopBar name="בניין הדוגמה" />)
    expect(screen.queryByRole('link', { name: he['footer.admin'] })).toBeNull()
  })
})

describe('WorkingView', () => {
  it('says what it is doing, advises standing at the code while it looks for the position, and names the point', () => {
    withI18n(<WorkingView phase="locating" pointName="לובי" />)
    expect(screen.getByText(he['checkin.locating'])).toBeTruthy()
    expect(screen.getByText(he['checkin.locatingHint'])).toBeTruthy()
    expect(screen.getByText('לובי')).toBeTruthy()
  })

  it('has no advice while it records the visit, and no chip when it does not know the point yet', () => {
    withI18n(<WorkingView phase="saving" />)
    expect(screen.getByText(he['checkin.saving'])).toBeTruthy()
    expect(screen.queryByText(he['checkin.locatingHint'])).toBeNull()
    expect(document.querySelector('.w-chip')).toBeNull()
  })
})

describe('the avatar of a person', () => {
  it('has the same tint on the sign-in list and on the password screen', () => {
    withI18n(<LoginView providers={{ status: 'ready', providers: [ploni, almoni], reload: () => {} }} onSignedIn={() => {}} />)
    const tintOf = (el) => [...el.classList].find((c) => c.startsWith('w-avatar--') && c !== 'w-avatar--lg')
    const [onList] = [...document.querySelectorAll('.w-person')].filter((el) => el.textContent.includes(ploni.contact_name))
    const listTint = tintOf(onList.querySelector('.w-avatar'))
    fireEvent.click(onList)
    expect(listTint).toBeTruthy()
    expect(tintOf(document.querySelector('.w-avatar'))).toBe(listTint)
  })

  it('comes from the name, not from the id: the ids of the sample data change on every seed, and so would the pictures of the screens', () => {
    const tintFor = (id) => {
      withI18n(<LoginView providers={{ status: 'ready', providers: [{ ...ploni, id }], reload: () => {} }} onSignedIn={() => {}} />)
      const tint = [...document.querySelector('.w-avatar').classList].find((c) => c.startsWith('w-avatar--'))
      cleanup()
      return tint
    }
    expect(tintFor('00000000-0000-4000-8000-000000000001')).toBe(tintFor('ffffffff-ffff-4fff-8fff-fffffffffffe'))
    expect(tintFor('a')).toBe(tintFor('zzzz'))
  })
})
