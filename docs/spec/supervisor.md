---
summary: 'One saved conversation per goal: its life, events, wakes and budget'
area: core
owns:
  - src/supervisor/**
  - src/system/systemSupervisor.ts
  - src/mcp/supervisorChannel.ts
  - src/mcp/goalRecordRead.ts
  - src/store/supervisor.ts
  - src/store/schema/supervisor.ts
  - src/types/supervisor.ts
  - src/dispatcher/supervisorPrompts.ts
  - src/worktree/salvage.ts
---

# The supervisor

A supervisor is a saved Claude Code conversation that owns one goal from the moment it is watched to
the moment it closes. One more, the fleet supervisor, owns the news no goal does ([fleet-supervisor](fleet-supervisor.md)). It is not a running process: it is resumed for one short turn when there is
news about its goal, and costs nothing while asleep.

## Invariants

- **One wake at a time per goal**; events that arrive during a wake are delivered together as the next one. → [§](#the-wake) · `test/supervisorWake.test.ts`
- **An event is delivered at least once and survives a restart**: it is acknowledged only after the turn that received it ended. → [§](#events) · `test/supervisorWake.test.ts`
- **A supervisor turn never holds a worker slot** and is never counted as a live agent, so supervision cannot starve the work it supervises. → [§](#the-turn) · `test/supervisorWake.test.ts`
- **The goal a supervisor acts on comes from its channel token, never from an argument** so one goal's supervisor cannot act on another's. → [§](#tools) · `test/supervisorWake.test.ts`
- **A supervisor never edits files, and runs a script or a query only through its tools**, every run recorded ([source-reads](source-reads.md)); it reads and it chooses. → [§](#the-turn) · `test/supervisorRunner.test.ts`
- **An event held for the next wake causes no wake**; it is claimed with the events of the next one. → [§](#events) · `test/standingReads.test.ts`
- **No goal's supervisor wakes for an issue a world snapshot taken before the goal's birth does not list**; its events stay queued until a snapshot lists it or is taken after the goal was born. → [§](#the-wake) · `test/supervisorUnseenGoal.test.ts`
- **Wakes are budgeted per goal and per fleet**, and a goal over either budget queues its events instead of waking. → [§](#budget) · `test/supervisorWake.test.ts`
- **A login that is refused raises one ask and holds every model turn, never one retry per goal**, and spends no budget, so turns resume as soon as it works. → [§](#a-login-that-has-expired) · `test/loginExpired.test.ts`
- **An open goal's supervisor never sleeps with nothing to wake it**: a clean wake that leaves none gets a safety-net timer, and a second in a row raises a card. → [§](#stranded) · `test/supervisorWake.test.ts`
- **Nothing on a cycle's path waits for a wake**; a turn runs beside the cycle that started it, so a ten-minute turn never stalls the fleet. → [§](#the-wake) · `test/supervisorWake.test.ts`

## Life

| Moment    | What happens                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| **Birth** | The first event for a watched issue with no supervisor creates its row and a `goal_opened` event.           |
| **Wake**  | Undelivered events exist and no wake is running for the goal. One turn runs ([the wake](#the-wake)).        |
| **Sleep** | The turn ends. Nothing runs until the next event.                                                           |
| **Renew** | After `supervisor.turnsPerSession` turns the next wake starts a fresh session seeded from its notes.        |
| **Death** | The goal's issue is closed and nothing is owed on it. A final feed row is written and the row is `retired`. |

**Renewal.** A session's first turn launches with `--session-id`, every later one with `--resume`. A
wake starts a fresh session id when the supervisor has none, when its session has completed no turn
(a first turn that failed may or may not have left a transcript, and `claude` refuses `--session-id`
on an id that has one), when it has completed `supervisor.turnsPerSession`, or when its last wake
failed while resuming, since a session that cannot be resumed would fail every wake after it. A fresh session for a
supervisor that has woken before carries a preface in its wake message saying it is resuming from
its notes.

**Death.** Checked for every idle supervisor each time the desk runs: the world baseline shows the
goal's issue `closed`, no event is undelivered but those held for a next wake, no pick is pending and no `close_out` task is open
on `issue:<n>` (`src/supervisor/retire.ts`). It writes a `decided` row, then `retire`s the row;
`SupervisorEvents` writes nothing for a retired supervisor afterwards.

A supervisor row (`src/store/supervisor.ts`, table `supervisors`) holds the goal (issue number), the
session id, the status (`idle`, `waking`, `retired`), the notes, the turn count overall and in the
current session, the failed wakes in a row, the last wake, and the start and limit of the goal's
watch, and when and why the operator last extended it ([post-merge](post-merge.md#extending-the-maximum-watch)). Each wake started is a row in `supervisor_wakes`,
which is what the hourly budget counts. The row names the session the wake ran in, so a goal's
sessions, renewals included, can be listed and read ([feed](feed.md#the-transcript)).

## Events

Table `supervisor_events`: goal, kind, a one-line summary, a JSON payload, a `dedupe_key` (unique,
so a source that re-reads the same fact enqueues it once), when it was created, the wake that
claimed it and when it was delivered. A wake claims a goal's unclaimed events, and either
acknowledges them when its turn ends or releases them for the next wake.

| Kind                                                                 | Raised when                                                                                                                                                                                                                      |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal_opened`                                                        | The supervisor is born. Carries the issue.                                                                                                                                                                                       |
| `menu_changed`                                                       | The moves offered for the goal, or what holds one, differ from the last set offered.                                                                                                                                             |
| `world`                                                              | A `WorldEvent` concerns the goal's issue or one of its pull requests.                                                                                                                                                            |
| `agent_finished`                                                     | A worker on the goal ended: its task, how it ended, what it concluded.                                                                                                                                                           |
| `move_outcome`                                                       | A move the supervisor chose was executed, rejected, skipped or dropped.                                                                                                                                                          |
| `operator_answered`                                                  | The operator answered a card, settled a task, decided a proposal, left a note, or edited or asked for a reading of a proof item ([post-merge](post-merge.md#the-operator-edits-or-reads-an-item)).                               |
| `arrived`                                                            | The goal's merged work reached an environment.                                                                                                                                                                                   |
| `evidence`                                                           | A worker recorded evidence for the goal ([post-merge](post-merge.md#evidence)).                                                                                                                                                  |
| `timer`                                                              | A timer the supervisor set came due.                                                                                                                                                                                             |
| `plan_proposed`                                                      | For a goal: its plan is on the operator's card, awaiting its sign-off ([moves](moves.md#a-plan-goes-straight-to-the-operator)); for a feature, a plan to review ([feature-supervisor](feature-supervisor.md#the-plan)).          |
| `watch_limit`                                                        | The maximum watch was reached ([post-merge](post-merge.md#the-maximum-watch)).                                                                                                                                                   |
| `watch_extended`                                                     | The operator gave the goal's maximum watch more time ([post-merge](post-merge.md#extending-the-maximum-watch)).                                                                                                                  |
| `worker_waiting`                                                     | A worker has waited long on the operator while work queues ([shelving](shelving.md)).                                                                                                                                            |
| `app_error`                                                          | An app error was put on the goal ([post-merge](post-merge.md#an-error-on-the-goal)).                                                                                                                                             |
| `fleet_note`                                                         | The fleet supervisor told this goal's supervisor something ([fleet-supervisor](fleet-supervisor.md#tools)).                                                                                                                      |
| `fleet_stall`                                                        | For the fleet supervisor only: the fleet stopped dispatching ([fleet-supervisor](fleet-supervisor.md)).                                                                                                                          |
| `feature_note`                                                       | The goal's feature supervisor changed its notes or told it something ([feature-supervisor](feature-supervisor.md)).                                                                                                              |
| `feature_answered`                                                   | The goal's feature supervisor, or its feature's module supervisor, answered its question ([feature-supervisor](feature-supervisor.md#questions), [module-supervisor](module-supervisor.md#questions)).                           |
| `goal_joined`, `goal_question`, `inbox_shared`                       | For a feature supervisor only ([feature-supervisor](feature-supervisor.md#what-wakes-it)).                                                                                                                                       |
| `module_note`                                                        | Its module's supervisor changed its notes or told it something; a goal hears it only from `notify_goal` ([module-supervisor](module-supervisor.md#telling-a-goal)).                                                              |
| `module_answered`                                                    | For a feature supervisor only, from its module's ([module-supervisor](module-supervisor.md)).                                                                                                                                    |
| `feature_joined`, `feature_question`, `feature_changed`, `pr_merged` | For a module supervisor only ([module-supervisor](module-supervisor.md#what-wakes-it)).                                                                                                                                          |
| `count_tripped`                                                      | For the fleet, a feature or a module supervisor: a count it owns tripped on Insights ([insights](insights.md#who-counts-and-who-judges)).                                                                                        |
| `check_ended`                                                        | For the fleet, a feature or a module supervisor: the fortnight after the operator acted on a finding it filed is up ([insights](insights.md#after-you-act)).                                                                     |
| `read_matched`, `read_failing`, `read_ended`                         | A standing read the supervisor registered matched, kept failing or ended ([source-reads](source-reads.md#standing-reads)).                                                                                                       |
| `question_answered`                                                  | For a feature or module supervisor: a question it asked has its answer ([source-reads](source-reads.md#questions)).                                                                                                              |
| `notes_corrected`                                                    | For a feature or module supervisor: the operator rewrote its notes from the cockpit ([feature-supervisor](feature-supervisor.md#correcting-the-notes)).                                                                          |
| `doc_change_asked`                                                   | For a module supervisor only: the operator asked, from a finding, that its document say what it shows ([insights](insights.md#acting-on-a-finding)).                                                                             |
| `source_changed`                                                     | For a feature or module supervisor: a signals refresh changed an entry it owns ([signals](signals.md#who-it-wakes)).                                                                                                             |
| `goal_built`, `review_departure`, `goal_decision`, `plan_stale`      | For a feature supervisor only ([feature-supervisor](feature-supervisor.md#what-wakes-it)).                                                                                                                                       |
| `local_queue`                                                        | The goal's local-queue run was blocked, held, ended or taken out, or the environment supervisor told it something; for the environment supervisor, news of the queue ([local-queue](local-queue.md#the-environment-supervisor)). |

An event may be **held**: written for the supervisor's next wake without causing one. A held event is
not what `goalsWithUndeliveredEvents` counts, so a goal holding only held events does not wake, and
nothing it holds keeps it from [death](#life); the next wake claims it with the rest and it is
acknowledged or released with them. Held events have two sources: a standing read delivered `next`
([source-reads](source-reads.md#deliver)), and a proof-plan check read whose verdict is the item's last one
([source-reads](source-reads.md#proof-plans)).

A pull request's events reach the supervisor of the goal it delivers. An event with no goal is not
enqueued: work that belongs to no goal passes through ([moves](moves.md#pass-through)).

Every kind above has a source. `menu_changed` and `move_outcome` are raised by the supervised dispatcher
([moves](moves.md)), `operator_answered` by `wireOperatorAnswers` ([reaching-the-operator](reaching-the-operator.md#the-answer)),
`arrived`, `timer` and `watch_limit` by the timer desk, `watch_extended` by `extendWatch`, `read_matched`, `read_failing` and `read_ended`
by the standing-read desk ([source-reads](source-reads.md#standing-reads)), `question_answered` by
`ReadQuestions` ([source-reads](source-reads.md#questions)), `evidence` by `evidence_record`
([post-merge](post-merge.md)) and by a proof-plan check read ([source-reads](source-reads.md#proof-plans)),
`source_changed` by `tellSourceChanged` ([signals](signals.md#who-it-wakes)), `goal_built` and
`review_departure` by the feature reviews (`src/supervisor/feature/featureReviews.ts`), `local_queue`
by the local-queue desk and the environment supervisor ([local-queue](local-queue.md)), `worker_waiting` by `wireWaitingWorkers` ([shelving](shelving.md)) and `app_error` by `SupervisorAppErrors`
([post-merge](post-merge.md#an-error-on-the-goal)). The two in `src/supervisor/sources.ts`:

- **`world`.** The `WorldEvent`s a cycle records are held until that cycle ends, when the world
  baseline is the one they were diffed into, and then sorted to goals: an `issue:<n>` ref is goal
  `n`; a `pr:<n>` ref is the goal its work-graph node roots in, or else the issue that links it.
  Keyed `world:<event id>`. News of an issue nobody supervises is dropped: a supervisor is born from
  its goal's first menu ([moves](moves.md#the-menu)), which only a watched goal has, so an unwatched
  issue or a container never gets one from the tracker's chatter.
- **`agent_finished`.** A worker on the goal ended: its title, rule, status, who ended it, and its
  conclusion when it was the one that concluded the goal. Keyed `agent:<agent id>`. Its goal is the
  `issue:<n>` subtree of its origin, or for a `pr:<n>` origin the goal that pull request delivers, as
  for a world event: a review or CI worker on a part's pull request is the goal's worker too. Dropped,
  like a world event, where the goal has no supervisor.
- **`agent_finished`, left work.** A code worker on a `pr:<n>` origin that ended `done` while the pull
  request's head is still the one it started from (`tasks.start_head`, set at dispatch from the world)
  and the pull request still has unhandled review threads. Checked when each cycle ends, against that
  cycle's world, for workers that ended before it was read and in the six hours before; keyed
  `left_work:<task id>`, so it is said once. Without it a worker that answered nothing ends quietly,
  the pick reads `started`, and the supervisor takes the move as under way.

Sources enqueue; they never wake. Enqueueing (`SupervisorEvents.enqueue`,
`src/supervisor/events.ts`) is a synchronous store write that never throws to its caller, so a
source cannot fail because a supervisor is busy, limited or missing; a failure is recorded in the
error log. It creates the supervisor when there is none, with its `goal_opened` event first. It
writes nothing for a retired supervisor and nothing when the
dedupe key is already taken, and it emits `enqueued` with the goal when it wrote.

## The wake

`SupervisorDesk` (`src/supervisor/supervisorDesk.ts`) runs as the last pass of every cycle (the
pulse's `supervisors` entry, phase `afterExecute`) and two seconds after an event is enqueued, so a
burst of events wakes once. It retires what is
[done](#life), then, for each goal with unclaimed undelivered events, no wake running and budget
left, it:

1. Marks the supervisor `waking` and claims the goal's undelivered events, then records the wake in
   `supervisor_wakes`.
2. Writes a `woke` feed row: the events, each in a few words.
3. Runs one turn ([the turn](#the-turn)) with the wake message.
4. On a clean end: acknowledges the events, clears the failure count, counts the turn, marks the
   supervisor `idle`, checks the goal is not [stranded](#stranded), writes `slept` naming the next timer or that there is none, and triggers a
   local cycle if a pick was added during the wake. If any goal has events waiting, the desk runs
   again at once, which is how events that arrived during the wake are delivered as the next one.
5. On a failure: writes an `error` feed row, releases the events so the next wake carries them,
   counts the failure and marks the supervisor `idle`. It is not retried until a back-off has passed:
   30 seconds after the first failure in a row, doubling with each one after it, capped at five
   minutes, and cleared by a wake that does not fail. A goal whose wakes keep failing raises one card
   ([budget](#budget)).

A wake that fails before a turn was launched (the tool channel is not listening, its launch config
could not be written, `sources.mcpConfig` is refused, or the process could not be spawned) ends with
outcome `unlaunched` rather than `failed`, and its `error` row names which of those it was, with the
underlying message for a launch config that could not be written. Each channel (`SupervisorChannel`
and the workers' `McpBridgeServer`) makes its config folder again before every launch config it
writes, so a folder removed under a running harness costs no wake.

**A goal waits for the world.** A goal's supervisor reads its goal from the world baseline (the
wake message, `goal_read`), but its birth needs no snapshot: an operator's note on an issue the
harness has not yet seen creates it at once. So a goal whose issue the world baseline does not list,
when that baseline was taken before the goal's supervisor was created,
does not wake; its events stay queued, one `refused` feed row says _wake held: #N is not in the
world snapshot yet_, and no further one until it wakes. The first desk run after a snapshot that
lists the issue, or that was taken after the goal's birth, wakes it: a fresh snapshot that still
leaves the issue out (an Azure work item assigned to someone else, an issue closed before it was
seen) will not list it later either, so waiting would hold the goal for good. A snapshot that stops refreshing, as when the fleet is held by
[orphaned runs](runtime.md#the-hold), therefore holds a new goal rather than waking it on a world
that cannot answer what its ticket asks. A store with no baseline at all holds nothing: the
baseline is persisted, so that is only a fresh store before its first world fetch. The fleet's, an
environment's, a feature's and a module's supervisors are not held: none of them is a goal's issue.

A wake runs beside the cycle that started it and is never awaited by it, and nothing a turn does can
fail a cycle. On boot, a supervisor a crash left `waking` is set `idle` and every claimed but
unacknowledged event is released, since no wake survives a restart.

The wake message (`src/supervisor/wakeMessage.ts`) is rendered from, in order: the goal itself
(`src/supervisor/goalBrief.ts` — the ticket's title, state and the start of its description, the
plan and its parts, with who released it and when once it is released ([planning](planning.md#a-release-is-news)), the pull requests with their CI, the workers on it, what is waiting on the
operator — every open ask on the goal that is not the supervisor's own card, such as a plan's approval
or a worker's question — each pending amendment to the running plan with the card it is on, or
plainly that it has **no card** and nobody has been asked (`goalAmendments`,
`src/plans/amendmentCards.ts`), so a supervisor never infers a card from its notes — the proof plan, the readings and the watch, and each open pull request's preview decision, [previews](previews.md#when-it-is-asked)), the events (kind, summary, and only the part of the payload the summary does not
already say), the goal's current menu ([moves](moves.md#the-menu)) by key and summary with held moves
listed apart and why each is held, what is already chosen and waiting (pending picks, the
open cards on the goal, its questions to its feature, and those its feature passed up to its module), its timers, its feature's notes
where it has a feature supervisor ([feature-supervisor](feature-supervisor.md#context-flows-down)), and the notes, then
its standing reads and the scripts and sources it may read through the harness ([source-reads](source-reads.md#in-the-wake-message)). It carries enough that a turn calls
`goal_read` only for what it leaves out — the whole ticket, CI checks, review threads, a reading's
detail. It is the turn's user message, sent after the supervisor prompt
and never interpolated into it.

**What is waiting says whose it is.** Each open card carrying the goal's mark is listed as one the
supervisor raised (`card`, `conversation_fallback`, `proof_plan`, `story_change`, `doc_change`) or as
one the harness raised about it (`not_waking`, `stranded`, `shelved`), which asks nothing on its
behalf, so a desk's card is never taken for the supervisor's own ask. An `ask_operator` or
`open_conversation` the previous wake had refused, and did not make good later in that wake, is
listed as _Not asked_ with the refusal: a refused ask raised nothing, and the next wake says so
whatever the notes from the last one claim (`refusedAsks`, `src/supervisor/wakeCards.ts`). A reserved
supervisor's rows have no goal, so for the fleet's and the environment's it reads them through their
wakes ([feed](feed.md#streaming)).

**The worktree slots, read as the wake starts.** Where the goal's menu offers a move or a pick is
waiting, the message carries a _Worktree slots_ section, read from the pool as the wake begins
(`Worktrees.reading`, `src/worktree/salvage.ts`) without taking anything: whether a move on a branch
in no slot would get one now — a slot still to add, a spare or idle one, or one whose uncommitted
work a dispatch would stash to a salvage ref and take ([worktrees](worktrees.md#exhaustion)) — and
each slot's branch and what holds it. A move's slot refusal is evidence only while nothing has
changed, and a supervisor that holds stops making the picks that would refresh it; this section is
what tells a hold for a slot, on its next wake, that the slot is free. A reading that fails records
an error and leaves the section out; it never fails the wake.

**A resumed wake sends only what may have changed.** When the turn resumes a session that already
holds an earlier wake of this goal (`--resume`, and not a [renewal](#life)), the session has the
earlier messages, so two parts are not sent again: the supervisor's own notes, which only its
`notes_write` changes and `goal_read` returns, and its feature's ticket, notes and brief, which are shown
again in full whenever a `feature_note` event is in the wake — the event every change to either
sends — and otherwise cut to the feature's number and title. The goal summary is always sent in full,
so every wake still carries what was asked for. A goal's supervisor only: a feature's, a module's, the
fleet's and an environment's wake messages are unchanged.

## The turn

One headless Claude Code turn (`src/supervisor/runner.ts`):

- Launched with the stream transport, `--session-id` on a session's first turn and `--resume` after
  ([renewal](#life)), through the same session-flag function workers use, and with the supervisor
  prompt as `--append-system-prompt`.
- The working directory is `repoRoot`, the project's repository, so the project's own skills and
  `CLAUDE.md` are loaded. It is the same directory every turn, because a session resumes only in the
  directory it was created in.
- Tools: `--mcp-config` names the supervisor's channel alone (`--strict-mcp-config`); allowed are its
  twenty-one tools and reading (`Read`, `Grep`, `Glob`, `Skill`); `Bash`, `Edit`, `Write` and `NotebookEdit`
  are disallowed. A goal's supervisor never gets the project's sources; a feature's or a module's may
  ([feature-supervisor](feature-supervisor.md#sources), [module-supervisor](module-supervisor.md#sources)). A script or a query
  runs only through a tool that guards and records it ([source-reads](source-reads.md)), never by hand.
- The wake message is written as one stream-JSON user message. The first `result` event ends the
  turn: standard input is closed and the process exits, and is reaped if it has not within 30
  seconds. There is no sentinel and no nudge. A turn still running after ten minutes is failed, its
  process subtree reaped before the child is signalled.
- A `result` that is an error fails the turn, as does an exit before any `result`. Its reason is the
  result's text, prefixed with its subtype only where the subtype is not `success` (an error result
  says `success` as its subtype, which would read as the opposite of what happened).
- A turn whose error `result` says the Claude login was refused (`src/agents/headlessTurn.ts`:
  _Failed to authenticate_, an `authentication_error`, an expired OAuth token, an invitation to
  `claude auth login` or `/login`) ends `unauthenticated` rather than `failed`
  ([a login that has expired](#a-login-that-has-expired)). So does an exit with no `result` whose
  stderr invites `claude auth login` or `/login`; stderr also carries what MCP servers and tools
  print, so a bare _failed to authenticate_ there is not taken for the login.
- It writes no task row and no agent row, holds no slot and is not a live agent. Its cost and tokens,
  read from the `result` as a worker's are, are recorded on its `supervisor_wakes` row with how it
  ended — its input, of which the tokens read from and written to the prompt cache are kept apart,
  and its output. That cost is in the deployment's spend: the Usage chip's windows and the pets'
  beats add it ([observability](observability.md#two-tables-of-deltas-added-in-one-place)).
- A rejected `rate_limit_event` makes the turn `limited`: every supervisor's wakes pause until the
  reset it names (an hour when it names none), the events are released, and one `error` feed row
  says so. It is not counted as a failed wake.

`SupervisorBrain` (`src/supervisor/brain.ts`) is the seam: `runTurn({ goal, wakeId, message,
sessionId, resume, tools }) → Promise<TurnOutcome>`, where the outcome is `ok`, `failed` with why
(and `unlaunched` when no turn was started), `unauthenticated` with why, or
`limited` with the reset when known, each with its usage. The real brain is the process above, and
reaches the tools through the channel; `tools` are the same tools built for the wake, which a test's
scripted brain (`test/support/scriptedBrain.ts`, injected as the `supervisorBrain` build option)
calls directly, so no test spawns a model. The real brain launches through the `supervisorSpawner`
build option: left out, it is the agent spawner only where no transport is faked and no test runner
is present (`NODE_TEST_CONTEXT`), and a launch that would start a real `claude` anywhere else is
refused and fails the wake ([runtime](runtime.md#fakes)).

The model and effort are `supervisor.model` and `supervisor.effort`
([configuration](configuration.md#supervisor)); an empty effort passes no `--effort` ([configuration](configuration.md#effort)).

## Stranded

A supervisor can hold believing something will wake it that will not — a card it thinks the
operator has, an answer it thinks is coming. Nothing errors and the goal stops for good, which is
exactly the silence the mission says never reads as success. So after a clean wake of an issue goal
(not the fleet, an environment, a feature or a module) whose issue is open, `catchStranded`
(`src/supervisor/stranded.ts`) asks whether anything will wake it: a pending timer, a pending pick,
an open ask on the goal, an open question to its feature or module, a standing read, or an active
worker. If none:

- it sets one timer an hour out whose note says so — that there is no open card, question, pick,
  worker or read, and nobody is waiting on it — so the next wake starts from the fact it got wrong;
- if the wake was itself woken by that timer, it sets no other and raises one card, _The supervisor
  for #N is waiting on nothing_ (an `answer_question` escalation whose context is
  `{ supervisor: { goal, kind: 'stranded' } }`), so a supervisor that keeps holding costs one wake an
  hour once, not every hour.

**An ask about a pull request problem the harness cannot see go away is not a wait**: a spent review or
answers fix (`mayOutliveProblem`), which no sweep takes down before the pull request ends
([pull-requests](pull-requests.md#an-ask-about-a-problem-that-has-gone)).

**A card of its own that may already be answered is not a wait, once.** A card counts as an open ask
unless the wake that just ended was told news of a pull request the card names
([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)) and left it standing. If nothing else
would wake the goal, the hour's timer is set with a note saying to look at the card again. The wake it
causes is a second look, so a card still standing after it counts as a wait and no further card is raised.

Each writes a `decided` feed row. The safety-net timer is not counted as something that wakes the
goal, and is dropped at the end of any wake that leaves something else that will, so it never fires
ahead of a timer the supervisor set itself.

## The prompt

The built-in prompt is the `PromptId` `supervisor` (`src/dispatcher/supervisorPrompts.ts`, sample in
`docs/prompt-templates/supervisor.md`), operator-overridable like every other. Its one placeholder
is `{skill}`, the judgement skill's name. It states the role, how a supervisor exists (woken for a
turn, choosing only through its tools), each of its everyday tools and when to use it, and these
rules of conduct. The tools for standing reads (`read_register`, `read_change`, `read_stop`,
`read_hand_up`), `preview_decide` and `review_decide` are introduced by the wake message, when it
has something for them:

- Each tool's arguments, which are required, and that a refused call is corrected once and never
  repeated unchanged.
- Choose the smallest next step. Doing nothing is a choice and is made with `hold`.
- Never build on a guess: an unclear ticket goes through its offered appraisal, or one card, and is
  not planned until it is answered.
- Every choice carries a one-line reason written for the operator.
- Where the project supplies a judgement skill ([project-knowledge](project-knowledge.md#the-judgement-skill)),
  follow it.
- A card for a one-tap answer, a conversation for something to talk through, nothing when no person
  is needed ([reaching-the-operator](reaching-the-operator.md#which-one)).
- Never claim something is proven without evidence; silence is not a pass.
- Write the proof plan when the work is planned, or at the latest when it merges, and keep the notes
  current without rewriting them on a turn that only held.
- Keep in the notes the decisions, their why and the evidence for them; never copy the ticket into
  them ([notes](#notes)).

## Tools

The supervisor's channel is its own (`src/mcp/supervisorChannel.ts`), separate from the worker and
desktop channels: its own socket, served by the same socket server and reached by the same bridge
script. A token is minted per wake and bound to `{goal, wakeId}`, written to a launch config the turn
names with `--mcp-config`, and released, with its file, when the turn ends. A call resolves the token
to its goal and wake and is served by the tools built for them; a released or unknown token is
refused. `main` starts it at boot.

| Tool                | Does                                                                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal_read`         | The goal as the harness holds it: issue, plan, pull requests, workers, evidence, menu.                                                                                                                      |
| `menu_pick`         | Chooses an offered move, optionally with a note ([moves](moves.md#picking)).                                                                                                                                |
| `run_agent`         | A free move: a worker with a brief of the supervisor's own ([moves](moves.md#free-moves)).                                                                                                                  |
| `local_queue_add`   | While the local queue is on, queues the goal's `local` items on its branch ([local-queue](local-queue.md#the-entry)).                                                                                       |
| `preview_decide`    | Decides whether a goal's pull request is worth a local preview, and what to show ([previews](previews.md#the-decision)).                                                                                    |
| `answer_question`   | Answers one of its agents' questions, or releases a blocked goal, with what the answer rests on ([guidance](guidance.md)).                                                                                  |
| `forward_question`  | Passes such a question to the operator as the agent's card, with its gap ([guidance](guidance.md#an-agents-question)).                                                                                      |
| `ask_operator`      | A card ([reaching-the-operator](reaching-the-operator.md#a-card)).                                                                                                                                          |
| `card_withdraw`     | Takes down a card of its own that no longer needs an answer ([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)).                                                                         |
| `open_conversation` | A conversation ([reaching-the-operator](reaching-the-operator.md#a-conversation)).                                                                                                                          |
| `timer_set`         | Wake me later ([post-merge](post-merge.md#timers)).                                                                                                                                                         |
| `proof_plan_write`  | Proposes the goal's proof plan ([post-merge](post-merge.md#the-proof-plan)).                                                                                                                                |
| `verdict_propose`   | Proposes the goal's verdict ([post-merge](post-merge.md#the-verdict)).                                                                                                                                      |
| `plan_signoff`      | Endorses, or raises concerns on, the goal's plan already on the operator's card, which the wake message carries in full with what to check it for ([moves](moves.md#a-plan-goes-straight-to-the-operator)). |
| `notes_write`       | Replaces the goal's notes ([notes](#notes)).                                                                                                                                                                |
| `shelve_worker`     | Stops a worker waiting on the operator to free its slot ([shelving](shelving.md#shelving)).                                                                                                                 |
| `label_send_back`   | Says why a send-back on the goal happened, as a label ([insights](insights.md#send-back-reasons)).                                                                                                          |
| `label_gap`         | Says what a declined plan on the goal missed, as a gap label ([insights](insights.md#from-a-declined-plan)).                                                                                                |
| `explain_step_in`   | Says why the operator had to step in and what was done about it ([step-ins](step-ins.md#the-cause)).                                                                                                        |
| `read_register`     | A standing read the harness runs ([source-reads](source-reads.md#standing-reads)).                                                                                                                          |
| `read_change`       | Changes one of its standing reads.                                                                                                                                                                          |
| `read_stop`         | Stops one of its standing reads.                                                                                                                                                                            |
| `read_hand_up`      | Hands a standing read to its feature once its verdict is signed off ([source-reads](source-reads.md#handing-a-read-up)).                                                                                    |
| `review_decide`     | Records its decisions on the review across the goal's open pull requests ([review-across-parts](review-across-parts.md#deciding)).                                                                          |
| `hold`              | Decides to do nothing now, and says why.                                                                                                                                                                    |

Every tool but `goal_read` requires `reason`. Each call writes a feed row ([feed](feed.md)). A
refused call answers with what was refused and why, and writes a `refused` row; arguments that do
not fit a tool's schema are refused the same way, naming each missing field and asking for the call
again with every required one. The registry is `src/supervisor/tools.ts`, one
file per tool under `src/supervisor/tools/`, each handed the goal and wake it was built for and the
dependency bag `SupervisorDeps` (`src/supervisor/deps.ts`).
`SupervisorDeps.autonomy` is the one `Autonomy` of the system, built with the supervisor because it
reads its sources and tells it what a spot-check sent back; `proof_plan_write` and `verdict_propose`
ask it whether the goal's kind has let their sign-off go ([autonomy](autonomy.md#what-each-switch-lets-through)),
and the executor reads it late-bound.

`goal_read`'s view of the goal is `SupervisorDeps.goalView` (`src/supervisor/goalView.ts`): the
record the operator's desktop `goal_read` reads (`src/mcp/goalRecordRead.ts` — issue, plan and
parts, decisions, asks, validation, environments), with the goal's pull requests as `world_read`
shows them (CI, unresolved threads), the workers active on it and its open asks.

## Notes

The notes are the supervisor's own memory of the goal, at most 4,000 characters, replaced whole by
`notes_write`; a longer write is refused and changes nothing. They are what a renewed session starts from, so they hold what was decided and why,
and the evidence for it, not a transcript. Every part's builder and reviewer is told them
([feature-supervisor](feature-supervisor.md#building-to-the-ruling)), so a decision on one part
that the others need goes here. They never copy the goal's ticket or its feature's
([feature-supervisor](feature-supervisor.md#the-record-and-the-notes)): the tracker is the record.

### Keeping what the operator said

What the operator says to a supervisor — a card answered, a question passed on and answered, a verdict
with a note, a note on the goal — is a decision nobody wrote down yet, and it must outlive the turn that
heard it. So a goal's, a feature's or a module's wake that carries an `operator_answered` event with
words in it (a `response`, `text` or `note`), or a feature's that carries a `goal_decision`
([feature-supervisor](feature-supervisor.md#decisions-travel-up)), is appended **Keep what the operator told you**
(`keepToldLines`, `src/supervisor/keepTold.ts`): write what it settles into the notes with
`notes_write` — what was asked, the answer, and that it is the operator's word — leaving out only what
the notes or the ticket already say. A feature is also told to suggest onto a story's ticket, with
`suggest_change`, what belongs there (an acceptance criterion, a requirement, a decision); a module,
into its document with `suggest_doc_change`. The notes hold it until that change is accepted
([feature-supervisor](feature-supervisor.md#the-record-and-the-notes)), so nothing reaches the
tracker without the operator.

A dismissal carries no words and is not appended, nor is the outcome of a story change, which is
already on the ticket. It is appended to the message, never a template placeholder, so a prompt
override cannot drop it. It is told, not enforced: a turn that skips it keeps nothing, as it always could.

## Budget

- `supervisor.maxWakes` turns run at once across the fleet. More wait.
- A goal gets `supervisor.wakesPerHour` wakes in any hour (a feature's supervisor
  `supervisor.featureWakesPerHour`, [feature-supervisor](feature-supervisor.md); a module's
  `supervisor.moduleWakesPerHour`, [module-supervisor](module-supervisor.md)), counted from `supervisor_wakes`,
  leaving out `unlaunched` and `unauthenticated` wakes, which spent no tokens: a fault that stops every launch must not
  silence the goal for an hour after it is fixed. Past that
  its events queue and one `refused` feed row says so, and no further one until it wakes again.
- The fleet gets `supervisor.fleetWakesPerHour` wakes in any hour, every goal's counted together,
  `unlaunched` and `unauthenticated` ones left out.
  Past that no goal wakes, every goal's events stay queued, and one `refused` feed row with no goal
  says so, with no further one until the count falls back under the budget. It is what keeps a first
  boot on many watched tickets from spending a model turn on each at once.
- "In any hour" is a rolling window: each wake counts for exactly 60 minutes after it started, then
  comes back. Nothing resets on the clock hour or at boot, since the count is read from the table.
  The state snapshot carries when each of the fleet's counted wakes comes back
  (`budget.fleetWakesBack`, whose length is `fleetWakesThisHour`, one query for both), so the cockpit
  can say when, and how many, and the operator's last reset while it is inside the hour (`resetAt`).
- **The operator can reset the budget** (`POST /api/supervisor/budget/reset`, the Reset button on the
  [Orchestrator tab](feed.md#the-orchestrator-tab)). A reset is the one row of `supervisor_budget_resets`,
  replaced by the next, and no wake started before it counts against any budget, the fleet's or a
  goal's. It survives a restart. It appends one `decided` feed row with no goal saying how many of
  the fleet's wakes it freed, and runs the desk at once, so queued events wake without waiting for
  the next event or cycle. It is the operator's call, never a supervisor's: no tool can reset it.
- Three failed wakes in a row for one goal raise one card, _The supervisor for #N is not waking_ (an
  `answer_question` escalation whose context is `{ supervisor: { goal, kind: 'not_waking' } }`), and
  no further card until a wake succeeds. The first wake that succeeds after it settles it
  (`settleResolved`, with when the wakes recovered); settling it sends the supervisor no
  `operator_answered` event, since nothing was answered.
- Events enqueued within two seconds of each other wake once.
- A usage limit pauses every goal's wakes ([the turn](#the-turn)).
- A refused login holds every goal's wakes ([a login that has expired](#a-login-that-has-expired)).

## A login that has expired

The Claude login every model turn runs on can expire or be revoked. Then every turn launches and is
refused before any model work is done, so retrying per goal only multiplies one fault: with eleven
goals backing off separately, sixty refusals once filled the fleet's hourly budget, and the fleet
stayed silent for an hour after the operator had signed in again. A refused login is therefore one
fault of the fleet, handled once, by `LoginGate` (`src/supervisor/loginGate.ts`), which the
supervisor desk, the priorities, signals and standup turns all share.

- A turn that ends `unauthenticated` releases its events and marks its supervisor `idle`, as a usage
  limit does. It is not a failed wake: it counts toward no back-off and no _not waking_ card, and it
  is left out of every hourly budget, the supervisors' (per goal and fleet), the priorities' and the
  signals'. A scheduled standup refused at sign-in does not count as the day's standup.
- The first refusal holds every model turn: no supervisor wakes, and no priorities, signals or
  standup turn starts (the operator's _refresh now_ and _write now_ are refused with the reason).
  The turns already running when it arrived end as they will, so the fault costs at most one round of
  concurrent turns.
  The inbox's turns and a source read's question turn are not held: they treat a refused login
  as a failed turn, as before, and neither hold nor open the gate. Workers are not held either.
- It raises one card, _The Claude login has expired_ (an `answer_question` escalation whose context
  is `{ supervisor: { goal: 0, kind: 'login_expired' } }`), saying what the refusal said and how to
  sign in again (`claude auth login`, or `claude setup-token` with `CLAUDE_CODE_OAUTH_TOKEN`), and one
  `error` feed row with no goal. No second card is raised while it is open. Answering or dismissing
  it sends no supervisor an event.
- While held, one probe turn may launch every five minutes, and at once when the operator answers or
  dismisses the card: whichever desk next has a turn to run takes it. A probe refused again keeps the
  hold (and raises the card again if it was answered). The first turn that is not refused (it ends
  `ok`, `failed` after launching, or `limited`) opens the gate: the card is settled
  (`settleResolved`), one `decided` feed row says so, and every desk runs again with no restart and
  no wait for an hourly window.
- Every desk the gate holds runs again when it lets a probe through (on its timer or the operator's
  answer), so the probe does not wait for a cycle or for a goal with queued events.
- A turn that never launched (`unlaunched`, or a brain that threw before a turn ran) neither opens
  the gate nor spends its probe: the next desk may try at once.
- The hold lives in memory, so a restart rebuilds it from the card: a gate that finds an open
  `login_expired` card starts held and lets its first probe through at once, so the card is settled
  by the first turn that works after the restart.
- The cockpit tags a wake that ended `unauthenticated` _login refused_, and a refresh or standup
  that did says it was refused at sign-in.
- The fix is always to sign in again. Never set `ANTHROPIC_API_KEY` to get past it
  ([configuration](configuration.md#secrets)): that moves the whole fleet onto API billing.
