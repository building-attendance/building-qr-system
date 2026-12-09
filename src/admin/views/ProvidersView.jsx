import { useState } from 'react'
import { adminApi, errorText, copyText, providerDevices } from '../api.js'
import { useLoad, LOAD_KEY, SERVICE_TYPES, serviceLabel, formatDateTime } from '../hooks.js'
import { Modal, Field, Badge, Switch, EmptyState, Spinner, AddButton, Menu, useToast, useConfirm, useAction, useDirty } from '../ui.jsx'
import { IconEdit, IconLockPlus, IconDevice, IconBan, IconCheck, IconCopy, IconRefresh, IconUsers, IconAlert, IconTrash } from '../icons.jsx'
import { generatePassword } from '../password.js'
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, NAME_MAX_LENGTH } from '../../../shared/contract.js'

function PasswordBox({ value, onChange, id, ...aria }) {
  const toast = useToast()
  return (
    <div className="a-secret" style={{ padding: 'var(--w-space-2)' }}>
      <input id={id} className="a-input a-code" value={value} onChange={(e) => onChange(e.target.value)} maxLength={PASSWORD_MAX_LENGTH} autoComplete="new-password" spellCheck="false" {...aria} />
      <button type="button" className="w-btn w-btn--quiet w-btn--small" onClick={() => onChange(generatePassword())}><IconRefresh size={18} />יצירה</button>
      <button type="button" className="a-icon-btn" aria-label="העתקת הסיסמה" disabled={!value}
        onClick={async () => toast.ok((await copyText(value)) ? 'הסיסמה הועתקה' : 'ההעתקה נכשלה')}><IconCopy /></button>
    </div>
  )
}

