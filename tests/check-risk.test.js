// The risk level of a change (scripts/check-risk.mjs), which says what an agent's pull request needs from the owner. The files are named as GitHub lists them; nothing here reads the network.
import { describe, it, expect } from 'vitest'
import { decide, fileProblem } from '../scripts/check-auto-merge.mjs'
import { changedFiles, describeRisk, needsOwner, riskOf } from '../scripts/check-risk.mjs'
import { runGit, splitNul } from '../scripts/ci-git.mjs'

const file = (filename, extra = {}) => ({ filename, status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b', ...extra })
const level = (title, ...files) => riskOf(title, files.map((f) => (typeof f === 'string' ? file(f) : f))).level

describe('check-risk: the three levels', () => {
  it.each([
    ['docs: a page', ['docs/testing.md', 'README.md']],
    ['test(e2e): a screen', ['e2e/admin.spec.js', 'tests/components/home.test.jsx']],
  ])('level 1: %s', (title, files) => {
    expect(level(title, ...files)).toBe(1)
  })

  it.each([
    'src/admin/views/HomeView.jsx',
    'src/worker/brandNew.js',
    'src/i18n/he.js',
    'server/home.js',
    'server/routes/devices.js',
    'shared/datetime.js',
    'e2e/__screenshots__/visual.spec.js/a.png',
    'tests/route-auth.test.js',
    'tests/check-risk.test.js',
    'tests/design-budget.json',
    'e2e/fixtures.js',
    'scripts/check-bundle-size.json',
    'docs/design.md',
    'docs/runbooks/secrets.md',
    'video/promo/Promo.jsx',
    'package-lock.json',
    'vite.config.js',
    'a-new-folder/a-new-file.txt',
  ])('level 2: %s, also when it is on no list', (name) => {
    expect(level('fix: x', name, 'docs/testing.md')).toBe(2)
  })

  it.each([
    'AGENTS.md', 'docs/AGENTS.md', 'agents.override.md', 'CLAUDE.md', '.claude/settings.json', '.claude/skills/verify/SKILL.md', 'docs/adr/0010-new.md', 'SECURITY.md', 'LICENSE',
    '.github/workflows/ci.yml', '.github/rulesets/master-gates.json', '.github/CODEOWNERS', '.github/dependabot.yml',
    'scripts/check-tests.mjs', 'scripts/check-risk.mjs', 'scripts/check-a-new-one.mjs', 'scripts/hooks/check-edit.mjs', 'scripts/text-rules.mjs', 'scripts/ci-git.mjs', 'scripts/gh-agent.mjs', 'scripts/release-notes.mjs', 'scripts/vercel-build.mjs', 'scripts/vercel-ignore.mjs', 'vercel.json',
    'db/migrations/001_init.sql', 'scripts/backup-db.mjs', 'scripts/db-migrate.mjs', 'scripts/create-admin.mjs',
    'server/db.js', 'server/dbGuard.js', 'server/loadEnv.js', 'server/migrate.js', 'server/productionMigrate.js', 'server/previewMigrate.js', 'server/firstAdmin.js', 'server/retention.js',
    'server/access.js', 'server/auth.js', 'server/config.js', 'server/crypto.js', 'server/google.js', 'server/router.js', 'server/routes/admin.js', 'server/routes/provider.js', 'src/admin/LoginScreen.jsx',
    'server/agentEndpoints.js', 'server/agentOpenApi.js', 'server/audit.js', 'server/auditRead.js', 'server/errorLog.js', 'server/logSafe.js', 'server/routes/agent.js', 'shared/secretLike.js',
    'docs/privacy.md', 'src/worker/PrivacyView.jsx',
    'shared/contract.js', 'src/worker/session.js', 'src/worker/scanQueue.js', 'src/worker/storage.js', 'server/scanLogic.js',
    'SERVER/Auth.js',
  ])('level 3: %s, whatever the title says and whatever is beside it', (name) => {
    for (const title of ['docs: a page', 'fix(admin): a typo']) {
      const risk = riskOf(title, [file('docs/testing.md'), file('src/ui/ui.css'), file(name)])
      expect(risk.level).toBe(3)
      expect(risk.reasons).toHaveLength(1)
    }
  })

  it('every name on the list is a file of the repository today, so a rename does not empty the list', () => {
    const files = splitNul(runGit(['ls-files', '-z']))
    const reasons = new Set(files.map((name) => needsOwner(file(name))).filter(Boolean).map((why) => why.replace(/^[^:]+: /, '')))
    expect(reasons.size).toBe(10)
    for (const name of ['db', 'dbGuard', 'loadEnv', 'migrate', 'productionMigrate', 'previewMigrate', 'firstAdmin', 'retention', 'access', 'auth', 'config', 'crypto', 'google', 'router', 'audit', 'auditRead', 'errorLog', 'logSafe', 'routes/admin', 'routes/agent', 'routes/provider', 'scanLogic']) {
      expect(files).toContain(`server/${name}.js`)
    }
  })

  it('level 1 and level 2 together are level 2', () => {
    expect(level('test: x', 'e2e/admin.spec.js', 'src/ui/ui.css')).toBe(2)
  })

  it.each([[[]], [null], [undefined], [{}], [[null]], [[{ status: 'modified' }]]])('a list that cannot be read is level 3: %j', (files) => {
    expect(riskOf('docs: x', files).level).toBe(3)
  })
})

describe('check-risk: what a path does not show', () => {
  it('writing a test never raises the level, and removing or renaming one does', () => {
    for (const name of ['tests/components/home.test.jsx', 'tests/access.test.js', 'e2e/__screenshots__/visual.spec.js/a.png']) {
      expect(level('fix: x', file(name, { status: 'added' }))).toBe(2)
      expect(level('fix: x', file(name))).toBe(2)
      expect(level('test: x', file(name, { status: 'removed' }))).toBe(3)
      expect(level('test: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: name }))).toBe(3)
      expect(level('test: x', file(name, { status: 'renamed', previous_filename: 'src/ui/a.jsx' }))).toBe(3)
    }
  })

  it.each(['server/newThing.js', 'server/routes/new.js', 'api/new.js', 'shared/new.js', 'db/migrations/018_new.sql'])('a new file %s is level 3, and a change to a file on no list is not', (name) => {
    expect(level('feat: x', file(name, { status: 'added' }))).toBe(3)
    expect(level('feat: x', file(name, { status: 'copied' }))).toBe(3)
    expect(level('feat: x', file(name, { status: 'renamed', previous_filename: 'src/a.js' }))).toBe(3)
    if (!name.startsWith('db/')) expect(level('feat: x', file(name))).toBe(2)
    expect(level('feat: x', file('src/new.js', { status: 'added' }))).toBe(2)
  })

  it('a renamed file is judged by both of its names, and what cannot be read is level 3', () => {
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: 'src/admin/a.jsx' }))).toBe(2)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: 'server/auth.js' }))).toBe(3)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed' }))).toBe(3)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'moved' }))).toBe(3)
  })

  it.each([
    ['src/i18n/he.js', ["  'login.privacy': 'a',", "  'privacy.intro': 'a',"], "  'home.title': 'a',"],
    ['package.json', ['    "jose": "6.2.13",', '    "pg": "9.0.0",', '    "react": "20.0.0",', '    "react-dom": "20.0.0",', '    "leaflet": "2.0.0",'], '    "vite": "8.4.0",'],
  ])('%s is level 3 by its changed lines only, or when they are not there', (name, high, plain) => {
    for (const line of high) {
      for (const sign of ['+', '-']) expect(level('fix: x', file(name, { patch: `@@ -1 +1 @@\n ${plain}\n${sign}${line}` }))).toBe(3)
      expect(level('fix: x', file(name, { patch: `@@ -1 +1 @@\n ${line}\n+${plain}` }))).toBe(2)
    }
    expect(level('fix: x', file(name, { patch: undefined }))).toBe(3)
  })

  it('every line of the notice in the real translations starts the way the check looks for it', () => {
    const lines = ['he', 'en', 'ru', 'ar'].map((lang) => splitNul(runGit(['grep', '-hz', '-E', "privacy\\.|\\.privacy'", '--', `src/i18n/${lang}.js`])).join('\n').split('\n'))
    for (const lang of lines) {
      const keys = lang.filter((line) => /^\s*'[a-z.]*privacy[^']*':/i.test(line))
      expect(keys.length).toBeGreaterThan(3)
      for (const line of keys) expect(needsOwner(file('src/i18n/he.js', { patch: `+${line}` }))).toContain('privacy notice')
    }
  })
})

