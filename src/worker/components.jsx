import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from '../i18n/index.jsx'
import { api } from '../api/client.js'
import { applyUpdate, isUpdateReady, subscribeUpdate } from './update.js'
import { errorMessageKey, isKnownError } from './errors.js'
import { isSession } from './session.js'
import { tutorialUrl } from './tutorial.js'
import { DEVICE_LABEL_MAX_LENGTH } from '../../shared/contract.js'
import { FLAG_LOCATION_OUTSIDE_RADIUS, FLAG_LOCATION_STALE, FLAG_LOCATION_UNVERIFIED } from '../../shared/flags.js'
import ThemeSwitch, { usePickerProps } from '../ui/ThemeSwitch.jsx'
import BuildLabel from '../ui/BuildLabel.jsx'
import { Sheet } from './Sheet.jsx'
import {
  IconAlert, IconChevron, IconCheck, IconCloudOff, IconEye, IconEyeOff, IconGlobe, IconInfo, IconLock, IconPhoneCheck, IconPin,
  IconPinOff, IconQr, IconRefresh, IconSend, IconUser, IconWifiOff, IconX,
} from './icons.jsx'

const initial = (text) => Array.from((text || '?').trim())[0]?.toUpperCase() ?? '?'

/**
 * The colour of a person's avatar: one of the four tints of the palette, always the same one for the same name (it comes from the name that
 * the avatar stands for, not from the place in the list, and not from the id: the ids of the sample data are made at random on every seed, which
 * would give the pictures of the screens another colour each run), so a person finds their own circle again on the sign-in list and on the
 * password screen, on every phone.
 */
const AVATAR_TINTS = ['violet', 'mint', 'peach', 'sky']
const tintOf = (name) => AVATAR_TINTS[Array.from(String(name)).reduce((sum, ch) => sum + ch.codePointAt(0), 0) % AVATAR_TINTS.length]

/**
 * `name` and `address` are the building's name and address as the committee typed them (any language: dir="auto" lays out Hebrew and
 * Latin alike). The name is a line of its own above the address. With neither there is no line at all: the icons stay at the
 * end of the bar by themselves. The address stops at two lines with an ellipsis (`.w-brand--address`, ui.css); the whole of it stays in
 * the page.
 *
 * `adminEntry` adds the committee's way in, a plain link to /admin (where the Google sign-in lives), as a lock beside the two pickers. It
 * was the last line of the sign-in list and of home, and a list of a few names or a visit or two pushed it below the fold (owner,
 * 27/10/2026); in the bar it is in view on arrival however long the screen below grows.
 */
export function TopBar({ name = '', address = '', adminEntry = false }) {
  const { t, lang, setLang, langs } = useI18n()
  const themeLabels = { label: t('theme.label'), system: t('theme.system'), light: t('theme.light'), dark: t('theme.dark') }
  return (
    <header className="w-topbar">
      {(name || address) && (
        <div className="w-brandbox">
          {name && <p className="w-brand" dir="auto">{name}</p>}
          {address && <p className={`${name ? 'w-brand w-brand--sub' : 'w-brand'} w-brand--address`} dir="auto">{address}</p>}
        </div>
      )}
      <div className="w-topbar__tools">
        {adminEntry && (
          <a className="w-admin-entry" href="/admin" aria-label={t('footer.admin')} title={t('footer.admin')}>
            <IconLock size={22} />
          </a>
        )}
        <ThemeSwitch labels={themeLabels} />
        <label className="w-lang">
          <span className="w-sr">{t('lang.label')}</span>
          <IconGlobe size={24} />
          <select value={lang} {...usePickerProps(setLang)}>
            {langs.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>
            ))}
          </select>
        </label>
      </div>
    </header>
  )
}

/* ---------------------------------------------------------- reading links */

