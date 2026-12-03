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

| Query name         | Looks for | What it reads                                              | Pass                   | Fail                        |
| ------------------ | --------- | ---------------------------------------------------------- | ---------------------- | --------------------------- |
| `operation-health` | harm      | Runs and failures of one operation                         | `<e.g. failures ≤ 1%>` | `<e.g. > 1%>`               |
| `operation-effect` | effect    | Its failure rate since the release vs the same span before | `<e.g. the rate fell>` | no better                   |
| `operation-usage`  | usage     | Runs and distinct users since the release                  | `<e.g. ≥ N users>`     | fewer: used less than hoped |
| `<YOUR QUERY>`     | `<...>`   | `<...>`                                                    | `<...>`                | `<...>`                     |

Queries live in `scripts/reading.mjs` (`QUERIES`); the telemetry source is its `runQuery()`.
Until `runQuery()` is edited every reading is `unknown` with `seen` 0, and says so.

Where the telemetry is: `<YOUR WORKSPACE / DASHBOARD / HOW TO SIGN IN — never write a secret here>`.

## 1. Find the `watch` items

- **As a LubbDubb worker:** your brief carries the items. Read only those.
- **Hands-on:** read the plan from `<TEAM CHOICE: the pull request description / docs/proof/<ticket>.json>`.

`--since` is when the change reached that item's environment: `<HOW TO FIND THE RELEASE TIME>`.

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

From the item and what you saw: a busy path that is fine, in `<1 hour>`; a path not yet seen, when
it next usually runs (a nightly job: after tonight's run); a failure, `<15 minutes>` to confirm it.
Say "no further reading" when the item has passed with `seenWhen` met.

## 4. Report

**As a LubbDubb worker:** call `evidence_record` once per item, with `item` (its `id`), `verdict`,
`seen`, `summary`, `detail` (the script's JSON output verbatim; never empty) and `environment` where
there is more than one. End with one line per item and when to read next.

**Hands-on:** print a table — item, verdict, seen, summary, next reading — and offer to post it to
`<WHERE THE TEAM KEEPS RESULTS, e.g. a comment on the work item>`. From a scheduled task, post it
without asking.
