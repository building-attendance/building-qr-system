// The risk level of a change (scripts/check-risk.mjs), which decides whether an agent's pull request opens ready or as a
// draft. The files are named as GitHub lists them; nothing here reads the network.
import { describe, it, expect } from 'vitest'
import { decide, fileProblem } from '../scripts/check-auto-merge.mjs'
import { changedFiles, describeRisk, fileRisk, riskOf } from '../scripts/check-risk.mjs'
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
    ['a screen, its style, its test and its picture', ['src/admin/views/HomeView.jsx', 'src/ui/ui.css', 'e2e/admin.spec.js', 'e2e/__screenshots__/visual.spec.js/a.png']],
    ['a text in the four languages', ['src/i18n/he.js', 'src/i18n/en.js', 'src/i18n/ru.js', 'src/i18n/ar.js']],
  ])('level 2: %s', (_, files) => {
    expect(level('fix: x', ...files)).toBe(2)
  })

  it.each([
    'db/migrations/018_new.sql',
    'server/access.js',
    'server/home.js',
    'server/retention.js',
    'api/index.js',
    'shared/contract.js',
    'src/api/client.js',
    'src/admin/api.js',
    'src/admin/LoginScreen.jsx',
    'src/worker/PrivacyView.jsx',
    'src/worker/scanQueue.js',
    'src/worker/session.js',
    'src/worker/brandNew.js',
    'src/main.jsx',
    '.github/workflows/ci.yml',
    '.github/pull_request_template.md',
    '.claude/settings.json',
    '.claude/skills/verify/SKILL.md',
    'AGENTS.md',
    'CLAUDE.md',
    'docs/AGENTS.md',
    'docs/privacy.md',
    'docs/design.md',
    'docs/adr/0010-new.md',
    'docs/runbooks/secrets.md',
    'scripts/check-risk.mjs',
    'scripts/gh-agent.mjs',
    'scripts/hooks/check-edit.mjs',
    'scripts/backup-db.mjs',
    'tests/route-auth.test.js',
    'tests/check-risk.test.js',
    'tests/design-budget.json',
    'e2e/a11y-baseline.js',
    'e2e/fixtures.js',
    'package.json',
    'package-lock.json',
    'vercel.json',
    'vite.config.js',
    'eslint.config.js',
    'index.html',
    '.env.example',
    'SRC/admin/views/HomeView.jsx',
    'src/admin/views/../../../server/a.jsx.sql',
    'a-new-folder/a-new-file.txt',
  ])('level 3: %s, whatever the title says and whatever is beside it', (name) => {
    for (const title of ['docs: a page', 'fix(admin): a typo']) {
      const risk = riskOf(title, [file('docs/testing.md'), file('src/ui/ui.css'), file(name)])
      expect(risk.level).toBe(3)
      expect(risk.reasons).toHaveLength(1)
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
  it('a test or a picture that is removed or moved is level 3', () => {
    expect(level('test: x', file('tests/components/home.test.jsx', { status: 'removed' }))).toBe(3)
    expect(level('test: x', file('e2e/__screenshots__/visual.spec.js/a.png', { status: 'removed' }))).toBe(3)
    expect(level('test: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: 'tests/components/a.test.jsx' }))).toBe(3)
  })

  it('a renamed file is judged by both of its names, and a status that is not known is level 3', () => {
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: 'src/admin/a.jsx' }))).toBe(2)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed', previous_filename: 'server/a.js' }))).toBe(3)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'renamed' }))).toBe(3)
    expect(level('refactor: x', file('src/ui/a.jsx', { status: 'copied' }))).toBe(3)
  })

  it('the privacy notice in a translation is level 3, and so is a translation whose lines are not there', () => {
    for (const key of ['login.privacy', 'privacy.intro']) {
      expect(level('fix: x', file('src/i18n/he.js', { patch: `@@ -1 +1 @@\n   'home.title': 'a',\n-  '${key}': 'a',\n+  '${key}': 'b',` }))).toBe(3)
    }
    expect(level('fix: x', file('src/i18n/he.js', { patch: "@@ -1 +1 @@\n   'privacy.intro': 'a',\n+  'home.title': 'b'," }))).toBe(2)
    expect(level('fix: x', file('src/i18n/he.js', { patch: undefined }))).toBe(3)
  })

  it('every line of the notice in the real translations starts the way the check looks for it', () => {
    const lines = ['he', 'en', 'ru', 'ar'].map((lang) => splitNul(runGit(['grep', '-hz', '-E', "privacy\\.|\\.privacy'", '--', `src/i18n/${lang}.js`])).join('\n').split('\n'))
    for (const lang of lines) {
      const keys = lang.filter((line) => /^\s*'[a-z.]*privacy[^']*':/i.test(line))
      expect(keys.length).toBeGreaterThan(3)
      for (const line of keys) expect(fileRisk(file('src/i18n/he.js', { patch: `+${line}` })).level).toBe(3)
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
      expect([name, fileRisk(file(name)).level === 1]).toEqual([name, fileProblem(file(name)) === null])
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
    const text = describeRisk(riskOf('fix: x', ['server/a.js', 'server/b.js', 'server/c.js', 'server/d.js', 'server/e.js'].map((f) => file(f))))
    expect(text).toMatch(/^Risk level 3, high: the owner reads the change \(server\/a\.js: .*server\/c\.js: .*; and 2 more\)$/)
    expect(describeRisk({ level: 2, reasons: [] })).toBe("Risk level 2, medium: the owner's click, on the proof below")
  })

  it('prints a file name with plain characters only', () => {
    expect(describeRisk(riskOf('fix: x', [file('a\n<!-- @x -->.js')]))).not.toMatch(/[\n<@]/)
  })

  it('reads the commits of the branch in the shape of GitHub, with the lines of a translation only', () => {
    const git = (args) => (args.includes('--name-status') ? 'M\0src/i18n/he.js\0R100\0server/a.js\0src/ui/a.jsx\0D\0src/ui/b.css\0T\0src/ui/c.css\0' : 'the lines')
    expect(changedFiles('origin/master', git)).toEqual([
      { filename: 'src/i18n/he.js', status: 'modified', patch: 'the lines' },
      { filename: 'src/ui/a.jsx', status: 'renamed', previous_filename: 'server/a.js' },
      { filename: 'src/ui/b.css', status: 'removed' },
      { filename: 'src/ui/c.css', status: 'unknown' },
    ])
  })
})