describe('check-risk: level 1 is what the auto-merge workflow takes', () => {
  const titleRefused = (title) => decide({ title }, [], [], {}, {}, {}, { repository: 'a/b', branch: 'master', behindBy: 0 }, []).reasons.some((reason) => /title|scope is rules/.test(reason))

  it.each(['docs: x', 'test: x', 'test(e2e): x', 'docs(rules): x', 'docs!: x', 'test(a)!: x', 'fix: x', 'chore(docs): x', 'Docs: x', 'docs:x', 'documents: x', ''])('the title %j', (title) => {
    expect(riskOf(title, [file('docs/testing.md')]).level).toBe(titleRefused(title) ? 2 : 1)
  })

  it('every file of the repository: level 1 exactly when the workflow has no objection to it', () => {
    for (const name of splitNul(runGit(['ls-files', '-z']))) {
      expect([name, riskOf('docs: x', [file(name)]).level === 1]).toEqual([name, fileProblem(file(name)) === null])
    }
  })

  it('more files than the workflow reads are level 2', () => {
    const pages = (count) => Array.from({ length: count }, (_, i) => `docs/page-${i}.md`)
    expect(level('docs: x', ...pages(100))).toBe(1)
    expect(level('docs: x', ...pages(101))).toBe(2)
  })
})

describe('check-risk: the words', () => {
  it('names at most three of the files that make it level 3, and counts the rest', () => {
    const text = describeRisk(riskOf('fix: x', ['db/a.js', 'db/b.js', 'db/c.js', 'db/d.js', 'db/e.js'].map((f) => file(f))))
    expect(text).toMatch(/^Risk level 3, high: the owner decides the question below \(db\/a\.js: .*db\/c\.js: .*; and 2 more\)$/)
    expect(describeRisk({ level: 2, reasons: [] })).toBe("Risk level 2, medium: the owner's click, on the proof below")
  })

  it('prints a file name with plain characters only', () => {
    expect(describeRisk(riskOf('fix: x', [file('db/a\n<!-- @x -->.js')]))).not.toMatch(/[\n<@]/)
  })

  it('reads the commits of the branch in the shape of GitHub, with the lines of a translation only', () => {
    const git = (args) => (args.includes('--name-status') ? 'M\0src/i18n/he.js\0R100\0server/a.js\0src/ui/a.jsx\0D\0src/ui/b.css\0T\0src/ui/c.css\0' : 'the lines')
    expect(changedFiles('origin/master', git)).toEqual([
      { filename: 'src/i18n/he.js', status: 'modified', patch: 'the lines' },
      { filename: 'src/ui/a.jsx', status: 'renamed', previous_filename: 'server/a.js' },
      { filename: 'src/ui/b.css', status: 'removed' },
      { filename: 'src/ui/c.css', status: 'changed' },
    ])
  })
})
