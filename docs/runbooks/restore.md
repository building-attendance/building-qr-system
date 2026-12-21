# Restore the production database

The production database is a Neon project. On the current plan Neon keeps history for only **6 hours**: a restore point
older than that does not exist. Act fast, and do not wait for the next morning.

A daily backup on the owner's computer reaches back further (the newest 30 backups, usually one a day, so about 30 days, and further back when some days have no backup): see [Daily backups](#daily-backups) below. Neon's own
history is the faster way back, but it covers only the last 6 hours, so use it first when the damage is that recent.
The short page for the owner is [something-broke.md](something-broke.md); the general checklist is
[incident.md](incident.md).

## Before anything else

- Stop making it worse: if the app is writing bad data, roll the code back first (`deploy-and-rollback.md`).
- Write down the time of the last good moment (as exactly as you can) and the time now. The restore point must be inside the
  last 6 hours and before the damage.
- Do not restore over production in a hurry. First make a copy, look at it, then decide.

## 1. Make a branch of production at a point in time

A Neon branch is a copy of the data at a moment, made in seconds and without touching production.

- Neon console: the project, **Branches**, the production branch, **Create branch**, choose **Past data** (a point in time),
  and pick the time inside the window.
- Neon CLI: `neon branches create` with the production branch as the parent and a timestamp. The exact flags differ
  between CLI versions, so check them first with `neon branches create --help`. A CLI that holds only a key for another
  project (as on the first installation, ADR 0008) needs a sign-in for this: `neon auth --profile <name>`, then
  `--profile <name>` on each command, and `neon profile remove <name>` when you are done.

Name the branch so that it is clear what it is, for example `restore-check`. Its connection string is a secret: keep it in a
file, never in a chat, an issue or a pull request.

## 2. Check the copy

Connect to the branch (the Neon SQL editor is enough) and compare it with what you expect:

```sql
select count(*) from scans;
select count(*) from points;
select count(*) from providers;
select max(received_at) from scans;
```

Also look at `point_providers`, `provider_devices`, `admins`, `api_keys`, `audit_log` and `scan_refusals` (the visits that the
server refused) when they are part of the damage. `max(received_at)` of `scans` tells you how far the copy goes. Compare the
counts with production now.

`scan_refusals` is append-only like `scans` and holds the names as they were at the time, so a lost row can be put back as it
was. `app_errors` and `alert_pings` are the server's own records (ADR 0007, `incident.md`), and `api_key_usage` (how many
requests each agent key made in each minute) is another: they hold no personal data and nothing depends on them, so they are
rarely worth copying back. A restore takes them back to the restore point: the errors of
the hours after it are gone from `app_errors` (healthchecks.io still has their pings, where the server's heartbeat is set up:
the first installation has it, a copy only if it set `HEALTH_HEARTBEAT_URL`), and a day whose alert was sent after the
point is announced again by its next error, so one ping can repeat. The counts of `api_key_usage` go back too, so a key may
make a few more requests than its limit that day, and nothing else changes.

## 3. Choose how to recover

- **Restore the main branch from that point** (Neon console, the production branch, **Restore**, from the point in time).
  Everything written after that point is lost, on every table. Use it when most of the data is wrong. Neon keeps the state
  from just before the restore as a backup branch for a short time: note its name.
- **Copy rows back** from the branch into production, with `insert ... select` through a connection to both, or with a
  `psql` dump of the missing rows. Use it when only some rows are gone (a deleted point, a deleted scan). Scans are
  append-only, so a missing scan can be put back as it was.

After a restore, call `/api/health/db` with an agent key (see `incident.md`) and look at a few screens of `/admin`.
Check in the Neon SQL editor that `public.environment_marker` still says `production` (the marker is part of the data,
so a restore from before it was created removes it: the next deploy marks the database again). The same holds for a
migration: a restore to a point before one leaves the running code expecting tables or columns that are gone. `migration` in
the answer of `/api/health/db` must be the newest file in `db/migrations/`; if it is older, the next production deployment
migrates the database again (`deploy-and-rollback.md`). For `010_app_errors.sql` and `011_alert_pings.sql` the symptom is mild:
the server keeps answering (recording an error never fails a request), and its alerts say "Server error, alert record failed"
(`incident.md`) until the tables are back. For `013_api_key_usage.sql` it is not: the guard of the agent API counts every
request in that table, so until it is back every agent request fails with a `500` (and `/api/health/db` with a `503`). Redeploy
production at once (`deploy-and-rollback.md`) to migrate again.

## 4. Afterwards

Delete the check branch when you are done (it holds personal data). Then write the short note described in `incident.md`.

## Daily backups

