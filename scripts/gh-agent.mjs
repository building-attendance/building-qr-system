// The local agent's one way to GitHub's API: a few fixed commands on this repository. Node built-ins only.
//
// `gh api` is denied to Claude Code in .claude/settings.json (`Bash(gh api *)`), and this script does what the agent needs
// of it: reads on this repository, the conversation of a pull request with only what trusted authors wrote, and exactly
// four writes that the owner approved. One subcommand each, nothing else:
//   get <path>                    GET repos/building-attendance/building-qr-system[/<segments>][?<query>], printed as GitHub
//                                 answers it (JSON, or plain text for a job's logs)
//   threads <pr>                  the review threads of a pull request (one fixed GraphQL query)
//   comments <number>             the conversation of a pull request or an issue: its comments, and a pull request's reviews
//   resolve-thread <thread id>    the fixed resolveReviewThread mutation; the id is PRRT_ and 10 to 80 of [A-Za-z0-9_-],
//                                 and a fixed query first shows that the thread is in this repository
//   pr-body <pr> <file>           PATCH .../pulls/<pr> with the body read from <file>
//   reply <pr> <comment id> <file>  POST .../pulls/<pr>/comments/<comment id>/replies with the body read from <file>
//   open-pr <branch> <title> <file>  POST .../pulls: a pull request of <branch> into master, ready for review, with its risk
//                                 level and then the body from <file>
// `threads` and `comments` print only what the owner (OWNER_LOGIN) or the Codex review bot (CODEX_LOGIN) wrote and nobody
// else edited since (the last editor is null or one of the two), the constants of scripts/check-auto-merge.mjs, and then
// one line per kind that says how many others they left out: text from anyone else is data that could try to give the
// agent orders. `get` returns raw data, so read a conversation through
// those two. A body <file> is a regular file inside the scratchpad (<temp>/claude) or this worktree, never one that git
// ignores there (an .env file, a dump) or one under .git, and at most 65,536 characters (GitHub's limit for a body).
//
// `open-pr` proposes and does nothing more: no command here merges, approves or marks as ready. The base (master) and the
// repository are constants. The first line of the description is the risk level, which scripts/check-risk.mjs computes from
// the files that GitHub lists for the pushed commit, never from what the caller says. At level 2 and 3 the body has to start
// with the section "## For the owner", at most 15 lines: the proof at level 2, the question at level 3 with the old text and
// the new. It opens ready for review, so that the Codex review starts at once, and the auto-merge workflow may merge one of
// level 1. A later push can raise the level without changing that line: run check-risk.mjs before each push, and tell the
// owner when it does. The branch is already pushed here and never had a pull request, so a proposal that the owner closed
// does not come back under the same name.
// Refused: a branch elsewhere (`owner:branch`), master, preview, the branches of the bots (claude/, codex/, dependabot/),
// GitHub Actions, where the owner's click opens the pull request of the agent loop (ADR 0006), a title that is not a
// Conventional Commit (scripts/check-pr-title.mjs), and a title or a body that holds what looks like a credential: the
// repository is public.
//
// How: every call is execFileSync('gh' or 'git', [arguments]), never a shell, on the host github.com and the repository
// building-attendance/building-qr-system, which `git remote get-url origin` must name. The arguments are this script's own
// argv, each checked by one anchored pattern, and a value goes into a path only after its check. A refused input exits 2
// with one line that names the rule; a failed call of gh exits 1.
//
// This is a convenience and a filter, not a boundary: a deny rule catches the usual command, not every way to run a
// program (Claude Code's permissions page, read 22/10/2026), and `gh` itself stays in reach. The boundary is what the token
// of `gh` can do: since 22/10/2026 a fine-grained token of the owner for this repository alone, which cannot change a
// setting or a ruleset, read a secret or push a workflow, and which can still merge a green pull request through the
// owner's admin bypass (the topic "agent least privilege", its spike S1).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CODEX_LOGIN, OWNER_LOGIN } from './check-auto-merge.mjs'
import { isValidTitle } from './check-pr-title.mjs'
import { describeRisk, riskOf } from './check-risk.mjs'

export const OWNER = 'building-attendance'
export const NAME = 'building-qr-system'
export const REPOSITORY = `${OWNER}/${NAME}`
const HOST = 'github.com'
export const ORIGIN = /^https:\/\/github\.com\/building-attendance\/building-qr-system(\.git)?$/

