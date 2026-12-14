---
summary: 'The daily update the supervisors and orchestrator write for standup'
area: fleet turns
owns:
  - src/standup/**
  - src/system/systemStandup.ts
  - src/store/standups.ts
  - src/store/schema/standups.ts
  - src/types/standup.ts
  - src/wire/standup.ts
  - src/server/routes/standups.ts
  - web/src/components/StandupView.tsx
---

# Standup

An operator who runs a fleet still goes to standup, and has to say what the fleet did. The feed
holds every choice each supervisor made, but it is written for tracing, not for sharing. **Standup**
is one fleet-wide model turn a day that reads what the supervisors and the orchestrator did since the
last update and writes a short update the operator copies and shares as it is.

LubbDubb supplies the record and the turn. **How the update reads — its headings, tone, length, what
to leave out and where to look for more — is the project's**: its `lubbdubb-standup` skill
([project-knowledge](project-knowledge.md)), so a team's standup reads the way that team's standups do.

## Invariants

- **The standup turn reads and writes nothing else**: no tool that edits, runs or dispatches, and its answer changes no state but its own record. → [§](#the-turn) · `test/fleetReadingTurns.test.ts`
- **At most one scheduled update a day**, written once the day's `standup.time` has passed, and none on a weekend while `standup.weekdaysOnly` is on. → [§](#when-it-is-written) · `test/standup.test.ts`
- **The operator can always ask for one now**, whatever `standup.enabled` says, but never while one is being written. → [§](#asking-for-one-now) · `test/standup.test.ts`
- **Every update, including a failed one, is stored**, with why it failed. → [§](#the-record) · `test/standup.test.ts`
- **An update never waits for the signals**: it is handed whatever summaries are stored, stale or none, each marked with its age. → [§](#what-it-is-shown) · `test/standup.test.ts`
- **Nothing on a cycle's path waits for the standup turn.** → [§](#when-it-is-written) · `test/fleetReadingTurns.test.ts`

## When it is written

`StandupDesk` (`src/standup/standupDesk.ts`) runs at the end of every cycle. It starts a turn when
all of these hold:

- `standup.enabled` is on and no standup turn is running.
- Today is a day it is written: any day, or Monday to Friday while `standup.weekdaysOnly` is on.
- The local time is at or past `standup.time` (`HH:MM`, the machine's own time zone).
- No scheduled standup has started since today's `standup.time`, however it ended. A failed one is
  not retried that day; the operator can ask for one. One refused at sign-in does not count: the
  day's update is written once the login works.
- Standup turns are not paused on a usage limit, and not held on a refused Claude login ([supervisor](supervisor.md#a-login-that-has-expired)).

A LubbDubb that was not running at the time writes the day's update at its first cycle after it. The
turn runs beside the cycle and is never awaited by it.

## Asking for one now

`POST /api/standups` starts a turn at once and answers `202 { id }`. It is refused with `409` while
a standup turn is running, while turns are paused on a usage limit or held on a refused login, or where no standup turn can be
launched (a test runner, or a faked transport, with no brain injected).

## What it is shown

The wake message (`src/standup/message.ts`) is the turn's user message, sent after the `standup`
prompt and never interpolated into it. It covers the span from the last good update's start to now,
or the last 24 hours when there is none, and never more than seven days. It carries:

- **What each goal's supervisor did**: the feed's `action`, `asked`, `decided`, `refused` and `error`
  rows in the span ([feed](feed.md#rows)), grouped by goal with its number and title, oldest first,
  at most the newest 20 per goal. `woke`, `read` and `slept` rows are not news and are left out.
- **The fleet**: the same kinds of row with no goal — the priorities turn's orders and the wake
  budget's refusals ([priorities](priorities.md#the-record)).
- **Supervisors now**: each one not retired, idle or waking, and its next look.
- **Running now** and **waiting for an agent**: the Up next items dispatching and waiting.
- **The last update's text**, so the new one does not repeat what has not changed.
- **The project's signals** ([signals](signals.md)), last: the time, then every stored signal by name
  with its summary, when it was fetched and how long ago, and either when it stays fresh until or that
  it is **stale**; or a line saying none is stored. The turn never waits for a refresh: stale beats
  none. They are context for why a goal matters or who a blocked bug hits, not news of their own.

## The turn

One headless Claude Code turn (`src/standup/runner.ts`, on the reading turn in `src/agents/readingTurn.ts`), launched like the priorities turn
([priorities](priorities.md#the-turn)), with the same tools and the same differences from a supervisor's:

- A fresh session every time.
- The system prompt is the `PromptId` `standup` (`src/standup/prompt.ts`, sample in
  `docs/prompt-templates/standup.md`), operator-overridable. Its one placeholder is `{skill}`,
  `standup.skill`. It tells the turn what a good update is — written for people who were not
  watching, done / doing / blocked, short, true to the record, signals as context and not news — and
  that the project's skill wins on style and content.
- Tools: reading (`Read`, `Grep`, `Glob`, `Skill`) and, where `standup.mcpConfig` names a file, that
  file's MCP servers, with `--strict-mcp-config`. `Bash`, `Edit`, `Write` and `NotebookEdit` are
  disallowed.
- The working directory is `repoRoot`, so the project's skills are loaded.
- Model `standup.model`, effort `standup.effort`, ten-minute limit, and a rejected
  `rate_limit_event` pauses standups until the reset it names (an hour when it names none).

`StandupBrain` (`src/standup/brain.ts`) is the seam: `write({ standupId, message }) →
Promise<TurnOutcome>`. A test injects one as the `standupBrain` build option. Where none is
injected and a real `claude` may not be launched, there is no brain, the desk is null and nothing is
written.

## The answer

The turn ends with the update as Markdown in a ```markdown fence. `parseStandup`
(`src/standup/answer.ts`) takes the last such fence, or the whole answer when there is none, trimmed
and cut to 20,000 characters. An empty answer fails the update.

## The record

Table `standups` (`src/store/standups.ts`, reached as `store.standups`): an id, when it started and
ended, its status (`running`, `ok`, `failed`, `unauthenticated`, `limited`; an `unauthenticated` scheduled one is not the day's standup, [supervisor](supervisor.md#a-login-that-has-expired)), its cause (`scheduled` or `asked`), the
start of the span it covers, the update's text, why it failed, and its cost. Rows older than
`supervisor.feedRetentionDays` are removed on the feed's window, except the newest good update, which
the next one's span starts from. On boot, a standup a restart left `running` is marked `failed`.

Each standup also writes feed rows with no goal, its id as their wake: `woke`, then `decided` when
the update is ready (pointing at the **Today's standup** card on Home), or `error` with why it
failed.

`GET /api/standups?limit=<1..50>` answers `{ standups, available }`, newest first; `available` says
whether a standup turn can be launched here at all.

## In the cockpit

The **Today's standup** card on Home (`web/src/components/StandupView.tsx`,
[needs-you](needs-you.md#home)) reads `GET /api/standups` every 30 seconds. It draws the
newest good update as Markdown with a **Copy to share** button that copies its text exactly. Home shows the newest only; `StandupView` draws the four before it
beneath wherever it is given room for them. A **Write one now** button asks for one; it reads _Writing…_ while a turn
runs. When the newest standup failed, the view says why above the last good one.

## Configuration

| Key                    | Default              | Meaning                                                                                                   |
| ---------------------- | -------------------- | --------------------------------------------------------------------------------------------------------- |
| `standup.enabled`      | `true`               | Whether the daily update is written. Off, one is written only when asked for.                             |
| `standup.time`         | `"09:00"`            | The local time of day, `HH:MM`, from which the day's update is written.                                   |
| `standup.weekdaysOnly` | `true`               | Whether Saturday and Sunday are skipped.                                                                  |
| `standup.model`        | `"sonnet"`           | The model the standup turn runs on.                                                                       |
| `standup.effort`       | `"medium"`           | Its effort.                                                                                               |
| `standup.skill`        | `"lubbdubb-standup"` | The project's skill that sets the update's style and content ([project-knowledge](project-knowledge.md)). |
| `standup.mcpConfig`    | `""`                 | Path, relative to `repoRoot`, of an MCP config whose servers the turn may use. Empty: none.               |

`standup` is deep-merged across layers. `time` must be `HH:MM`, and `model` and `skill` may not be
empty. An empty `effort` passes no `--effort` ([configuration](configuration.md#effort)). None is a credential.
