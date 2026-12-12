---
name: watch-release
description: Take one telemetry reading for a released change of this product — run each `watch` item of the goal's proof plan, judge it against what normal looks like, and say when to read next. Use after a release, when asked to "watch" or "check how the release is doing", from a scheduled task, or when a LubbDubb brief names this skill.
argument-hint: '<ticket> [item]'
---

# Watching a release

One invocation is one reading. Do not wait, poll or loop: the supervisor's timer, or a scheduled
task, decides when the next reading happens.

## What we read

Read for good and for use, not only for harm: a release with no errors that changed nothing, or
that nobody uses, is not landing well.

| Query name      | Looks for | What it reads                                                     | Pass                         | Fail                          |
| --------------- | --------- | ----------------------------------------------------------------- | ---------------------------- | ----------------------------- |
| `action-health` | harm      | Decisions of one action type, and how many were rejected          | rejected ≤ 5%                | more                          |
| `errors`        | harm      | Errors logged whose message contains a text, over the pulses run  | none                         | any                           |
| `tool-usage`    | usage     | Calls agents made to one tool, distinct agents, and refusals      | ≥ `expect` calls, ≤ 10% refused | fewer: used less than hoped |

Queries live in `scripts/reading.mjs` (`QUERIES`); `runQuery()` reads them from the instance's own
database, read-only.

Where the telemetry is: the operator's instance's SQLite file, `.lubbdubb/lubbdubb-v2.sqlite` under
the folder it runs in, or the path in its `LUBBDUBB_DB`. Run the script from that folder, or set
`LUBBDUBB_DB`. It needs no sign-in, only that file.

## 1. Find the `watch` items

- **As a LubbDubb worker:** your brief carries the items. Read only those.
- **Hands-on:** read the plan from the pull request description's "Proof plan" section.

`--since` is when the change reached the instance: the time its checkout moved to the merge commit,
`git -C <instance folder> reflog --date=iso`, if it restarted then. Otherwise the restart after it.

## 2. Take the reading

```sh
node .claude/skills/watch-release/scripts/reading.mjs <query> --since <RELEASE TIME> [--param name=value]
```

It prints one JSON object and exits 0: `verdict` (`pass`, `fail`, `unknown`), `seen` (how many times
the changed path ran), `summary`, `rows`. A non-zero exit means the script itself failed: the item is
`unknown`, with the output as the detail.

- Judge against the item's `passWhen` and `seenWhen`.
- **`seen` 0 is never a pass.** The path did not run, so nothing is known. Say so.
- A `fail` is reported as it is. Do not take a second reading to talk it away.
- A `usage` reading that fails means the change is used less than hoped, not that it is broken.
  Report the numbers: they are how the team learns whether what it ships is popular.

## 3. Say when to read next

From the item and what you saw: a busy path that is fine, in 1 hour; a path not yet seen, when it
next usually runs (a pulse decides every 30 seconds while busy, every 5 minutes while idle; a
nightly job: after tonight's run); a failure, 15 minutes to confirm it.
Say "no further reading" when the item has passed with `seenWhen` met.

## 4. Report

**As a LubbDubb worker:** call `evidence_record` once per item, with `item` (its `id`), `verdict`,
`seen`, `summary`, `detail` (the script's JSON output verbatim; never empty) and `environment` where
there is more than one. End with one line per item and when to read next.

**Hands-on:** print a table — item, verdict, seen, summary, next reading — and offer to post it as a
comment on the goal's issue. From a scheduled task, post it
without asking.