/** The subcommands, their arguments, and whether they write. A new one is a change that tests/gh-agent.test.js shows. */
export const SUBCOMMANDS = Object.freeze({
  get: Object.freeze({ args: ['path'], writes: false }),
  threads: Object.freeze({ args: ['pr'], writes: false }),
  comments: Object.freeze({ args: ['number'], writes: false }),
  'resolve-thread': Object.freeze({ args: ['thread id'], writes: true }),
  'pr-body': Object.freeze({ args: ['pr', 'file'], writes: true }),
  reply: Object.freeze({ args: ['pr', 'comment id', 'file'], writes: true }),
  'open-pr': Object.freeze({ args: ['branch', 'title', 'file'], writes: true }),
})

// A path of this repository: segments of [A-Za-z0-9._-] and an optional query of [A-Za-z0-9_=&,.:/-] (the / and the : of a
// branch name such as chore/x, or head=owner:branch, are part of a value there, never of the path). No %, no second ?, no
// #, no backslash, no space; `..` anywhere and a segment of dots alone are refused by checkPath on top of this.
export const GET_PATH = /^repos\/building-attendance\/building-qr-system(?:\/[A-Za-z0-9._-]+)*(?:\?[A-Za-z0-9_=&,.:/-]+)?$/
// At most 9 digits: GraphQL reads the number as an Int (at most 2147483647).
export const NUMBER = /^[1-9][0-9]{0,8}$/
export const COMMENT_ID = /^[1-9][0-9]{0,19}$/
export const THREAD_ID = /^PRRT_[A-Za-z0-9_-]{10,80}$/
export const MAX_BODY = 65536
const SHA = /^[0-9a-f]{40}$/
/** The one base of open-pr. */
export const BASE = 'master'
// The name of a branch of this repository: segments of [A-Za-z0-9._-] that start with a letter or a digit. No colon, so it
// cannot name a branch elsewhere (`owner:branch`); `..` is refused by checkBranch on top of this.
export const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/
export const MAX_BRANCH = 100
/** GitHub lists at most this many files of a comparison, and does not say that it left some out. */
const MAX_COMPARED_FILES = 300
/** What the owner reads: the first section of the body, and how many lines it may have (empty ones not counted). */
const OWNER_HEADING = '## For the owner'
const MAX_OWNER_LINES = 15
/** GitHub's limit for a title. */
export const MAX_TITLE = 256
/** Branches that open-pr never proposes: the default branch, the preview environment, and the branches of the bots. */
const CLOSED_BRANCH = /^(?:master|main|preview|(?:claude|codex|dependabot)\/.*)$/i
// What a credential looks like, by the services this project uses. A net for a careless paste, not a boundary: a secret in
// another form passes, and the owner still reads the text.
const CREDENTIAL = Object.freeze([
  /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}/, // GitHub
  /\bsk-[A-Za-z0-9_-]{20,}/, // Anthropic, OpenAI
  /\b(?:npg_|napi_)[A-Za-z0-9]{10,}/, // Neon
  /\bAIza[A-Za-z0-9_-]{30,}/, // Google
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s/@]+@[^\s/]+/i, // an address with a password, such as a connection string
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
])

export const THREADS_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) {
        totalCount
        nodes {
          id isResolved isOutdated path line
          comments(first: 100) { totalCount nodes { databaseId createdAt body author { login __typename } editor { login __typename } } }
        }
      }
    }
  }
}`

export const COMMENTS_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { comments(last: 100) { totalCount nodes { databaseId createdAt body author { login __typename } editor { login __typename } } } }
      ... on PullRequest {
        comments(last: 100) { totalCount nodes { databaseId createdAt body author { login __typename } editor { login __typename } } }
        reviews(last: 100) { totalCount nodes { databaseId state submittedAt body author { login __typename } editor { login __typename } } }
      }
    }
  }
}`

/** Which repository a review thread is in: resolve-thread resolves only a thread of this one. */
export const THREAD_REPOSITORY_QUERY = `query($threadId: ID!) {
  node(id: $threadId) { ... on PullRequestReviewThread { repository { nameWithOwner } } }
}`

export const RESOLVE_MUTATION = `mutation($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } }
}`

/** A refused input: main() prints its one line and exits 2. */
export class Refused extends Error {}