/** The password only exists in this screen: the server keeps a hash. Show it once, clearly. */
function PasswordHandover({ provider, password, onClose }) {
  const toast = useToast()
  return (
    <Modal title="הסיסמה נשמרה" onClose={onClose} size="sm" footer={<button className="w-btn w-btn--small" onClick={onClose}>סיימתי</button>}>
      <p className="w-lead">מסרו את הסיסמה ל<strong>{provider.contact_name || provider.company}</strong>. היא לא תוצג שוב, אבל אפשר תמיד להגדיר חדשה.</p>
      <div className="a-secret">
        <span className="a-code" style={{ fontSize: 'var(--w-font-3xl)', fontWeight: 600 }}>{password}</span>
        <button className="a-icon-btn" aria-label="העתקת הסיסמה" onClick={async () => toast.ok((await copyText(password)) ? 'הסיסמה הועתקה' : 'ההעתקה נכשלה')}><IconCopy /></button>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------ edit form */

function ProviderForm({ provider, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(provider
    ? { company: provider.company, contact_name: provider.contact_name, service_type: provider.service_type ?? '', password: '', is_demo: provider.is_demo, is_active: provider.is_active }
    : { company: '', contact_name: '', service_type: '', password: generatePassword(), is_demo: false, is_active: true })
  const [errors, setErrors] = useState({})
  const [busy, run] = useAction(toast, errorText)
  const dirty = useDirty(form)
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })) }

  const submit = async (e) => {
    e.preventDefault()
    const next = {}
    if (!form.company.trim()) next.company = 'צריך שם חברה או שם.'
    if (!provider && form.password.length < PASSWORD_MIN_LENGTH) next.password = `סיסמה של ${PASSWORD_MIN_LENGTH} תווים לפחות.`
    if (provider && form.password && form.password.length < PASSWORD_MIN_LENGTH) next.password = `סיסמה של ${PASSWORD_MIN_LENGTH} תווים לפחות, או להשאיר ריק.`
    setErrors(next)
    if (Object.keys(next).length) return
    const body = {
      company: form.company.trim(), contact_name: form.contact_name.trim(), service_type: form.service_type || null,
      is_demo: form.is_demo, ...(provider ? { is_active: form.is_active } : {}),
      ...(form.password ? { password: form.password } : {}),
    }
    const res = await run(
      () => adminApi(provider ? `/providers/${provider.id}` : '/providers', { method: provider ? 'PATCH' : 'POST', body }),
      provider ? 'נותן השירות עודכן' : 'נותן השירות נוסף',
    )
    if (res) onSaved(res.provider, form.password || null)
  }

  return (
    <Modal
      title={provider ? <>עריכה: <bdi>{provider.contact_name || provider.company}</bdi></> : 'נותן שירות חדש'}
      onClose={onClose}
      dirty={dirty}
      busy={busy}
      footer={(
        <>
          <button type="button" className="w-btn w-btn--quiet w-btn--small" onClick={onClose} disabled={busy}>ביטול</button>
          <button type="submit" form="provider-form" className="w-btn w-btn--small" disabled={busy}>{busy ? 'שומר…' : 'שמירה'}</button>
        </>
      )}
    >
      <form id="provider-form" className="a-form" onSubmit={submit} noValidate>
        <Field label="חברה" error={errors.company}>
          <input className="a-input" value={form.company} onChange={(e) => set('company', e.target.value)} maxLength={NAME_MAX_LENGTH} placeholder="לדוגמה: ניקיון אלון" />
        </Field>
        <Field label="שם העובד" hint="השם שיופיע ברשימה במסך הכניסה של הטלפון.">
          <input className="a-input" value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} maxLength={NAME_MAX_LENGTH} />
        </Field>
        <Field label="סוג שירות">
          <select className="a-input" value={form.service_type} onChange={(e) => set('service_type', e.target.value)}>
            <option value="">לא מוגדר</option>
            {SERVICE_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <Field label={provider ? 'סיסמה חדשה (לא חובה)' : 'סיסמה'} error={errors.password}
          hint={provider ? 'להשאיר ריק כדי לא לשנות. שינוי סיסמה מנתק את העובד מכל המכשירים.' : 'העובד יזין אותה פעם אחת בטלפון. אפשר ליצור סיסמה קלה להקלדה.'}>
          <PasswordBox value={form.password} onChange={(v) => set('password', v)} />
        </Field>
        <Switch checked={form.is_demo} onChange={(v) => set('is_demo', v)} label="חשבון דמו"
          hint="לניסויים והדגמות. מורשה לסרוק בכל הנקודות, והסריקות שלו מסומנות ולא נכנסות לדוחות ולנתוני האייג'נט." />
        {provider && (
          <Switch checked={form.is_active} onChange={(v) => set('is_active', v)} label="פעיל"
            hint="מושבת אינו יכול להיכנס, וההיסטוריה שלו נשמרת." />
        )}
      </form>
    </Modal>
  )
}

/** Quick "new password" flow for someone who forgot theirs. */
function PasswordDialog({ provider, onClose, onSaved }) {
  const toast = useToast()
  const [password, setPassword] = useState(generatePassword)
  const [error, setError] = useState('')
  const [busy, run] = useAction(toast, errorText)
  const dirty = useDirty(password)
  const submit = async (e) => {
    e.preventDefault()
    if (password.length < PASSWORD_MIN_LENGTH) return setError(`סיסמה של ${PASSWORD_MIN_LENGTH} תווים לפחות.`)
    const res = await run(() => adminApi(`/providers/${provider.id}`, { method: 'PATCH', body: { password } }))
    if (res) onSaved(res.provider, password)
  }
  return (
    <Modal title={<>סיסמה חדשה: <bdi>{provider.contact_name || provider.company}</bdi></>} onClose={onClose} dirty={dirty} busy={busy} size="sm"
      footer={(
        <>
          <button type="button" className="w-btn w-btn--quiet w-btn--small" onClick={onClose} disabled={busy}>ביטול</button>
          <button type="submit" form="password-form" className="w-btn w-btn--small" disabled={busy}>{busy ? 'שומר…' : 'שמירה וניתוק מכשירים'}</button>
        </>
      )}>
      <form id="password-form" className="a-form" onSubmit={submit} noValidate>
        <Field label="סיסמה" error={error} hint="הסיסמה הישנה תפסיק לעבוד והעובד ינותק מכל המכשירים.">
          <PasswordBox value={password} onChange={(v) => { setPassword(v); setError('') }} />
        </Field>
      </form>
    </Modal>
  )
}

/* ---------------------------------------------------------- phone health */

