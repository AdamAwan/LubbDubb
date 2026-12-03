# Project skills: a starting set

Eight Claude Code skills and three example scripts that say how to prove a change to **your product**
works, on its branch before merge and after it is released, which signals the work is weighed by, how to order the work, and how the daily standup update reads. They live in your product's repository, not in LubbDubb, so a LubbDubb
supervisor and an engineer working by hand in Claude Code use the same ones. The specification is
[07 — Project knowledge](../spec/07-project-knowledge.md).

| Folder                 | Skill               | What it is                                                          |
| ---------------------- | ------------------- | ------------------------------------------------------------------- |
| `lubbdubb-supervisor/` | read by supervisors | Your team's policy for supervisors: what to decide, what to ask.    |
| `lubbdubb-signals/`    | read by signals     | Your signals: where each is, how long it stays fresh, what to keep. |
| `lubbdubb-priorities/` | read by priorities  | How much each signal counts when ordering work.                     |
| `lubbdubb-standup/`    | read by standup     | The style and content of the daily standup update.                  |
| `proof-plan/`          | `/proof-plan`       | How to write a goal's proof plan.                                   |
| `test-local/`          | `/test-local`       | How to test a branch locally; `scripts/record.mjs` records video.   |
| `test-release/`        | `/test-release`     | How to test a release; `scripts/smoke.mjs` is an example check.     |
| `watch-release/`       | `/watch-release`    | One telemetry reading; `scripts/reading.mjs` is an example query.   |

## Install

1. Copy the eight folders into your product repository's `.claude/skills/`.
2. Commit them. Everyone who opens the repository in Claude Code now has them.

The scripts need Node 18 or later and nothing else, so they run on Windows, macOS and Linux.
`record.mjs` also needs Playwright in your project (`npm i -D playwright`) to drive a browser.

## Edit first

Every placeholder is written `<LIKE THIS>`. Search for `<` and replace each one, in this order:

1. `test-local/SKILL.md` — how your app installs and starts, the variable it reads its port from.
2. `test-release/SKILL.md` — your environments, how to sign in, how to tell what is deployed.
3. `watch-release/scripts/reading.mjs` — `runQuery()` (your telemetry source; a commented Azure
   Monitor / Log Analytics example is in the file) and `QUERIES`. Then the table in
   `watch-release/SKILL.md`.
4. `proof-plan/SKILL.md` — where a hands-on engineer writes the plan (the `TEAM CHOICE`).
5. `lubbdubb-supervisor/SKILL.md` — your policy. Only LubbDubb reads it.
6. `lubbdubb-signals/SKILL.md` — your signals, where each is and how long it stays fresh. Only LubbDubb reads it.
7. `lubbdubb-priorities/SKILL.md` — how much each signal counts. Only LubbDubb reads it.
8. `lubbdubb-standup/SKILL.md` — how your team's standup update reads. Only LubbDubb reads it.

Write no secret in any of them. Name where a credential comes from instead.

## Two ways they are used

- **By LubbDubb.** A goal's supervisor runs in your repository's root, so Claude Code loads these
  skills. It follows `lubbdubb-supervisor`, writes a proof plan with `proof-plan`, and dispatches
  workers whose brief names `test-local` (before merge), `test-release` or `watch-release`. A worker records each result with
  `evidence_record`.
- **By hand.** An engineer runs `/proof-plan`, `/test-local`, `/test-release` and `/watch-release` in
  Claude Code.

## The script contract

A check script prints **one JSON object** and exits 0:

```json
{ "verdict": "pass", "seen": 4, "summary": "0 export errors, export ran 4 times", "rows": [] }
```

| Field     | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `verdict` | `pass`, `fail` or `unknown`. `unknown` when the script could not tell.     |
| `seen`    | How many times the changed path was observed running. `0` when it was not. |
| `summary` | One line a person can read.                                                |
| `rows`    | The raw rows the verdict rests on.                                         |

A script never says `pass` with `seen` 0. A non-zero exit means the script itself failed, and is
recorded as `unknown` with its output. Scripts run with no agent at all, from a pipeline or by hand.

## Hands-on, without LubbDubb

After a deploy, open the repository in Claude Code and run `/test-release <ticket>`. For a reading,
run `/watch-release <ticket>`.

To repeat the watch, create a **local** scheduled task in the Claude Code desktop app: choose
**Only on this computer** and this repository's folder, and a frequency — Hourly, Daily, Weekdays,
Weekly, or a custom cron expression. Nothing runs more often than hourly. The task runs only while
the app is open and the computer is awake; a run missed while it was not gets one catch-up run, not
one per miss. Cloud scheduled tasks do not suit this: they need the repository hosted on GitHub, so
they cannot reach one on Azure DevOps.

A task prompt to paste, with the placeholders filled in:

```text
Goal: <TICKET ID> — <ONE LINE: what changed>.
Run the watch-release skill for this goal's watch items, using the proof plan in <WHERE THE PLAN IS>.
Take one reading only. If the changed path was not seen, say so: that is not a pass.
Post the result table, with when to read next, to <WHERE THE TEAM KEEPS RESULTS>.
If every watch item has passed and been seen, say the watch is done, so this task can be deleted.
```

Delete the task when the watch is done. Nothing stops it for you.

What you do not get without LubbDubb:

- **Waking on the release itself.** You start the test, and the watch runs on a clock, not when the
  change reaches an environment.
- **Watching while the app is closed** or the computer is asleep.
- **Guards enforced in code:** no maximum watch, no refusal of a pass that was never seen, no
  operator sign-off. The skills ask for these; nothing enforces them.