/** Runs a program with an argument array and no shell, and returns its stdout. Throws on a non-zero exit, as execFileSync does. */
export function execRunner(file, args, { input } = {}) {
  return execFileSync(file, args, {
    encoding: 'utf8',
    input,
    shell: false,
    stdio: ['pipe', 'pipe', 'inherit'],
    maxBuffer: 256 * 1024 * 1024,
    timeout: 120_000,
    windowsHide: true,
  })
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The owner's account, or the Codex review bot (a Bot of that login: a person's account of the same name is refused). */
export function isTrusted(author) {
  if (!isObject(author)) return false
  if (author.__typename === 'User') return author.login === OWNER_LOGIN
  if (author.__typename === 'Bot') return author.login === CODEX_LOGIN
  return false
}

export function checkPath(value) {
  if (!GET_PATH.test(value)) {
    throw new Refused(
      'get: the path must be repos/building-attendance/building-qr-system, then /segments of [A-Za-z0-9._-] and an optional ?query of [A-Za-z0-9_=&,.:/-]',
    )
  }
  if (value.includes('..')) throw new Refused('get: the path may not contain ..')
  const segments = value.split('?')[0].split('/')
  if (segments.some((segment) => /^\.+$/.test(segment))) throw new Refused('get: a segment of the path may not be dots alone')
  return value
}

function checkNumber(value, what) {
  if (!NUMBER.test(value)) throw new Refused(`${what} must be the number of a pull request or an issue (digits only, no leading 0)`)
  return value
}

export function checkBranch(value) {
  if (!BRANCH.test(value) || value.includes('..') || value.length > MAX_BRANCH) {
    throw new Refused(
      `open-pr: <branch> must be the name of a branch of this repository: segments of [A-Za-z0-9._-], no .., at most ${MAX_BRANCH} characters`,
    )
  }
  if (CLOSED_BRANCH.test(value)) throw new Refused('open-pr: <branch> may not be master, main, preview, or a claude/, codex/ or dependabot/ branch')
  return value
}

function checkTitle(value) {
  // \p{C}: control characters, and the invisible ones that change the direction or the look of a line
  if (!isValidTitle(value) || /\p{C}/u.test(value) || value.length > MAX_TITLE) {
    throw new Refused(`open-pr: <title> must be a Conventional Commit (scripts/check-pr-title.mjs), one plain line of at most ${MAX_TITLE} characters`)
  }
  return value
}

/** Level 2 and 3 cost the owner time, so the body says first, and briefly, what is wanted. */
function checkOwnerPart(body, level) {
  const [heading, ...rest] = body.split('\n').map((line) => line.trim()).filter(Boolean)
  const end = rest.findIndex((line) => line.startsWith('## '))
  const count = end === -1 ? rest.length : end
  if (heading !== OWNER_HEADING || count < 1 || count > MAX_OWNER_LINES) {
    const what = level === 3 ? 'the question, with the old text and the new' : 'the proof, in plain words'
    throw new Refused(`open-pr: at risk level ${level} the body starts with "${OWNER_HEADING}" and 1 to ${MAX_OWNER_LINES} lines: ${what}`)
  }
}