/**
 * The two things to read, side by side, one under the other where the words are long: the tutorial video and the privacy notice. One
 * component for the sign-in list and home, so the two rows never drift apart (owner, 28/10/2026: "exactly like on screen 2"). The video is a
 * link: it leaves the app for the player page of the person's language. The privacy notice opens its short version in a sheet over the
 * screen, with the way to the whole of it at /privacy. On the sign-in list it is above the names, so a list of any length never pushes it
 * out of view before the first sign-in (privacy topic D20, which replaced the note under the list).
 */
function ReadingLinks() {
  const { t, lang } = useI18n()
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const privacyRef = useRef(null) // the sheet gives the focus back to this button: Safari does not focus it when it is tapped
  return (
    <>
      <div className="w-links">
        <a className="w-link" href={tutorialUrl(lang)} target="_blank" rel="noopener">{t('home.tutorial')}</a>
        <button ref={privacyRef} type="button" className="w-link" aria-haspopup="dialog" onClick={() => setPrivacyOpen(true)}>{t('privacy.title')}</button>
      </div>
      {privacyOpen && (
        <Sheet title={t('privacy.title')} closeLabel={t('common.close')} onClose={() => setPrivacyOpen(false)} opener={() => privacyRef.current}>
          <p>{t('login.privacy')}</p>
          <a className="w-link" href="/privacy">{t('privacy.open')}</a>
        </Sheet>
      )}
    </>
  )
}

/* ---------------------------------------------------------------- sign in */

