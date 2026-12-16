---
summary: 'One fleet-wide turn that orders the work waiting for a slot, and why'
area: fleet turns
owns:
  - src/priorities/**
  - src/system/systemPriorities.ts
  - src/store/rankings.ts
  - src/store/schema/rankings.ts
  - src/dispatcher/priorityOverride.ts
  - src/supervisor/tools/caseWrite.ts
  - src/types/priorities.ts
  - src/wire/priorities.ts
  - src/server/routes/priorities.ts
---

# Priorities

The rule pipeline orders work by fixed tiers. That is not how a lead developer decides what the team
picks up next: they weigh the operator's priorities against what customers are hitting, what is
nearly done, what is about to ship unverified and what the company is aiming for. **Priorities** is
that judgement: one fleet-wide model turn that reads the queue of work waiting for a slot and puts
it in order, with a reason for each place. The same turn reads the asks waiting on the operator and
says which, if any, should be handled first ([urgent asks](#urgent-asks)).

LubbDubb supplies the role, the queue and the guard rails. **What to weigh is the project's** — its
`lubbdubb-priorities` skill says how much each of its signals (customer insights, application logs,
company objectives) counts. The signals themselves are fetched by their own turn and stored
([signals](signals.md)); the ranking turn is handed their summaries with the queue, so it reasons over
one short message instead of fetching them each time. LubbDubb never knows what the signals mean.

## Invariants

- **Priorities orders; it never dispatches, holds, lifts a hold or exceeds a cap.** Its order is read by the same ranking walk and headroom cut as everything else. → [§](#applying-the-order) · `test/priorities.test.ts`
- **Manual jobs stay first.** An operator who started a job by hand is never put behind the ranking. → [§](#applying-the-order) · `test/priorities.test.ts`
- **No ranking, a failed turn or `priorities.enabled: false` leaves the dispatcher's own order exactly**: manual jobs, flagged goals, Up next overrides, pipeline order. → [§](#applying-the-order) · `test/priorities.test.ts`
- **A ranking names only origins it was shown**; anything else in its answer is dropped. → [§](#the-answer) · `test/priorities.test.ts`
- **Every ranking, including a failed one, is stored with its reasons**, so any order the fleet worked in can be explained afterwards. → [§](#the-record) · `test/priorities.test.ts`
- **Nothing on a cycle's path waits for a ranking turn.** → [§](#when-it-wakes) · `test/priorities.test.ts`
- **A ranking never waits for the signals**: it is handed whatever summaries are stored, stale or none, each marked with its age. Stale beats none. → [§](#what-it-is-shown) · `test/priorities.test.ts`
- **An ask is urgent only while the current ranking says so and priorities is on**; a ranking marks only asks it was shown. → [§](#urgent-asks) · `test/priorities.test.ts`
- **A standing ask on a goal that the current ranking was not shown wakes a turn, contention or not.** → [§](#when-it-wakes) · `test/priorities.test.ts`
- **A queue item under a live feature or module supervisor is shown with that owner, and the owner's case with its age where it wrote one; a rewritten case wakes a ranking.** → [§](#the-owners-case) · `test/priorities.test.ts`
- **The project's MCP servers are reachable only when the operator names their file in config**; nothing an agent writes can widen them. → [§](#the-turn) · `test/priorities.test.ts`

## When it wakes

`PrioritiesDesk` (`src/priorities/prioritiesDesk.ts`) runs at the end of every cycle that produced
an Up next list. It starts a turn when all of these hold:

- `priorities.enabled` is on and no ranking turn is running.
- **There is contention**: at least one Up next item is `waiting` — ready, with no slot. With no
  contention every ready item already dispatches and order does not matter, and the desk wakes only
  for [the asks](#urgent-asks): when there is no ranking yet, a standing ask on a goal is not among
  the asks the current ranking was shown, or a signals refresh (below) came after it. Age alone never
  wakes a reading of the asks.
- **The ranking is out of date**: a `waiting` item is not in the current ranking, the operator's
  priority flags or Up next order changed since the last turn started, or the current ranking is
  older than `priorities.refreshMinutes`, or **a signals refresh ([signals](signals.md)) wrote a
  signal after the current ranking started** (the newest stored fetched time is later than its
  start) and no ranking turn has been shown it yet, so the order has not yet seen what it brought;
  or, the same way, **a feature or module supervisor rewrote its [case](#the-owners-case)** after the
  current ranking started. A refresh that kept nothing does not count, and a ranking turn that failed after being shown it does not wake again for it — it waits for the age rule, as any failed turn does. A held item the ranking left out does not count: the
  answer may leave out what it does not care about. A ranking that already covers the queue is
  reused, cycle after cycle, at no cost. The operator's signals are compared in memory, so a change
  made while LubbDubb was down waits for the refresh.
- Fewer than `priorities.wakesPerHour` turns started in the last hour, whatever woke it, leaving
  out those refused at sign-in.
- Wakes are not paused on a usage limit, and not held on a refused Claude login ([supervisor](supervisor.md#a-login-that-has-expired)).

The turn runs beside the cycle and is never awaited by it. When it ends, a local cycle is requested
so the new order is used at once.

## What it is shown

The wake message (`src/priorities/message.ts`) is the turn's user message, sent after the
`priorities` prompt and never interpolated into it. It carries:

- **The queue**: every Up next item that is `waiting` or held (except `superseded`), in the order it stands now. For each:
  its origin (the key the answer uses), title, rule, goal (`#n` and the issue's title, where it has
  one), status and reason, and the operator's signals on it — the goal's **priority flag** and its
  **Up next override** position.
- **What is running**: the origins and titles of work already dispatching, so the order can follow
  on from it.
- **The free slots** and the fleet's cap.
- **The last ranking's order and reasons**, so a new one stays consistent unless something changed.
- **The owners' cases** ([below](#the-owners-case)): each queue item names the live feature and
  module supervisors its goal is under, marking one that wrote no case, and a section after the last
  ranking gives each case once, with when it was written and how long ago, and how to weigh them. It
  is left out when no shown owner wrote a case.
- **The asks waiting on the operator** that sit on a goal: each ask's id (the key the answer uses), kind
  and title, and, after the closing line, how to name the urgent ones. That instruction is in the
  message, not the prompt, so a deployment that overrode the prompt still gets it.
- **The project's signals** ([signals](signals.md)), after everything above: the time, then every
  stored signal by name with its summary, when it was fetched and how long ago, and either
  **stale** since its fresh-until time or fresh until it; or a line saying none is stored yet. The
  ranking runs on what is stored: it never waits for a refresh, and a stale summary is shown rather
  than dropped.

The operator's flag and override are signals to weigh, and heavily, but not rules: the prompt says a
flagged goal comes first unless the project's signals give a clear reason otherwise, and that reason
must be in the entry.

### The owner's case

A summary one fleet-wide turn writes for everyone is generic: it does not know what a feature or a
module is for, what it has already learned, or what is riding on it. The owner does. So each live
feature and module supervisor keeps a short **case** for its work: how much it matters now and why,
naming the sources and records it rests on. It writes it with `case_write` (`{case, reason}`,
`src/supervisor/tools/caseWrite.ts`), at most 1,000 characters, beside its notes, and rewrites it
when what is riding on the work changes. A case is kept in `owner_cases` under the supervisor's key
(the feature's number, or a module's `-<id>`); a write that leaves it unchanged is not stored again
and re-ranks nothing. A case outlives a retired owner, but the ranking is handed only a live owner's.

The ranking turn is handed, for each queue item whose goal sits under a live feature supervisor, and
under a live module supervisor through that feature, the owner's case with its age
(`ownersOf`, `src/system/systemPriorities.ts`). The message tells it to rank those items from the
cases. The signals' headlines stay in the message as a check: an owner that calls its work urgent
against what the headlines say must have named why, and the ranking's reason says which it believed.
A case is the owner's claim, not a number; the operator's flag still outweighs it as above. The case
is not a prompt placeholder: it arrives in the message, and the tool's description says what it is
for, so a deployment that overrode a supervisor's prompt still has it.

## The turn

One headless Claude Code turn (`src/priorities/runner.ts`), launched like a supervisor's
([supervisor](supervisor.md#the-turn)) with these differences:

- A fresh session every time: a ranking is a fresh judgement of the queue, and carries its memory in
  the message.
- The system prompt is the `PromptId` `priorities` (`src/priorities/prompt.ts`, sample in
  `docs/prompt-templates/priorities.md`), operator-overridable. Its one placeholder is `{skill}`,
  `priorities.skill`.
- Tools: reading (`Read`, `Grep`, `Glob`, `Skill`) and, where `priorities.mcpConfig` names a file,
  that file's MCP servers — every tool of every server in it (`mcp__<server>`). It is launched with
  `--strict-mcp-config`, so no other MCP server is loaded. The servers are an optional live
  drill-down, which the prompt says to use only where a stale or missing signal really matters; by
  default none is named, since the signals arrive in the message. `Bash`, `Edit`, `Write` and `NotebookEdit`
  are disallowed. A named file that cannot be read or has no `mcpServers` fails the turn.
- The working directory is `repoRoot`, so the project's skills are loaded.
- Model `priorities.model`, effort `priorities.effort`, ten-minute limit, and a rejected
  `rate_limit_event` pauses ranking until the reset it names (an hour when it names none).

`PrioritiesBrain` (`src/priorities/brain.ts`) is the seam: `rank({ rankingId, message }) →
Promise<TurnOutcome>`, the outcome carrying the result's text. A test injects one as the
`prioritiesBrain` build option. Where none is injected and a real `claude` may not be launched (a
test runner, or a faked transport), there is no brain and the desk never wakes. A test's
`supervisorSpawner` is not used for it.

## The answer

The turn ends with a JSON object as the last thing it writes, in a ```json fence or bare:

```json
{
  "summary": "One line on the order as a whole",
  "order": [{ "origin": "issue:12:part:api", "reason": "Merged but unverified; release is Thursday" }],
  "urgent": [{ "ask": "esc_abc", "reason": "Customers on the new checkout hit it now" }]
}
```

`parseRanking` (`src/priorities/answer.ts`) reads the last JSON object in the text. An entry whose
origin was not shown, or repeats one already placed, is dropped. An entry needs a non-empty reason,
cut to 300 characters. An answer that is not JSON, or places nothing of a queue it was shown, fails
the ranking; with an empty queue it needs no `order`. Items the answer leaves out keep their old
order after the ones it placed. An `urgent` entry is kept only for an ask it was shown, with a
non-empty reason, cut the same way.

## Applying the order

The current ranking is the newest `ok` one. A failed turn changes nothing: the last good order
stands. With `priorities.enabled` off, `SupervisedDispatcher` hands the pipeline no ranking, so a
stored one stops applying at once. Its entries reach the dispatcher as
`DispatchContext.priorityRanking`, and `rankByPriorityOverride`
(`src/dispatcher/priorityOverride.ts`) sorts:

1. Manual jobs.
2. Pushed items ([dispatch](dispatch.md#pushing-one-item-through)).
3. Origins the ranking placed, in its order.
4. The rest as before: flagged goals, then Up next overrides, then pipeline order.

The ranking changes order only. A hold lifts as it did before — for a flagged goal or an Up next
override, never for a ranking — and the headroom cut is unchanged. Each Up next item the ranking
placed carries `ranked: { rank, reason }` (`QueueItem`), so the cockpit shows why it stands where it
does.

## Urgent asks

[Needs you](needs-you.md#urgent-asks) draws an ask with a priority reason first. The reasons come
from here: the project's judgement, read on the same signals as the order of work.

- The turn is shown the standing asks whose `goalRef` is set (`askSnapshot`). Asks on no goal —
  setup checks, a fleet with nothing to do — are about the fleet, not about exposure, and come and go
  too often to be worth a turn.
- The answer's `urgent` list names the ones to handle first. Urgency is exposure — customers hit now,
  or unverified work about to reach them behind a flag — never a date alone. Most readings name none.
- Every ask shown is stored with the ranking, with its reason or none, so the desk knows which asks
  the current ranking has read and the cockpit knows which it marked.
- `urgentAskReasons` (`src/server/stateAsks.ts`) hands the current ranking's reasons to
  `buildAskQueue` for `/api/state` and Claude Code's `askSnapshot` alike. A marked ask that has been
  answered drops out of the queue with nothing to clear; a newer ranking re-reads every standing ask
  and replaces the marks. With `priorities.enabled` off, no reason applies.

## The record

Table `priority_rankings` (`src/store/rankings.ts`, reached as `store.rankings`): an id, when it started and ended, its status
(`running`, `ok`, `failed`, `unauthenticated`, `limited`; an `unauthenticated` one is left out of the hourly budget, [supervisor](supervisor.md#a-login-that-has-expired)), the summary or why it failed, how many items it was shown,
and its cost. Table `priority_ranking_entries`: the ranking, the origin, its rank and its reason.
Table `priority_ranking_asks`: the ranking, each ask it was shown, and its urgent reason or null.
Rows older than `supervisor.feedRetentionDays` are removed on the feed's window, except the current
ranking, which is kept whatever its age. On boot, a ranking a
restart left `running` is marked `failed`.

Each ranking also writes feed rows with no goal ([feed](feed.md#rows)), its id as their wake:
`woke` (how many items and asks, and why it woke), then `decided` with the summary and how many asks it marked urgent, or `error` with why it
failed.

`GET /api/priorities?limit=<1..50>` answers `{ rankings }`, newest first, each with its entries.

## Configuration

| Key                         | Default                 | Meaning                                                                                  |
| --------------------------- | ----------------------- | ---------------------------------------------------------------------------------------- |
| `priorities.enabled`        | `true`                  | Whether a turn orders the queue. Off, the pipeline's order stands.                       |
| `priorities.model`          | `"sonnet"`              | The model a ranking turn runs on.                                                        |
| `priorities.effort`         | `"low"`                 | Its effort. The turn reasons over one short message.                                     |
| `priorities.skill`          | `"lubbdubb-priorities"` | The project's skill that says what to weigh ([project-knowledge](project-knowledge.md)). |
| `priorities.mcpConfig`      | `""`                    | Optional live drill-down: path, relative to `repoRoot`, of an MCP config. Empty: none.   |
| `priorities.wakesPerHour`   | `6`                     | Ranking turns in any hour.                                                               |
| `priorities.refreshMinutes` | `60`                    | How old a ranking may get before a queue it still covers is ranked again.                |

The default model is larger than a supervisor's because there is one ranking turn for the fleet, not
one per goal, and it decides what every slot works on. `priorities` is deep-merged across layers.
The whole numbers must be at least 1, and `model` and `skill` may not be empty. An empty `effort` passes
no `--effort` ([configuration](configuration.md#effort)). None is a
credential: the MCP config file holds whatever its servers need, and is the project's.
