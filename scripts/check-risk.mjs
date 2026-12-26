// The risk level of a change, from the files it changes. The levels are the owner's decision of 26/12/2026 (ADR 0010): what a
// pull request needs from him.
//
//   1 low     nothing: the auto-merge workflow merges it when everything about it is clean (scripts/check-auto-merge.mjs)
//   2 medium  one click, on a proof that he can judge without reading code
//   3 high    one decision: a question at the top of the pull request, with the old text and the new
//
// Usage: node scripts/check-risk.mjs --base origin/master [--title "<title>"]   (reads the commits, not the working tree)
// It prints the level and the files that set it, and exits 0 at every level: it sorts, it does not guard.
//
// The description of the pull request starts with that line. At level 2 and 3 a section "## For the owner" follows, at most 15
// lines in plain words, and everything else comes under it:
//   level 2, the proof    what a person saw before and sees now, a picture on a phone and one on a computer when a screen
//                         changed, the test that failed before and passes now, and one line that names the risk. A change
//                         that a real iPhone could show differently (focus, zoom, scroll, the keyboard) says so.
//   level 3, one question what he decides, the old text and the new side by side, and what the writer suggests. When there is
//                         nothing to decide, it says so, and why the file is on the list.
// Run it again before a later push, and tell him when the level rose.
//
// How it decides:
//   - HIGH below is the list of what needs the owner. One file of it makes the whole change level 3.
//   - Level 1 is the auto-merge class itself (fileProblem of check-auto-merge.mjs) under a `test` or `docs` title, so the two
//     cannot drift apart.
//   - Everything else is level 2, a file on no list included. The other way round, read back
//     on the merged pull requests, asked for the owner on 4 of 5, mostly because a change had a unit test.
//   - Writing or changing a test never raises the level. Removing or renaming one does.
//   - A NEW file of the server, the API, the shared code or the database is level 3: no list can know what it holds.
// It reads paths, and changed lines only for the files of LINES. So it cannot see that a screen now shows something it should not:
// whoever writes the change raises the level when they know better, and nobody lowers it.
// Its name (scripts/check-*) keeps it out of the agent loop's reach. A file taken off HIGH is the owner's decision.
import { argValue, isMain, isSafeRef, parseNameStatus, runGit } from './ci-git.mjs'
import { MAX_FILES, clean, fileProblem } from './check-auto-merge.mjs'

export const LEVELS = Object.freeze({
  1: 'low: no click, the auto-merge workflow merges it when it is clean',
  2: "medium: the owner's click, on the proof below",
  3: 'high: the owner decides the question below',
})

/** The titles that the auto-merge workflow takes: test or docs, no `!`, and not the scope rules. */
const CLASS_TITLE = /^(?:test|docs)(?:\((?!rules\))[a-z0-9-]+\))?: \S/

/** What needs the owner, without regard to case: on Windows and macOS `Server/Auth.js` is the same file. */
const HIGH = Object.freeze([
  [/(?:^|\/)(?:agents|agents\.override|claude)\.md$|^\.claude\/|^docs\/adr\/|^(?:security\.md|license)$/i, 'the rules, the agents, or a decision'],
  [/^\.github\/(?:workflows\/|rulesets\/.*\.json$|codeowners$|dependabot\.yml$)/i, 'a workflow, or what GitHub enforces'],
  [/^scripts\/(?:check-(?!bundle-size\.json$)|hooks\/|vercel-|(?:text-rules|ci-git|gh-agent|release-notes)\.mjs$)|^vercel\.json$/i, 'a gate, the deployment, or a release'],
  [/^db\/|^scripts\/(?:backup-db|db-migrate|create-admin)\.mjs$/i, 'the database, or a script that reaches it'],
  [/^server\/(?:db|dbguard|loadenv|migrate|productionmigrate|previewmigrate|firstadmin|retention)\.js$/i, 'the database, its guards, or what is deleted'],
  [/^server\/(?:access|auth|config|crypto|google|router)\.js$|^src\/admin\/loginscreen\.jsx$/i, 'who gets in, and the limits'],
  [/^server\/routes\/(?:admin|provider)\.js$/i, 'a sign-in, or what the committee deletes'],
  [/^server\/(?:agent[^/]*|audit|auditread|errorlog|logsafe|routes\/agent)\.js$|^shared\/secretlike\.js$/i, 'what goes out: the agent API, the audit log, the logs'],
  [/^docs\/privacy\.md$|^src\/worker\/privacyview\.jsx$/i, 'the privacy record or notice'],
  [/^shared\/contract\.js$|^src\/worker\/(?:session|scanqueue|storage)\.js$|^server\/scanlogic\.js$/i, 'what old phones hold, or when a visit counts'],
])
const NEW_FILE = /^(?:server|api|shared|db)\//i
const TEST = /^(?:tests|e2e)\//i

