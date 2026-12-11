---
summary: 'The proof plan, evidence, timers, the maximum watch, the verdict'
area: core
owns:
  - src/supervisor/{watch,verdict,proofPlans,timers,arrivals,postMerge}.ts
  - src/supervisor/tools/{proofPlanWrite,verdictPropose,timerSet}.ts
  - src/server/watchBoard.ts
  - src/server/routes/watches.ts
  - web/src/components/WatchPage.tsx
  - src/types/watch.ts
  - src/wire/watch.ts
---

# After the merge

What a change must be shown to do, on its branch and once it is released, depends on the product and
on the goal. So the supervisor writes a proof plan for its goal, has it run using the project's own
skills, watches on
timers it sets itself, and proposes a verdict only when there is evidence.

## Invariants

- **A proof plan looks for good as well as harm**: one with every item looking for `harm` is refused, so a goal cannot be signed off knowing only that nothing broke. → [§](#what-an-item-looks-for) · `test/supervisorVerdict.test.ts`
- **A verdict of `proven` is refused unless every `harm` and `effect` item of the accepted proof plan has evidence that passed, every `usage` item has a reading that answered (`pass` or `fail`), and every watch saw the changed path run**; silence is never a pass. → [§](#the-verdict) · `test/supervisorVerdict.test.ts`
- **A proof plan written without the project's proof plan skill says what it cannot check**: `proof_plan_write` refuses an empty `cannotCheck` when the skill `supervisor.proofPlanSkill` names (`proof-plan` by default) is not one of the project's skills, a `.claude/skills` folder or the declared plugin's ([project-knowledge](project-knowledge.md#where-a-skill-lives)), and the operator's card shows it. → [§](#the-proof-plan) · `test/proofPlanCannotCheck.test.ts`
- **A supervisor cannot record evidence**; evidence is recorded by a worker or by the harness, with the raw output it rests on. → [§](#evidence) · `test/proofReads.test.ts`
- **A `local` item names no environment**: it runs on the goal's branch, in a checkout, before the merge. → [§](#local-items) · `test/supervisorLocalProof.test.ts`
- **A capture is served only by naming a goal and an evidence row**, never a file name. → [§](#evidence) · `test/supervisorLocalProof.test.ts`
- **Evidence is append-only**; a later reading never overwrites an earlier one. → [§](#evidence) · `test/supervisorPostMerge.test.ts`
- **No timer is set past the goal's maximum watch**, and at the limit the supervisor must propose a verdict or ask. → [§](#the-maximum-watch) · `test/supervisorPostMerge.test.ts`
- **A supervisor never polls for a release**: while a delivered goal's merged work has reached no environment, `timer_set` is refused and the `arrived` event is what wakes it next. → [§](#waiting-on-the-release) · `test/supervisorPostMerge.test.ts`
- **`goal_read` says, per environment, which release it is on and whether it has deployed since the goal's last merge**, so "not released yet" and "released and missing" read differently. → [§](#waiting-on-the-release) · `test/supervisorPostMerge.test.ts`
- **A verdict closes nothing**; the operator signs it off and the ticket stays theirs to close. → [§](#the-verdict) · `test/supervisorWalk.test.ts`
- **An arrival is a supervisor event and never a `WorldEvent`**, which would un-park the goal. → [§](#arrival) · `test/supervisorPostMerge.test.ts`
- **An app error reaches a supervisor only when it is put on its goal by a link or by a guess of `medium` or above**, once per episode; a `low` guess, an unlinked error or a goal with no supervisor wakes nothing. → [§](#an-error-on-the-goal) · `test/supervisorAppErrors.test.ts`
- **A check-set record with no pending `validation_plan` proposal never holds a delivered goal's close-out.** → [§](#the-close-waits-on-a-live-ask-not-an-unanswered-record) · `test/deliveryCloseOut.test.ts`
- **The Watch tab lists a goal once it has merged or its watch has started, and never one with neither**; a declined verdict is never read as the goal's. → [§](#the-watch-tab) · `test/watchTab.test.ts`
- **The Watch tab's filter is a place**, kept in the address bar. → [§](#the-watch-tab) · `test/watchTab.test.ts`
- **A check-set record that kept the planner's `note` but lost its stamps — an operator's reject — reads as not accepted.** → [§](#a-sent-back-check-set-is-not-accepted) · `test/validationPlanApproval.test.ts`

## The proof plan

`proof_plan_write { items, doneWhen, [cannotCheck], reason }` proposes the plan. An item is:

| Field         | Meaning                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `id`          | A short slug, unique in the plan.                                                                                      |
| `kind`        | `local` (run once on the branch before merge), `test` (run once after release) or `watch` (read repeatedly).           |
| `looksFor`    | `harm`, `effect` or `usage` ([what an item looks for](#what-an-item-looks-for)).                                       |
| `what`        | What is being shown, in one sentence.                                                                                  |
| `how`         | The project skill or script that shows it ([project-knowledge](project-knowledge.md)), or for a `watch`, `read:#<id>`. |
| `passWhen`    | What counts as a pass.                                                                                                 |
| `seenWhen`    | What counts as the changed path having run. Required for a `watch`.                                                    |
| `environment` | Where, when the project has more than one. Never on a `local` item.                                                    |
| `branch`      | A `local` item only: the branch of the pull request whose work it tests, for a goal with more than one.                |

`cannotCheck` says what the plan cannot check, and why. It is required when the project has no
proof plan skill, the one `supervisor.proofPlanSkill` names wherever it lives
([project-knowledge](project-knowledge.md#where-a-skill-lives)): without the project's own knowledge the plan is generic, and
the operator must read what it leaves unproven before accepting it
([project-knowledge](project-knowledge.md#what-the-project-supplies)).

Table `proof_plans`: goal, version, the items, `doneWhen`, `cannotCheck`, a status (`proposed`, `accepted`,
`sent_back`) and the operator's note.

- The items are refused unless each `id` is unique, `what`, `how` and `passWhen` are not empty, a
  `watch` item has `seenWhen`, a `local` item has no `environment`, only a `local` item has a `branch`, a `usage` item is a `watch`, at least one item looks for `effect` or
  `usage`, and there is at least one. A refused plan writes nothing.
- A proposed plan raises one card for the operator (`EscalationInbox.create`, type
  `approve_change`, options _Accept_ and _Send back_). Its prompt names the goal and the version,
  one line per item, `doneWhen`, and `cannotCheck` when there is one. Its context carries the goal's root origin and
  `supervisor: { goal, kind: 'proof_plan', version }`.
- The answer sets the version's status (`src/supervisor/proofPlans.ts`): an answer that starts with
  _accept_, _approve_, _yes_, _ok_ or _lgtm_ accepts it, keeping any words after as the note; any
  other answer, or a dismissal, sends it back with the operator's text as the note. Only the newest
  version, and only while it is `proposed`, is changed. The answer is also an `operator_answered`
  event.
- A new `proof_plan_write` is a new version. Only the newest counts. It dismisses the card still open
  for an older version, which leaves that version `proposed`.
- The supervisor is told to write the plan when the goal's work is planned, so the operator reads
  both together. Nothing enforces when.

### Local items

With `localQueue.on`, a `local` item is queued with `local_queue_add` rather than dispatched, and
runs on the one local environment in turn ([local-queue](local-queue.md)). For a goal split across more
than one pull request, each `local` item names the `branch` of the pull request it tests: that is how
the harness knows which part's landing makes the item ready to run on the integration branch, and
which branch `local_queue_add` runs it on ([local-queue](local-queue.md#which-branch)). The item's text is
not read for this.

A `local` item is shown on the goal's branch before it merges: a worker starts the product from a
checkout and drives it, usually recording a video (the project's `test-local` skill,
[project-knowledge](project-knowledge.md#the-starting-set)). v1 tried this inside the harness and could not
structure it for every product; here how to start and drive the product is the project's, and the
harness only dispatches the worker and keeps what it records.

- The supervisor runs it with `run_agent { kind: 'code', readOnly: true }`, a detached checkout of
  the goal's open pull request's branch ([moves](moves.md#free-moves)). With no pull request open the
  checkout is of the default branch, which holds none of the change; the brief names the branch, and
  the `test-local` skill then records `unknown` rather than testing it.
- It counts toward [the verdict](#the-verdict) like a `test`: its newest reading must pass. A push
  after it ran does not void that reading; the supervisor is told to run it again when the push
  changes what it tests. Nothing enforces that.
- Nothing gates the merge on it. A failing `local` reading is an `evidence` event like any other,
  and the supervisor decides what to do.

### What an item looks for

A watch that only looks for errors says nothing when the change did nothing, or when nobody uses it.
So each item says which of three questions it answers:

| `looksFor` | Asks                                                      | Passes when                                                          |
| ---------- | --------------------------------------------------------- | -------------------------------------------------------------------- |
| `harm`     | Did anything go wrong: errors, failures, slowness?        | It stayed within normal.                                             |
| `effect`   | Did the change do the good it claimed?                    | The improvement is seen: the failure stopped, the step is faster.    |
| `usage`    | How much is the changed thing used: runs, distinct users? | Use met what `passWhen` expects. A `fail` is _used less than hoped_. |

`looksFor` is required by `proof_plan_write`. A plan stored before it existed has none, and every
reader (`looksFor()`, `src/supervisor/proofPlans.ts`) takes that as `harm`. The card's line for each
item names it: _watch exports, for harm: …_.

## Arrival

When the environments desk records that a goal's merged work reached an environment
(`docs/v1/24-environments.md`, table `goal_arrivals`), an `arrived` event is enqueued for the goal:
_reached <environment>_, with the environment, when it arrived and the goal's landed commits, keyed
`arrived:<goal>:<environment>` so it is raised once.

`TimerDesk` ([timers](#timers)) re-reads the arrivals each cycle (`src/supervisor/arrivals.ts`) and
enqueues for goals with a live supervisor; the event queue's key is what makes a second read a no-op,
so the arrival table carries no stamp of its own. An arrival for a goal with no supervisor is
skipped, so history does not open supervisors. The existing arrival consumers (the announcement, the
watch, the sheet) are untouched.

## Waiting on the release

Between the merge and the first arrival there is nothing for a supervisor to decide: the harness
probes the environments and raises `arrived` when the work gets there. A supervisor that set a timer
to "see whether it is out yet" only woke to find the same answer, could not tell an unreleased build
from a lost reading, and asked the operator something the harness already knew. So:

- **`timer_set` is refused while the goal waits on its first arrival**: environments are configured,
  the goal has a delivery verdict and a merged landing on the integration branch, no arrival, and no
  watch started (`awaitingArrival`, `src/supervisor/watch.ts`). The refusal names the `arrived`
  event. A goal merged but not delivered keeps its timers, since more work may still be coming; a
  project with no environments starts its watch at the merge and is unaffected. A wake for any other
  reason — an operator's answer, a world event, an app error — still happens.
- **`goal_read`'s `environments` rows** carry, beside `landed`/`total`, the environment's latest
  deploy from [the deploy history](releases.md#the-deploy-history) (`EnvironmentStore.latestDeploy`):
  `release` (its name, where the extension gives one), `deployedAt`, and `deployedSinceMerge` —
  `true` when it deployed after the goal's last merge, `false` when the head it is on was read no
  later than that merge and has not moved since, `null` when the harness cannot say (no head read
  yet, or a first head read after the merge, whose deploy time is unknown). `false` is "not released
  yet"; `true` with the work still absent is the case worth asking about.

What this does not cover: a release that never comes. The supervisor is not woken for it; the
environment desk's stuck check ([releases](releases.md#a-readings-status-since)) records a goal held
past its gate, and the operator can still reach the supervisor.

## An error on the goal

An app error put on the goal ([v1 39](../v1/39-app-errors.md#on-the-goal)) is news the supervisor
needs while it watches a release: it may be the harm the proof plan looks for. An `app_error` event is
enqueued for the goal: _<state> error on <environment>: <title> (<count>, <basis>)_, carrying the
environment, the group's key, state, count, first and last sighting, how it was put on the goal — the
link's `how` and `why`, or the triage agent's confidence and reason — and what the tracker holds under
its key. It is keyed `app_error:<goal>:<environment>:<fingerprint>:<state>:<anchor>`, the anchor
being the episode's ([v1 39](../v1/39-app-errors.md#agent-triage)), so one episode is raised once and
a group that returns, or spikes after a later deploy, is raised again.

- **Which errors.** The ones Needs you asks about: put on the goal by a link, or by a triage guess at
  `medium` confidence or above. A `low` guess is drawn on the goal and never wakes its supervisor.
  A "Not it" takes the goal off the error, as everywhere.
- **The source.** `SupervisorAppErrors` (`src/supervisor/appErrors.ts`) is a pulse desk
  (`supervisorAppErrors`, in the reconcile phase, below `supervisorTimers` and above `standingReads`,
  [source-reads](source-reads.md#standing-reads)). It does nothing unless
  some environment declares `errors` and some goal has a live supervisor. It reads the linked payload
  (`CurrentAppErrors.readLinked`) only when something the payload is built from has moved — a read,
  the link basis, a triage verdict, a dismissal or the set of supervised goals — and never waits on
  it: the read runs beside the cycle and the next pass starts none while one is out.
- **An error on no goal** goes to the fleet supervisor instead ([fleet-supervisor](fleet-supervisor.md#what-wakes-it)),
  from the same read.
- **What it does not do.** It files nothing and presses nothing; the error's tracker presses stay the
  operator's. The supervisor decides what the error means for its goal: a `regressed` verdict, a
  conversation, a worker to investigate, or a hold.

A project with no environments configured gets no `arrived` event. Its supervisor learns of the merge
from the `world` event and asks the project's own skill whether the release is out; its watch starts
at the merge ([the maximum watch](#the-maximum-watch)).

## Evidence

Table `goal_evidence`, append-only: goal, the proof-plan item, the environment, a verdict (`pass`,
`fail`, `unknown`), `seen` (how many times the changed path was observed running; `0` when it was
not), a summary, the raw detail (the script's output, at most 64 KB), a capture file name where there
is one, the worker that recorded it, and when.

Evidence is recorded by the worker tool `evidence_record`, available under `supervisor-run`
([moves](moves.md#free-moves)):

- The goal is the calling worker's own, read from its task's origin. It is never an argument; a task
  whose origin names no issue is refused.
- `detail` is required and may not be empty or blank. A reading with nothing under it is refused.
  `seen` is a whole number, zero or more.
- A capture must already be a file in the goal's validation directory
  (`validationGoalDir(validationRoot, issue:<n>)`), named relative to it. A path that resolves
  outside it, through `..`, an absolute path or a symbolic link, is refused. The relative name is
  stored.
- A worker's brief names where to save captures: `<goal's validation directory>/<run id>/`. The
  run id is the worker's own, so two workers never write the same file, and the capture is given
  as `<run id>/<file>`.
- `item` should name an item of the newest proof plan. When there is no plan or no such item the
  reading is still recorded and the answer says so.
- Each recording enqueues an `evidence` event, _<item>: <verdict>, seen <n> — <summary>_, keyed
  `evidence:<id>`.

The harness records evidence too: a `watch` item whose `how` names a check script is read by the
standing-read desk, each reading recorded with no worker (`by_agent` empty), and its `evidence` event
held for the next wake unless its verdict differs from the item's last
([source-reads](source-reads.md#proof-plans)). So is a `watch` item whose `how` is `read:#<id>`, its feature's
standing read of a check script. A watch item a skill shows is still read by a worker.

The supervisor reads evidence with `goal_read`. It has no tool that writes it.

The goal page's Supervisor pane shows each reading's capture: a video plays in place and an
image shows, as `mediaKind` (`src/validation/media.ts`) classes the file name; anything else is a link. The file is served by
`GET /validation-captures/evidence/:goal/:id`, which reads the name off the evidence row, so a
caller can name only a goal and a row, and is confined to the goal's validation directory. Where the
deployment has an artifact key, the URL carries a capability minted for that row
(`evidenceCaptureSignerFor`, `src/server/routes/artifacts.ts`).

## Timers

`timer_set { inMinutes, note, reason }` enqueues a `timer` event when it comes due.

- At least 5 minutes ahead and at most 14 days.
- At most 5 pending per goal.
- Not past [the maximum watch](#the-maximum-watch).
- A kept timer writes a `decided` feed row, _timer in <n> min: <note> — <reason>_.

A timer is how a watch a worker reads reads again (one the harness reads needs none,
[source-reads](source-reads.md#proof-plans)): the supervisor wakes, runs the reading with `run_agent`, sleeps,
wakes on the `evidence` event, and decides whether to read again, and when. The cadence is the
supervisor's, so a busy path can be read hourly and a weekly job on the day it runs.

`TimerDesk` (`src/supervisor/timers.ts`) is a pulse desk (`supervisorTimers`, in the reconcile
phase). Each cycle it enqueues
[arrivals](#arrival), starts and ends [watches](#the-maximum-watch), and fires due timers: a `timer`
event whose summary is the note, keyed `timer:<id>`, and the timer marked fired. A timer that came
due while the harness was down fires on the first cycle after boot, because a due timer is one whose
time has passed and that is not yet marked.

## The maximum watch

The watch on a goal starts at its first arrival (the earliest `arrivedAt`), or, in a project with no
environments configured, at its first merge (the earliest landing's merge time), and lasts at most
`supervisor.maxWatchMs` ([configuration](configuration.md#supervisor)). With environments configured, a
goal whose work has not arrived anywhere has not started its watch. `src/supervisor/watch.ts`
writes the start and the limit onto the supervisor row once (`setWatch`); a later arrival does not
move them.

- A timer that would fire past the limit is refused, saying when the limit is.
- At the limit a `watch_limit` event is enqueued, once (keyed `watch_limit:<goal>`).
- After it, `timer_set` is refused. The supervisor proposes a verdict or asks the operator.

## The verdict

`verdict_propose { outcome, summary, reason }`, where `outcome` is `proven`, `not_proven` or
`regressed`.

`proven` is refused unless:

1. the goal's newest proof plan is accepted, and
2. for every `harm` and `effect` item, the newest evidence is `pass`; for every `usage` item, it is
   `pass` or `fail`, because low use says the change is unpopular, not that it is broken, and
3. for every `watch` item, some evidence recorded since the watch started has `seen` above zero. A
   goal whose watch has not started has none.

The guard is a pure function, `provenShortfalls` (`src/supervisor/verdict.ts`). The refusal names
each item that falls short and why. `not_proven` and `regressed` are never refused.

A proposed verdict writes a `decided` feed row and raises one operator task of kind `outcome`
(`store.humanTasks.recordHumanTask`, on the goal's root origin), _Sign off the verdict on #N
“<title>”: <outcome>, <usage>_, whose detail carries the summary and one line per evidence row, grouped under
_Effect_, _Usage_ and _Harm_ in that order. The feed row carries the same `<usage>`.

`<usage>` is the goal's reception, `reception()` (`src/supervisor/verdict.ts`), read from the newest
reading of each `usage` item: _usage below expectations_ when any is `fail`, _usage not yet known_
when any has none or is `unknown`, _usage met expectations_ when all pass, and _usage not measured_
when the plan has no `usage` item. The title is the ticket's, read off the world or, once the ticket
has closed and left it, the tracker mirror, so the card says what the goal was without a lookup; the
detail's first line names it the same way. It is reported on every outcome, so the operator learns whether a
change is used whatever its verdict. A goal holds one open
verdict task: a newer proposal declines the older one, and re-proposing a settled outcome reopens
its row. The store's boot pass that declines v1's retired `outcome` rows matches their title only,
so it leaves these alone. The operator signs it off or sends it back. Nothing is closed by a verdict:
the supervisor is not retired, and the close-out task and the ticket behave as in v1.

## The Watch tab

The cockpit's Watch tab shows every goal after its merge and whether it is shown to work, grouped
under the feature it belongs to. It reads `GET /api/watch` (`watchBoard`, `src/server/watchBoard.ts`;
the page is `web/src/components/WatchPage.tsx`).

- **Which goals.** Every goal with a supervisor whose watch has started, or whose work has merged
  (a landing on the integration branch) without arriving yet. Newest first, by watch start or else
  merge. Each carries its feature (`features.featureOf`), arrivals, newest proof plan, evidence,
  pending timers and verdict.
- **The verdict** is the newest `outcome` task on the goal's root origin that was not declined. Its
  outcome is read from the task's title, which [`verdict_propose`](#the-verdict) writes as
  _…: <outcome>, <usage>_; nothing else stores it.
- **The features.** Each feature a listed goal sits under, and each feature with an active standing
  read of its own ([source-reads](source-reads.md#standing-reads)), whether its own or one a goal
  [handed up](source-reads.md#handing-a-read-up), with the readings of the last 14 days, oldest
  first. A goal's watch ends; a feature's checks do not, so they are drawn over a sliding window
  rather than a watch.
- **A card per goal.** Its state (proven, regressed, not proven, failing a reading, watching or
  waiting to arrive), where it arrived, a bar from the watch's start to its limit, and one cell per
  item that is not `local`. Each cell draws its readings on that window: a pass, a fail, a reading
  that ran without seeing the changed path ([the verdict's third rule](#the-verdict), so a
  `watch` item with nothing `seen` reads _not seen_, never a pass), and each pending timer as a
  next reading. An item standing on its feature's read (`read:#<id>`) says so.
- **Wants you** is a goal with an open verdict or a failing newest reading; its button opens the
  goal, where the verdict is signed off as before. The page signs off nothing itself.
- **The filter** (all, wants you, watching, not arrived) is `Place.watchFilter`, `wfilter` in the
  address bar. A feature is drawn when one of its goals passes the filter, or, under _all_, when it
  has a check of its own. Goals in no feature come last.

## Beside the v1 machinery

The v1 validation and watch machinery (`docs/v1/20-validation.md`, `docs/v1/29-post-deploy-watch.md`,
`docs/v1/36-remote-validation.md`) is not removed. Where an operator has configured it:

- Its rules appear on the goal's menu like any other, and run only when picked.
- The watch desk keeps reading the windows it opened.

So a goal can be proven both ways while the two are compared. A project that configures neither gets
the proof plan alone.

### The close waits on a live ask, not an unanswered record

v1's "[the bench asks for one thing at a time](../v1/24-environments.md#the-bench-asks-for-one-thing-at-a-time)"
held a delivered goal's close-out while its check-set record was merely unanswered — authored and
awaiting accept, or sent back and being rewritten — whether or not anyone was actually going to be
asked about it. The `validation-plan` and `validation-plan-approval` rules that put a card on the
bench only run when `validation.checkSets` is on (off by default) and only when a goal's supervisor
picks them, and the planner rule has no escalate at its attempt cap — so on an ordinary deployment,
or whenever the supervisor passes the rule by, or the planner spends its cap, the record could sit
unanswered forever with nothing on the bench to explain why, and the close-out stayed withheld with
it.

`DeliveryCloseOutDesk` now holds the close-out on a check set only while a `validation_plan` proposal
for the goal is still **pending** — a card actually on the bench — in addition to the unchanged hold
for an open `validate` human task. A set that is authored and unreleased, or sent back for rewriting,
with no live proposal, no longer holds the close-out; a goal whose origin is not a plain root origin
holds nothing from this arm. The trade-off this accepts: a sent-back set with nobody asking about it
no longer strands the close, even though nobody has answered it either — `closeOutDetail` already
carries the check set's state on the row, so this is not a silent loss of visibility.

### A sent-back check set is not accepted

`checkSetStanding` (`src/validation/planApproval.ts`) answers "is this set released" off two stamps,
`authoredAt` and `releasedAt`, and falls back to "accepted iff it has rows" only when both are null —
the reading a check set ingested from a plan document needs, since it never gets either stamp.

An operator's reject (`withdrawValidationAuthoring`) clears both stamps but deliberately leaves the
planner's `note` and the check rows in place, so the next planner amends rather than re-authors from
scratch. That left a sent-back set with no stamp and real rows — the same shape as the plan-document
case — so it fell into the rows-only fallback and read as accepted: the bench filed it as work
(`ValidationReadyDesk`'s `releasedOf`), the `validate-check` dispatcher rule dispatched an agent onto
it, and a sheet press against it went through instead of being refused.

`checkSetStanding` now reads a `note` with no stamp as not accepted, before the rows-only fallback —
the same distinction `checkSetAuthored` already draws for "is this set someone's work in progress."
The rows-only arm now applies only where there is **neither** a stamp **nor** a `note`: a plan-document
set, unchanged.

`CheckSetStanding` carries that reading out as its own field, `awaitingAccept`, true whenever
`accepted` is false _because_ a live record — authored, or sent back and still carrying its `note` —
stands against it, and false where `accepted` is false only because no check-set record exists for
this goal at all. A caller refusing on "not accepted" reads `awaitingAccept`, never `authoredAt`
alone and never the raw `ValidationPlanRecord` — `authoredAt` alone would miss a rejected set, and a
goal that never authored a check set has `accepted` false too (no rows, no stamp, no note) but must
keep pressing. The sheet-press refusal in `src/validation/remote/run.ts` reads
`!checks.accepted && checks.awaitingAccept`, so a rejected set now gets the same 409 an
authored-and-unreleased one does, and a goal that never used the check-set planner is untouched.
