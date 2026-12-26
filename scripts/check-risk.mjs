// The risk level of a change, from the files it changes. The levels are the owner's decision of 26/12/2026 (ADR 0008, its
// last addendum): how much of him a pull request needs.
//
//   1 low     no click: the auto-merge workflow merges it when everything about it is clean (scripts/check-auto-merge.mjs)
//   2 medium  his click, on a proof that he can judge without reading code
//   3 high    he reads the change before he merges it
//
// Usage: node scripts/check-risk.mjs --base origin/master [--title "<title>"]   (reads the commits, not the working tree)
// It prints the level and the files that set it, and exits 0 at every level: it sorts, it does not guard. `open-pr` of
// scripts/gh-agent.mjs asks riskOf() about the files as GitHub lists them.
//
// How it decides:
//   - The highest level of any one file is the level of the change.
//   - Level 1 is the auto-merge class itself (fileProblem of check-auto-merge.mjs) under a `test` or `docs` title, so the two
//     cannot drift apart. Any other title makes the same files level 2, because the workflow leaves them to the owner.
//   - Level 2 is the list MEDIUM below: screens, styles, texts, and the tests and pictures of them.
//   - Everything else is level 3, and so is a file that nobody has put on a list yet. HIGH only words the reason.
// It reads paths, and the changed lines of the translations only. So it cannot see that a screen now shows something it
// should not: whoever writes the change raises the level when they know better, and nobody lowers it.
// Its name (scripts/check-*) keeps it out of the agent loop's reach, and a change to it gets the owner's careful look.
import { argValue, isMain, isSafeRef, parseNameStatus, runGit } from './ci-git.mjs'
import { MAX_FILES, clean, fileProblem } from './check-auto-merge.mjs'

export const LEVELS = Object.freeze({
  1: 'low: no click, the auto-merge workflow merges it when it is clean',
  2: "medium: the owner's click, on the proof below",
  3: 'high: the owner reads the change',
})

/** The titles that the auto-merge workflow takes: test or docs, no `!`, and not the scope rules. */
const CLASS_TITLE = /^(?:test|docs)(?:\((?!rules\))[a-z0-9-]+\))?: \S/