/** Files whose changed lines decide: the file, the lines that need the owner, and why. */
const LINES = Object.freeze([
  [/^src\/i18n\/[^/]+\.js$/i, /^[+-]\s*(['"])(?:login\.)?privacy\b/m, 'the text of the privacy notice'],
  [/^package\.json$/i, /^[+-]\s*"(?:jose|leaflet|pg|react|react-dom)"\s*:/m, 'a library that sign-in, the database or every screen rests on'],
])

const STATUSES = ['added', 'modified', 'changed', 'copied', 'removed', 'renamed']

/** Why a file needs the owner, or null. The file is as GitHub's API lists it: { filename, status, previous_filename, patch }. */
export function needsOwner(file) {
  const name = file?.filename
  if (typeof name !== 'string' || name === '' || !STATUSES.includes(file.status)) return 'a file that cannot be read'
  if (file.status === 'renamed' && typeof file.previous_filename !== 'string') return 'a file that cannot be read'
  const names = file.status === 'renamed' ? [name, file.previous_filename] : [name]
  const say = (why) => `${clean(name)}: ${why}`
  const high = HIGH.find(([pattern]) => names.some((n) => pattern.test(n)))
  if (high) return say(high[1])
  if (['removed', 'renamed'].includes(file.status) && names.some((n) => TEST.test(n))) return say('a test that is removed or renamed')
  if (['added', 'copied', 'renamed'].includes(file.status) && NEW_FILE.test(name)) return say('a new file of the server, the shared code or the database')
  const lines = LINES.find(([pattern]) => names.some((n) => pattern.test(n)))
  if (!lines) return null
  // GitHub leaves the patch out of a file whose change is too large: then nobody knows what it holds.
  if (typeof file.patch !== 'string') return say('its changed lines cannot be read')
  return lines[1].test(file.patch) ? say(lines[2]) : null
}

/** The level of a change: { level, reasons }, where the reasons name the files that make it level 3. */
export function riskOf(title, files) {
  if (!Array.isArray(files) || files.length === 0) return { level: 3, reasons: ['the list of files cannot be read'] }
  const reasons = files.map(needsOwner).filter(Boolean)
  if (reasons.length > 0) return { level: 3, reasons }
  const inClass = CLASS_TITLE.test(title) && files.length <= MAX_FILES && files.every((file) => fileProblem(file) === null)
  return { level: inClass ? 1 : 2, reasons }
}

/** One line for a person, with at most three of the files. */
export function describeRisk({ level, reasons }) {
  const more = reasons.length > 3 ? `; and ${reasons.length - 3} more` : ''
  return `Risk level ${level}, ${LEVELS[level]}${reasons.length > 0 ? ` (${reasons.slice(0, 3).join('; ')}${more})` : ''}`
}

const STATUS = { A: 'added', M: 'modified', T: 'changed', C: 'copied', D: 'removed', R: 'renamed' }

/** The commits of this branch since `base`, in the shape of GitHub's list. */
export function changedFiles(base, git = runGit) {
  const range = `${base}...HEAD`
  return parseNameStatus(git(['diff', '--name-status', '-M', '-z', range])).map((change) => ({
    filename: change.path,
    status: STATUS[change.status] ?? 'unknown',
    ...(change.oldPath ? { previous_filename: change.oldPath } : {}),
    ...(LINES.some(([pattern]) => pattern.test(change.path)) ? { patch: git(['diff', '-U0', range, '--', change.path]) } : {}),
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