const inside = (root, file) => {
  const relative = path.relative(root, file)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

const realRoot = (folder) => {
  try {
    return fs.realpathSync.native(folder)
  } catch {
    return null
  }
}

/** The text of a body file, after the checks of the header. */
export function readBody(file, { run, scratchRoot }) {
  const refuse = (rule) => {
    throw new Refused(`the body file ${rule}`)
  }
  if (typeof file !== 'string' || file === '') refuse('is missing')
  let real
  try {
    real = fs.realpathSync.native(path.resolve(file))
  } catch {
    refuse('does not exist')
  }
  if (!fs.statSync(real).isFile()) refuse('is not a regular file')
  if (real.split(path.sep).some((part) => part.toLowerCase() === '.git')) refuse('may not be under .git')
  const worktree = realRoot(run('git', ['rev-parse', '--show-toplevel']).trim())
  const scratch = realRoot(scratchRoot)
  if (worktree && inside(worktree, real)) {
    let ignored
    try {
      run('git', ['-C', worktree, 'check-ignore', '-q', '--', path.relative(worktree, real)])
      ignored = true
    } catch (error) {
      if (error?.status !== 1) refuse('cannot be checked against .gitignore')
      ignored = false
    }
    if (ignored) refuse('is ignored by git (an .env file, a dump, a build): its text may not go to GitHub')
  } else if (!(scratch && inside(scratch, real))) {
    refuse('must be inside the scratchpad (<temp>/claude) or this worktree')
  }
  const text = fs.readFileSync(real, 'utf8')
  if (text.trim() === '') refuse('is empty')
  if (text.includes('\0')) refuse('is not text')
  if (text.length > MAX_BODY) refuse(`is longer than ${MAX_BODY} characters, GitHub's limit for a body`)
  return text
}

const gh = (args) => ['api', '--hostname', HOST, ...args]
const graphql = (query, variables) => gh(['graphql', '-f', `query=${query}`, ...variables])
const repoVariables = (number) => ['-f', `owner=${OWNER}`, '-f', `name=${NAME}`, '-F', `number=${number}`]

function parse(text, what) {
  let answer
  try {
    answer = JSON.parse(text)
  } catch {
    throw new Error(`${what}: the answer is not JSON`)
  }
  if (!isObject(answer)) throw new Error(`${what}: the answer is not a JSON object`)
  if (answer.errors !== undefined) throw new Error(`${what}: the answer has errors`)
  return answer
}

function parseList(text, what) {
  let answer
  try {
    answer = JSON.parse(text)
  } catch {
    throw new Error(`${what}: the answer is not JSON`)
  }
  if (!Array.isArray(answer)) throw new Error(`${what}: the answer is not a list`)
  return answer
}

const comment = (node) => ({
  databaseId: node.databaseId,
  author: node.author.login,
  ...(node.state !== undefined ? { state: node.state } : {}),
  at: node.createdAt ?? node.submittedAt ?? null,
  body: node.body,
})

/**
 * A comment or a review that a trusted author wrote and that nobody else edited since: GitHub keeps the author of a comment
 * that a collaborator rewrites, and names the last editor (`editor`, as scripts/check-auto-merge.mjs reads it). The editor
 * must be null (never edited) or pass the same allow-list; a missing field is not read as null.
 */
export function isTrustedNode(node) {
  return isObject(node) && isTrusted(node.author) && (node.editor === null || isTrusted(node.editor))
}

/** Keeps the trusted nodes (`pick` gives the comment that decides), and counts the rest and the ones not returned. */
function filterConnection(connection, what, pick = (node) => node) {
  if (!isObject(connection) || !Array.isArray(connection.nodes) || !Number.isInteger(connection.totalCount)) {
    throw new Error(`${what}: the answer cannot be read`)
  }
  const kept = connection.nodes.filter((node) => isTrustedNode(pick(node)))
  return { kept, hidden: connection.nodes.length - kept.length, unread: connection.totalCount - connection.nodes.length }
}

/** The review threads whose first comment is trusted, with their trusted comments only, and the lines that count the rest. */
export function filterThreads(reviewThreads) {
  const threads = filterConnection(reviewThreads, 'threads', (thread) => thread?.comments?.nodes?.[0])
  let hiddenReplies = 0
  let unreadReplies = 0
  const shown = threads.kept.map((thread) => {
    const replies = filterConnection(thread.comments, 'threads')
    hiddenReplies += replies.hidden
    unreadReplies += replies.unread
    return {
      id: thread.id,
      isResolved: thread.isResolved,
      isOutdated: thread.isOutdated,
      path: thread.path,
      line: thread.line,
      comments: replies.kept.map(comment),
    }
  })
  const lines = [
    `${threads.hidden} threads by other authors or editors not shown`,
    `${hiddenReplies} replies by other authors or editors not shown`,
  ]
  if (threads.unread > 0) lines.push(`${threads.unread} threads not read (more than 100)`)
  if (unreadReplies > 0) lines.push(`${unreadReplies} replies not read (more than 100 in a thread)`)
  return { threads: shown, lines }
}

/** The comments (and a pull request's reviews) by trusted authors, and the lines that count the rest. */
export function filterConversation(item) {
  const comments = filterConnection(item.comments, 'comments')
  const lines = [`${comments.hidden} comments by other authors or editors not shown`]
  if (comments.unread > 0) lines.push(`${comments.unread} older comments not read (more than 100)`)
  const result = { kind: item.__typename, comments: comments.kept.map(comment) }
  if (item.__typename === 'PullRequest') {
    const reviews = filterConnection(item.reviews, 'comments')
    lines.push(`${reviews.hidden} reviews by other authors or editors not shown`)
    if (reviews.unread > 0) lines.push(`${reviews.unread} older reviews not read (more than 100)`)
    result.reviews = reviews.kept.map(comment)
  }
  return { ...result, lines }
}

const SUBCOMMAND_RUN = {
  get({ run, out }, [value]) {
    const target = checkPath(value)
    out(run('gh', gh(['--method', 'GET', target])))
  },
  threads({ run, out }, [value]) {
    const number = checkNumber(value, 'threads: <pr>')
    const answer = parse(run('gh', graphql(THREADS_QUERY, repoVariables(number))), 'threads')
    const pull = answer.data?.repository?.pullRequest
    if (!isObject(pull)) throw new Error(`threads: no pull request #${number}`)
    const { threads, lines } = filterThreads(pull.reviewThreads)
    out(`${JSON.stringify({ pull_request: Number(number), threads }, null, 2)}\n${lines.join('\n')}\n`)
  },
  comments({ run, out }, [value]) {
    const number = checkNumber(value, 'comments: <number>')
    const answer = parse(run('gh', graphql(COMMENTS_QUERY, repoVariables(number))), 'comments')
    const item = answer.data?.repository?.issueOrPullRequest
    if (!isObject(item)) throw new Error(`comments: no pull request or issue #${number}`)
    const { lines, ...conversation } = filterConversation(item)
    out(`${JSON.stringify({ number: Number(number), ...conversation }, null, 2)}\n${lines.join('\n')}\n`)
  },
  'resolve-thread'({ run, out }, [value]) {
    if (!THREAD_ID.test(value)) throw new Refused('resolve-thread: the thread id must be PRRT_ and 10 to 80 of [A-Za-z0-9_-]')
    const where = parse(run('gh', graphql(THREAD_REPOSITORY_QUERY, ['-f', `threadId=${value}`])), 'resolve-thread')
    if (where.data?.node?.repository?.nameWithOwner !== REPOSITORY) {
      throw new Refused(`resolve-thread: the thread must be a review thread of ${REPOSITORY}`)
    }
    const answer = parse(run('gh', graphql(RESOLVE_MUTATION, ['-f', `threadId=${value}`])), 'resolve-thread')
    const thread = answer.data?.resolveReviewThread?.thread
    if (!isObject(thread) || thread.isResolved !== true) throw new Error('resolve-thread: GitHub did not report the thread resolved')
    out(`resolved ${thread.id}\n`)
  },
  'pr-body'({ run, out, scratchRoot }, [pr, file]) {
    const number = checkNumber(pr, 'pr-body: <pr>')
    const body = readBody(file, { run, scratchRoot })
    const route = `repos/${REPOSITORY}/pulls/${number}`
    const answer = parse(run('gh', gh(['--method', 'PATCH', route, '--input', '-']), { input: JSON.stringify({ body }) }), 'pr-body')
    out(`updated the body of pull request #${answer.number ?? number}\n`)
  },
  reply({ run, out, scratchRoot }, [pr, commentId, file]) {
    const number = checkNumber(pr, 'reply: <pr>')
    if (!COMMENT_ID.test(commentId)) throw new Refused('reply: the comment id must be digits only, no leading 0')
    const body = readBody(file, { run, scratchRoot })
    const route = `repos/${REPOSITORY}/pulls/${number}/comments/${commentId}/replies`
    const answer = parse(run('gh', gh(['--method', 'POST', route, '--input', '-']), { input: JSON.stringify({ body }) }), 'reply')
    out(`replied in pull request #${number}: comment ${answer.id ?? 'unknown'}\n`)
  },
  'open-pr'({ run, out, scratchRoot, env }, [branch, title, file]) {
    if (env.GITHUB_ACTIONS) throw new Refused('open-pr: not in GitHub Actions: the owner opens the pull request of the agent loop (ADR 0006)')
    checkBranch(branch)
    checkTitle(title)
    const body = readBody(file, { run, scratchRoot })
    if (CREDENTIAL.some((pattern) => pattern.test(title) || pattern.test(body))) {
      throw new Refused('open-pr: the title or the body holds what looks like a credential, and the repository is public')
    }
    // matching-refs lists every branch that starts with this name, and an empty list when there is none.
    const refs = parseList(run('gh', gh(['--method', 'GET', `repos/${REPOSITORY}/git/matching-refs/heads/${branch}`])), 'open-pr')
    const head = refs.find((ref) => isObject(ref) && ref.ref === `refs/heads/${branch}`)?.object?.sha
    if (!SHA.test(head ?? '')) throw new Refused('open-pr: <branch> is not on GitHub yet: push it first')
    const earlier = parseList(run('gh', gh(['--method', 'GET', `repos/${REPOSITORY}/pulls?head=${OWNER}:${branch}&state=all&per_page=1`])), 'open-pr')
    if (earlier.length > 0) throw new Refused('open-pr: <branch> already has a pull request, open or closed: update it, or push under a new name')
    const { files } = parse(run('gh', gh(['--method', 'GET', `repos/${REPOSITORY}/compare/${BASE}...${head}`])), 'open-pr')
    if (Array.isArray(files) && files.length === 0) throw new Refused(`open-pr: <branch> changes nothing against ${BASE}`)
    const risk = riskOf(title, Array.isArray(files) && files.length < MAX_COMPARED_FILES ? files : null)
    if (risk.level > 1) checkOwnerPart(body, risk.level)
    const text = `**${describeRisk(risk)}.** Computed for ${head.slice(0, 7)}.\n\n${body}`
    if (text.length > MAX_BODY) throw new Refused(`open-pr: the body is longer than ${MAX_BODY} characters with the line of its risk level`)
    const input = JSON.stringify({ title, head: branch, base: BASE, body: text, draft: false })
    const answer = parse(run('gh', gh(['--method', 'POST', `repos/${REPOSITORY}/pulls`, '--input', '-']), { input }), 'open-pr')
    if (!Number.isInteger(answer.number)) throw new Error('open-pr: GitHub did not name the new pull request')
    if (answer.draft !== false || answer.base?.ref !== BASE || answer.head?.ref !== branch || answer.head?.sha !== head) {
      throw new Error(`open-pr: pull request #${answer.number} is open, but not ready for review, or not of ${head.slice(0, 7)} into ${BASE}: tell the owner`)
    }
    out(`opened #${answer.number}: https://${HOST}/${REPOSITORY}/pull/${answer.number}\n${describeRisk(risk)}\n`)
  },
}

const USAGE = Object.entries(SUBCOMMANDS)
  .map(([name, { args }]) => [name, ...args.map((arg) => `<${arg}>`)].join(' '))
  .join(', ')

/**
 * Runs one subcommand and returns the exit code: 0 done, 1 a call failed, 2 refused. `run(file, args, { input })` returns
 * the stdout of a program (execRunner, or a fake in the tests); `out` and `err` write text; `env` is the environment.
 */
export function main(argv, { run = execRunner, out = (text) => process.stdout.write(text), err = (text) => process.stderr.write(text), scratchRoot = path.join(os.tmpdir(), 'claude'), env = process.env } = {}) {
  try {
    const [name, ...args] = argv
    if (typeof name !== 'string' || !Object.hasOwn(SUBCOMMANDS, name)) throw new Refused(`the subcommands are: ${USAGE}`)
    const { args: expected } = SUBCOMMANDS[name]
    if (args.length !== expected.length || args.some((arg) => typeof arg !== 'string')) {
      throw new Refused(`${name} takes exactly: ${expected.map((arg) => `<${arg}>`).join(' ')}`)
    }
    let origin
    try {
      origin = run('git', ['remote', 'get-url', 'origin']).trim()
    } catch {
      origin = ''
    }
    if (!ORIGIN.test(origin)) throw new Refused(`the remote origin must be https://github.com/${REPOSITORY}`)
    SUBCOMMAND_RUN[name]({ run, out, scratchRoot, env }, args)
    return 0
  } catch (error) {
    if (error instanceof Refused) {
      err(`gh-agent: refused: ${error.message}\n`)
      return 2
    }
    const status = Number.isInteger(error?.status) ? ` (gh exited ${error.status})` : ''
    err(`gh-agent: failed${status}: ${error?.message?.split('\n')[0] ?? 'unknown error'}\n`)
    return 1
  }
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) process.exitCode = main(process.argv.slice(2))
