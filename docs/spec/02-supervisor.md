# 02 — The supervisor

A supervisor is a saved Claude Code conversation that owns one goal from the moment it is watched to
the moment it closes. It is not a running process: it is resumed for one short turn when there is
news about its goal, and costs nothing while asleep.

> **Not yet built:** the wake ([the wake](#the-wake), [the turn](#the-turn), [budget](#budget)), the
> prompt, the supervisor's channel, and every tool but `goal_read`, `notes_write` and `hold` — the
> other seven are registered with their final input schemas and refuse with "not built yet". No
> source enqueues an event yet. Built: the tables, `SupervisorEvents`, and the tool registry. Paths
> in italics do not exist yet.

## Invariants

- **One wake at a time per goal**; events that arrive during a wake are delivered together as the next one. → [§](#the-wake) · _no test_
- **An event is delivered at least once and survives a restart**: it is acknowledged only after the turn that received it ended. → [§](#events) · _no test_
- **A supervisor turn never holds a worker slot** and is never counted as a live agent, so supervision cannot starve the work it supervises. → [§](#the-turn) · _no test_
- **The goal a supervisor acts on comes from its channel token, never from an argument** so one goal's supervisor cannot act on another's. → [§](#tools) · _no test_
- **A supervisor never edits files or runs commands**; it reads and it chooses. → [§](#the-turn) · _no test_
- **Wakes are budgeted per goal and per fleet**, and a goal over its budget queues its events instead of waking. → [§](#budget) · _no test_

## Life

| Moment    | What happens                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| **Birth** | The first event for a watched issue with no supervisor creates its row and a `goal_opened` event.           |
| **Wake**  | Undelivered events exist and no wake is running for the goal. One turn runs ([the wake](#the-wake)).        |
| **Sleep** | The turn ends. Nothing runs until the next event.                                                           |
| **Renew** | After `supervisor.turnsPerSession` turns the next wake starts a fresh session seeded from its notes.        |
| **Death** | The goal's issue is closed and nothing is owed on it. A final feed row is written and the row is `retired`. |

A supervisor row (`src/store/supervisor.ts`, table `supervisors`) holds the goal (issue number), the
session id, the status (`idle`, `waking`, `retired`), the notes, the turn count overall and in the
current session, the failed wakes in a row, the last wake, and the start and limit of the goal's
watch ([04](04-post-merge.md#the-maximum-watch)). Each wake started is a row in `supervisor_wakes`,
which is what the hourly budget counts.

## Events

Table `supervisor_events`: goal, kind, a one-line summary, a JSON payload, a `dedupe_key` (unique,
so a source that re-reads the same fact enqueues it once), when it was created, the wake that
claimed it and when it was delivered. A wake claims a goal's unclaimed events, and either
acknowledges them when its turn ends or releases them for the next wake.

| Kind                | Raised when                                                                      |
| ------------------- | -------------------------------------------------------------------------------- |
| `goal_opened`       | The supervisor is born. Carries the issue.                                       |
| `menu_changed`      | The set of moves offered for the goal differs from the last set offered.         |
| `world`             | A `WorldEvent` concerns the goal's issue or one of its pull requests.            |
| `agent_finished`    | A worker on the goal ended: its task, how it ended, what it concluded.           |
| `move_outcome`      | A move the supervisor chose was executed, rejected, skipped or dropped.          |
| `operator_answered` | The operator answered a card, settled a task, decided a proposal or left a note. |
| `arrived`           | The goal's merged work reached an environment.                                   |
| `evidence`          | A worker recorded evidence for the goal ([04](04-post-merge.md#evidence)).       |
| `timer`             | A timer the supervisor set came due.                                             |
| `watch_limit`       | The maximum watch was reached ([04](04-post-merge.md#the-maximum-watch)).        |

A pull request's events reach the supervisor of the goal it delivers. An event with no goal is not
enqueued: work that belongs to no goal passes through ([03](03-moves.md#pass-through)).

Sources enqueue; they never wake. Enqueueing (`SupervisorEvents.enqueue`,
`src/supervisor/events.ts`) is a synchronous store write that never throws to its caller, so a
source cannot fail because a supervisor is busy, limited or missing; a failure is recorded in the
error log. It creates the supervisor when there is none, with its `goal_opened` event first. It
writes nothing for a retired supervisor, nothing when `decider` is `rules`, and nothing when the
dedupe key is already taken, and it emits `enqueued` with the goal when it wrote.

## The wake

`SupervisorDesk` (_src/supervisor/supervisorDesk.ts_) runs after every cycle and when an event is
enqueued. For each goal with undelivered events, no wake running and budget left, it:

1. Marks the supervisor `waking` and claims the goal's undelivered events.
2. Writes a `woke` feed row naming why.
3. Runs one turn ([the turn](#the-turn)) with the wake message.
4. On a clean end: acknowledges the events, marks the supervisor `idle`, writes `slept` naming the
   next timer if there is one, and triggers a local cycle if a move was chosen.
5. On a failure: writes an `error` feed row and releases the events so the next wake carries them. A
   goal whose wakes keep failing raises one card ([budget](#budget)).

The wake message is rendered from, in order: the events, the goal's current menu
([03](03-moves.md#the-menu)), what is already chosen and waiting, open cards and timers, and the
notes. It is appended to the supervisor prompt and never interpolated into it.

## The turn

One headless Claude Code turn (_src/supervisor/runner.ts_):

- Launched with the stream transport, `--session-id` on a goal's first turn and `--resume` after,
  through the same session-flag function workers use.
- The working directory is the project's repository root, so the project's own skills and
  `CLAUDE.md` are loaded. It is the same directory every turn, because a session resumes only in the
  directory it was created in.
- Allowed tools: the supervisor's channel, and reading (`Read`, `Grep`, `Glob`, `Skill`). Editing and
  command tools are disallowed.
- The first `result` event ends the turn: standard input is closed and the process exits. There is no
  sentinel and no nudge.
- It writes no task row and no agent row. Its usage is recorded against the supervisor.
- A rate-limit rejection pauses every supervisor's wakes until the reset the event names, and writes
  one `error` feed row.

`SupervisorBrain` is the seam: `runTurn(goal, message) → Promise<TurnOutcome>`. The real brain is the
process above. A test injects a scripted brain that calls the tool handlers directly, so no test
spawns a model.

The model and effort are `supervisor.model` and `supervisor.effort`
([09](09-configuration.md#supervisor)).

## The prompt

The built-in prompt is the `PromptId` `supervisor`, operator-overridable like every other. It states
the role, the tools, and three rules of conduct:

- Choose the smallest next step. Doing nothing is a choice and is made with `hold`.
- Every choice carries a one-line reason written for the operator.
- Where the project supplies a judgement skill ([07](07-project-knowledge.md#the-judgement-skill)),
  follow it.

## Tools

The supervisor's channel is its own (_src/mcp/supervisorChannel.ts_), separate from the worker and
desktop channels. A token is minted per wake and bound to the goal; it is released when the turn ends.

| Tool                | Does                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `goal_read`         | The goal as the harness holds it: issue, plan, pull requests, workers, evidence, feed.     |
| `menu_pick`         | Chooses an offered move, optionally with a note ([03](03-moves.md#picking)).               |
| `run_agent`         | A free move: a worker with a brief of the supervisor's own ([03](03-moves.md#free-moves)). |
| `ask_operator`      | A card ([05](05-reaching-the-operator.md#a-card)).                                         |
| `open_conversation` | A conversation ([05](05-reaching-the-operator.md#a-conversation)).                         |
| `timer_set`         | Wake me later ([04](04-post-merge.md#timers)).                                             |
| `proof_plan_write`  | Proposes the goal's proof plan ([04](04-post-merge.md#the-proof-plan)).                    |
| `verdict_propose`   | Proposes the goal's verdict ([04](04-post-merge.md#the-verdict)).                          |
| `notes_write`       | Replaces the goal's notes ([notes](#notes)).                                               |
| `hold`              | Decides to do nothing now, and says why.                                                   |

Every tool but `goal_read` requires `reason`. Each call writes a feed row ([06](06-feed.md)). A
refused call answers with what was refused and why, and writes a `refused` row; arguments that do
not fit a tool's schema are refused the same way. The registry is `src/supervisor/tools.ts`, one
file per tool under `src/supervisor/tools/`, each handed the goal and wake it was built for and the
dependency bag `SupervisorDeps` (`src/supervisor/deps.ts`).

## Notes

The notes are the supervisor's own memory of the goal, at most 4,000 characters, replaced whole by
`notes_write`; a longer write is refused and changes nothing. They are what a renewed session starts from, so they hold what was decided and why,
not a transcript.

## Budget

- `supervisor.maxWakes` turns run at once across the fleet. More wait.
- A goal gets `supervisor.wakesPerHour` wakes in any hour. Past that its events queue and one
  `refused` feed row says so.
- Three failed wakes in a row for one goal raise one card, _The supervisor for #N is not waking_, and
  no further card until a wake succeeds.
- Events enqueued within two seconds of each other wake once.
