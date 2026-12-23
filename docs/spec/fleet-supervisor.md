---
summary: 'One supervisor for news no goal owns: errors on no goal, stalls'
area: fleet turns
owns:
  - src/supervisor/{fleet,fleetLook,fleetTools,appErrors}.ts
  - src/insights/fleetLook.ts
---

# The fleet supervisor

A goal's supervisor sees one goal. Some news belongs to none: an error in an environment that no
goal is linked to, or a fleet that has stopped dispatching. Before this document that news reached
no model at all — it was drawn in the cockpit and written to the error log. **The fleet supervisor**
is one more supervisor, for the fleet, woken only for that news. It reads, it tells the goal's
supervisor that should know, or it asks the operator. It runs no goal.

It is not a central brain. It never picks a goal's move, never dispatches, and never overrides a
goal's supervisor: what it can do is the smallest set that routes fleet news to the one who owns it.

## Invariants

- **The fleet supervisor is a supervisor**: it is woken, budgeted, renewed and recorded exactly as a goal's is ([supervisor](supervisor.md)), under the reserved goal `0`, which no issue has. → [§](#one-more-supervisor) · `test/fleetSupervisor.test.ts`
- **It is served the fleet tools and never a goal's**, and a goal's supervisor is never served the fleet's. → [§](#tools) · `test/fleetSupervisor.test.ts`
- **It never acts on a goal**: `notify_supervisor` only enqueues news for that goal's supervisor, which decides. → [§](#tools) · `test/fleetSupervisor.test.ts`
- **It wakes only for news no goal owns**: a moved app error on no goal, a fleet stall, an answer to its own card, its own timer, a count or check of its own, a failing read whose owner is not live. → [§](#what-wakes-it) · `test/fleetSupervisor.test.ts`
- **Its feed rows are fleet rows** (`goal` null), so no surface draws an issue `#0`. → [§](#in-the-cockpit) · `test/fleetSupervisor.test.ts`
- **With `supervisor.fleet` off it is never born, and one already born hears nothing more**: `SupervisorEvents` refuses every event for it, its own timers included, and the desk does not wake it. → [§](#configuration) · `test/fleetSupervisor.test.ts`
- **The daily look runs at most once a day, only once supervisors have more than a day of wakes and one woke in the last day**; the operator can ask for one at any time, but not while `supervisor.fleet` is off. → [§](#the-daily-look) · `test/fleetLook.test.ts`
- **It files at most three suggestions a day**, each naming a setting that exists, one of the project's skills, or a part of LubbDubb from a fixed list. → [§](#the-daily-look) · `test/fleetLook.test.ts`

## One more supervisor

The fleet supervisor is the `supervisors` row whose goal is `FLEET_GOAL` (`0`,
`src/supervisor/fleet.ts`). Everything [supervisor](supervisor.md) says of a supervisor holds for it: its
events are `supervisor_events` rows, a wake claims and acknowledges them, a wake counts against
`supervisor.wakesPerHour` for it and against the fleet's hourly budget, its session is renewed from
its notes, three failed wakes raise _The supervisor for the fleet is not waking_, and a usage limit
pauses it with the rest.

What differs:

- **It is never retired.** The desk's retirement pass skips it; it has no issue to close.
- **Its wake message** (`renderFleetWakeMessage`) is the events, its own open cards, its timers and
  its notes. There is no goal brief and no menu: no rule offers the fleet a move.
- **Its prompt** is the `PromptId` `fleet-supervisor` (`src/dispatcher/supervisorPrompts.ts`, sample
  in `docs/prompt-templates/fleet-supervisor.md`), operator-overridable like every other, with the
  same one placeholder, `{skill}`.
- **Its turn** is launched as a goal's is ([supervisor](supervisor.md#the-turn)), with its own tool names
  allowed (`toolNamesFor`).

## What wakes it

| Kind                | Raised when                                                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `app_error`         | An error moved in an environment and is put on no goal ([post-merge](post-merge.md#an-error-on-the-goal)).                  |
| `fleet_stall`       | The fleet has started nothing for `fleetStallCycles` cycles with work waiting.                                              |
| `operator_answered` | The operator answered one of its cards.                                                                                     |
| `timer`             | A timer it set came due, or the [daily look](#the-daily-look).                                                              |
| `count_tripped`     | A count nobody else owns tripped ([insights](insights.md#who-counts-and-who-judges)).                                       |
| `check_ended`       | The fortnight after acting on a finding it filed is up ([insights](insights.md#after-you-act)).                             |
| `read_failing`      | A standing read answered `unknown` three times in a row and its owner is not live ([source-reads](source-reads.md#health)). |

- **An error on no goal.** `SupervisorAppErrors` (`src/supervisor/appErrors.ts`), the desk that hands
  goals their errors, hands the fleet every moved, unmuted group whose `onGoal` is null — the
  deterministic link named no goal, or tied between goals, and no triage guess put it on one. It is
  keyed by episode, `app_error:0:<environment>:<fingerprint>:<state>:<anchor>`, as a goal's is, and
  carries the link's `why`, its `tied` goals and what the tracker holds. A triage guess that later
  puts the error on a goal wakes that goal's supervisor too; the fleet is not told again.
- **A stall.** `FleetStallSource` (`src/supervisor/fleet.ts`) reads `FleetStallWatch` at the end of
  every cycle, after it has observed it, and enqueues `fleet_stall` keyed `fleet_stall:<since>` —
  once per stall, as the error log is written once.

## Tools

`toolsFor` (`src/supervisor/tools.ts`) serves the fleet supervisor `buildFleetTools`
(`src/supervisor/fleetTools.ts`), and every other supervisor the goal tools. Both the desk's scripted
seam and the channel resolve tools through it, so the token's goal still decides what is served.

| Tool                | Does                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fleet_read`        | Every live goal supervisor (no feature's) and how it is doing, the moved errors on no goal, each environment's head.                              |
| `notify_supervisor` | Enqueues a `fleet_note` event, its note as the summary, for one goal's live supervisor.                                                           |
| `ask_operator`      | A card, as a goal's ([reaching-the-operator](reaching-the-operator.md#a-card)); it carries no origin.                                             |
| `card_withdraw` | Takes down a card of its own that no longer needs an answer ([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)). |
| `timer_set`         | Wake me later ([post-merge](post-merge.md#timers)); no maximum watch applies.                                                                     |
| `notes_write`       | Replaces its notes.                                                                                                                               |
| `finding_write`     | Judges a tripped count it owns: why, and which actions; or a line on an ended check it filed ([insights](insights.md#who-counts-and-who-judges)). |
| `fleet_suggest`     | Files a suggestion from the [daily look](#the-daily-look): a setting, a skill or a part of LubbDubb.                                              |
| `hold`              | Decides to do nothing now.                                                                                                                        |

`notify_supervisor` is the one supervisor tool that takes a goal as an argument. That does not break
[02's rule](supervisor.md#tools) that a tool acts only on its token's goal, because it does not act
on the goal: it writes one event, and the goal's own supervisor decides on its own turn, under its own
budget. It is refused for a goal with no supervisor or a retired one. A note is at most 1,000
characters.

There is no `open_conversation`, `menu_pick`, `run_agent`, `proof_plan_write`, `verdict_propose` or
`shelve_worker`: each acts on a goal.

## The daily look

The fleet's eyes on itself: once a day it reads what the supervisors cost and what came of it, and
says what would make the fleet run better or cost less. It is how waste is found without the overseer
reading Insights for it. `FleetLook` (`src/supervisor/fleetLook.ts`, threaded through
`src/system/system.ts`) runs it.

- **When.** At the end of a cycle, once per UTC day, and only when some supervisor other than the
  fleet's woke in the last day and some wake is older than a day: a fleet that did nothing, or has
  not yet run a day, has nothing to look at, and the look costs a turn. `POST /api/insights/look` (_Run the fleet's look now_ on Insights' findings) starts one at
  any time; it answers 202, or 409 while `supervisor.fleet` is off or a look is being started.
- **What it is handed.** The look is a `timer` event with `payload.look`, keyed `fleet_look:<day>`
  (or `fleet_look:now:<ms>`). Before it is enqueued the open issues on LubbDubb's own tracker are read
  (`UpstreamIssues.listOpen`, `src/tickets/upstream.ts`: numbers and titles only, nothing of the
  project is sent) and carried in the payload; a read that fails is recorded and the look goes on
  without them. Its wake message adds **The daily look** (`fleetLookLines`,
  `src/insights/fleetLook.ts`): per level, the week's wakes, how many acted and failed, cost against
  the week before and the cost of wakes that did nothing, the share of input read from the prompt
  cache and input tokens a wake; how often a budget held a wake; what became of each kind of advice;
  what a suggestion may name (the project's skills, LubbDubb's areas); and the open LubbDubb issues
  (`upstreamLines`).
- **`fleet_suggest {target, area, why, upstreamIssue?}`** files one suggestion. `target` is `setting`
  (an `area` that is a value in the loaded config), `skill` (one of the project's skills: a folder under its
  `.claude/skills`, or `plugin:skill` from its declared plugin, [project-knowledge](project-knowledge.md#where-a-skill-lives)) or `harness` (one of `HARNESS_AREAS`, each a part of LubbDubb with the spec that
  owns it). `why` is one paragraph of at most 600 characters. `upstreamIssue`, harness only, names the
  open LubbDubb issue the suggestion adds to or contradicts, so the operator is offered a comment on it
  rather than a new issue. More than three suggestions by the fleet in a day are refused. A
  suggestion is a row in `finding_filings` on the subject `fleet:<target>:<area>`, its issue kept as
  the action `comment:<n>`, and is drawn on Insights ([insights](insights.md#the-fleet-look)).
- A quiet look is a good look: the closing line says to file nothing when nothing is worth changing.

## In the cockpit

- **Feed rows.** `SupervisorFeed.append` writes a row for goal `0` with `goal` null, so every fleet
  supervisor row reads as a fleet row in the feed and the standup.
- **The Orchestrator tab's supervisor tree** lists _The fleet_ first, above the modules
  (`SupervisorSection.fleet`, `web/src/components/OrchestratorPage.tsx`); opening it draws its card: its state, its last decision, wakes this hour, next
  look and waiting events. The demo cockpit's fixture world has one. `SupervisorSection.supervisors` lists goals only.
- **Coming up** names a fleet timer _the fleet_ rather than an issue.
- Its cards are cards with no origin, on Needs you like any other.

## Configuration

`supervisor.fleet` ([configuration](configuration.md#supervisor)), default `true`. Off, `SupervisorEvents` refuses every event
for goal `0` (`supervisorOn`, `src/supervisor/fleet.ts`), its own timers included, and the desk does not
wake it, so the fleet supervisor is never born and never woken; one already born keeps its row and
history and simply hears nothing more. Its model, effort and budgets are the `supervisor.*` keys every
supervisor shares.