// Phone health (ADR 0007, "Phone health"): what each phone reported about itself. A visit that has waited on a phone for more
// than this long is one that the committee should look at, so the card says so.
const STUCK_AFTER_MS = 24 * 60 * 60 * 1000
const isStuck = (p) => p.waiting > 0 && Boolean(p.oldest_waiting_at) && Date.now() - Date.parse(p.oldest_waiting_at) > STUCK_AFTER_MS
const outdatedNote = (n) => (n === 1 ? 'גרסה ישנה במכשיר' : `גרסה ישנה ב-${n} מכשירים`)

// The mark of a card is the initial of the provider, on the tint of its kind of service (four tints for four kinds). A provider that is
// switched off has the grey of every switched-off card (admin.css).
const SERVICE_TINT = { cleaning: 'violet', gardening: 'mint', maintenance: 'peach', other: 'sky' }
const markTint = (p) => {
  const tint = SERVICE_TINT[p.service_type] ?? 'violet'
  return { '--tint': `var(--w-tint-${tint})`, '--tint-ink': `var(--w-tint-${tint}-ink)` }
}

/** A date and time inside a line of Hebrew: DD/MM/YYYY HH:MM, kept in one piece and left to right. */
const Stamp = ({ at }) => <span className="a-stamp">{formatDateTime(at)}</span>

/** How many visits wait on a phone, and since when. `count` is null for a phone that never reported. */
function Waiting({ count, since }) {
  if (count === null || count === undefined) return <>-</>
  if (count === 0) return <>אין</>
  return <>{count}{since ? <>, מאז <Stamp at={since} /></> : null}</>
}

/** One phone, read only. Never its label: the committee app does not show the browser string (docs/privacy.md). */
function PhoneRow({ device: d, number }) {
  return (
    <li className="a-phone">
      <h3 className="a-phone__title">מכשיר {number}</h3>
      <dl className="a-facts">
        <dt>ממתינות בטלפון</dt><dd><Waiting count={d.waiting_count} since={d.oldest_waiting_at} /></dd>
        {d.not_accepted_total > 0 && <><dt>לא נקלטו</dt><dd>{d.not_accepted_total} <span className="w-small">מאז ההתחברות</span></dd></>}
        {d.overflow_total > 0 && <><dt>נזרקו כי התור התמלא</dt><dd>{d.overflow_total} <span className="w-small">מאז ההתחברות</span></dd></>}
        <dt>דיווח אחרון</dt>
        <dd>
          {d.status_at ? <Stamp at={d.status_at} /> : <><span>לא מדווח</span> <span className="w-small">אפליקציה ישנה, או שעוד לא דיווחה</span></>}
        </dd>
        <dt>העלאה אחרונה מהתור</dt><dd>{d.last_sync_at ? <Stamp at={d.last_sync_at} /> : 'עוד לא הייתה'}</dd>
        <dt>קשר אחרון עם השרת</dt><dd><Stamp at={d.last_seen_at} /> <span className="w-small">מדויק עד כ-5 דקות</span></dd>
        <dt>התחברות</dt><dd><Stamp at={d.created_at} /></dd>
        <dt>גרסה</dt>
        <dd>{d.app_build ? <span className="a-code">{d.app_build}</span> : 'לא ידועה'}{d.outdated && <> <Badge>ישנה</Badge></>}</dd>
      </dl>
    </li>
  )
}

/** The phones of one provider that are signed in, and the way to sign them all out. */
function PhonesDialog({ provider, busy, onClose, onRevokeAll }) {
  const devices = useLoad(() => providerDevices(provider.id))
  const list = devices.data?.devices ?? []
  const none = devices.status === 'ready' && list.length === 0
  return (
    <Modal
      title={<>מכשירים: <bdi>{provider.contact_name || provider.company}</bdi></>}
      onClose={onClose}
      // Signing everyone out must stay possible when the list could not be loaded: it is what the committee does for a lost phone.
      footer={none ? null : <button type="button" className="w-btn w-btn--quiet w-btn--small" onClick={onRevokeAll} disabled={busy}>ניתוק כל המכשירים</button>}
    >
      {devices.status === 'loading' && <Spinner />}
      {devices.status === 'error' && !devices.data && (
        <EmptyState icon={IconAlert} title="לא הצלחנו לטעון" action={<button className="w-btn w-btn--small" onClick={devices.reload}>נסו שוב</button>} />
      )}
      {none && <EmptyState icon={IconDevice} title="אין מכשירים מחוברים">כשנותן השירות ייכנס בטלפון, המכשיר יופיע כאן.</EmptyState>}
      {list.length > 0 && <ul className="a-phones" tabIndex={0} aria-label="המכשירים המחוברים">{list.map((d, i) => <PhoneRow key={d.id} device={d} number={i + 1} />)}</ul>}
    </Modal>
  )
}

