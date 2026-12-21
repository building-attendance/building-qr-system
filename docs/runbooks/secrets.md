# Secrets and credentials

Every secret and credential that the project uses, where it lives, who can rotate it, and when it expires or was last
rotated. The repository is public, so none of the values is ever written in a file of the repository, an issue, a pull
request, a log or a chat: they go into a secret store, through a prompt and never on a command line (`AGENTS.md`, Safety).
If one leaks, revoke it first and clean the files after (ADR 0004), then rotate it with the row below.

When you create or rotate one, write the date in the "Last rotated or created" column, in the same pull request or the next
one. Dates are DD/MM/YYYY. The dates in that column and the lines of the rotation log at the end are the first installation's
record: a copy writes its own dates and keeps its own log, or removes these lines.

| Secret | Where it lives | Who can rotate it | Expires | Last rotated or created |
|---|---|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | GitHub Actions secret of the repository. Read by `claude.yml` and `claude-review.yml` only | The owner (a repository admin sets the secret; the token comes from the owner's Claude subscription) | About one year after it is made | 04/10/2026 (expires about 04/10/2027) |
| `SMOKE_AGENT_KEY` | GitHub Actions secret of the repository. Read by `smoke.yml` only | The owner, or a committee member who can open the Agent tab of `/admin` (to make and revoke the key) | Never, until it is revoked | 03/10/2026 |
| The production database credentials (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`) | Vercel only: the Production environment, marked sensitive. Never in GitHub, never in `.env.local` | The owner, in Vercel | Never, until rotated | 03/10/2026 |
| `DATABASE_URL_RUNTIME` and its login role `app_login` | Vercel only: the Production environment, marked sensitive. Never in GitHub, never in `.env.local`. The role lives in the production database, made with SQL in the Neon SQL Editor, `in role app_runtime`, never with the console's "Add role" ([install.md](../install.md), section 3.9). A copy of the password in the owner's password manager. Optional: without it the app connects with `DATABASE_URL`, as the owner | The owner: a new password with `alter role app_login password '<new password>'` in the Neon SQL Editor, then delete that statement from the editor's History ("A password in the Neon SQL Editor" below), then the new value in Vercel and a redeploy. If it leaked: change the password first | Never, until rotated | Made 23/10/2026; rotated 25/10/2026, after the password showed in the SQL Editor's History |
| `CRON_SECRET` | Vercel only: the Production environment, marked sensitive. Never in GitHub, never in `.env.local`, never in the Preview or Development environments | The owner, in Vercel (a long random value, see below) | Never, until rotated | 05/10/2026 |
| `HEALTH_HEARTBEAT_URL` | Vercel only: the Production environment, marked sensitive. Never in GitHub, never in `.env.local`, never in the Preview or Development environments. It is the ping address of the server's own check on healthchecks.io (ADR 0007). The first installation names its check "building-qr server"; a copy makes its own check under its own name, or leaves the variable out. It is used for the alert on the first server error of a day and for the daily summary of the last 24 hours (`GET /api/cron/daily-summary`, `server/summary.js`), and anybody who has it can say that the check is fine or failing. Without it the server sends nothing | The owner, in Vercel and in healthchecks.io. If it leaks: create a new check in healthchecks.io, put the new address in Vercel and redeploy, then delete the old check | Never, until rotated | 05/10/2026 |
| `FIRST_ADMIN_EMAIL` | Not a secret: it is personal data, the e-mail address of the first committee member (`docs/privacy.md`). Vercel only: the Production environment, and the Preview environment scoped to the branch `preview` where a copy has a preview ([preview.md](preview.md)). It is never put in a file of the repository, an issue, a pull request or a log. While `admins` holds no row, the first Google sign-in with exactly this address adds that member (`server/firstAdmin.js`); once any member exists it does nothing | The deployer, in Vercel. **Remove it after the first sign-in** (the production copy; a copy in the Preview environment, scoped to the branch `preview`, may stay, see below) | Never expires, and does nothing once the committee has a member, but it should not stay | Not applicable (set once, when the deployment is installed) |
| The preview's database credentials (`DATABASE_URL` and `DATABASE_URL_UNPOOLED` in the Preview environment, scoped to the branch `preview`) | Vercel only: the Preview environment, scoped to the branch `preview`, marked sensitive. Never in GitHub, never in `.env.local`. They reach only the Neon branch `preview` of the non-production project, which holds fake data ([preview.md](preview.md)) | The owner: a new password of the role in Neon, then both values in Vercel | Never, until rotated | Set 07/11/2026 |
| `MIGRATION_GITHUB_TOKEN` | Not used. Only a private fork needs it, in its Vercel project, so that the build can read the default branch and the migrations from GitHub (`deploy-and-rollback.md`) | The owner of that fork | Set by the owner of the fork when the token is made | Not applicable |
| `GOOGLE_CLIENT_ID` | Vercel (Production) and `.env.local`. It is public by nature: it is in the code that every browser loads | Nobody needs to rotate it: it identifies the app, it does not protect anything | Never | Not applicable |
| Agent keys of the committee's own AI agent | The secrets vault of the agent platform that the committee uses, never in a chat (`docs/agent-prompt.md`) | The committee, in the Agent tab of `/admin` | Never, until revoked | Each key shows its own date in the Agent tab |
| The Neon CLI, Vercel CLI and Firebase CLI logins | The owner's computer, in the profile folder of each CLI, in the reach of any agent session there (ADR 0008). The Vercel and Firebase CLIs are signed out, and an agent never signs them in. The Neon CLI holds no browser sign-in, only the key of its own row below. A task on production (a restore drill) uses the Neon console, or a browser sign-in in a profile of its own (`neon auth --profile <name>`), removed right after it with `neon profile remove <name>` | The owner | Until the owner signs out or revokes them | Vercel and Firebase: signed out and their tokens revoked 22/10/2026. Neon: its browser sign-in, which reached production, was replaced by the key below and revoked on 15/12/2026. Sign out when a computer is lost or lent |
| `AUTO_MERGE_APP_KEY` | The environment `auto-merge` of the repository (deployment branches: the default branch only), never a repository secret. Read by one step of `auto-merge.yml` only, in the merge job, which runs only while `LIVE` is true (the owner's decision of 18/10/2026) and the decision is to merge. The private key of the GitHub App `building-qr-auto-merge` | The owner, in the App's settings (Credentials, Key pairs) and with `gh secret set` (see below) | Never, until the key is deleted in the App's settings | 16/10/2026 |
| `AUTO_MERGE_APP_CLIENT_ID` | The same environment. Not a secret (it names the App, it does not prove anything), kept next to the key so that one place holds both | Nobody needs to rotate it | Never | 16/10/2026 |
| `ELEVENLABS_API_KEY` | The environment `video` of the repository (deployment branches: `master` only), never a repository secret, read by one step of `video.yml` only (the narrator, in the publish job that the owner starts by hand); and the owner's own key file, for a local run (`ELEVENLABS_API_KEY_FILE`, `scripts/video/voice-providers/elevenlabs.mjs`). An ElevenLabs key with Text to Speech only and a cap of 6,000 credits per period. Without it the publish still runs: the lines keep the voice that the site published, and a changed line is silent | The owner, at elevenlabs.io (make a new key with the same scope and cap, then from the key file `gh secret set ELEVENLABS_API_KEY --env video < <key file>`, and delete the old key there). If it leaked: delete it at elevenlabs.io first | Never, until rotated | 19/10/2026 |
| The local agent's GitHub token | The `gh` keyring of the owner's Windows account; git pushes with it through `gh auth git-credential`. A fine-grained token of the owner for this repository only: Contents, Issues and Pull requests read and write; Actions, Commit statuses, Deployments and Metadata read; nothing else (ADR 0008) | The owner, in GitHub (Settings, Developer settings, Fine-grained tokens): a new token with the same permissions, given to `gh auth login --with-token` on stdin, then the old one deleted | 90 days after it is made | 22/10/2026 (expires 20/01/2027) |
| A token for one owner step | Made only for a step that needs more than the agent's token and runs as a script (a push that changes a workflow file, ADR 0008): a fine-grained token for this repository only, with the rights of that step and the shortest expiry that covers it. Only in the owner's password manager; the script reads it at a hidden prompt and keeps it in the memory of one command. Never in `gh`, a file or a variable of the computer | The owner, in GitHub. Deleted when the step is done | The expiry it is made with | None held now. The last one: made 24/10/2026 with 7 days, deleted by 27/10/2026 |
| The private key of the backups | Only in the owner's password manager, as a file in the entry "Building QR backup private key", with its fingerprint. It comes out only for a restore, into a new folder that is deleted after ([restore.md](restore.md), "Encrypted backups"). The public key file and its fingerprint sit next to the backup task and are not secret | The owner: a new key pair as in `restore.md`, then the task's `--encrypt-to` and `--encrypt-fingerprint`. The old private key stays in the password manager while a dump encrypted to it is kept | Never (on purpose, `restore.md`) | 23/10/2026 |
| `BACKUP_DATABASE_URL` and its login role `backup_login` | The role lives in the production database, a member of `backup_reader` (it reads every table and writes none, migration 016), made with SQL, never with "Add role". The connection string is only in the secrets folder of the backup's own Windows account (ADR 0008), which a session of the owner's account cannot read; no other copy | The owner: a new password with `alter role backup_login password '<new password>'` (then delete it from the History, as for `app_login`), then the new connection string in that folder. If it leaked: change the password first | Never, until rotated | Made 25/10/2026, its password set again the same day. Unused while the backup runs from the owner's account (ADR 0008) |
| The backup's issue token | The owner's password manager, and the secrets folder of the backup's own Windows account. A fine-grained token for this repository only, with Issues read and write and nothing else: `--report-issue` opens an issue with it when a backup fails ([restore.md](restore.md)). The launcher of that account puts it into the run's environment as `GH_TOKEN`, so the agent's token opens no backup issue | The owner, in GitHub: a new token with the same permission in both places, then the old one deleted | 365 days after it is made | 25/10/2026 (expires about 25/10/2027) |
| `BACKUP_HEARTBEAT_URL` | Only in the secrets folder of the backup's own Windows account, which its launcher reads into the run's environment; the owner's user variable was removed on 14/12/2026. Never in a file of the repository ([restore.md](restore.md), "A heartbeat, so that a missed backup is noticed"). The ping address of the backup's check on healthchecks.io: anybody who has it can say that the backup is fine or failing | The owner, in healthchecks.io and in that file (an administrator writes it). If it leaks: a new check, its address in the file, then the old check deleted | Never, until rotated | Not recorded (the script reads it since 04/10/2026, #47) |
| The Neon CLI's key | A project-scoped Neon API key for the non-production project only, in the CLI's profile `DEFAULT` (`credentials.json` in `.config\neon` of the owner's profile folder), in the reach of any agent session there. It reaches no other project; inside its own it can change and delete everything (Editor rights). The CLI minted it with `neon profile create DEFAULT --mint --project-id <non-production project id>`, which signs in once in the browser, stores only the key and revokes that sign-in (ADR 0008) | The owner: the same command again, which mints a new key and revokes the one the profile held; or revoke it in the Neon console (the organization's Settings, API keys) | Never, until revoked | 15/12/2026 |

Not stored anywhere, nothing to rotate: the `GITHUB_TOKEN` of each workflow run (it ends with the run) and the token of the
Claude GitHub App that the action gets for each agent run (it is short-lived and the action revokes it at the end).

## A password in the Neon SQL Editor

Neon takes a role's password only as plain text, the SQL Editor keeps every statement it ran in its History, and it opens
the newest entry when it loads. So right after Run of a statement that holds a password (`create role ... password`,
`alter role ... password`), delete its History entry (its three dots, Delete) and clear the editor: no statement with a
password stays there. On 25/10/2026 a session that prepared another step in the owner's browser saw the `app_login`
password in that History, and it was rotated the same evening (ADR 0004, ADR 0008).

## `CLAUDE_CODE_OAUTH_TOKEN`

Used by the agent loop (`.github/workflows/claude.yml`, `.github/workflows/claude-review.yml`, ADR 0006). It lets the
action use the owner's Claude subscription, so there is no API key to pay for.

- **Create or rotate.** On the owner's computer run `claude setup-token`, then from the repository folder run
  `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste the token at the prompt. Write the date in the table above.
- **Expiry.** About one year. When it has run out, an agent run fails with an authentication error in its log, and nothing
  else breaks. Rotate it the same way. Put a reminder in your calendar for 11 months after the date.
- **If it leaked** (it shows in a log, an issue or a pull request): replace the secret at once, so the old token is no
  longer used, and revoke the old token in your Claude account if its settings list it. Then look at the runs since the
  leak in the Actions tab.
- Only the owner starts an agent, so the token is read only by runs that the owner started. It is still the one secret that
  the agent's process holds, which is why `show_full_output` stays off and why the tool lists are short.

## `AUTO_MERGE_APP_KEY`

The private key of the GitHub App that merges the narrow class of AGENTS.md ("Git and pull requests", "One workflow may
merge too"), through `.github/workflows/auto-merge.yml`. `.github/rulesets/README.md`, "The auto-merge App", says what
the App may do and how to switch it off.

- **Create or rotate.** In the App's settings (the organization's Settings, Developer settings, GitHub Apps,
  `building-qr-auto-merge`, Credentials, Key pairs) make a new key; a `.pem` file downloads. Put it into the environment
  from the file, never by pasting it: in bash `gh secret set AUTO_MERGE_APP_KEY --env auto-merge < <file>.pem`, in
  PowerShell `Get-Content -Raw <file>.pem | gh secret set AUTO_MERGE_APP_KEY --env auto-merge`. Then delete the old key in
  the same Key pairs list, and delete the `.pem` file from the computer.
- **If it leaked:** delete the key in Key pairs at once (that revokes it), and take the App out of the `bypass_actors` of
  `master-approval` (`.github/rulesets/README.md`). Then make a new key as above, and look at the merges of the App since
  the leak (the closed pull requests that the App merged, and the Actions runs of `auto-merge.yml`).
- **What a leaked key can do.** Mint a token of the App, which has Contents: Read and write on this repository only. With
  the bypass it can merge a pull request that passes `master-gates` (the four checks, up to date, every conversation
  resolved), and it can push to a branch other than the default one. It cannot push to the default branch, change the
  rulesets or read the other secrets.

## `SMOKE_AGENT_KEY`

A read-only agent key for the database step of the smoke test (`.github/workflows/smoke.yml`, `deploy-and-rollback.md`).

- **Create or rotate.** In the Agent tab of `/admin` make a key named "smoke test", then run `gh secret set SMOKE_AGENT_KEY`
  and paste the key at the prompt. To rotate, make a new key, set the secret, and revoke the old key in the same tab.
- **If it leaked:** revoke it in the Agent tab. A refused key shows as `the agent key was refused (HTTP 401)` in the smoke
  test, and without the secret the database step is skipped with a warning and the run still passes.
- **Limits.** Every agent key is counted and limited by the server (60 requests a minute and 2000 a building day, then `429
  rate_limited`, `docs/agent-api.md`). The smoke test makes one request with this key per run, far from either number. A leaked
  key that is used in a loop reaches a limit within seconds, but the limit is a brake and not a revocation: revoke the key.
- **Where it goes.** Only to the address in the variable `SMOKE_BASE_URL` of the environment `smoke` (not a secret, but it
  decides where this key is sent, so it lives where only the owner can change it; `deploy-and-rollback.md`). The script refuses an address that is not
  https, and the request that carries the key does not follow a redirect.

## `CRON_SECRET`

The password of the daily retention job (`GET /api/cron/retention`, `server/retention.js`, `docs/privacy.md`). Vercel Cron calls
the job once a day (the `crons` entry in `vercel.json`) and sends the value of the variable `CRON_SECRET` as
`Authorization: Bearer <value>`. The route compares it with its own copy and refuses everything else. When the variable is
missing or empty the route refuses every request, so a deployment without it is safe, but the job then never runs: nothing is
deleted, and the daily call shows as a 401 in the Cron Jobs log of Vercel.

- **Create or rotate.** Make a long random value on your computer, for example in Git Bash: `openssl rand -hex 32`. Copy it
  from the terminal, and in the Vercel project open Settings, Environment Variables, add `CRON_SECRET` for the **Production**
  environment only, mark it sensitive and paste the value there. No spaces or line breaks in it. Never type the value into a
  command line that the shell keeps in its history, and never into a chat, an issue or a pull request. Then redeploy: a new
  value reaches only the deployments that are built after it is set. Write the date in the table above.
- **Check that it works.** In Vercel, Settings, Cron Jobs, run the job once, and open its log: a line that starts with
  `retention:` followed by the counts means that it ran. (Vercel Cron only calls the production deployment, so the
  Preview and Development environments do not need the variable.)
- **If it leaked:** set a new value as above and redeploy. Whoever held the old value could only start the same job that runs
  every day anyway, and it deletes only what is past its period, so the harm is small, but replace it all the same.

## `HEALTH_HEARTBEAT_URL`

The ping address of the server's own check on healthchecks.io (ADR 0007). The first installation names its check "building-qr
server"; a copy makes its own check under its own name, or leaves the variable out (it is optional: see the last sentence of this
paragraph). The server pings it at once for the first server error of a day (`server/alerts.js`) and once a day for the summary of
the last 24 hours (`server/summary.js`); `incident.md` says how to read what it sends. It is not the address of the backup's check:
that one is `BACKUP_HEARTBEAT_URL` on the owner's computer (`restore.md`). With no value, or one that is not an `https:` address or
that holds a user name or a password, the server sends nothing and nothing else changes.

- **Create or rotate.** In healthchecks.io make (or open) the check and copy its ping address. In the Vercel project open Settings,
  Environment Variables, add `HEALTH_HEARTBEAT_URL` for the **Production** environment only, mark it sensitive and paste the
  address there. No spaces or line breaks in it. Never type it into a command line, a chat, an issue or a pull request. Then
  redeploy: a new value reaches only the deployments that are built after it is set. Write the date in the table above and in
  the rotation log.
- **Check that it works.** In Vercel, Settings, Cron Jobs, run `daily-summary` once and open its log: the line starts with
  `daily-summary:` and ends with `heartbeat=sent` when healthchecks.io took the ping. Any other word says why not:
  `not_configured` (the variable is missing or empty), `invalid_url` (not an `https:` address, or a user name or a password in
  it), `rejected` (healthchecks.io answered, but not with a success status), `timeout` or `failed` (no answer). Then open the
  check: its newest event is from just now. That run is a real ping with the verdict of the last 24 hours, so a `/fail` is
  e-mailed like any other.

## `FIRST_ADMIN_EMAIL`

The e-mail address of the first committee member of a deployment. A new installation has an empty committee list, so nobody
can sign in; with this variable set, the first Google sign-in with exactly this address (the address that Google marked
verified, compared without capitals and without spaces around it) adds that person as a member, in the transaction of the
sign-in, with its entries in the audit log (`admin.add` by the system, then `session.sign_in`). It works only while the
committee list has no row at all (a member who is switched off counts): from the first member on, the variable does nothing,
and it never adds a second member. The server reads it from its environment and never logs it or returns it.

- **Set it.** In the Vercel project open Settings, Environment Variables, add `FIRST_ADMIN_EMAIL` for the **Production**
  environment only, with the address of the person who signs in first, and redeploy: a new value reaches only the deployments
  that are built after it is set. Then that person signs in at `/admin` with Google. The other way to add the first member,
  `npm run db:create-admin` with the connection string of the deployment ([install.md](../install.md), section 3.6), stays for recovery.
- **Remove it after the first sign-in.** Delete the variable in Vercel and redeploy. It is personal data, and it has nothing
  left to do. Do not leave it set "in case": if the committee list were ever emptied by hand in the database, the variable
  would add its address again at the next sign-in.
- **The Preview copy may stay.** The preview's database is emptied by a reset ([preview.md](preview.md), "Resetting the
  database"), and a `FIRST_ADMIN_EMAIL` scoped to the branch `preview` makes its owner a member again at the next sign-in. It
  holds only that person's own address, and the preview holds fake data. The first installation keeps it on purpose; a copy
  that never resets its preview removes it as above.
- **A wrong address** (a typo, or a Google account that is not the one that signs in): nobody is added and the sign-in is
  refused like any other stranger's. Fix the variable and redeploy.

## The production database credentials

They live only in Vercel (Production environment, sensitive), so they never reach GitHub or an agent. Vercel builds with them
and migrates production in the production build (ADR 0002).

- **Rotate.** In Vercel, use Rotate Secrets for the database credentials, then redeploy so that the new deployment holds
  the new ones. After a rotation check `/api/health/db` with an agent key (`incident.md`).
- Last rotation (the first installation's record): 03/10/2026, with Vercel's Rotate Secrets followed by a redeploy.
- Never pull them to a computer: `vercel env pull` from Production is forbidden (`AGENTS.md`), and the local `.env.local`
  points at a non-production Neon project.

## Rotation log

One line per creation or rotation, with no value in it. The lines below are the first installation's own record: a copy keeps
its own log here, or removes them.

- `03/10/2026`: the production database credentials were rotated with Vercel's Rotate Secrets, followed by a redeploy.
- `03/10/2026`: `SMOKE_AGENT_KEY` was set as a GitHub Actions secret (an agent key made in the Agent tab of `/admin`).
- `04/10/2026`: `CLAUDE_CODE_OAUTH_TOKEN` was created with `claude setup-token` and set as a GitHub Actions secret.
- `05/10/2026`: `CRON_SECRET` was set by the owner in the Production environment of Vercel (sensitive), for the daily retention job.
- `05/10/2026`: `HEALTH_HEARTBEAT_URL` was set by the owner in the Production environment of Vercel (sensitive): the ping address of the check "building-qr server" on healthchecks.io, for the first-error alert and the daily summary.
- `16/10/2026`: the GitHub App `building-qr-auto-merge` was created by the owner, with one key. `AUTO_MERGE_APP_KEY` (set by the owner, from the file) and `AUTO_MERGE_APP_CLIENT_ID` went into the environment `auto-merge`, which allows `master` only.
- `22/10/2026`: the local agent's GitHub token was made (fine-grained, this repository only, ADR 0008) and given to `gh`; the classic token's OAuth app was revoked, and the Vercel and Firebase CLIs were signed out with their tokens revoked.
- `23/10/2026`: the key pair of the encrypted backups was made; the private key went into the owner's password manager and was deleted from the disk.
- `23/10/2026`: the login role `app_login` was made in the Neon SQL Editor, and `DATABASE_URL_RUNTIME` was set in the Production environment of Vercel (sensitive), followed by a redeploy.
- `24/10/2026`: a token for one owner step (7 days, a push of a workflow file for #332) was made; it was deleted by 27/10/2026.
- `25/10/2026`: the password of `app_login` was rotated, after it showed in the SQL Editor's History; the History entries were deleted.
- `25/10/2026`: the login role `backup_login` and the backup's issue token were made, for the backup's own Windows account.
- `14/12/2026`: `BACKUP_HEARTBEAT_URL` was removed from the owner's user variables; it stays only in the secrets folder of the backup's own account.
- `15/12/2026`: the Neon CLI's project-scoped key for the non-production project was made, and the CLI's browser sign-in, which reached production, was revoked.
