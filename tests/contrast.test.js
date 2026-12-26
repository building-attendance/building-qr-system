// Both themes are held to WCAG AA (4.5:1 for text, 3:1 for the edge of a control and for the focus ring), computed
// from the real tokens in src/ui/ui.css, so a colour change that breaks readability fails here. The fixed colours (written in place, not
// read from a token) are found by tests/fixed-colours.js, and each one has to be in FIXED below, with what it is held to: a new one fails
// here until it is, and so does a new token that no pair reads.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { CHROME_COLORS } from '../src/ui/theme.js'
import { fixedColours, fixedColoursOf } from './fixed-colours.js'

const css = fs.readFileSync(new URL('../src/ui/ui.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
// The opacity of the bars of the Home summary card, as src/admin/admin.css writes it.
const adminCss = fs.readFileSync(new URL('../src/admin/admin.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const barOpacity = Number(/\.a-bar__fill \{[^}]*\bopacity: ([\d.]+)/.exec(adminCss)?.[1])

const block = (selectorStart) => {
  const at = css.indexOf(selectorStart)
  if (at < 0) throw new Error(`no rule starting with ${selectorStart}`)
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
}
const tokens = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

const parse = (written) => {
  const value = written.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3')
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) return { r: parseInt(hex[1].slice(0, 2), 16), g: parseInt(hex[1].slice(2, 4), 16), b: parseInt(hex[1].slice(4, 6), 16), a: 1 }
  const rgba = value.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/)
  if (rgba) return { r: +rgba[1], g: +rgba[2], b: +rgba[3], a: rgba[4] === undefined ? 1 : +rgba[4] }
  throw new Error(`cannot parse colour ${value}`)
}
const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 })
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }

// The stroke of the chevron drawn in a select (a data address in src/admin/admin.css): the dark theme's is the plain rule, the light one's the rule under data-theme.
const chevronOf = (selector) => {
  const at = adminCss.indexOf(`${selector} {`)
  if (at < 0) throw new Error(`no rule ${selector}`)
  const body = adminCss.slice(at, adminCss.indexOf('}', at))
  return decodeURIComponent(/stroke='(%23[0-9a-f]{6})'/i.exec(body)?.[1] ?? 'missing')
}
const chevronStroke = { dark: chevronOf('select.a-input'), light: chevronOf(":root[data-theme='light'] select.a-input") }

const themes = {
  dark: tokens(block('.w-app, .a-app')),
  light: tokens(block(":root[data-theme='light'] .w-app")),
}
// The light block only overrides: anything it does not mention comes from the dark one, so check the merge.
themes.light = { ...themes.dark, ...themes.light }

// What the pairs below read, for the two checks at the end: the tokens, and the label of each pair with its theme.
const readTokens = new Set()
const pairLabels = new Set()