/* ------------------------------------------------------------------ view */

export default function ProvidersView() {
  const toast = useToast()
  const confirm = useConfirm()
  const providers = useLoad(() => adminApi('/providers'), [], { cacheKey: LOAD_KEY.providers })
  const [editing, setEditing] = useState(null)
  const [resetting, setResetting] = useState(null)
  const [handover, setHandover] = useState(null)
  const [phones, setPhones] = useState(null)
  const [busy, run] = useAction(toast, errorText)
  const list = providers.data?.providers ?? []
  // A list that has loaded and is empty shows its empty state, whose own button is the one next step (S1): the heading has no add button then.
  const empty = providers.status !== 'loading' && list.length === 0 && !providers.error

  const toggleActive = async (p) => {
    if (p.is_active) {
      const ok = await confirm({
        title: <>להשבית את <bdi>{p.contact_name || p.company}</bdi>?</>,
        body: 'העובד ינותק מכל המכשירים ולא יוכל להיכנס. כל הנוכחויות שלו נשמרות, ואפשר להפעיל אותו שוב בכל עת.',
        confirmLabel: 'השבתה', danger: true,
      })
      if (!ok) return
    }
    if (await run(() => adminApi(`/providers/${p.id}`, { method: 'PATCH', body: { is_active: !p.is_active } }), p.is_active ? 'נותן השירות הושבת' : 'נותן השירות הופעל')) providers.reload()
  }

  // Deleting is for good, but the visits recorded for the person stay in the history under their name.
  const deleteProvider = async (p) => {
    const name = p.contact_name || p.company
    const kept = p.scan_count === 0
      ? 'לא נרשמו נוכחויות תחת השם הזה.'
      : `${p.scan_count === 1 ? 'הנוכחות היחידה שנרשמה נשארת' : `${p.scan_count} הנוכחויות שנרשמו נשארות`} בהיסטוריה, תחת השם הזה.`
    const ok = await confirm({
      title: <>למחוק את <bdi>{name}</bdi>?</>,
      body: `${kept} המחיקה היא לצמיתות: כל המכשירים המחוברים מתנתקים, והשם יוסר גם מהרשימות של מי שמורשה לסרוק בכל נקודה. כדי רק למנוע כניסה, אפשר להשבית במקום.`,
      confirmLabel: 'מחיקת נותן השירות', danger: true,
    })
    if (ok && await run(() => adminApi(`/providers/${p.id}`, { method: 'DELETE' }), 'נותן השירות נמחק')) providers.reload()
  }

  // Signing every phone out of one provider, after a confirmation. Returns whether it was done.
  const revokeDevices = async (p) => {
    const ok = await confirm({
      title: 'לנתק את כל המכשירים?',
      body: <><bdi>{p.contact_name || p.company}</bdi> יצטרך להיכנס שוב עם הסיסמה בכל טלפון. מתאים למכשיר שאבד.</>,
      confirmLabel: 'ניתוק', danger: true,
    })
    const done = ok && Boolean(await run(() => adminApi(`/providers/${p.id}/revoke-devices`, { method: 'POST' }), 'המכשירים נותקו'))
    if (done) providers.reload()
    return done
  }

  return (
    <>
      <div className="a-head a-head--add">
        <div>
          <h1>נותני שירות</h1>
          <p>מי רשאי לרשום נוכחות. כל אחד נכנס בטלפון עם שם וסיסמה אישית.</p>
        </div>
        {!empty && <div className="a-actions"><AddButton label="נותן שירות חדש" onClick={() => setEditing('new')} /></div>}
      </div>

      {providers.status === 'loading' && <Spinner />}
      {providers.status === 'error' && !providers.data && (
        <EmptyState icon={IconAlert} title="לא הצלחנו לטעון" action={<button className="w-btn w-btn--small" onClick={providers.reload}>נסו שוב</button>} />
      )}
      {empty && (
        <EmptyState icon={IconUsers} title="עוד אין נותני שירות"
          action={<AddButton label="הוסיפו נותן שירות" onClick={() => setEditing('new')} />}>
          הוסיפו את חברת הניקיון והגנן, והגדירו לכל אחד סיסמה אישית.
        </EmptyState>
      )}

      <div className="a-grid">
        {list.map((p) => {
          const name = p.contact_name || p.company
          return (
            <article key={p.id} className={`a-card${p.is_active ? '' : ' is-off'}`}>
              <div className="a-card__top">
                <div className="a-card__id">
                  <span className="a-card__icon a-card__icon--round" style={markTint(p)} aria-hidden="true">{[...name][0].toUpperCase()}</span>
                  <div>
                    <h2 className="a-card__title"><bdi>{name}</bdi></h2>
                    {p.contact_name && <p className="a-card__sub"><bdi>{p.company}</bdi></p>}
                  </div>
                </div>
                <div className="a-card__tools">
                  <Menu
                    label={`עוד פעולות ל${name}`}
                    items={[
                      { label: 'עריכה', icon: IconEdit, onSelect: () => setEditing(p) },
                      p.active_devices > 0 && { label: 'מכשירים', icon: IconDevice, onSelect: () => setPhones(p) },
                      { label: 'סיסמה חדשה', icon: IconLockPlus, onSelect: () => setResetting(p) },
                      { label: p.is_active ? 'השבתה' : 'הפעלה', icon: p.is_active ? IconBan : IconCheck, disabled: busy, onSelect: () => toggleActive(p) },
                      { label: 'מחיקת נותן השירות', icon: IconTrash, danger: true, disabled: busy, onSelect: () => deleteProvider(p) },
                    ]}
                  />
                </div>
              </div>
              <div className="a-meta">
                <Badge tone={p.is_active ? 'ok' : 'neutral'}>{p.is_active ? 'פעיל' : 'מושבת'}</Badge>
                {p.service_type && <Badge tone="info">{serviceLabel(p.service_type)}</Badge>}
                {p.is_demo && <Badge tone="warn">דמו</Badge>}
                {!p.has_password && <Badge tone="danger">אין סיסמה</Badge>}
                {isStuck(p) && <Badge tone="warn">ממתינות מעל 24 שעות</Badge>}
                {p.outdated_devices > 0 && <Badge>{outdatedNote(p.outdated_devices)}</Badge>}
              </div>
              <dl className="a-facts a-facts--tiles">
                <div><dt>נוכחות אחרונה</dt><dd><Stamp at={p.last_scan_at} /></dd></div>
                <div><dt>מכשירים מחוברים</dt><dd>{p.active_devices}</dd></div>
                {p.waiting > 0 && <div><dt>ממתינות בטלפון</dt><dd><Waiting count={p.waiting} since={p.oldest_waiting_at} /></dd></div>}
              </dl>
            </article>
          )
        })}
      </div>

      {editing && (
        <ProviderForm
          provider={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, password) => { setEditing(null); providers.reload(); if (password) setHandover({ provider: saved, password }) }}
        />
      )}
      {resetting && (
        <PasswordDialog
          provider={resetting}
          onClose={() => setResetting(null)}
          onSaved={(saved, password) => { setResetting(null); providers.reload(); setHandover({ provider: saved, password }) }}
        />
      )}
      {phones && (
        <PhonesDialog
          provider={phones}
          busy={busy}
          onClose={() => setPhones(null)}
          onRevokeAll={async () => { if (await revokeDevices(phones)) setPhones(null) }}
        />
      )}
      {handover && <PasswordHandover {...handover} onClose={() => setHandover(null)} />}
    </>
  )
}
