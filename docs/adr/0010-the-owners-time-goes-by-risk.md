# 0010: What a pull request needs from the owner follows its risk

Status: Accepted

Date: 26/12/2026

## Context

Every pull request waited for the owner to read it, mark it ready and merge it. A reading of all the merged pull requests on
26/12/2026 found a median of one to two minutes from all clear to the merge, and no record of a mistake that the owner's
reading of code caught. So the clicks cost attention, and the reading gave little. The chats of the desktop app were not in
reach of that reading, so this is "no record", not "never".

## Decision

- **Level 1, low:** no click. The auto-merge workflow merges its own class when it is clean, as before.
- **Level 2, medium:** one click, on a proof that needs no reading of code.
- **Level 3, high:** the owner decides one question, with the old text and the new, in 15 lines at most.
- `scripts/check-risk.mjs` sets the level from the changed files, never the writer. It holds the list of what needs the owner:
  the rules, the gates, the database, who gets in, what is deleted, what goes out, privacy, and what old phones hold. A new
  file of the server, the shared code or the database is on it too. A file on no list is level 2.
- An agent opens its pull request ready for review at every level, so that Codex starts at once.

## Consequences

Good:

- Of the 104 pull requests of the owner merged since 19/10/2026, 38 would have asked a question, 57 one click and 9 nothing.
  The list was tuned on the same history that measures it.

Bad:

- At level 2 the owner does not read code, server code that is not on the list included. CI and the Codex review stand in.
- Nothing makes a merge wait for the Codex review yet (ADR 0003), so a finding can still arrive after the owner's click.
- The script reads paths. It does not see that a screen shows something new, and nothing forces an agent to run it.

What stands: only the owner or the auto-merge workflow merges, and Codex reviews what Claude wrote (ADR 0003). The agent loop
still opens no pull request (ADR 0006).

## Alternatives considered

- **Every file on no list is level 3.** Tried first: on the same history it asked for the owner on 4 of 5.
- **The writer says the level.** The one who wants the merge would decide how closely it is looked at.
- **Moving the work to cloud sessions.** Tried on 25-26/12/2026 and undone: the project's hooks and deny rules do not run there.