const TRANSLATION = /^src\/i18n\/(?:he|en|ru|ar)\.js$/
/** What a phone or the committee's browser draws. A new `.js` file is not here on purpose: it may hold anything. */
const MEDIUM = Object.freeze([
  /^src\/(?:admin|pages|ui|worker)\/(?:[^/]+\/)*[^/]+\.(?:jsx|css)$/,
  TRANSLATION,
  /^src\/admin\/(?:calendar|help|hooks|mapView|qr|tab)\.js$/,
  /^src\/ui\/(?:build|theme)\.js$/,
  /^src\/worker\/(?:errors|hooks|tutorial)\.js$/,
  /^e2e\/__screenshots__\/(?:[^/]+\/)*[^/]+\.png$/,
  /^tests\/(?:admin-icon-buttons|contrast|design-css|home-browser-support|i18n|map-view|theme|typography)\.test\.js$/,
  /^tests\/(?:css-declarations|fixed-colours)\.js$/,
  /^scripts\/(?:promo|screenshots|ui-review|video)\/[^/]+\.spec\.mjs$/,
])
/** Screens that are level 3 all the same: the committee's sign-in and the privacy notice. */
const NOT_MEDIUM = /^src\/(?:admin\/LoginScreen|worker\/PrivacyView)\.jsx$/
/** A changed line of a translation that holds the privacy notice, or its short form on the sign-in screen. */
const PRIVACY_TEXT = /^[+-]\s*(['"])(?:login\.)?privacy\b/m

const HIGH = Object.freeze([
  [/^db\//, 'the database'],
  [/^(?:server|api|shared)\//, 'the server, or what the phones and the server agree on'],
  [/^src\//, 'sign-in, privacy, sync, location or what a phone stores, or a new file'],
  [/^\.github\//, 'the workflows, the rulesets or the templates'],
  [/^\.claude\/|(?:^|\/)(?:agents|agents\.override|claude)\.md$/i, 'the rules and the tools of the agents'],
  [/(?:^|\/)package(?:-lock)?\.json$/, 'the dependencies, or the commands that the checks run'],
  [/^docs\//, 'a decision, a runbook, the privacy record or the design rules'],
  [/^(?:tests|e2e)\//, 'a test that guards more than a screen, or a test that was removed or moved'],
])

/** The level of one file as GitHub's API lists it ({ filename, status, previous_filename, patch }), and why it is 3. */
export function fileRisk(file) {
  const name = file?.filename
  if (typeof name !== 'string' || name === '') return { level: 3, why: 'a file that cannot be read' }
  const changed = file.status === 'added' || file.status === 'modified'
  if (fileProblem(file) === null) return { level: 1, why: null }
  const names = file.status === 'renamed' ? [name, String(file.previous_filename)] : [name]
  const known = changed || ((file.status === 'removed' || file.status === 'renamed') && !names.some((n) => /^(?:tests|e2e)\//.test(n)))
  if (known && names.every((n) => MEDIUM.some((pattern) => pattern.test(n)) && !NOT_MEDIUM.test(n))) {
    if (!names.some((n) => TRANSLATION.test(n))) return { level: 2, why: null }
    // GitHub leaves the patch out of a file whose change is too large: then nobody knows what it holds.
    if (typeof file.patch !== 'string') return { level: 3, why: `${clean(name)}: a translation whose changed lines cannot be read` }
    return PRIVACY_TEXT.test(file.patch) ? { level: 3, why: `${clean(name)}: the text of the privacy notice` } : { level: 2, why: null }
  }
  const reason = HIGH.find(([pattern]) => names.some((n) => pattern.test(n)))
  return { level: 3, why: `${clean(name)}: ${reason ? reason[1] : 'not on the list of level 1 or of level 2'}` }
}

/** The level of a change: { level, reasons }, where the reasons name the files that make it level 3. */
export function riskOf(title, files) {
  if (!Array.isArray(files) || files.length === 0) return { level: 3, reasons: ['the list of files cannot be read'] }
  const risks = files.map(fileRisk)
  const reasons = risks.map((risk) => risk.why).filter(Boolean)
  if (reasons.length > 0) return { level: 3, reasons }
  const inClass = CLASS_TITLE.test(title) && files.length <= MAX_FILES && risks.every((risk) => risk.level === 1)
  return { level: inClass ? 1 : 2, reasons: [] }
}

/** One line for a person, with at most three of the files. */
export function describeRisk({ level, reasons }) {
  const more = reasons.length > 3 ? `; and ${reasons.length - 3} more` : ''
  return `Risk level ${level}, ${LEVELS[level]}${reasons.length > 0 ? ` (${reasons.slice(0, 3).join('; ')}${more})` : ''}`
}

const STATUS = { A: 'added', M: 'modified', D: 'removed', R: 'renamed' }

/** The commits of this branch since `base`, in the shape of GitHub's list. */
export function changedFiles(base, git = runGit) {
  const range = `${base}...HEAD`
  return parseNameStatus(git(['diff', '--name-status', '-M', '-z', range])).map((change) => ({
    filename: change.path,
    status: STATUS[change.status] ?? 'unknown',
    ...(change.oldPath ? { previous_filename: change.oldPath } : {}),
    ...(TRANSLATION.test(change.path) ? { patch: git(['diff', '-U0', range, '--', change.path]) } : {}),
  }))
}

if (isMain(import.meta.url)) {
  const base = argValue(process.argv.slice(2), '--base')
  if (!isSafeRef(base)) {
    console.error('Usage: node scripts/check-risk.mjs --base <ref> [--title "<title>"]   (for example origin/master)')
    process.exitCode = 2
  } else {
    const title = argValue(process.argv.slice(2), '--title') ?? runGit(['log', '-1', '--format=%s']).trim()
    console.log(describeRisk(riskOf(title, changedFiles(base))))
  }
}