describe.each(Object.entries(themes))('%s theme meets WCAG AA', (name, t) => {
  const c = (token) => {
    readTokens.add(token)
    return parse(t[token])
  }
  const pairs = []
  const check = (label, fg, bg, min) => {
    pairs.push([label, fg, bg, min])
    pairLabels.add(`${name}: ${label}`)
  }

  const surfaces = { bg: c('--w-bg'), surface: c('--w-surface'), 'surface-2': c('--w-surface-2') }
  for (const [sn, s] of Object.entries(surfaces)) {
    for (const k of ['--w-text', '--w-text-2', '--w-text-3']) check(`${k} on ${sn}`, c(k), s, 4.5)
  }
  // Text and icons on a filled primary button (.w-btn, the add button in the heading of a committee screen). White on the light violet of the
  // dark theme would be 2.4:1, so the colour on it is a token of its own: white in the light theme, the dark background in the dark one.
  check('--w-on-primary on primary', c('--w-on-primary'), c('--w-primary'), 4.5)
  check('--w-on-primary on primary (hover)', c('--w-on-primary'), c('--w-primary-hover'), 4.5)
  // The summary card of the Home screen (--w-hero) and the text on it.
  check('--w-on-hero on hero', c('--w-on-hero'), c('--w-hero'), 4.5)
  // The bars of that card (.a-bar__fill in src/admin/admin.css) are --w-on-hero at the opacity that the stylesheet gives them (read from it, so
  // that the number cannot drift): a graphic that shows the numbers beside it, held to 3:1 against the card all the same (V2). The focus
  // ring on the card is --w-on-hero (the pair above): --w-focus on --w-hero is 1:1 in the light theme.
  check('the bars of the summary card over hero', over({ ...c('--w-on-hero'), a: barOpacity }, c('--w-hero')), c('--w-hero'), 3)
  // The filled dot of a provider's row on the Home screen (--w-primary) on the card it stands on; its empty ring is --w-field-border (below).
  check('--w-primary on surface (the filled dot of a provider)', c('--w-primary'), c('--w-surface'), 3)
  // The three steps on the provider's home card (.w-step in src/ui/ui.css): pale pills drawn over the card, and the text on them.
  const pill = parse(css.match(/\.w-step \{[^}]*?background: (rgba\([^)]*\));/)[1])
  check('--w-on-hero on a step pill over the hero card', c('--w-on-hero'), over(pill, c('--w-hero')), 4.5)
  // The result screens (.w-ring in src/ui/ui.css): the icon is --w-on-primary on the circle of each outcome (the violet one is the
  // primary colour, above), and the icon of a chip (the point, the person) is the primary colour on the surface of the chip. The circle of
  // the amber outcomes is --w-warn-solid, a token of its own (see its comment in the dark block of ui.css): --w-warn is text as well.
  for (const [kind, circle] of [['success', '--w-success'], ['warn', '--w-warn-solid'], ['danger', '--w-danger']]) {
    check(`--w-on-primary on the ${kind} circle of a result screen (${circle})`, c('--w-on-primary'), c(circle), 4.5)
  }
  check('--w-primary on surface (the icon of a chip)', c('--w-primary'), c('--w-surface'), 3)
  // The four tints of tiles, chips and badges: the ink of each, the body text, and the focus ring of something drawn on it.
  for (const tint of ['violet', 'peach', 'mint', 'sky']) {
    const bg = c(`--w-tint-${tint}`)
    check(`--w-tint-${tint}-ink on its tint`, c(`--w-tint-${tint}-ink`), bg, 4.5)
    check(`--w-text on the ${tint} tint`, c('--w-text'), bg, 4.5)
    check(`focus ring on the ${tint} tint`, c('--w-focus'), bg, 3)
  }
  // The account circle (.a-avatar in src/admin/admin.css): the initial is --w-tint-violet-ink on the violet tint (the first pair of the loop above),
  // and the ring that shows its open state is --w-info, drawn inside the disc: it is read against the tint on its inside and the page on its outside.
  check('--w-info on the violet tint (the open ring of the account circle)', c('--w-info'), c('--w-tint-violet'), 3)
  check('--w-info on bg (the open ring of the account circle, against the page)', c('--w-info'), surfaces.bg, 3)
  // The chevron of a select (select.a-input in src/admin/admin.css): a drawing that cannot read a token, so the stylesheet repeats the colour
  // of --w-field-border for each theme. It is read from the stylesheet, held to that token and to 3:1 on every surface a select stands on.
  const chevron = parse(chevronStroke[name])
  it('the chevron of a select is drawn in --w-field-border', () => {
    expect(chevron).toEqual(c('--w-field-border'))
  })
  for (const sn of ['surface', 'surface-2', 'bg']) check(`the chevron of a select on ${sn}`, chevron, surfaces[sn], 3)
  for (const sn of ['surface', 'surface-2', 'bg']) {
    check(`field border on ${sn}`, c('--w-field-border'), surfaces[sn], 3)
    check(`field border (hover) on ${sn}`, c('--w-field-border-hover'), surfaces[sn], 3)
    check(`focus ring on ${sn}`, c('--w-focus'), surfaces[sn], 3)
  }
  // The "more" menu of a tile (.a-menu in src/admin/admin.css): its items are --w-text on the surface, and the item under the pointer or
  // the focus is filled with --w-surface-2 (the pairs above), the red delete included. The focus ring is drawn inside that fill.
  check('--w-danger on surface-2 (the delete of a menu, focused)', c('--w-danger'), surfaces['surface-2'], 4.5)
  // The zoom buttons of the map under the pointer (.a-map.leaflet-container .leaflet-bar a:hover in src/admin/admin.css): the sign on them is
  // --w-text, or --w-text-3 when the map can zoom no further.
  check('--w-text on surface-3 (a zoom button of the map, hovered)', c('--w-text'), c('--w-surface-3'), 4.5)
  check('--w-text-3 on surface-3 (the same button when it is off)', c('--w-text-3'), c('--w-surface-3'), 4.5)
  // The month grid of the date picker (.a-cal in src/admin/admin.css), on the surface of its dialog. A chosen day is --w-on-primary on the
  // primary colour; a day in the chosen range is --w-text on a band of the violet tint; a day that cannot be chosen (after today) is --w-text-3,
  // on the surface or on that band; today has a ring of the primary colour inside its circle, on the surface or on the band; the initials over
  // the columns are --w-text-2. The focus ring stands outside the circle (offset), on the surface or the band.
  check('--w-on-primary on primary (a chosen day of the date picker)', c('--w-on-primary'), c('--w-primary'), 4.5)
  check('--w-text on the violet tint (a day in the chosen range)', c('--w-text'), c('--w-tint-violet'), 4.5)
  check('--w-text-3 on surface (a day that cannot be chosen)', c('--w-text-3'), surfaces.surface, 4.5)
  check('--w-text-3 on the violet tint (a day that cannot be chosen, in the range)', c('--w-text-3'), c('--w-tint-violet'), 4.5)
  check('--w-primary on surface (the ring of today)', c('--w-primary'), surfaces.surface, 3)
  check('--w-primary on the violet tint (the ring of today, in the range)', c('--w-primary'), c('--w-tint-violet'), 3)
  check('--w-text-2 on surface (the initials of the days)', c('--w-text-2'), surfaces.surface, 4.5)
  check('focus ring on the violet tint (a focused day beside the range)', c('--w-focus'), c('--w-tint-violet'), 3)
  // The wheels of the same picker on a phone (.a-wheel in src/admin/admin.css), on the surface of their sheet. The chosen row is --w-text on
  // the band of the violet tint, the rows around it are the quieter --w-text-2 on the surface, and a row that cannot be chosen (after today) is
  // --w-text-3, on the surface or, while a wheel turns, on the band. The focus ring is drawn inside the chosen row, on the band.
  check('--w-text on the violet tint (the chosen row of a wheel, on the band)', c('--w-text'), c('--w-tint-violet'), 4.5)
  check('--w-text-2 on surface (a row of a wheel around the band)', c('--w-text-2'), surfaces.surface, 4.5)
  check('--w-text-3 on surface (a row of a wheel that cannot be chosen)', c('--w-text-3'), surfaces.surface, 4.5)
  check('--w-text-3 on the violet tint (a row that cannot be chosen, passing the band)', c('--w-text-3'), c('--w-tint-violet'), 4.5)
  check('focus ring on the violet tint (the chosen row of a wheel, focused)', c('--w-focus'), c('--w-tint-violet'), 3)
  // The field of a phone that opens the wheels (.a-date__field): its placeholder is --w-text-3 and its calendar --w-text-2, on the surface
  // of the field (the pairs of the surfaces above).
  for (const kind of ['success', 'warn', 'danger', 'info']) {
    for (const sn of ['surface', 'bg']) {
      check(`--w-${kind} on ${sn}`, c(`--w-${kind}`), surfaces[sn], 4.5)
      const tint = over(c(`--w-${kind}-bg`), surfaces[sn])
      check(`--w-${kind} on its tint over ${sn}`, c(`--w-${kind}`), tint, 4.5)
      check(`--w-text on the ${kind} tint over ${sn}`, c('--w-text'), tint, 4.5)
    }
  }

  it.each(pairs)(`${name}: %s`, (label, fg, bg, min) => {
    expect(ratio(fg, bg), `${label}: ${ratio(fg, bg).toFixed(2)}:1, needs ${min}:1`).toBeGreaterThanOrEqual(min)
  })
})