The free Neon plan restores only to a point in the last 6 hours, so a scheduled task on the owner's computer also makes a
dump of the database every day. The dumps stay on that computer: they hold personal data (the names of providers, their
check-ins, the e-mail addresses of the committee), so they never go to GitHub, in a pull request, an issue or a log.
`*.dump` is in `.gitignore` as a second net for a plaintext dump (an encrypted `.dump.gpg` is not in it, and stays out of the
repository the same way, by its folder). Every dump is kept only encrypted to the owner's public key
(`building-qr-<time>.dump.gpg`), and the private key that opens it is only in the owner's password manager: see
[Encrypted backups](#encrypted-backups) below.

**What runs.** `scripts/backup-db.mjs` (`npm run db:backup`), once a day. It asks the Neon CLI for the direct connection
string of the production branch (kept in memory, never written down) and runs `pg_dump` in a read-only session: the server
refuses any write in it, so the backup cannot change production. This is the one sanctioned local read of production (see
ADR 0005). The dump goes into a temporary file in a private work directory inside the backup folder that belongs to this run
alone (see "Who can read them"), so two runs in the same minute never share a file. Then the file is checked three times: the
table of contents (`pg_restore --list`) must name the data of `scans` and `points`; a full read (`pg_restore --file=` to the
null device, `NUL` on Windows and `/dev/null` elsewhere) must get through every data block and exit with 0 (the first check
alone is not enough, because the table of contents is at the start of the file and a dump that was cut off after it would
pass); and the marker must say production: the table `public.environment_marker`, which every production database has (the
production build of the first deploy sets it, and the local tools read it to refuse production), is read out of the dump
itself with `pg_restore --data-only --table=environment_marker`, and must hold a row `production`. A dump of a database that
does not say so (the wrong project or branch, a stale `BACKUP_DATABASE_URL`) would pass the first two checks and be kept as
a good backup, and the retention could then rotate the real production dumps away over the following days, so such a dump is
not kept and nothing is rotated: the run fails (exit code 1, a line in `backup.log`, an issue with `--report-issue`) with a
message that says what the marker holds (`missing`, `empty` or `says "nonprod"`) and to check `--neon-project`,
`--neon-branch` and `BACKUP_DATABASE_URL`; the project, the host and the connection string are never in it. Only after the
three checks is the dump encrypted (see [Encrypted backups](#encrypted-backups)), and only the encrypted file is kept, named
`building-qr-<UTC date and time>.dump.gpg` (a file of the same minute is replaced by it). The plaintext never leaves the work
directory. A failed dump leaves no file behind.
It keeps the newest 30 encrypted dumps (`--keep`) and deletes older ones, and it never touches another file in the folder (a
plaintext `.dump` from before the encryption is not counted and never deleted). "Newest"
is decided by the UTC time in the file names, for all the dumps together, whichever run finishes last: a run that started
earlier and finishes after a newer one never deletes the newer dump. When its own dump is older than the ones that are
kept, it removes its own dump instead, ends with 0 and writes `warning=own-dump-older-than-kept` in `backup.log` (a newer
verified dump exists). A file whose name says a time later than now (a clock that was wrong once) is not counted and not
deleted, and the log says `backups-dated-in-the-future-ignored`; delete such a file by hand. One line
per run is added to `backup.log` in the same folder: the time (DD/MM/YYYY HH:MM), ok or failed, the masked host, the file
and its size, or a short error (and `stale-work-folders-removed=N` when the run cleared work folders that a crashed run left,
see below). It never holds the connection string, the user or the password.

**Where the files are.** A folder on the owner's computer, outside the repository, set with `--out` in the scheduled task.

**Who can read them.** Only the owner, because the dump holds attendance data.

- **The backup folder, and every folder above it, must not be changeable by another account. This is the only folder rule.**
  Every check of a path before the path is used has a short gap in which an account that can write in that folder could
  rename a directory away and put its own at the same path, swap a file for a link, or add an access entry of its own. So the
  script does not try to win those races one by one: before it makes anything, it looks at the backup folder and at every
  folder above it up to the root, and it stops (exit code 1, nothing made, nothing dumped, nothing rotated) when another
  account can change one of them. On Windows it reads the access lists as SDDL (with SIDs, so the language of Windows does
  not matter) with one `powershell.exe` call (`Get-Acl`, the paths in an environment variable, a few tenths of a second in
  all), and trusts only your own account, the system (`S-1-5-18`), the administrators (`S-1-5-32-544`) and TrustedInstaller.
  For the backup folder itself, an allow entry for any other account that gives add file, add subfolder, delete a child,
  delete, change the permissions, take ownership, or generic write or all (also through an alias such as `FA`, `FW`, `GA`,
  `GW`, `WD`, `WO` or `SD`) refuses the run; for the folders above it the same, except add file and add subfolder (the root
  of the system drive lets every signed-in account create a folder, and that is fine). An entry that only applies to what is
  made inside (inherit-only) and a deny entry are ignored. A folder owned by another account is refused. An access list that
  cannot be read, or has an entry that is not understood (a conditional one), is refused too: nothing that is not understood
  is trusted. On Linux every folder of the chain, the backup folder and each folder above it, must be owned by you or
  by root (an owner can rename or delete anything in a folder, and so can the owner of a sticky folder: the sticky bit only
  protects a file from the others), and no folder above the backup folder may be writable by the group or by others unless it
  has the sticky bit and is owned by you or root (as `/tmp` is: nobody can rename or delete what they do not own), because a
  member of the group could rename the whole subtree, and the members are not known; and the backup folder itself must not be
  writable by the group or others (see the next item but one). A home folder with mode 775 (some older Linux setups give every user a private group and that mode)
  is therefore refused: tighten it with `chmod g-w ~`. If the backup folder does not exist yet, the nearest folder that exists
  is judged in its place, and the check is made again, on the real chain, right after the run has made the new folders and
  before it does anything else: a new folder can inherit an entry for another account (or a default ACL can widen its mode) that
  the parent's own list does not show. A new folder that is refused is removed again (only the folders that this run made, and
  only while they are empty). The run never makes a folder inside a folder that other accounts can write in (on Linux the group
  or others, sticky or not, so not directly in `/tmp`; on Windows the nearest existing folder must pass the rights of the folder
  itself): another account could put a link at that name between the look and the mkdir, and `mkdir -p` says nothing about an
  existing link. Make the backup folder in your own home folder or profile. After the mkdir the run looks at what it made once
  more (each new folder is a real directory and not a link, and the folder resolves to the same path as before) and refuses
  anything else, removing only what it made. An existing folder of yours under `/tmp` is not affected: nothing is made there.
  **The folders that are judged are the real ones**: `--out` is resolved first (symbolic links, on
  Windows also junctions and short names), and the check, the work directory, `backup.log` and the rename all use the resolved
  path, so a link cannot make the check look at other folders than the ones that hold the files. A link that points at nothing,
  or a part of the path that cannot be inspected, is refused. The message says whether it is the backup folder itself or a folder above it,
  never an account or a path, and what to do: use a backup folder in your own profile. When this refuses the run,
  `backup.log` is not written (the screen says so), and `--report-issue` still opens its issue. A scheduled task has no
  screen, so an issue whose time has no line in `backup.log` comes from a refusal like this one: run the command of the
  task by hand to read the message. **The scheduled task needs
  nothing about `TEMP` or `TMPDIR`**: the script does not use the temp folder at all, so a shared temp folder (for example one
  where another account has an explicit Modify entry) changes nothing. The checks below stay as a second net (the work
  directory's access list read back, the two looks at `backup.log`, the mode checks), and the races that they cover need write
  access to the backup folder or to a folder above it, which this check refuses.
- **A private work directory inside the backup folder.** Every run makes its own directory there, after the check above and
  after the folder exists (`.bqr-work-<random>`, a name nobody can guess, hidden on Linux), and does all of its work
  in it: the dump is written there, the checks run there, the dump is encrypted there and the plaintext deleted, and the mode
  or access list is set and checked there. Only then is the verified, encrypted file moved into the backup folder with a rename (on the same volume, so it cannot fail for that reason), and
  the work directory is removed, whatever happened. It inherits the access list of the backup folder, which only the trusted
  accounts can change (on Linux it is made with mode 700 in one step), and nobody else can add an access entry of
  their own to it or swap its path, because that needs write access to the backup folder. A work directory is a directory,
  and retention only ever touches files with the exact name of a backup, so it is never counted, rotated or deleted by
  retention.
- **Work folders that a killed run left behind are removed by the next run.** At the start of a run, after the checks, every
  directory in the backup folder whose name is exactly `.bqr-work-` and six letters or digits, and that was last changed more
  than 24 hours ago, is removed with what is in it. Younger ones are left alone, because another run may be using one, and so
  is everything else: a file, a link, any other name, any backup. `backup.log` says how many were removed
  (`stale-work-folders-removed=N`, never a path); a folder that cannot be removed is a warning
  (`N-stale-work-folders-not-removed`) and the run goes on.
- **On Linux** the script sets the umask to 077 before it creates anything (`pg_dump` makes its file with the
  umask it inherits, which is often 022 and would let every account of the machine read it), makes the backup folder with
  mode 700, and sets mode 600 on every dump and on `backup.log`; the mode of the dump is read back, and a dump that others
  could still read is deleted and the backup fails. A folder that already exists is your choice and is never changed, but the
  script **refuses to run** (exit code 1, nothing is dumped, nothing is written there, not even the log: a log in such a
  folder could be made a link to another of your files, and the finished file could be replaced) when the group or others can
  write in it. Fix it with `chmod 700 <folder>`. When they can only read it, `backup.log` and the screen get a warning with
  the same advice, because the files in it are owner-only anyway and the others can see only their names.
- **On Windows** a new file or folder inherits the access list of its parent, so the script closes each thing itself, with
  `icacls`, as a second net inside the checked backup folder: the work directory first (all inherited access removed, full
  control for your own account alone, inherited by what is made inside), then the empty temporary file in it the same way,
  then `pg_dump` overwrites that file in place (which keeps its list). Right after the first call the list of the work
  directory is read back (`icacls <dir>`), and the run stops, before anything is written into the directory, unless it is
  exactly one entry: yours, full control, inherited by what is inside (`(OI)(CI)(F)`). Another entry, an inherited one or a
  deny stops it. This catches an entry that another account added to the directory in the moment before its list was set,
  which neither removing inheritance nor granting your account removes (it could only happen if another account can write in
  the backup folder, which the check above refuses). The account is found by its SID with `whoami /user`,
  so a name with a space or in another alphabet does not matter. The rename into the backup folder keeps the list (checked on
  Windows 11), and `backup.log` gets the same list when it is created. If `icacls` is missing or fails, the backup stops
  before anything is dumped, `backup.log` says why, and nothing is rotated. You can look at the result with `icacls <file>`: it
  must list only your own account (the administrators and the system are not on the list either, on purpose). The tools of
  Windows (`icacls`, and many others) cannot open a path of more than about 260 characters, so the script refuses, before it
  makes anything, a backup folder whose paths would be longer than 245 characters (the names inside the work directory are
  short): use a short backup folder, such as
  `C:\backups\building-qr` or one directly under your profile.
- **`backup.log` must be a plain file with one name.** Before anything is dumped, and again right before the line is added,
  the script checks (without following a link) that an existing `backup.log` is a regular file and has no other name. A
  symbolic link or another reparse point, or a hard link, which an account that can write in the backup folder could plant
  so that an append goes to another of your files, makes the run stop (exit code 1, nothing dumped, nothing written): delete
  the file, or move it away, and run again.
- Choose a backup folder under your user profile (`C:\Users\<your name>`), and never a shared folder, a network drive or a folder
  that a service synchronises to the internet (for example OneDrive or Dropbox): a synchronisation client copies the file
  somewhere else, and no access list can stop that copy.

**What it needs on that computer.**

- **Windows or Linux.** Any other system, macOS included, is refused before anything is made (exit code 1, the message says
  that the backup runs on Windows and Linux). The folder checks read what Windows and Linux report. On Linux a POSIX ACL
  cannot hide write access from them: with an extended ACL the group bits of the mode are the ACL mask (`acl(5)`), and a
  named entry only gives what the mask also holds, so an entry that lets another account write makes the folder look
  group-writable and it is refused; the files are made with modes 700 and 600 and the dump gets `chmod 600`, so the mask of
  a new object is empty and an inherited default ACL gives nobody access. A file system with its own ACLs (NFSv4, SMB) is
  not covered: use a local folder. macOS has extended ACLs that the mode does not show, and nobody can run or test that code
  here (no Mac, and CI is Linux), so it is refused until it can be added with a Mac to test it on.

- The PostgreSQL 18 client tools (`pg_dump` and `pg_restore`; a version older than the server, which is Postgres 18, is
  refused by `pg_dump`). The script finds them through `--pg-bin`, then the `PG_BIN` variable, then on Windows
  `C:\Program Files\PostgreSQL\18\bin`, then `PATH`.
- `gpg` (GnuPG 2.2.8 or newer). On Windows the one that Git for Windows installs is enough
  (`C:\Program Files\Git\usr\bin\gpg.exe`, GnuPG 2.4.8 on 22/10/2026), and the script takes it by itself; elsewhere it is
  the `gpg` on `PATH`; `--gpg <program>` names another. The public key file and its fingerprint: see
  [Encrypted backups](#encrypted-backups).
- The Neon CLI, signed in (`neon auth`) as a person who can see the project. Since migration 016 the branch has more than
  one role, so the command names the one to connect as with `--neon-role`: the owner of the tables (`neondb_owner` in a
  project that Vercel or Neon made; `neon roles list --project-id <project id>` lists them). Without it the run fails before
  it dumps anything and says to pass it. The session is read-only whatever the role. Any other Postgres works too: set
  `BACKUP_DATABASE_URL` to its direct connection string (a host without `-pooler`, because `pg_dump` needs a session) and
  leave out `--neon-project`. Never type the string in a command (`export BACKUP_DATABASE_URL=postgres://...`, or the
  variable in front of `node`): the shell history keeps it (see "Why no secret is typed in a command" below). Put it in the
  variable from a prompt that is not recorded. In bash:
  `read -rs -p 'Connection string: ' BACKUP_DATABASE_URL; export BACKUP_DATABASE_URL`. In zsh:
  `read -rs 'BACKUP_DATABASE_URL?Connection string: '; export BACKUP_DATABASE_URL`. In PowerShell:
  `$env:BACKUP_DATABASE_URL = [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Connection string')).Password`.
  A scheduled task cannot answer a prompt, so for the daily task use the Neon CLI, which needs no string, or run the task
  under an account of its own that reads the string from a file only it can open (see "Under an account of its own" below). That database must carry the marker `production` (see "What runs"); a database that was never
  deployed to production by this project has none, and the backup refuses it until the table
  `public.environment_marker (environment text)` holds a row `production`. Use one of the two, never both: when both are given the run stops (exit code 1, nothing is
  dumped) instead of letting one of them win, because a backup of the wrong database is worse than none.
- Optional: the GitHub CLI (`gh`), signed in. With `--report-issue <owner>/<repo>` a failed run opens an issue titled
  "Daily database backup failed", or, when an issue with exactly that title is already open, adds a comment to it (a
  failure that lasts a week is one issue, not seven). The issue and the comment say only that it failed and when: no path,
  no host and no error text, which can hold personal data. The details are in `backup.log`, where the line ends with
  `issue=opened` or `issue=commented-<number>`. If `gh` is missing or fails, the run only logs that.
- Optional: a heartbeat address (healthchecks.io), in the environment variable `BACKUP_HEARTBEAT_URL`: see "A heartbeat, so that
  a missed backup is noticed" below.

**How to check that it works.**

- Open the last line of `backup.log` in the backup folder: it says `ok`, with a time from the last 24 hours, and a size that
  is not far from yesterday's. The newest file in the folder has the same name, and it ends in `.dump.gpg`: no new `.dump`
  appears in the folder.
- Look inside a file: this needs the private key, so it is part of the drill (decrypt it first, as step 3 of "How to restore
  from a dump" says, and look inside the decrypted copy). `pg_restore --list <file>` prints the table of contents. It must show lines such as
  `TABLE DATA public scans` and `TABLE DATA public points` (one `TABLE DATA` line for every table). To read every data
  block, as the script does, run `pg_restore --file=/dev/null <file>` (`--file=NUL` on Windows): it prints nothing and exits
  with 0 for a good file, and with an error such as "could not read from input file: end of file" for a cut one. The marker
  is read with `pg_restore --data-only --schema=public --table=environment_marker --file=- <file>`: the output must have a
  `COPY public.environment_marker (environment) FROM stdin;` block with the line `production` in it.
- A run by hand is the same command as the task (below). It prints one line with the file, its size and how many old files
  it removed, and exits with 1 on a failure.

**A heartbeat, so that a missed backup is noticed.** `backup.log` and `--report-issue` only tell about a run that happened and
failed. Nothing tells about a run that never happened: the laptop was off for days, the task was disabled, or the script crashed
before it could report anything. For that the script can ping a heartbeat address after every run, and a service such as
healthchecks.io (the free plan is enough) raises an alert when no ping arrives in time.

- **What is sent.** With `BACKUP_HEARTBEAT_URL` set to an `https:` address, the script sends one request, after the outcome of
  the run is final: a plain GET to the address when the backup worked, and to the address with `/fail` added for any failure (a
  failed dump, the marker refusal, a folder that is refused, a system that is not supported). The request has no body and no
  query of its own and says nothing about the run: no host, file name, size or error. Without the variable nothing is sent, and
  nothing else changes.
- **Why it comes from the environment and is never an option.** The address is a secret: anyone who has it can mark the check up
  or down, and the command line of a task is visible in Task Scheduler and to other programs. The script never prints it or
  writes it in a log or an issue, does not hand it to any program that it starts, and calls it "the heartbeat" in every message.
- **When a ping does not get through.** A network error, a timeout (10 seconds) or a 5xx is tried again, twice at most; a 4xx
  is not. If it still fails, the line of `backup.log` and the screen get `warning=heartbeat-failed` (and `heartbeat-not-sent`
  for an address that is not `https:`). That is all: the result of the backup, its exit code and its issue do not change, and a
  heartbeat that fails never opens an issue. A normal line has no heartbeat field.
- **Set up healthchecks.io.** Create a check, with Period 1 day and Grace Time 1 day, so that about 2 days without a ping raise an
  alert (the laptop can be off for a night, and the task runs when it is next on). Under Integrations choose where the alert
  goes (e-mail, or the phone app). Copy the ping URL of the check (it looks like `https://hc-ping.com/<a long id>`). A `/fail`
  ping tells healthchecks.io about the failure straight away, so the alert does not wait for the period and the grace time, and
  the next good ping brings the check up again.
- **Save the address without typing it in a command** (the shell history keeps what is typed in a command: see "Why no secret
  is typed in a command" below). In PowerShell, as a variable of your account:

  ```
  [Environment]::SetEnvironmentVariable('BACKUP_HEARTBEAT_URL', [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Heartbeat URL')).Password, 'User')
  ```

  Paste the address at the prompt: nothing is shown on the screen and nothing is recorded. To remove it again:
  `[Environment]::SetEnvironmentVariable('BACKUP_HEARTBEAT_URL', $null, 'User')`. A variable of your account is kept in the
  registry as plain text, which only your account (and the administrators) can read. That is acceptable for a ping address, which
  can do no more than mark a check up or down, and it is never acceptable for the connection string of the database: that never
  goes into a variable that is kept.
- **Does the scheduled task see it?** A program that Task Scheduler starts is given the variables of your account as they are when
  the task starts, so the next run should see the address without signing out and in again. That has not been tested on a task
  that was set up before the variable existed, so check it once: save the address, start the task from Task Scheduler (select it
  and choose Run), and look at the check on healthchecks.io: its last ping must be from just now. If no ping arrived, sign out and
  in again (or restart the computer) and run the task once more. A PowerShell window that was open before the variable was saved
  has the old variables: open a new one to try the script by hand.
- **Linux.** The same idea, in a file that only you can read, which the cron line loads (`read -rs` shows nothing and is not
  recorded; in zsh it is `read -rs 'url?Heartbeat URL: '`):

  ```
  mkdir -p ~/.config && (umask 077; read -rs -p 'Heartbeat URL: ' url; echo; printf 'BACKUP_HEARTBEAT_URL=%s\n' "$url" > ~/.config/building-qr-backup.env)
  ```

  and the cron line starts with `set -a; . "$HOME/.config/building-qr-backup.env"; set +a; `, before `cd <repo> && node ...`.
- The heartbeat says that a run happened and how it ended, and nothing more. It does not replace reading `backup.log`, and an
  alert that says nothing arrived means: look at the computer, the task and `backup.log`.

**How to restore from a dump.** The dump is a copy of the whole database at one moment. Do it the careful way.

**Why no secret is typed in a command.** Whatever is typed in a command is recorded: in the history file of bash or zsh, and in
the history file of PowerShell (PSReadLine, `ConsoleHost_history.txt`), where it stays after the window is closed, unprotected,
and in a backup of the profile; and while a program runs, its arguments are visible to the other users of the machine. The
steps below therefore never type a password. The Neon CLI prints the connection string, and the lines below take it into
variables without showing it; the history keeps only the lines themselves, which hold no secret. Where a password has to be
typed (a Postgres that is not on Neon), it goes into a prompt that is not recorded.

The steps:

1. Make an empty target that is not production: a new empty database on a check branch (section 1 above), or in a new Neon
   project. With the Neon CLI:

   ```
   neon branches create --project-id <project id> --name <check branch> --parent main --schema-only --expires-at <ISO time> --no-secrets
   neon databases create --project-id <project id> --branch <check branch> --name restore_check
   ```

   The database is empty on purpose: `pg_restore` makes the tables itself. For a dump, the check branch needs none of
   production's own data, so `--schema-only` makes it without copying any; `--expires-at` (two hours ahead, say) deletes it
   by itself if a drill is interrupted; and `--no-secrets` matters, because `neon branches create` prints the connection
   credentials by default. A branch is made with the roles of production: assume they have production's passwords, and
   treat its connection string as production's.
2. Put the connection of that database in the environment of this one terminal window. The direct connection string of the
   empty database holds the host, the role, the password and the database name. It is a secret: it goes into variables in
   memory (never into a command you type, a file in the repository, a chat, an issue or a pull request).

   In bash or zsh:

   ```
   url=$(neon connection-string <check branch> --project-id <project id> --database-name restore_check)
   rest=${url#*://}; auth=${rest%%@*}; hostdb=${rest#*@}
   export PGUSER=${auth%%:*} PGPASSWORD=${auth#*:} PGHOST=${hostdb%%/*} PGPORT=5432 PGSSLMODE=require
   unset url rest auth hostdb
   ```

   In PowerShell (`neon.cmd` and not `neon`: the `.ps1` shim that npm makes can be blocked by the execution policy):

   ```
   $url = neon.cmd connection-string <check branch> --project-id <project id> --database-name restore_check
   $u = [Uri]$url
   $login = $u.UserInfo.Split(':', 2)
   $env:PGUSER = [Uri]::UnescapeDataString($login[0])
   $env:PGPASSWORD = [Uri]::UnescapeDataString($login[1])
   $env:PGHOST = $u.Host; $env:PGPORT = '5432'; $env:PGSSLMODE = 'require'
   Remove-Variable url, u, login
   ```

   A generated Neon password is made of letters and digits, so the bash lines need no decoding (the PowerShell lines decode it
   anyway, which does no harm). If you must type a password (a Postgres that is not on Neon), set the other variables with ordinary commands, they
   are not secrets (`PGHOST`, `PGPORT`, `PGUSER`, `PGSSLMODE`), and take the password at a prompt that is not recorded: in
   bash `read -rs -p 'Password: ' PGPASSWORD; export PGPASSWORD` (in zsh `read -rs 'PGPASSWORD?Password: '; export PGPASSWORD`),
   in PowerShell `$env:PGPASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Password')).Password`.
   The secure string is turned into text only in memory, for the variable.
3. Decrypt the dump into a new folder of its own, with the private key from the password manager. The folder is also the
   GnuPG home of the key (never your own keyring), and it goes, with the key and the plaintext, when the restore is done. It
   is made fresh, with a name nobody can guess, as in [Encrypted backups](#encrypted-backups) ("A new folder for gpg"). In
   the PowerShell window of step 2 (`<file>` is the `.dump.gpg` to restore):

   ```
   $ErrorActionPreference = 'Stop'
   $gpg = 'C:\Program Files\Git\usr\bin\gpg.exe'
   Set-Location $env:LOCALAPPDATA
   $h = 'bqr-r-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
   New-Item -ItemType Directory $h -ErrorAction Stop | Out-Null
   if (Get-ChildItem -Force $h) { throw 'the new folder is not empty: stop' }
   Copy-Item '<file>' "$h\backup.dump.gpg"
   $h
   ```

   The last line prints the name of the folder (in `$env:LOCALAPPDATA`). Save the private key file of the password manager
   (`backup-private-key.asc`) into that folder as `key.asc`, then:

   ```
   & $gpg --homedir $h --no-options --batch --import "$h\key.asc"
   & $gpg --homedir $h --no-options --batch --output "$h\backup.dump" --decrypt "$h\backup.dump.gpg"
   ```

   `$h\backup.dump` is the plaintext: the `<file>` of the next step. On Linux the same, with `gpg` and a folder made with
   `mktemp -d` (which makes a new folder with a name nobody can guess, owner-only).
4. Restore the dump into it with the same version of the tools (18 or newer), giving `pg_restore` only the name of the
   database (this is how the drill below ran, and it keeps the password out of the arguments of the program):

   ```
   pg_restore --no-owner --no-privileges --exit-on-error --dbname restore_check <file>
   ```

   Then delete the plaintext and the key at once, whatever the restore did:

   ```
   & 'C:\Program Files\Git\usr\bin\gpgconf.exe' --homedir $h --kill all
   Remove-Item -Recurse -Force $h
   ```

   Close the window afterwards: the variables go with it. `--exit-on-error` stops at the first error instead of leaving a half
   restored copy. `--no-owner` and `--no-privileges` make the tables belong to the role you connect with. `--dbname` is
   required: without it `pg_restore` prints the SQL to the screen and restores nothing. When all is well it prints nothing and
   exits with 0 (the drill below took about 16 seconds for a small database, most of it the network). Do not pass the whole
   connection string to `--dbname`: it would be a command with the password in it, in the history and in the arguments.

   Then put back the app's roles and grants, as the same role, in the same window. First ask whether the dump has the
   function that does it (migration 016; a dump made before 016 reached production does not):

   ```
   psql --dbname restore_check --command "select to_regprocedure('ensure_runtime_roles()') is not null as has_function;"
   ```

   - `has_function` is `t`: run it.

     ```
     psql --dbname restore_check --command "select ensure_runtime_roles();"
     ```

     `--no-privileges` leaves out every grant, and roles belong to the Neon project, not to the dump. The function makes the
     roles `app_runtime` and `backup_reader` where they are missing and grants again what the table `runtime_grants` lists.
   - `has_function` is `f`: the dump is older than 016, so it has neither the function nor `runtime_grants`, and the command
     above would fail. Run nothing here. A copy that will serve gets them from the migrations of its next production
     deployment, which apply 016 and everything after it (`deploy-and-rollback.md`); a copy that is only checked needs none.

   A copy that will serve with `DATABASE_URL_RUNTIME` set (the app as a login of its own, [install.md](../install.md),
   section 3.9) needs that login too, made once the grants are there (after the function above, or after that deployment
   for an older dump): make it in the Neon SQL Editor with `create role app_login login password '<new password>' in role
   app_runtime` (never with the console's "Add role", which gives the role `neon_superuser`), delete that statement from the
   editor's History right after Run ([secrets.md](secrets.md), "A password in the Neon SQL Editor"), and point
   `DATABASE_URL_RUNTIME` of the deployment at it. Until then, leave `DATABASE_URL_RUNTIME` unset on that deployment: without
   it the app connects with `DATABASE_URL`, as the owner.
5. Check the copy with the queries of step 2 above (the counts of `scans`, `points` and `providers`, and `max(received_at)` of
   `scans`, which tells you how far the dump goes). Compare them with what you expect and with production now. The copy
   carries the marker of `public.environment_marker` with it (`production` for a dump of production), so the local tools of
   this repository refuse to run against a copy of production, on purpose.
6. Only then recover: copy the rows that are missing from the checked copy into production (step 3 above, "Copy rows back").
   Never restore a dump over production without first restoring it to a separate database and checking it (steps 1 to 5):
   a restore replaces data, and the wrong dump cannot be undone.
7. Delete the check database when you are done (it holds personal data):
   `neon databases delete restore_check --project-id <project id> --branch <check branch>`, and the check branch or project
   with it.

**How to set the task on Windows.** Use Task Scheduler. It runs only when the user is signed in, so no password is stored.
With PowerShell (the placeholders are `<repo>` for the folder of this repository, `<out dir>` for the backup folder,
`<project id>` for the Neon project id, `<role>` for the Neon role (see the Neon CLI above), `<owner>/<repo-name>` for the GitHub repository, and `<fingerprint>` for the 40
characters of the backup key, see [Encrypted backups](#encrypted-backups); `where node` prints the path of `node.exe`):

```
$action = New-ScheduledTaskAction -Execute '<path of node.exe>' -WorkingDirectory '<repo>' -Argument 'scripts\backup-db.mjs --out "<out dir>" --encrypt-to "<out dir>\backup-public-key.asc" --encrypt-fingerprint <fingerprint> --neon-project <project id> --neon-role <role> --report-issue <owner>/<repo-name>'
$trigger = New-ScheduledTaskTrigger -Daily -At 3am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'Building QR daily backup' -Action $action -Trigger $trigger -Settings $settings
```

`-StartWhenAvailable` is "Run task as soon as possible after a scheduled start is missed", so a computer that was off at 03:00
makes the backup when it is next on. A laptop that sleeps or hibernates in the middle of a run (a missed start can begin in
the few seconds before a hibernate) goes on with the run when it wakes: the time limit of each step counts only the time that
the computer is awake. The network can take some seconds more to come back after a wake, so when the Neon CLI or `pg_dump`
cannot reach it at all (a name that does not resolve, a connection that does not open), the run tries again after 30 seconds
and once more after 60, and `backup.log` says `warning=retried-after-network-error`; an answer of a server (a refused key or
password, a project that does not exist) is never tried again, and a network that stays down fails the run as before. Without
`-User` and `-Password` the task runs as the signed-in user, only while that user
is signed in. In the Task Scheduler window the same settings are on the **Settings** tab and under **Security options**
("Run only when user is logged on"). Run the task once by hand from the window and read `backup.log` before you rely on it.
If the run is refused because another account can change the backup folder or a folder above it (the first item of "Who can
read them"), the backup folder must move into your own profile. Nothing about `TEMP` is needed.

**Under an account of its own.** The task above runs as the person who signs in, so what that account holds (a Neon CLI
signed in to production, the backup folder) is in the reach of every program it runs, an agent's session included. The
first installation runs the backup under a standard local Windows account of its own instead (ADR 0008, Addendum
15/12/2026): a task that runs as that account whether or not it is signed in; its own clone of the repository, in a folder
that only it and the administrators can open; a launcher that reads three files that only it and the administrators
can read (the direct connection string of a login that is a member of `backup_reader`, which reads every table and writes
none, the heartbeat address and an issue token) into the run's environment, and starts the same command with `BACKUP_DATABASE_URL` in place of
`--neon-project` and `--neon-role`; and a backup folder that the account writes and the owner can read, because a dump is
encrypted and only the owner's private key opens it. The owner's own Neon CLI then needs no access to production at all.
Its clone does not update itself: when `scripts/backup-db.mjs` or a file that it imports changes, the clone is updated as
that account. Never run `git pull` there from an administrator's window: git would read a configuration that the account
can change, with an administrator's rights. In the first installation the launcher updates the clone when an administrator
asks for it, in a Command Prompt opened with "Run as administrator":

```bat
mkdir C:\bqr-backup\update-code-next-run && schtasks /Run /TN "building-qr daily backup (bqr-backup)"
```

Then the last line of `C:\bqr-backup-dumps\code-update.log` says `ok:` and the commit that the clone is at, which is the
newest one on `master`. A line with `failed:` or `refused:` says why the clone did not move; the backup runs either way,
with the code that the clone holds. When `mkdir` says that the folder is there already, an earlier request is still
waiting: run only the `schtasks` part.

**On Linux** a cron line does the same (`crontab -e`). Cron has a short `PATH`, so use full paths, or set `PATH` at
the top of the crontab so that `node`, `neon`, `pg_dump` and `gh` are found:

```
0 3 * * * cd <repo> && node scripts/backup-db.mjs --out "<out dir>" --encrypt-to "<out dir>/backup-public-key.asc" --encrypt-fingerprint <fingerprint> --neon-project <project id> --neon-role <role> --report-issue <owner>/<repo-name>
```

Keep the backup folder somewhere that is itself protected (a disk with encryption, and a copy on another disk that you control
if you want to survive the loss of this one): the dumps are as sensitive as the database.

## Encrypted backups

A dump holds personal data, and every program that runs under the owner's account can read the owner's files, a coding agent
included. So the backup keeps a dump only as ciphertext for the owner's public key, and the private key that opens it is never
on the computer: it is in the owner's password manager, and it comes out only for a restore (step 3 of "How to restore from a
dump" above), into a folder that is deleted right after.

**What the script does.**

- `--encrypt-to <file>` (the public key file) and `--encrypt-fingerprint <40 hex characters>` (its fingerprint, without
  spaces) are required. Without them the command line is refused, and nothing is asked for or dumped.
- Before it asks for the connection string, it reads the key file once into its private work directory and runs
  `gpg --show-keys` on that copy: the copy must hold exactly one key, a public one, whose fingerprint is the one given. A key
  file that was replaced (another key, two keys, a private key, something that is not a key) stops the run, with a line in
  `backup.log`, an issue with `--report-issue` and a `/fail` heartbeat. The fingerprint is what makes a swapped key file
  harmless; it does not protect against a change of the task itself, so keep the command line of the task out of reach.
- After the three checks of "What runs", gpg encrypts the dump to that same copy (`--recipient-file`, which takes a file
  "containing exactly one key" and "assumes that the key in this file is fully valid", GnuPG manual, "Key related options",
  read on 22/10/2026). The dump is compressed already, so gpg does not compress it again (`--compress-algo none`).
- gpg runs with the work directory as its home (`--homedir .`, `--no-options`, `--no-autostart`): your own keyring, settings
  and agent are never read or changed, and no agent is started.
- The plaintext is only in the work directory. It is deleted as soon as gpg exits, whatever gpg did, and again with the work
  directory at the end. If it cannot be deleted, a backup that had worked is reported as failed (`the plaintext dump could not
  be deleted ...`), so that somebody looks. Only when gpg exits with 0 and its file is not empty is the encrypted file renamed
  into the backup folder, and only then is the run `ok` and the heartbeat pinged without `/fail`. A run that is killed (a power
  cut) can leave a plaintext in its work directory: the next run removes work folders that are older than 24 hours (see "Who
  can read them").

**A new folder for gpg.** Every snippet below that gives gpg a home (and every one above, in "How to restore from a dump")
makes a NEW folder for it, with a name nobody can guess, and stops when it cannot: `New-Item` refuses a name that exists
already, `-ErrorAction Stop` and `$ErrorActionPreference = 'Stop'` end the snippet there, before gpg runs, and the folder
must be empty right after it is made. Every gpg call gets `--no-options`, so no `gpg.conf` is read even if one appears. A
folder with a fixed name, or one that is there already, could hold a `gpg.conf` of somebody else that makes gpg start a
program of theirs as you. The folder is in `$env:LOCALAPPDATA` (your own profile; the one that encrypts the old dumps, which
needs no agent, is in the backup folder), and its name is given to gpg relative to it: the gpg of Git for Windows takes no `C:\...` path for its home, and its agent needs a short path. The name is
`bqr-`, a letter, and 12 characters of a new GUID (`[guid]::NewGuid()`): Windows PowerShell 5.1 runs on the .NET
Framework, which has no `[System.IO.Directory]::CreateTempSubdirectory` (.NET 7 and later). A file that a snippet writes
(a key file, a decrypted dump) goes into that folder, never under a fixed name. Run the lines of one snippet, and the ones
after it that use `$h`, in the same PowerShell window. No line passes an empty argument (`''`), because Windows
PowerShell 5.1 drops one before gpg sees it: `--passphrase=` is one argument.

**Make the key pair, once.** On Windows, in PowerShell, with the gpg of Git for Windows, in a new folder (above), never in
your own keyring:

1. Make the key pair and read its fingerprint:

   ```
   $ErrorActionPreference = 'Stop'
   $gpg = 'C:\Program Files\Git\usr\bin\gpg.exe'
   Set-Location $env:LOCALAPPDATA
   $h = 'bqr-k-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
   New-Item -ItemType Directory $h -ErrorAction Stop | Out-Null
   if (Get-ChildItem -Force $h) { throw 'the new folder is not empty: stop' }
   & $gpg --homedir $h --no-options --batch --pinentry-mode loopback --passphrase= --quick-generate-key 'Building QR backups' default default never
   & $gpg --homedir $h --no-options --batch --with-colons --list-keys | Select-String '^fpr:' | Select-Object -First 1
   ```

   The 40 characters between the colons of that `fpr` line are the fingerprint (`<fingerprint>` below).
2. Put the public key file next to the backups:

   ```
   & $gpg --homedir $h --no-options --batch --armor --output "$h\bqr-public.asc" --export <fingerprint>
   Move-Item "$h\bqr-public.asc" '<out dir>\backup-public-key.asc'
   ```

3. Put the private key in the password manager, and nowhere else:

   ```
   & $gpg --homedir $h --no-options --batch --armor --output "$h\backup-private-key.asc" --export-secret-keys <fingerprint>
   $h
   ```

   Attach `backup-private-key.asc` from that folder (its name is what the last line printed, in `$env:LOCALAPPDATA`) as a file to a new entry of the password manager ("Building QR
   backup private key", with the fingerprint in the same entry). If the password manager takes no files, open the file in
   Notepad and copy its whole text into a secure note; then clear the clipboard history too (Win+V, Clear all), because
   Windows keeps what was copied there, and turn off its sync if it is on.
4. Delete the key pair from the disk:

   ```
   & 'C:\Program Files\Git\usr\bin\gpgconf.exe' --homedir $h --kill all
   Remove-Item -Recurse -Force $h
   ```

5. Add `--encrypt-to` and `--encrypt-fingerprint` to the task ("How to set the task on Windows" above), run it once by hand,
   and check that the folder got a `.dump.gpg` and no new `.dump`. Then restore that file once (steps 1 to 5 of "How to
   restore from a dump"), before you rely on it, and before any old plaintext dump is deleted.

The key has no passphrase on purpose: the password manager is what protects it, and a restore in a hurry should not wait for a
second secret. It does not expire (`never`), so the daily backup does not stop one day on an expired key. On Linux the steps
are the same with `gpg` and `gpgconf` from `PATH`, in a folder made with `mktemp -d` (new, owner-only, a name nobody can
guess), and `--no-options` on every gpg call.

**The plaintext dumps of before.** The script never counts, rotates or deletes a `.dump`. After the restore of step 5 above
has worked, encrypt the old ones with the same key, in the backup folder (which holds `backup-public-key.asc`). First check
the key file:

```
$ErrorActionPreference = 'Stop'
$gpg = 'C:\Program Files\Git\usr\bin\gpg.exe'
Set-Location '<out dir>'
$e = 'bqr-e-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
New-Item -ItemType Directory $e -ErrorAction Stop | Out-Null
if (Get-ChildItem -Force $e) { throw 'the new folder is not empty: stop' }
& $gpg --homedir $e --batch --no-options --no-autostart --with-colons --show-keys backup-public-key.asc | Select-String '^fpr:' | Select-Object -First 1
```

The `fpr` line must hold the fingerprint of the password manager; if it does not, stop there. Then encrypt each one (a file
that gpg could not finish is removed again, and its name is printed):

```
Get-ChildItem | Where-Object { $_.Name -match '^building-qr-\d{8}T\d{4}Z\.dump$' } | ForEach-Object { & $gpg --homedir $e --batch --no-options --no-autostart --compress-algo none --recipient-file backup-public-key.asc --output "$($_.Name).gpg" --encrypt $_.Name; if ($LASTEXITCODE) { Remove-Item -ErrorAction SilentlyContinue "$($_.Name).gpg"; "not encrypted: $($_.Name)" } }
Remove-Item -Recurse -Force $e
```

A plaintext dump is deleted only when its encrypted copy gives the same bytes back. The private key goes into a new folder
for these lines only, and the decrypted copy of each dump goes into the same folder:

```
$ErrorActionPreference = 'Stop'
Set-Location $env:LOCALAPPDATA
$h = 'bqr-c-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
New-Item -ItemType Directory $h -ErrorAction Stop | Out-Null
if (Get-ChildItem -Force $h) { throw 'the new folder is not empty: stop' }
$h
```

Save the private key file of the password manager into that folder (the name that the last line printed, in
`$env:LOCALAPPDATA`) as `key.asc`, then:

```
& $gpg --homedir $h --no-options --batch --import "$h\key.asc"
$copy = Join-Path (Join-Path $env:LOCALAPPDATA $h) 'check.dump'
Get-ChildItem '<out dir>' | Where-Object { $_.Name -match '^building-qr-\d{8}T\d{4}Z\.dump$' -and (Test-Path "$($_.FullName).gpg") } | ForEach-Object { & $gpg --homedir $h --no-options --batch --yes --output $copy --decrypt "$($_.FullName).gpg"; if ($LASTEXITCODE -eq 0 -and (Get-FileHash $copy).Hash -eq (Get-FileHash $_.FullName).Hash) { Remove-Item $_.FullName } else { "kept: $($_.Name)" }; Remove-Item -ErrorAction SilentlyContinue $copy }
& 'C:\Program Files\Git\usr\bin\gpgconf.exe' --homedir $h --kill all
Remove-Item -Recurse -Force $h
```

A cut or damaged `.gpg` does not decrypt (gpg exits with an error), so its plaintext is kept and named. An encrypted old dump
has the name of a backup, so from then on it counts for `--keep` like any other: the next run keeps the newest ones and
deletes the rest, as `docs/privacy.md` says.

## Drill log

A restore that was never tried is a hope, not a plan. Repeat the drill every few months, and after any change to the
database setup (a new Neon project, plan or region, or a change of the production branch). Add one entry here each time,
with no connection string, project id or personal data in it. The entries below are the first installation's own record: a
copy keeps its own drill log here, or removes them.

- `03/10/2026`: restore drill on the production project with the Neon CLI. A branch of production as of one hour earlier
  (`neon branches create --project-id <id> --name restore-drill-<date> --parent <ISO timestamp> --expires-at <ISO timestamp> --no-secrets`)
  was created in 2.5 s, and its data was readable after 10 s. The whole drill, including deleting the branch, took 15 s.
  The row counts of the main tables on the branch equal production's. The marker said production and the newest migration
  was 005.
- `03/10/2026`: restore from a daily dump into an empty database, on the non-production project only. A fresh dump from
  `npm run db:backup` was restored with `pg_restore --no-owner --no-privileges --exit-on-error` (the connection in `PG...`
  variables) into a new empty database made with `neon databases create`: 12 tables, counts equal, no error, restore took
  15.5 s. That database holds almost no rows (only `schema_migrations` and `environment_marker`), so the drill was repeated
  with a scratch source database with sample rows (fake data, 1500 scans): 12 tables, counts and a content hash of every
  table equal, sequences, both triggers and the view equal, the append-only trigger still refused an edit of a scan, restore
  took 16.2 s. All scratch databases and files were deleted afterwards. The steps worked as written; the runbook now names
  `--exit-on-error`, the `PG...` form and the Neon CLI commands that the drill used. Still to do: a drill with a dump of
  production, onto a check branch.
- `13/10/2026`: the first restore of a dump of production. The newest daily dump, made that day by the scheduled task,
  was restored on the owner's computer only, into a throwaway database of a local PostgreSQL 18.6 (127.0.0.1), with the
  command of step 3 (`pg_restore --no-owner --no-privileges --exit-on-error`): no error, 0.5 s. Production was not
  contacted. All 26 tables (the app's 17 and the 9 of Neon Auth) have the row counts of the dump's own data blocks (138
  rows in all); the newest migration is 014; the copy carries the `production` marker, so the repository's tools refuse
  it; the six append-only triggers are there, and a delete from `audit_log` and a truncate of `scans` were refused. The
  database was dropped afterwards. This proves that the dumps restore; a restore onto a Neon branch of production is still
  to be tried (the drill of 03/10/2026 made a database on Neon, on the non-production project). Found on the way: no dump
  had been made from 05/10 to 13/10, because the scheduled task started during the laptop's short standby wakes and was
  killed by its one-hour limit. The task now waits for a network and also runs after an unlock, and the owner's phone gets
  a push when the backup's healthchecks.io check goes down.
- `14/10/2026`: the first restore of a dump of production onto a Neon branch of production. A check branch of the
  production project (`--schema-only`, so no copy of production's data; `--expires-at` two hours ahead; `--no-secrets`),
  an empty database `restore_check` on it, and the newest daily dump restored there with the command of step 3, the
  connection taken into variables as step 2 writes it (nothing printed). `pg_restore` exited 0 in 46 s (the network from
  the owner's computer; the local drill took 0.5 s); all 26 tables have the row counts of the dump's own data (150 rows in
  all); the newest migration is the repository's (014); the copy carries the `production` marker; the six append-only
  triggers are there, and a delete from `audit_log` and a truncate of `scans` were refused. The branch was deleted at the
  end and only `main` was left. Found on the way: `neon branches create` prints the connection credentials unless it is
  given `--no-secrets`, and `--schema-only` makes a check branch without production's data; step 1 above now says both.
  The drill is repeatable with the owner's script `restore-drill-neon.sh <dump>` (kept outside the repository).
- `22/10/2026`: the first restore of an encrypted dump, on a local PostgreSQL 18 only (127.0.0.1), with a test key pair made
  for the drill and fake data; production and the owner's backup folder were not touched. A throwaway source database was
  migrated (17 tables), given fake rows (5 providers, 4 points, 20,000 scans) and the marker `production` (the backup keeps
  only a dump of a database that says so). The real `scripts/backup-db.mjs`, with `--encrypt-to` and
  `--encrypt-fingerprint`, made `building-qr-<time>.dump.gpg` (640.1 KB) in 1.1 s, dump, three checks and encryption
  together, and left no `.dump` in the folder; the kept file is not a plain dump (it does not start with `PGDMP`). It was
  decrypted with the private key into a temporary folder (0.08 s) and restored into an empty database with the command of
  step 4 (0.27 s), and the plaintext was deleted right after. All 17 tables have the row counts and a content hash of the
  source (20,026 rows), and the copy carries the `production` marker. The databases, the key pair and the folders were
  deleted at the end. Still to do: the same with the real key pair and a dump of production, before the plaintext dumps of
  before are deleted ("The plaintext dumps of before" above).
- `22/10/2026`: the condition of step 4 ("Daily backups"), on a local PostgreSQL 18 (127.0.0.1) only, with no data of
  production and no dump of it. Two empty source databases, one migrated up to 015 (a dump older than 016) and one up to
  016, were dumped with `pg_dump -Fc` and restored with the command of step 4 (exit 0 both). On the older one the check said
  `has_function` `f`, and `select ensure_runtime_roles();` failed (exit 1), as the step warns; the migrations that a
  deployment runs then applied 016, after which `app_runtime` could insert into `audit_log` and not delete from it. On the
  newer one the check said `t`, the function exited 0, and the grants were the same. All four databases were dropped.
- `24/10/2026`: the first restore with the real key pair and a dump of production, on a local PostgreSQL 18.6 (127.0.0.1)
  only; production was not contacted. The private key came out of the password manager into a new folder in the owner's
  profile with an access list for the owner alone (not in `$env:LOCALAPPDATA`: a program that the Claude desktop app
  starts sees a virtual copy of that folder, so the password manager and the agent would not find the same files). The
  newest daily `.dump.gpg` was decrypted there (0.07 s) and restored into an empty database with the command of step 4
  (exit 0, 0.3 s). All 27 tables have the row counts of the dump's own data (261 rows in all); the newest migration is 017;
  the copy carries the `production` marker; `has_function` said `t` and `ensure_runtime_roles()` exited 0 (20 rows in
  `runtime_grants`); the six append-only triggers are there, and a delete from `audit_log` and a truncate of `scans` were
  refused. The database and the plaintext were deleted. Then the 61 plaintext dumps of before (04/10 to 22/10/2026) were
  encrypted to the same public key as "The plaintext dumps of before" writes, each `.dump.gpg` was decrypted again and
  compared byte for byte with its plaintext (61 of 61 the same), and only then was each plaintext deleted. The folder with
  the private key was deleted at the end. The task keeps the newest 30 (`--keep 30`), so its next run removes the oldest
  encrypted ones.