export function LoginView({ providers, pointName, notice, onSignedIn }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState(null)
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('') // the key of the message, so that it follows a change of language
  const pwRef = useRef(null)

  useEffect(() => {
    if (selected) pwRef.current?.focus()
  }, [selected])

  // After a failure the focus goes back to the field, once the render that enables it again is done: a field that is still
  // disabled cannot take the focus.
  useEffect(() => {
    if (error && !busy) pwRef.current?.focus()
  }, [error, busy])

  const pick = (p) => {
    setSelected(p)
    setPassword('')
    setError('')
    setShow(false)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!selected || busy) return
    // The button is never a faded dead one (design.md F2): an empty submit says what is missing next to the field and keeps the focus there.
    if (!password) {
      setError('login.empty')
      pwRef.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await api('/session', {
        method: 'POST',
        body: { provider_id: selected.id, password, device_label: navigator.userAgent.slice(0, DEVICE_LABEL_MAX_LENGTH) },
      })
      const signedIn = { token: res.token, provider: res.provider }
      // An answer without a usable token or details (an old or broken server) is not kept and not drawn from: the screens
      // below would fail on it, and so would every later start. The person sees the same message as for any other failure.
      if (!isSession(signedIn)) throw new Error('The sign-in answer cannot be used')
      onSignedIn(signedIn, remember)
    } catch (err) {
      const wrong = err.code === 'invalid_credentials'
      setError(wrong ? 'login.wrong' : err.status === 429 ? 'login.locked' : err.transient ? 'login.network' : 'error.generic')
      // Any failure but a wrong password (no signal, too many attempts) keeps what was typed, as design.md F3 asks. A wrong password
      // is still cleared to be typed again, as before (e2e/provider.spec.js pins it): F3 names no exception, so this one is a known gap.
      if (wrong) setPassword('')
      setBusy(false)
    }
  }

  const banner = (
    <>
      {notice && (
        <div className="w-banner w-banner--warn" role="status"><IconAlert /><div className="w-banner__body">{t(notice)}</div></div>
      )}
      {pointName && (
        <div className="w-banner">
          <IconPin />
          <div className="w-banner__body">{t('login.pointBanner', { name: pointName })}</div>
        </div>
      )}
    </>
  )

  if (selected) {
    const name = selected.contact_name || selected.company
    return (
      <form className="w-main" onSubmit={submit} noValidate>
        {banner}
        <div className="w-greet">
          <span className={`w-avatar w-avatar--lg w-avatar--${tintOf(name)}`} aria-hidden="true">{initial(name)}</span>
          <div className="w-greet__text">
            <h1 className="w-h1">{t('login.passwordTitle', { name })}</h1>
            {selected.contact_name && <p className="w-greet__sub"><bdi>{selected.company}</bdi></p>}
          </div>
        </div>
        {/* Lets a password manager keep one saved login per person instead of overwriting a single one. */}
        <input type="text" name="username" autoComplete="username" value={name} readOnly tabIndex={-1} aria-hidden="true"
          style={{ position: 'absolute', opacity: 0, height: 0, width: 0, pointerEvents: 'none' }} />
        <div className="w-formcard">
          <div className="w-field">
            <label className="w-label" htmlFor="w-password">{t('login.passwordLabel')}</label>
            <div className="w-input-wrap">
              <input
                id="w-password" ref={pwRef} className={`w-input${error ? ' w-input--error' : ''}`}
                type={show ? 'text' : 'password'} value={password} disabled={busy}
                dir="ltr" // a revealed Latin password with punctuation must not be reordered by RTL rules
                onChange={(e) => { setPassword(e.target.value); setError('') }}
                autoComplete="current-password" enterKeyHint="go" autoCapitalize="none" spellCheck="false"
                aria-invalid={!!error} aria-describedby={error ? 'w-login-error' : undefined}
              />
              <button type="button" className="w-eye" onClick={() => setShow((s) => !s)}
                aria-label={show ? t('login.hidePassword') : t('login.showPassword')}>
                {show ? <IconEyeOff /> : <IconEye />}
              </button>
            </div>
            <div id="w-login-error" role="alert" aria-live="assertive">
              {error && <p className="w-error"><IconAlert size={20} />{t(error)}</p>}
            </div>
          </div>
          <label className="w-switch">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span className="w-switch__text">
              <span>{t('login.remember')}</span>
              <span className="w-small">{t('login.rememberHint')}</span>
            </span>
          </label>
          <button className="w-btn" type="submit" disabled={busy}>
            {busy ? <span className="w-spinner" style={{ width: 24, height: 24, borderWidth: 3 }} /> : t('login.submit')}
          </button>
        </div>
        <button type="button" className="w-link" onClick={() => setSelected(null)} disabled={busy}>
          {t('login.changeName')}
        </button>
      </form>
    )
  }

  return (
    <div className="w-main">
      {banner}
      <div>
        <h1 className="w-h1">{t('login.title')}</h1>
        <p className="w-lead">{t('login.subtitle')}</p>
      </div>

      {/* The video teaches this very sign-in, and the privacy notice comes before the first scan: both from the start, above the names. */}
      <ReadingLinks />

      {providers.status === 'loading' && (
        <div className="w-list" role="status" aria-busy="true" aria-label={t('common.loading')}>
          <div className="w-skel" /><div className="w-skel" /><div className="w-skel" />
        </div>
      )}
      {providers.status === 'error' && (
        <div className="w-card" role="alert">
          <p className="w-error"><IconAlert size={20} />{t('login.loadError')}</p>
          <p className="w-small" style={{ marginBlock: 'var(--w-space-1-5) var(--w-space-3)' }}>{t('login.network')}</p>
          <button className="w-btn w-btn--quiet" onClick={providers.reload}>{t('common.retry')}</button>
        </div>
      )}
      {providers.status === 'ready' && providers.providers.length === 0 && (
        <div className="w-banner w-banner--warn" role="status"><IconInfo /><div className="w-banner__body">{t('login.noProviders')}</div></div>
      )}
      {providers.status === 'ready' && providers.providers.length > 0 && (
        <ul className="w-list">
          {providers.providers.map((p) => (
            <li key={p.id}>
              <button type="button" className="w-person" onClick={() => pick(p)}>
                <span className={`w-avatar w-avatar--${tintOf(p.contact_name || p.company)}`} aria-hidden="true">{initial(p.contact_name || p.company)}</span>
                <span className="w-person__text">
                  <span className="w-person__name"><bdi>{p.contact_name || p.company}</bdi></span>
                  {p.contact_name && <span className="w-person__sub"><bdi>{p.company}</bdi></span>}
                </span>
                <IconChevron className="w-flip" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------- home */

export function HomeView({ session, visits, pending, syncing, onSync, notice, onDismissNotice, onSwitch }) {
  const { t, time } = useI18n()
  const name = session.provider.contact_name || session.provider.company
  const company = session.provider.contact_name ? session.provider.company : ''
  const updateReady = useSyncExternalStore(subscribeUpdate, isUpdateReady)
  const headingRef = useRef(null)
  // After "done" or a sign-in the focus would otherwise fall back to the page body; start at the greeting.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])
  return (
    <div className="w-main">
      {/* Who is signed in, and beside it the way to hand the phone to the next person: on a shared phone that is what they need first,
          and under today's visits it went further down with every visit. */}
      <div className="w-greet__text">
        <h1 className="w-h1" tabIndex={-1} ref={headingRef} style={{ outline: 'none' }}>{t('home.hello', { name })}</h1>
        <div className="w-greet__account">
          {company && <p className="w-greet__sub"><bdi>{company}</bdi></p>}
          <button className="w-link w-greet__switch" onClick={onSwitch}>{t('home.switchWorker')}</button>
        </div>
      </div>

      {/* What needs attention comes before the how-to: a new version, the word that visits were refused, the visits that wait. */}
      {updateReady && (
        <div className="w-banner w-banner--wrap" role="status">
          <IconRefresh />
          <div className="w-banner__body">{t('update.available')}</div>
          <button className="w-btn w-btn--small" onClick={applyUpdate}>{t('update.apply')}</button>
        </div>
      )}

      <div className="w-live" aria-live="polite">
        {notice && (
          <div className={`w-banner ${notice.tone === 'ok' ? 'w-banner--ok' : 'w-banner--warn'}`} role="status">
            {notice.tone === 'ok' ? <IconCheck /> : <IconAlert />}
            <div className="w-banner__body">{t(notice.key, notice.params)}</div>
            {/* A warning stays until it is dismissed: it is the only word the person gets that visits were refused. */}
            <button className="w-banner__close" onClick={onDismissNotice} aria-label={t('notice.dismiss')}>
              <IconX size={20} />
            </button>
          </div>
        )}
        {pending > 0 && (
          <div className="w-banner w-banner--warn w-banner--wrap">
            <IconCloudOff />
            <div className="w-banner__body">{t('home.pendingCount', { count: pending })}</div>
            <button className="w-btn w-btn--small w-btn--quiet" onClick={onSync} disabled={syncing}>
              <IconSend size={18} className="w-flip" />{syncing ? t('home.syncing') : t('home.syncNow')}
            </button>
          </div>
        )}
      </div>

      <div className="w-hero">
        <div className="w-hero__top">
          <span className="w-hero__icon" aria-hidden="true"><IconQr size={30} /></span>
          <div className="w-hero__text">
            <p className="w-only-touch">{t('home.instruction')}</p>
            <p className="w-only-desktop">{t('home.desktopHint')}</p>
          </div>
        </div>
        <ol className="w-steps" role="list">
          {[1, 2, 3].map((n) => (
            <li className="w-step" key={n}><span aria-hidden="true">{n}. </span>{t(`home.step${n}`)}</li>
          ))}
        </ol>
      </div>

      {/* The two things to read, under the card (owner, 27/10/2026). */}
      <ReadingLinks />

      <section className="w-card" aria-labelledby="w-today">
        <h2 id="w-today" className="w-section-title">{t('home.today')}</h2>
        {visits.length === 0 ? (
          <p className="w-small">{t('home.empty')}</p>
        ) : (
          <ul className="w-visits">
            {visits.map((v) => (
              <li className="w-visit" key={v.id}>
                <span className="w-visit__time" dir="ltr">{time(v.time)}</span>
                <span className="w-visit__main">
                  <span className="w-visit__point"><bdi>{v.point}</bdi></span>
                  <span className={`w-tag${v.pending ? '' : ' w-tag--ok'}`}>{v.pending ? t('home.pending') : t('home.recorded')}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <BuildLabel label={t('app.version')} className="w-build--center w-foot" />
    </div>
  )
}

/* ---------------------------------------------------------------- working */

/** `pointName` is the point being checked in at, when the phone knows it (a scanned code that has not been looked up yet has none). */
export function WorkingView({ phase, pointName = '' }) {
  const { t } = useI18n()
  return (
    <div className="w-working" role="status" aria-live="polite">
      <div className="w-orbit" aria-hidden="true">
        <span className="w-orbit__arc" />
        <span className="w-orbit__core"><IconPin size={34} /></span>
      </div>
      <p className="w-working__title">
        {phase === 'locating' ? t('checkin.locating') : phase === 'saving' ? t('checkin.saving') : t('common.loading')}
      </p>
      {phase === 'locating' && <p className="w-working__hint">{t('checkin.locatingHint')}</p>}
      {pointName && <span className="w-chip w-chip--point"><IconPin size={18} /><span><bdi>{pointName}</bdi></span></span>}
    </div>
  )
}

/* ----------------------------------------------------------------- result */

const LOCATION_FLAGS = [FLAG_LOCATION_UNVERIFIED, FLAG_LOCATION_OUTSIDE_RADIUS, FLAG_LOCATION_STALE]

/**
 * The distance (metres) that the screen may call "location verified", or null: the server measured one, and the visit carries none of
 * the flags that say the position was weak, old or outside the point's radius (shared/flags.js). A visit without it says nothing about
 * the location, which is also true.
 */
function verifiedDistance(scan) {
  const flagged = (scan.flags ?? []).some((f) => LOCATION_FLAGS.includes(f))
  return Number.isFinite(scan.distance_m) && !flagged ? scan.distance_m : null
}

export function ResultView({ result, pointName, provider, onDone, onRetry }) {
  const { t, time, date, distance } = useI18n()
  const headingRef = useRef(null)
  useEffect(() => {
    headingRef.current?.focus() // screen readers announce the outcome; sighted users are unaffected
  }, [result])

  const point = result.scan?.point_name || pointName || ''
  const asUser = t('checkin.asUser').split('{name}')
  let v
  switch (result.kind) {
    case 'success':
      v = {
        tone: 'success', Icon: IconCheck, title: t('checkin.success.title'), done: true,
        stamp: result.scan.checked_in_at, showDate: true, verified: verifiedDistance(result.scan),
      }
      break
    case 'duplicate':
      v = { tone: 'info', Icon: IconCheck, title: t('checkin.duplicate.title'), body: t('checkin.duplicate.body', { point, time: time(result.scan.checked_in_at) }), done: true }
      break
    case 'queued':
      // refused: the point requires the location and the visit has no position that the server can use, so it will be refused
      // when it is sent. It is drawn as the refusal with a signal ("needs the location", with "try again" first), and keeps the
      // "no signal" chip, which is true too. It will not count either way, but the screen still says what the app did with the scan
      // (docs/design.md S2), in plain text after the advice and never as "it will be sent", which would read as if it will count:
      // kept on the phone for the committee to see, or, when the phone could not keep it, to leave the app open. The two sentences
      // share the body's paragraph: a paragraph of its own cost about 150 bytes of the provider app's budget.
      if (result.refused) {
        v = {
          tone: 'danger', Icon: IconPinOff, title: t('checkin.notRecorded'), reason: t('checkin.needLocation.title'), retry: true,
          chip: t('checkin.queued.chip'),
          body: `${t(result.locationReason === 'denied' ? 'checkin.needLocation.denied' : 'checkin.needLocation.body')} ${t(result.persisted === false ? 'checkin.queuedTemp.body' : 'checkin.queued.refusedKept')}`,
        }
        break
      }
      // persisted=false: the phone refused to store it, so it survives only while this page stays open.
      v = {
        tone: 'warn', Icon: IconPhoneCheck, title: t('checkin.queued.title'), done: true,
        chip: t('checkin.queued.chip'), stamp: result.client_time,
        body: t(result.persisted === false ? 'checkin.queuedTemp.body' : 'checkin.queued.body'),
        // located=false: no position the server can use was saved with the visit, and a point that checks the location may refuse
        // it when it is sent, so the person is told while they are still standing at the point.
        warning: result.located === false ? t('checkin.queued.noLocation') : '',
      }
      break
    // A refusal of the location is titled like every other refusal, "not recorded" (the person's first question), in red: amber is
    // only "saved on the phone". Its reason is the first line under the title, and the point is named once, in its chip.
    case 'far':
      v = {
        tone: 'danger', Icon: IconPinOff, title: t('checkin.notRecorded'), reason: t('checkin.far.title'), retry: true,
        body: t('checkin.far.body', { distance: distance(result.scan.distance_m ?? 0) }),
      }
      break
    case 'needLocation':
      v = {
        tone: 'danger', Icon: IconPinOff, title: t('checkin.notRecorded'), reason: t('checkin.needLocation.title'), retry: true,
        // "denied" needs different advice from "no fix": the fix is in the browser's site settings.
        body: t(result.locationReason === 'denied' ? 'checkin.needLocation.denied' : 'checkin.needLocation.body'),
      }
      break
    default:
      // The title says the outcome in a few words; the server's reason, with what to do, is the text under it.
      v = { tone: 'danger', Icon: IconAlert, title: t('checkin.notRecorded'), body: t(errorMessageKey(result.code)), retry: !isKnownError(result.code) }
  }

  return (
    <div className={`w-result w-result--${v.tone}`} role="status" aria-live="polite">
      {v.chip && <span className="w-statuschip"><IconWifiOff size={16} />{v.chip}</span>}
      <div className="w-result__main">
        <div className="w-ring w-pop"><v.Icon /></div>
        <h1 tabIndex={-1} ref={headingRef}>{v.title}</h1>
        {v.reason && <p className="w-result__body">{v.reason}</p>}
        {v.body && <p className="w-result__body">{v.body}</p>}
        {v.warning && <p className="w-result__body w-result__warning">{v.warning}</p>}
        {v.stamp && (
          <p className="w-stamp">
            <span className="w-stamp__time" dir="ltr">{time(v.stamp)}</span>
            {v.showDate && <span className="w-stamp__date" dir="ltr">{date(v.stamp)}</span>}
          </p>
        )}
        <div className="w-chips">
          {/* The point on every outcome that knows it: after a refusal too, the person needs to know where it was. */}
          {point && <span className="w-chip w-chip--point"><IconPin size={18} /><span><bdi>{point}</bdi></span></span>}
          {/* On every outcome: on a shared phone, or after a refusal, the first question is "who am I signed in as?" */}
          {/* The label is the template cut at {name}, so that the name sits in a box of its own (dir="auto": its ellipsis is at its own end), and the
              company in another, on its own line. A provider with no contact name shows the company alone, in the name's box. */}
          {provider && (
            <span className="w-chip">
              <IconUser size={18} />
              <span className="w-chip__who">
                <span>{asUser[0]}</span><bdi dir="auto" className="w-chip__clamp">{provider.contact_name || provider.company}</bdi>{asUser[1]}{' '}
                {provider.contact_name && <bdi dir="auto" className="w-chip__clamp">{provider.company}</bdi>}
              </span>
            </span>
          )}
        </div>
        {v.verified != null && <span className="w-verified"><IconCheck size={16} />{t('checkin.verified', { distance: distance(v.verified) })}</span>}
      </div>
      <div className="w-actions">
        {v.retry && <button className="w-btn" onClick={onRetry}>{t('checkin.retry')}</button>}
        {/* "Done" only when the visit was recorded or saved on the phone; after a refusal the same button goes back. */}
        <button className={`w-btn${v.retry ? ' w-btn--quiet' : ''}`} onClick={onDone}>{t(v.done ? 'checkin.done' : 'checkin.back')}</button>
      </div>
    </div>
  )
}