describe('the month grid of the date picker is drawn with the pairs that are checked above', () => {
  // So that the pairs cannot drift from what src/admin/admin.css paints: a day, a chosen day, the band of the range, today, a day that
  // cannot be chosen, and the initials over the columns.
  it('uses the tokens of each pair', () => {
    expect(adminCss).toMatch(/\.a-cal__day \{[^}]*background: none; color: var\(--w-text\);/)
    expect(adminCss).toMatch(/\.a-cal__day\.is-chosen \{ background: var\(--w-primary\); color: var\(--w-on-primary\);/)
    expect(adminCss).toMatch(/\.a-cal__grid td\.is-in::before \{[^}]*background: var\(--w-tint-violet\); \}/)
    expect(adminCss).toMatch(/\.a-cal__day\[aria-current='date'\] \{ box-shadow: inset 0 0 0 2px var\(--w-primary\);/)
    expect(adminCss).toMatch(/\.a-cal__day\[aria-disabled='true'\] \{ background: none; color: var\(--w-text-3\);/)
    expect(adminCss).toMatch(/\.a-cal__grid th \{[^}]*color: var\(--w-text-2\);/)
  })
})

describe('the wheels of the date picker are drawn with the pairs that are checked above', () => {
  // So that the pairs cannot drift from what src/admin/admin.css paints: the band, a row, the chosen row, a row that cannot be chosen, and
  // the placeholder and the calendar of the field that opens them.
  it('uses the tokens of each pair', () => {
    expect(adminCss).toMatch(/\.a-wheels::before \{[^}]*background: var\(--w-tint-violet\);/)
    expect(adminCss).toMatch(/\.a-wheel__row \{[^}]*color: var\(--w-text-2\);/)
    expect(adminCss).toMatch(/\.a-wheel__row\[aria-selected='true'\] \{ color: var\(--w-text\);/)
    expect(adminCss).toMatch(/\.a-wheel__row\[aria-disabled='true'\] \{ color: var\(--w-text-3\);/)
    expect(adminCss).toMatch(/\.a-date__placeholder \{ color: var\(--w-text-3\); \}/)
    expect(adminCss).toMatch(/\.a-date__field svg \{[^}]*color: var\(--w-text-2\);/)
    // the sheet of the wheels is a Modal, drawn on --w-surface
    expect(adminCss).toMatch(/\.a-modal \{[^}]*background: var\(--w-surface\);/)
  })
})

describe('controls do not lose their own type and colour to the reset', () => {
  // `.w-app button { font: inherit; color: inherit }` outranked a plain `.w-btn { color: #fff; font-weight: ... }`, so a
  // button took the colour around it (green on blue on the "recorded" screen; dark on blue in the light theme) and
  // lost its weight and size. The reset must have no specificity of its own.
  it('resets controls inside :where(), so the class rules win', () => {
    expect(css).toContain(':where(.w-app, .a-app) :where(button, select, input, textarea) { font: inherit; color: inherit; }')
    expect(css).not.toMatch(/\.w-app button|\.a-app button/)
  })
  it('the filled button is --w-on-primary on the primary colour', () => {
    expect(css).toMatch(/\.w-btn \{[^}]*background: var\(--w-primary\); color: var\(--w-on-primary\);/)
  })
})

describe('the two themes define the same set of tokens', () => {
  it('light overrides only tokens that exist in dark, and every dark token is themed', () => {
    const raw = tokens(block(":root[data-theme='light'] .w-app"))
    for (const token of Object.keys(raw)) expect(themes.dark, token).toHaveProperty(token)
    // every token of the two blocks is a colour or a shadow, and the light block sets each one (a forgotten one would stay dark on a
    // light page)
    const mustDiffer = Object.keys(themes.dark)
    expect(mustDiffer.length).toBeGreaterThan(40)
    for (const token of mustDiffer) expect(raw[token], `${token} is not themed`).toBeDefined()
  })
})

describe('the page around the apps and the browser bar take --w-bg of each theme', () => {
  // --w-bg is scoped to the two app roots, so the page behind them (src/ui/base.css), the colour of the browser's own bar (CHROME_COLORS
  // in src/ui/theme.js, which tests/theme.test.js holds in step with public/theme-boot.js) and the first colour of the installed app (the
  // meta tag of index.html and the manifest) repeat it. A new palette has to move them too, or a strip of the old colour shows.
  const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const dark = themes.dark['--w-bg']
  const light = themes.light['--w-bg']

  it('src/ui/base.css paints the page in it', () => {
    const base = read('src/ui/base.css')
    expect(base).toContain(`html, body { margin: 0; padding: 0; background: ${dark}; }`)
    expect(base).toContain(`html[data-theme='light'], html[data-theme='light'] body { background: ${light}; }`)
  })

  it('the browser bar of each theme, and the first paint of the installed app, are in it', () => {
    expect(CHROME_COLORS).toEqual({ dark, light })
    expect(read('index.html')).toContain(`<meta name="theme-color" content="${dark}" />`)
    const config = read('vite.config.js')
    expect(config).toContain(`theme_color: '${dark}',`)
    expect(config).toContain(`background_color: '${dark}',`)
  })
})

// ---- the fixed colours --------------------------------------------------------------------------------------------------

// Every fixed colour of the app, by file, place (the selector, the tag or the chain of names in a script) and value, with what holds it:
//   on, min   its contrast on that fixed colour is computed here
//   under     it is a background: another entry of this list is computed on it
//   pair      a pair above reads it from the stylesheet, in the themes named
//   token     it repeats a token of a theme, whose pairs are above, and has to stay equal to it
//   logo      the app icon: a logo has no contrast requirement (WCAG 1.4.3, Logotypes), and tests/pwa-icons.test.js pins its colours
//   finding   it does NOT meet the rule. Its ratio is pinned until the owner decides, and once it passes it has to move to `min`
// A new entry says which of these is true. A colour that fails gets another colour, not a `finding`: adding one is the owner's decision.
const ADMIN = 'src/admin/admin.css'
const LIGHT_SELECT = ":root[data-theme='light'] select.a-input"
const FIXED = [
  // The QR code and the white tile around it, in both themes: a scanner needs dark on light.
  ['src/admin/qr.js', 'qrDataUrl.color.dark', '#000000', { on: '#ffffff', min: 4.5 }],
  ['src/admin/qr.js', 'qrDataUrl.color.light', '#ffffff', { under: '#000000' }],
  [ADMIN, '.a-qr img', '#fff', { under: '#000000' }],
  // The printed signs: black on white paper, whatever the theme.
  [ADMIN, '.a-app.is-printing', '#fff', { under: '#000' }],
  [ADMIN, 'html:has(.a-app.is-printing), body:has(.a-app.is-printing)', '#fff', { under: '#000' }],
  [ADMIN, '.a-app.is-printing .a-print-only', '#000', { on: '#fff', min: 4.5 }],
  [ADMIN, '.a-sign h1', '#000', { on: '#fff', min: 4.5 }],
  [ADMIN, '.a-sign p', '#000', { on: '#fff', min: 4.5 }],
  // The dashed line between two signs on a page, where the paper is cut.
  [ADMIN, '.a-sign--pair:nth-child(odd)', '#999', { on: '#fff', min: 3, finding: 2.85 }],
  // The chevron of a select, and the pale pills on the provider's home card.
  [ADMIN, 'select.a-input', '#8d86a6', { pair: 'the chevron of a select on surface', themes: ['dark'] }],
  [ADMIN, LIGHT_SELECT, '#8a84a0', { pair: 'the chevron of a select on surface', themes: ['light'] }],
  ['src/ui/ui.css', '.w-step', 'rgba(255, 255, 255, 0.12)', { pair: '--w-on-hero on a step pill over the hero card', themes: ['dark', 'light'] }],
  // The page around the apps, the browser's bar and the first paint of the installed app.
  ['src/ui/base.css', 'html, body', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ['src/ui/base.css', "html[data-theme='light'], html[data-theme='light'] body", '#f7f5ff', { token: '--w-bg', theme: 'light' }],
  ['src/ui/theme.js', 'CHROME_COLORS.dark', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ['src/ui/theme.js', 'CHROME_COLORS.light', '#f7f5ff', { token: '--w-bg', theme: 'light' }],
  ['public/theme-boot.js', 'content', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ['public/theme-boot.js', 'content', '#f7f5ff', { token: '--w-bg', theme: 'light' }],
  ['index.html', '<meta>', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ['vite.config.js', 'plugins.manifest.theme_color', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ['vite.config.js', 'plugins.manifest.background_color', '#15121f', { token: '--w-bg', theme: 'dark' }],
  ...['public/pwa-192x192.svg', 'public/pwa-512x512.svg'].flatMap((file) => [
    [file, '<rect>', '#FCF4EE', { logo: true }],
    [file, '<path>', '#BEA7FD', { logo: true }],
    [file, '<path>', '#27292D', { logo: true }],
  ]),
]

// The tokens that no pair reads, because nothing is read or found by them alone.
const DECORATIVE_TOKENS = {
  '--w-border': 'a separator, the edge of a box or the handle of a sheet (a field has --w-field-border)',
  '--w-focus-ring': 'the soft glow around a focused field, whose edge is --w-focus (3:1 above), and the halo of today and of an open menu button',
  '--w-info-line': 'the ring of a hovered tile, chip or button: the pointer is already on it',
  '--w-warn-line': 'no screen uses it',
  '--w-success-line': 'no screen uses it',
  '--w-danger-line': 'the ring of a hovered red button and the edge of an error toast, whose words carry the message',
  '--w-overlay': 'the shade over the page behind a dialog',
  '--w-shadow': 'a shadow',
  '--w-shadow-raised': 'a shadow',
  '--w-shadow-pop': 'a shadow',
}

const placeOf = (c) => `${c.file}:${c.line} ${c.where} { ${c.property}: ${c.colour} }`

/** A colour that is a theme's token as the two blocks of src/ui/ui.css define it: the pairs above read it by its name. */
const THEME_BLOCKS = { '.w-app, .a-app': 'dark', ":root[data-theme='light'] .w-app, :root[data-theme='light'] .a-app": 'light' }
const isThemeToken = (c) => c.file === 'src/ui/ui.css' && c.property.startsWith('--w-') && (themes[THEME_BLOCKS[c.where]]?.[c.property] ?? '').includes(c.colour)

/** How a colour that nobody listed reads on the main surface of each theme, so that the failure says what is wrong with it. */
const measured = (colour) => {
  try {
    const on = Object.entries(themes).map(([name, t]) => `${ratio(over(parse(colour), parse(t['--w-surface'])), parse(t['--w-surface'])).toFixed(2)}:1 on the ${name} --w-surface`)
    return `${on.join(', ')} (text needs 4.5:1, a UI part 3:1)`
  } catch {
    return 'not measured: parse() of this file does not read this form'
  }
}

/** The colours that no entry of the list holds, and the entries that no colour matches. Each entry holds one colour. */
function compare(colours, list) {
  const left = [...list]
  const unknown = colours.filter((c) => {
    const at = left.findIndex(([file, where, colour]) => file === c.file && where === c.where && colour === c.colour)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
  return { unknown: unknown.map((c) => `${c.colour} in ${placeOf(c)}\n    ${measured(c.colour)}`), stale: left.map(([file, where, colour]) => `${colour} in ${file} ${where}`) }
}

describe('every fixed colour of the app is known to this check (rule V2)', () => {
  const found = fixedColours().filter((c) => !isThemeToken(c))

  it('no colour is written in place without an entry in FIXED, and no entry is left over', () => {
    const { unknown, stale } = compare(found, FIXED)
    expect(unknown, `fixed colours that the contrast check does not know. Use a token, or add the colour to FIXED with what holds it:\n${unknown.join('\n')}\n`).toEqual([])
    expect(stale, 'entries of FIXED whose colour is gone').toEqual([])
  })

  it.each(FIXED)('%s, %s: %s', (file, where, colour, hold) => {
    const label = `${colour} in ${file} (${where})`
    if (hold.on) {
      const measuredRatio = ratio(parse(colour), parse(hold.on))
      if (hold.finding) {
        expect(measuredRatio, `${label} meets the rule now: drop its \`finding\``).toBeLessThan(hold.min)
        expect(measuredRatio.toFixed(2)).toBe(hold.finding.toFixed(2))
      } else expect(measuredRatio, `${label} on ${hold.on}: ${measuredRatio.toFixed(2)}:1, needs ${hold.min}:1`).toBeGreaterThanOrEqual(hold.min)
    } else if (hold.under) {
      const computed = FIXED.some(([, , ink, other]) => ink === hold.under && other.min && ratio(parse(colour), parse(other.on)) === 1)
      expect(computed, `${label} is a background, and no entry computes ${hold.under} on it`).toBe(true)
    } else if (hold.pair) {
      for (const theme of hold.themes) expect(pairLabels, label).toContain(`${theme}: ${hold.pair}`)
    } else if (hold.token) expect(colour, `${label} repeats ${hold.token} of the ${hold.theme} theme`).toBe(themes[hold.theme][hold.token])
    else expect(hold, `${label} says what holds it`).toEqual({ logo: true })
  })

  it('every token of the themes is read by a pair above, or is listed as decorative with its reason', () => {
    const unread = Object.keys(themes.dark).filter((token) => !readTokens.has(token))
    expect(unread.sort(), 'tokens that no pair reads: add a pair with its minimum').toEqual(Object.keys(DECORATIVE_TOKENS).sort())
  })
})

describe('the finder of fixed colours sees every way to write one', () => {
  // Checked by itself, because a finder that finds nothing would pass every day.
  const coloursOf = (file, source) => fixedColoursOf(file, source).map((c) => c.colour)

  it.each([
    ['a.css', '.x { color: #777; }', ['#777']],
    ['a.css', '@media print { .x { border: 1px solid #12345678; } }', ['#12345678']],
    ['a.css', '.x { color: Red; background: linear-gradient(white, var(--w-bg)); }', ['Red', 'white']],
    ['a.css', '.x { --tint: hsl(20 10% 50%); color: color-mix(in srgb, var(--w-text) 50%, white); }', ['hsl(20 10% 50%)', 'color-mix(in srgb, var(--w-text) 50%, white)']],
    ['a.css', ".x { background: url(\"data:image/svg+xml,%3Csvg fill='%23abcdef' stroke='red'/%3E\"); }", ['#abcdef', 'red']],
    ['a.css', `.x { background: url(data:image/svg+xml;base64,${Buffer.from('<svg fill="#abcdef"/>').toString('base64')}); }`, ['#abcdef']],
    ['a.jsx', "const A = ({ on }) => <p style={{ color: on ? 'red' : '#777' }}>#123</p>", ['red', '#777']],
    ['a.jsx', 'const A = () => <path fill="white" stroke="currentColor" />', ['white']],
    ['a.js', "el.style.background = 'gold'; el.style.setProperty('--x', 'navy')", ['gold', 'navy']],
    ['a.js', 'const css = `rgba(${r}, 0, 0, 1)`; const html = \'<svg fill="red"></svg>\'', ['rgba(', 'red']],
    ['a.html', '<!-- #fff --><meta name="theme-color" content="red"><p style="color: tan">red</p>', ['red', 'tan']],
    ['a.svg', '<svg><style>.a { fill: teal }</style><path stroke="#0f0"/></svg>', ['#0f0', 'teal']],
  ])('%s: %s', (file, source, colours) => expect(coloursOf(file, source).sort()).toEqual([...colours].sort()))

  it('leaves out tokens, comments, words that are not colours, and what follows the theme', () => {
    expect(coloursOf('a.css', '/* #fff red */ .red { color: var(--w-tint-violet); fill: currentColor; background: transparent; white-space: nowrap; }')).toEqual([])
    expect(coloursOf('a.js', "// '#fff'\nconst tone = 'violet'; const note = 'see #20211'; go('#main')")).toEqual([])
  })

  it('refuses a kind of file that it cannot read', () => {
    expect(() => fixedColoursOf('src/a.scss', '')).toThrow(/does not know how to read/)
  })

  it('names the colour, the file and the line of a colour that nobody listed, and a second use of a listed one', () => {
    const colours = fixedColoursOf('src/a.css', '.x {\n  color: #777;\n}\n.x { fill: #777; }')
    const { unknown } = compare(colours, [['src/a.css', '.x', '#777', {}]])
    expect(unknown).toHaveLength(1)
    expect(unknown[0]).toMatch(/^#777 in src\/a\.css:4 \.x \{ fill: #777 \}\n {4}\d+\.\d\d:1 on the dark --w-surface/)
  })
})
