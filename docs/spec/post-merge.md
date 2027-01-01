---
summary: 'The proof plan, evidence, timers, the maximum watch, the verdict, and the post-deploy watch an environment declares'
area: core
owns:
  - src/supervisor/{watch,verdict,proofPlans,proofItems,timers,arrivals,postMerge}.ts
  - src/supervisor/tools/{proofPlanWrite,verdictPropose,timerSet}.ts
  - src/server/watchBoard.ts
  - src/server/routes/watches.ts
  - web/src/components/{WatchPage,WatchItemControls}.tsx
  - web/src/apiProofItems.ts
  - src/types/watch.ts
  - src/wire/watch.ts
  - src/environments/watch*.ts
  - src/validation/watch*.ts
  - src/store/watches.ts
  - src/store/schema/watches.ts
  - src/mcp/tools/watchPlan.ts
  - src/dispatcher/rules/watchPlan.ts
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
- **An operator's edit of a proof item is a new version of an accepted plan, never a change to the old one, and its harness read follows the new wording on the next pass**; an edit may not add a problem the plan did not already have, and the supervisor is told what changed. → [§](#the-operator-edits-or-reads-an-item) · `test/proofItemEdits.test.ts`
- **A supervisor cannot record evidence**; evidence is recorded by a worker or by the harness, with the raw output it rests on. → [§](#evidence) · `test/proofReads.test.ts`
- **A `local` item names no environment**: it runs on the pull request's branch, in a checkout, before the merge. → [§](#local-items) · `test/supervisorLocalProof.test.ts`
- **A capture is served only by naming a goal and an evidence row**, never a file name. → [§](#evidence) · `test/supervisorLocalProof.test.ts`
- **Evidence is append-only**; a later reading never overwrites an earlier one. → [§](#evidence) · `test/supervisorPostMerge.test.ts`
- **No timer is set past the goal's maximum watch**, and at the limit the supervisor must propose a verdict or ask. → [§](#the-maximum-watch) · `test/supervisorPostMerge.test.ts`
- **Only the operator moves a started watch's limit, with a note**, and the limit is raised again at its new end. → [§](#extending-the-maximum-watch) · `test/supervisorPostMerge.test.ts`
- **A supervisor never polls for a release**: while a delivered goal's merged work has reached no environment, `timer_set` is refused and the `arrived` event is what wakes it next. → [§](#waiting-on-the-release) · `test/supervisorPostMerge.test.ts`
- **`goal_read` says, per environment, which release it is on and whether it has deployed since the goal's last merge**, so "not released yet" and "released and missing" read differently. → [§](#waiting-on-the-release) · `test/supervisorPostMerge.test.ts`
- **A verdict closes nothing**; the operator signs it off and the ticket stays theirs to close. → [§](#the-verdict) · `test/supervisorWalk.test.ts`
- **An arrival is a supervisor event and never a `WorldEvent`**, which would un-park the goal. → [§](#arrival) · `test/supervisorPostMerge.test.ts`
- **An app error reaches a supervisor only when it is put on its goal by a link or by a guess of `medium` or above**, once per episode; a `low` guess, an unlinked error or a goal with no supervisor wakes nothing. → [§](#an-error-on-the-goal) · `test/supervisorAppErrors.test.ts`
- **The Watch tab lists a goal once it has merged or its watch has started, and never one with neither**; a declined verdict is never read as the goal's. → [§](#the-watch-tab) · `test/watchTab.test.ts`
- **The Watch tab's filter is a place**, kept in the address bar. → [§](#the-watch-tab) · `test/watchTab.test.ts`
- **Every watch query carries `{since}`, and a declaration without it is refused at ingestion by every writer.** An unbounded signal counts the defect from before the fix and settles `regressed` on a fix that worked. → [§](#every-query-carries-since) · `test/watchSince.test.ts`
- **A measure's baseline is read over the window that ends at the merge, never one ending now.** Taken after a fast deployment, the baseline contains the change and reads `clean` on any regression. → [§](#until-and-the-baseline-that-ends-at-the-merge) · `test/watchUntil.test.ts`
- **A signal query and its presence query return one row per occurrence; an aggregating one is refused at ingestion.** An aggregate always answers one row, so the verdict is permanently `regressed` and presence can never read zero. → [§](#a-signal-query-returns-rows-never-a-count) · `test/watchAggregation.test.ts`
- **A signal reads `clean` only while its presence query answers; presence zero is `unknown`.** Zero rows is indistinguishable from a healthy release, so a typo would report a fix verified. → [§](#presence-and-why-a-signal-is-not-trusted-without-one) · `test/watchVerdict.test.ts`
- **A result that does not carry the check's id back is `unknown`, not an answer.** A stale wrapper ignoring `LUBBDUBB_WATCH_QUERY` would otherwise answer confidently and wrongly for ever. → [§](#the-query-is-passed-by-environment-variable-and-its-return-is-verified) · `test/watchResult.test.ts`
- **`unknown` never folds to `clean` — including a measure whose baseline was never taken.** A failed observation and a quiet release fail identically, and only one is about the work. → [§](#the-watchs-verdict) · `test/watchVerdict.test.ts`
- **A window opens only for an arrival confirmed within two probe intervals, and the arrival is stamped either way.** Without it an environment that newly declares a watch opens one on every goal that ever arrived. → [§](#only-for-an-arrival-the-harness-watched) · `test/watchDesk.test.ts`
- **Below the exposure floor every check reads `unknown` and no query is run.** A reading of tenants still on the old build is not evidence about the change, either way. → [§](#exposure) · `test/watchExposure.test.ts`
- **Without `watch.extension`, every reading and exposure runs its command, extension loaded or not; with it, an extension's answer is held to the same contract — `{since}` refused, id echo checked — and a failure is `unknown`, never `clean`.** → [§](#from-the-projects-extension) · `test/extensionReadings.test.ts`
- **The window pass runs below the arrival pass, and inside it the order is open, settle, read, file.** Above the arrival pass the whole feature runs one pulse late for ever, with nothing red. → [§](#the-window) · _no test_
- **A watch reading is never a `WorldEvent`.** `deliveryHold` expires a delivery verdict on any world event for the goal, so a reading would un-park the goal it just reported on. → [§](#a-reading-is-never-a-worldevent) · `test/watchFinding.test.ts`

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

An item clears the same bar as a validation check: it shows what only running the delivered change
can show, never what the test suite or the pull request's build already settles
([validation — The bar](validation.md#the-bar)). A plan with nothing left for the branch has no
`local` item.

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
- **Where the goal's kind has the proof plan let go** ([autonomy](autonomy.md#the-proof-plan)), no
  card is raised: the version is set `accepted` at once with the switch's authority as its note, a
  pass is recorded for the daily spot-check, and the tool's result says it was accepted and by what.
  Sent back from the spot-check, it is set `sent_back` and recorded as a `proof_plan` send-back, as
  the card's answer would have (`sendBackProofPlan`).
- The supervisor is told to write the plan when the goal's work is planned, so the operator reads
  both together. Nothing enforces when.

### Local items

With `localQueue.on`, a `local` item is queued with `local_queue_add` rather than dispatched, and
runs on the one local environment in turn ([local-queue](local-queue.md)). The supervisor is told to
queue or dispatch only when the plan has a `local` item; `local_queue_add` on a plan with none is
refused and queues nothing ([local-queue](local-queue.md#the-entry)). For a goal split across more
than one pull request, each `local` item names the `branch` of the pull request it tests: that is how
the harness knows which part's landing makes the item ready to run on the integration branch, and
which branch `local_queue_add` runs it on ([local-queue](local-queue.md#which-branch)). The item's text is
not read for this.

A `local` item is shown on the goal's branch before it merges: a worker starts the product from a
checkout and drives it, usually recording a video (the project's `test-local` skill,
[project-knowledge](project-knowledge.md#the-starting-set)). v1 tried this inside the harness and could not
structure it for every product; here how to start and drive the product is the project's, and the
harness only dispatches the worker and keeps what it records.

- The supervisor runs it with `run_agent { kind: 'code', readOnly: true, pr? }`, a detached checkout of
  the pull request's branch — the one named with `pr`, which a goal with several open (a planned
  goal's parts) must name ([moves](moves.md#free-moves)). With no pull request open the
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
([environments](environments.md#what-an-arrival-means), table `goal_arrivals`), an `arrived` event is enqueued for the goal:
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

An app error put on the goal ([app-errors](app-errors.md#on-the-goal)) is news the supervisor
needs while it watches a release: it may be the harm the proof plan looks for. An `app_error` event is
enqueued for the goal: _<state> error on <environment>: <title> (<count>, <basis>)_, carrying the
environment, the group's key, state, count, first and last sighting, how it was put on the goal — the
link's `how` and `why`, or the triage agent's confidence and reason — and what the tracker holds under
its key. It is keyed `app_error:<goal>:<environment>:<fingerprint>:<state>:<anchor>`, the anchor
being the episode's ([app-errors](app-errors.md#agent-triage)), so one episode is raised once and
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
move them. Only the operator does ([below](#extending-the-maximum-watch)).

- A timer that would fire past the limit is refused, saying when the limit is.
- At the limit a `watch_limit` event is enqueued, once (keyed `watch_limit:<goal>`).
- After it, `timer_set` is refused. The supervisor proposes a verdict or asks the operator.

### Extending the maximum watch

A change that reaches a pre-production environment at once but misses a release cut can arrive in
production close to, or after, the limit, so the watch ends before any production window opened and the
supervisor can only say `not_proven` with nothing wrong. Raising `supervisor.maxWatchMs` is global and
sizes only unstarted watches, and the per-window extend ([closing](#closing)) re-opens a window that
exists; neither helps one goal whose production window has not opened. So the operator may give one
goal's maximum watch more time.

The new limit is `supervisor.maxWatchMs` measured from **now**, or, given an environment, from the goal's
arrival there — so a late production arrival gets its full watch. The start is untouched. A **note is
required**, for the environment-gate release's reason: it records a decision to wait longer for
evidence, and the row keeps it (`watch_extension_note`, `watch_extended_at`). It is refused on a goal
whose watch has not started (nothing to move), an environment the goal has not arrived in, and a limit
that would already have ended.

A limit is only ever moved later: an extend whose new limit is not after the current one is refused, so
no timer already set falls past it. The extend drops every undelivered `watch_limit` event — claimed
too, since a failed wake or a restart would release the claim and tell the supervisor a limit that no
longer stands — and frees the `watch_limit:<goal>` key of a delivered one, so the limit is raised once
more at the new end under the same key. It wakes the supervisor with `watch_extended`, carrying the
note and the new limit: after the old limit it had no timers, so without the event nothing would wake it
until the new limit. → `extendWatch` (`src/supervisor/watch.ts`), `POST /api/issues/:number/watch-limit/extend`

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
so it leaves these alone. The operator signs it off or sends it back: **Sign off** and **Send back** on its card, which rides the close-out row ([cockpit](cockpit.md#a-verdict-is-signed-off-or-sent-back)); a send-back's note reaches the supervisor.
**Where the goal's kind has the verdict let go** and the outcome is `proven`, the task is settled
`done` at once through `settleHumanTask` with the switch's authority as its note, and a pass is
recorded for the daily spot-check; `not_proven` and `regressed` always ask, and `regressed` takes the
kind's verdict switch back ([autonomy](autonomy.md#the-verdict)). The title's `<outcome>` is what
earned reads a verdict's outcome from (`verdictOutcomeOf`). Nothing is closed by a verdict:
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
- **A feature is a heading**, with its number and, where it has checks of its own, a card of them under
  it; its goals' cards follow at the same left edge.
- **A card per goal.** Its state, a tag in its tone (proven, regressed, not proven, failing a reading, watching or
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
- **Copy for Teams / Slack** puts an overview of the released work, whatever the filter, on the
  clipboard for the operator to paste to their team whenever they want one between
  [standups](standup.md): a tally, then the goals grouped as _problems_ (regressed, not proven or
  failing a reading), _not used yet_, _shown to work_ and _still being watched_, one line each (where
  it arrived, day of the watch, checks passing, each failing check and each check not used yet).
  _Not used yet_ is a watched goal with a check that ran without seeing the changed path: silence
  is not a pass, so it is news the team should see rather than a quiet line among the watched. It is news for the team, not the
  operator's to-do list, so it leaves out what has not arrived and any sign-off wording. It reads
  like the standup update so the two do not differ side by side: Markdown, bold headings led by an emoji
  that says what the group is, one line per goal named `#<number> <title>` and linked to the tracker, copied as text the same way
  (`watchSummary`). It sends nothing itself; the person chooses where it goes.
- **Each item of an accepted plan carries Edit, Read now and Discuss in Claude**
  (`web/src/components/WatchItemControls.tsx`, [below](#the-operator-edits-or-reads-an-item)). They are
  the page's only writes; a verdict is still signed off on the goal.

### The operator edits or reads an item

A watch item written at plan time can turn out to read too much — a script whose query catches an
unrelated failure and calls it this goal's — and the supervisor asking somebody to tighten it is a
correction that may never land. So the operator corrects it where they see it
(`src/supervisor/proofItems.ts`, routes in `src/server/routes/watches.ts`):

- **Edit** (`PUT /api/issues/:number/proof-plan/items/:itemId`, `{what, how, passWhen, seenWhen?}`)
  writes a **new version** of the plan with that item rewritten, and accepts it at once with the note
  _<item> edited by the operator_: the operator is who accepts a plan, so their own edit needs no card.
  Only the newest plan, and only while it is `accepted`, is edited — a proposed one is answered on its
  card first (409). The new items are checked by the plan's own rules, refusing only a problem the old
  plan did not already have, and a `read:#<id>` by `featureReadRefusal`. The edit touches no read:
  `setUpProofReads` reads every item as the newest accepted plan words it
  ([source-reads](source-reads.md#proof-plans)), so on its next pass the item's harness read is ended
  and a fresh one set up from the new wording; the readings already taken stay as evidence. The goal's supervisor hears it as a held `operator_answered`
  (`kind: 'proof_item_edited'`) whose `note` says each field before and after, so its next wake keeps
  what the operator told it.
- **Read now** (`POST …/read-now`) makes the item's active harness read due at once and starts the
  standing-read desk (`by: 'harness'`). An item no harness read stands for is a worker's to read, so
  the supervisor is woken with an `operator_answered` (`kind: 'proof_item_read_asked'`) asking for a
  reading now (`by: 'supervisor'`). This is the answer to a card that says _No reading scheduled_. A
  `local` item is refused: it runs from the [local queue](local-queue.md).
- **Discuss in Claude** (`POST …/discuss`), where `discussionsDir` is set, writes a `note` to the
  goal's discussion file — the item as it stands and its five newest readings, authored
  `LubbDubb (watch)`, ending on its key (the item, the plan version and the newest reading), so a second
  press on the same readings answers the note already written, as an outcome's does — and opens `/lubbdubb:discuss <n>` from the same click, as
  [an outcome's](#discussing-an-outcome) does, to work out how to tighten it.

## Beside the proof plan

Where an operator has configured them, validation's check sets ([validation](validation.md)), remote
validation ([remote-validation](remote-validation.md)) and the post-deploy watch below run beside the
proof plan:

- Their rules appear on the goal's menu like any other, and run only when picked.
- The watch desk keeps reading the windows it opened.

A project that configures none of them gets the proof plan alone.

## The post-deploy watch

`src/environments/` records where a goal's landed work has got to ([environments](environments.md)). It
stops one question short of the one asked next: **is the thing behaving now that it is there.** A
goal reads `reached` at `liveUk` whether the fix worked, did nothing, or made the outage worse — the
subsystem observes deployment and has no opinion about consequence, which is correct for what it is
and is where the operator's job resumes by hand.

This is the layer above. A goal declares, in advance, what a running system would have to show for
the work to have done what it claimed; an arrival opens a window; and for the length of that window
the harness asks the operator's own telemetry, on a schedule, and compares what comes back against
what was declared.

The one-line version, because it is the thing most easily got wrong: **the harness never decides
what to watch for, and never judges a reading.** Both are declared, up front, by parties who already
know — and everything from the declaration onwards is a scripted pass with no model in it.

### What the watch is not

| Not                    | Because                                                                                                                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An APM                 | Nothing here stores telemetry, draws a time series, or is somewhere to go and look. It asks a declared question on a schedule and keeps the answers for one goal, for days.                                                                                                  |
| Anomaly detection      | No baseline is inferred, no threshold is learned, no reading is scored. An expectation is declared or the check does not exist.                                                                                                                                              |
| An alerting system     | A finding is a bench row on one goal. There is no routing, no severity ladder, no on-call. The team's existing alerts are unaffected and unduplicated.                                                                                                                       |
| A dispatch input       | Same rule as the rest of `src/environments/`: nothing under `src/dispatcher/` may import it. A regression files a row and draws a card; the route from a reading to new work is an operator's click. → [dispatch](dispatch.md)                                               |
| A provider integration | An environment's telemetry is a **command**, exactly as its deployed commit is. Application Insights is one answer; the harness holds no opinion and ships no SDK. → [Asking the environment](#asking-the-environment)                                                       |
| A gate                 | A watch holds nothing by default. It reports, and the close-out carries what it says. One opt-in makes it hold, and it is off. → [What a finding does](#what-a-finding-does)                                                                                                 |
| A point-in-time read   | A window accumulates and asks _is this behaving_. _Is the data this change writes shaped correctly_ is one reading taken at a moment somebody chose, which is a `state` row on a validation sheet and lives there. → [remote-validation](remote-validation.md#two-lifetimes) |
| A model spend          | No agent is dispatched to read telemetry, interpret a number or decide whether a reading is bad. The only model tokens are riders on sessions already running. → [Cost](#cost)                                                                                               |

### The declaration

A **watch** belongs to a goal and is a list of checks, each of which is one question with one
declared expectation. Two kinds, and the difference is not cosmetic — they fail in opposite
directions and need opposite guards.

| Kind      | Asks                        | Expectation                            | Cannot be trusted without |
| --------- | --------------------------- | -------------------------------------- | ------------------------- |
| `signal`  | how many of these are there | `tolerate`, a count it must not exceed | a `presence` query        |
| `measure` | what is this number         | a threshold, or a baseline             | a baseline reading        |

A signal asks about something that should not be happening: exceptions, failures, retries, a log
line that only gets written when something has gone wrong. Its expectation is a count, almost always
zero.

A measure asks for one number: a percentile, a rate, a duration, a queue depth. Its expectation is
either an absolute (`under`, `over`) or a comparison against what the same query returned **before
the work arrived**.

Both are declarable. A `measure` arrived with the baseline capture that makes it honest — an
absolute threshold alone is a number somebody guessed, and a measure declaring neither a threshold
nor a baseline reads as a check and cannot fail, which `WatchSchema`
(`src/validation/watchDocument.ts`) refuses at ingestion. A measure's expectation is written as
`expect`:

```jsonc
"measures": [
  {
    "id": "orders-p95",
    "title": "The orders proc is no slower than it was",
    "query": "requests | where timestamp > datetime({since}) | where name == 'POST /orders' | summarize value = percentile(duration, 95)",
    "expect": { "noWorseThan": "baseline" }, // or { "under": 500 } / { "over": 99.5 }
    "unit": "ms",
  },
]
```

`noWorseThan: "baseline"` is read **lower-is-better**, which is what a percentile, a duration and a
queue depth all are; a measure whose good news is a bigger number declares an `over` instead. That is
one rule rather than a per-measure direction, because a direction field would be a second thing to
get wrong about a comparison the thresholds already express.

A measure declares no `presence`, and that is not an omission. Presence exists because zero rows is
indistinguishable from a healthy release; a measure that answers no row at all is already `unknown`
under the output contract, which requires exactly one row carrying a numeric `value`.

#### Every query carries `{since}`

**A watch query declares its own time bound, written against the `{since}` token, and one that carries
no token is refused at ingestion** — `carriesSince` (`src/validation/watchQueryShape.ts`), beside
`aggregatingTail` and through the same `refuseQueryShape`, so all three writers are held to it by one
rule. Signals, their presence queries and measures alike; the author writes the `where`, because which
column carries the time — `timestamp`, `TimeGenerated`, something a `project` renamed — is a fact about
their telemetry and not one the harness may guess:

```kusto
traces
| where timestamp > datetime({since})
| where customDimensions.MessageTemplate startswith "Statement workflow {AttemptedWorkflow} rejected"
```

The harness substitutes the instant the reading is about, before the query reaches a shell: **the
moment the work arrived on that environment** for a window's reading (`watch_windows.opened_at`, which
is the arrival), and **one window's length before the merge** for the dry run that takes the baseline
([`{until}`](#until-and-the-baseline-that-ends-at-the-merge)). One query, two clocks, which is the
arrangement the two readings were always asking for — the dry run proves the defect is real _before_
the fix, and the window asks whether it is still happening _since_ the fix.

This is the one refusal whose absence is indistinguishable from the subsystem working, and it fails in
the direction that reads as a regression rather than as a fault:

- **An unbounded signal counts the defect it was declared for.** The retention period contains every
  occurrence from before the work shipped, so a `tolerate: 0` check reads `regressed` on its first
  reading and on every reading after it, and settles regressed — a bench row in front of an operator
  reporting the bug the goal fixed, with numbers that are correct and an answer that is not.
- **An unbounded presence query proves nothing.** It answers rows because the code path ran at some
  point in the retention period, which is not what it is asked: it exists to say the path is running
  _now_, on the environment the window is watching, and an environment where the job has stopped
  running answers exactly as an environment where it is running fine.
- **An unbounded measure is not the number the work is about.** A percentile over the whole retention
  period is dominated by the period before the change, which is the comparison the baseline already
  makes — and makes it against itself.

A check declared before the token existed is not silently read: `preparedQuery`
(`src/environments/watchResult.ts`) hands back a refusal rather than a query, and both observers route
through it, so the reading is `unknown` and says why. Not `regressed`, which would be the false finding
this refusal exists to stop, and not `clean` — `unknown` never folds to clean
([the verdict](#the-watchs-verdict)), and a query nothing bounds has not answered the question.

`state` queries ([remote-validation](remote-validation.md)) carry no such token and are not held to this, which is
the two lifetimes apart: a state row is one reading taken at a moment somebody chose, about the shape
of data rather than about a period.

#### `{until}`, and the baseline that ends at the merge

A second token, `{until}`, bounds the other end. A **measure's query must carry it**, refused at
ingestion by `carriesUntil` beside `carriesSince` (`src/validation/watchQueryShape.ts`), through the
same `refuseQueryShape`, so the plan document's `watch` block, the assessor's `watch_plan` and the
operator's `WatchCheckSchema` are held to it by one rule. A signal's query and its `presence` query may carry it,
and should. Both tokens are replaced by `withPeriod`, through `preparedQuery`.

| Reading                  | `{since}`                            | `{until}` |
| ------------------------ | ------------------------------------ | --------- |
| A window's reading       | The arrival on that environment      | Now       |
| The dry run and baseline | One window's length before the merge | The merge |

**The merge** is the instant the goal's last pull request merged, the commit its delivery was
assessed on. That is the last moment the change is known not to be running anywhere, and it does not
move afterwards.

It is read from `goal_landings` (`goalMergedAt`, `src/environments/landings.ts`): the latest
`merged_at` among the goal's landings, leaving out a squash the clone placed off the integration
branch, since that is not when the work reached anything. `merged_at` is the provider's own closing
time for the merged pull request — GitHub's `closed_at`, Azure's `closedDate` — stored when the sweep
records the landing, and a [carried](environments.md#a-stacked-pull-request-rides-its-carrier)
landing takes its carrier's, because that merge is when the stacked work reached the integration
branch — and keeps its own where the carrier's row has none, since its own merge onto the topic branch
is earlier, which is the safe side for a baseline to end on. It is the provider's instant rather than the landing's own `recorded_at`, because `recorded_at`
is when the harness _noticed_: a pulse later at best, and as late as `closedPrWindowMs` after a
restart that straddled the merge — late enough for a fast deployment to be inside the baseline. A row
from before the column, or one the provider gave no time for, has `recorded_at` stand in; that is the
right side of the error to be on only because nothing earlier is known, and it heals nothing, so it is
said here rather than hidden. Not the delivery verdict's time either: the assessment runs after the
merge, by however long the assessor took.

**Before anything has merged**, the dry run falls back to the window ending now — `{until}` is now
and `{since}` one window before it. That is the plan-time dry run and an amendment taken before the
goal's first landing; the work is not running anywhere then, so _now_ is as good an end as the merge
would be.

That is the one decision this section makes, and it exists because checks are written after the
merge. A baseline read over _one window before now_ is right when taken at plan time, weeks before
anything ships. Taken on `delivered`, "now" can already be after a fast deployment, and a
baseline that includes the change is the change compared with itself, which reads `clean` on any
regression. Ending it at the merge makes it the same reading whenever it is taken, by the harness on
`delivered` or by a person [days later](#a-source-only-the-operator-can-run), as long as the source
still holds that period.

It also proves what a plan-time check would. A signal's dry run over the window before the
merge reads the defect while it was still running, so `fires` there is still the evidence that the
defect was real and that the query sees it.

`LUBBDUBB_WATCH_UNTIL` is passed beside `LUBBDUBB_WATCH_SINCE`, for the wrapper that assembles its
own query. A check whose query carries no `{until}` reads its windows the same, because `{until}`
would be now anyway. A **measure's** dry run after the merge is refused by
the dry run itself (`WatchDryRun`, `src/environments/watchDryRun.ts`) before anything is put to the
environment — a measure that cannot be ended at the merge would read the change into its own
baseline — so it reads `unknown` with `missingUntilRefusal` as its reason, never a baseline taken over
the wrong period. Only the dry run knows its period ends in the past, so the refusal is its own rather
than `preparedQuery`'s. A
signal without `{until}` keeps working: its dry run proves the query resolves and the defect fires, and
reading on past the merge widens that question without turning it into a false one.

A window's period is `watchPeriod` (`src/environments/exposure.ts`), taken once per window per pass,
so every check read in that pass shares one `{until}`. A finding's bench row draws the query through
the same helper, with `{until}` at the reading that regressed (`watchWindowReadings`,
`src/environments/watchFinding.ts`). A _settled_ window's whole period — to the moment it settled — is
`settledWatchPeriod` beside it, which the [outcome](#the-outcome) reads for its window length and its
discussion note's query; nothing else re-derives either end.

#### A signal query returns rows, never a count

**A signal's `query` and its `presence` query each answer one row per occurrence, and the harness
does the counting. A query that aggregates is refused at ingestion**, by `WatchSchema`
(`src/validation/watchDocument.ts`) through `aggregatingTail`
(`src/validation/watchQueryShape.ts`), so all three writers — the planner's `watch` block, the
assessor's `watch_plan` and the operator's own edit through `WatchCheckSchema` — are held to it by one
rule rather than by three.

The refused shape is a **scalar** tail: `| count`, `| summarize` with no `by` clause,
`| make-series`, and a pipe-less `select count(…)` with no `group by`. A `summarize … by role`
answers one row per group, which is one row per occurrence of a group, and is accepted.

This is the one output-contract mistake that defeats every guard the subsystem has, which is why it
is refused rather than documented:

- **The verdict is permanent.** `watchCheckVerdict` counts `rows.length` against `tolerate`, and an
  aggregate answers exactly one row whatever its value is — so a `tolerate: 0` check reads
  `regressed`, on every reading, for the life of the watch, on the arithmetic being right.
- **`presence` is neutralised.** An author who aggregates the signal usually aggregates the presence
  query too, and an aggregating presence query can never answer zero. The arm that exists to catch a
  query naming an operation that does not exist reports the code path live on an environment where
  it has never run.
- **The dry run inverts.** A correct signal matching nothing reads `zero` and is handed back; an
  aggregate reads `fires` and hands the operator positive evidence for accepting it.

The prompts say it where the query is written rather than only here — the `query`, `presence` and
`tolerate` field descriptions on both schemas, and both notes in `src/plans/planning.ts`. `tolerate`
is _how many rows the harness may count_, and a field described as a count is half of why the
mistake gets made.

A **measure** is exempt, and that is the point of the two kinds: a measure is required to answer
exactly one row carrying a numeric `value`, which is precisely the shape a signal may not have.

`state` queries ([remote-validation](remote-validation.md)) are held to the refusal too, through this same
`aggregatingTail` rather than a second copy of it: they are read by a different executor against a
different clock, and the mistake they can make is identical.

The two shapes are the two things a change is for. New behaviour should not throw — a signal, and
there is no before to compare against. Changed behaviour should be better than it was — a measure,
and an absolute threshold is a number somebody guessed where a baseline is a number that was
measured.

#### Why it is declared and never derived

The harness can see that an environment started logging something it had not logged before. It
cannot see that the rewritten proc is 40ms slower at p95, that the retry it added is now masking the
failure it was meant to fix, or that the one exception that matters is drowned in the four hundred
that were always there. Deriving would mean the harness forming an opinion about what a change was
_for_, from evidence it does not have — the thing refused at every other point where a positive
terminal could have been guessed at (`conclude_part`'s `kind`, `undeclared` versus `more_work`, a
validation result inferred from a green build → [validation](validation.md#states)).

So the question is written down by somebody who knows, and the harness runs it.

#### Declaring nothing is a legitimate answer

A goal with nothing running to watch — a refactor, a docs change, a build fix — declares no watch,
and its reading is **null**. Null is a third fact and not a synonym for clean, exactly as a goal that
declared no validation checks is not a goal whose checks all passed
([validation](validation.md#the-flag)). Nothing counts watches, nothing rewards a longer list, and a
surface that folded null into clean would report the whole fleet as verified.

**Declaring nothing is said, never left unsaid.** Where some environment declares a `watch`, null is
not what a planner gets by writing nothing: the plan's hint is either intents or `none` with a reason,
and a plan document with neither is refused. The reason is drawn on the plan sheet and ticked at
approval. The authoring agent's `watch_plan` call either declares checks or carries an `emptyReason`,
and is refused without one; the reason is drawn on the Signals card as _Nothing to watch_, and as
the goal's [outcome](#the-outcome).

Left unasked, declaring nothing is the cheapest reply to a prompt with a schema, a dry run and three
refusals in it. That reply stays open; it has to say why, and an operator reads the reason before
any work is released. A refactor is still allowed its `none`: forcing a check onto a change with nothing running to watch gets you a
query that can only ever read clean, which is worse than null, because it reports a verification
that never happened.

### Who writes it, and when

Three moments, and the shape is validation's check set exactly
([validation](validation.md#when-the-check-set-is-written)), for its reason. **A watch written at plan
time is a guess about code that does not exist yet.** The work starts, a reviewer asks for a retry
on deadlock, the fix stops producing the timeout the plan's signal counted, and the check describes a
change nobody shipped.

So the checks arrive late instead, and the plan carries what is honestly knowable before any code
exists: what _worked_ would look like, in words.

|            | **The hint** (plan time)            | **The checks** (after `delivered`)    |
| ---------- | ----------------------------------- | ------------------------------------- |
| Written by | The planner, in the plan document   | The assessor, in the turn it delivers |
| Against    | Code that does not exist yet        | Merged code                           |
| Shape      | Intents in prose, or `none` and why | Queries, each on a named source       |
| Read by    | An operator, who **ticks** it       | The operator, who **accepts** it      |
| Binds      | Nothing                             | The windows, once accepted            |

#### The planner, at plan time, writes a hint

The plan document carries **`watchHint`** ([planning](planning.md#the-plan-document),
`src/plans/planDocument.ts`, its schema in `src/plans/watchHint.ts`), and it is **required** wherever
`watchNote` is appended — that is, wherever some environment declares a `watch`. It is one of two
shapes, and a hint carrying both or neither is refused:

```jsonc
"watchHint": {
  "intents": [
    {
      "kind": "signal",          // or "measure"
      "source": "logs",          // a source name some environment declares — a guess, binding nothing
      "says": "The statement job stops timing out",
      "why": "~37 timeouts a day in traces today; the ticket is about exactly these"
    }
  ]
}
// or
"watchHint": { "none": "Docs-only change: nothing running behaves differently" }
```

It carries no query, no `tolerate`, no threshold and no `presence` — an intent naming any other key is
refused. Those are facts about code, and the planner is writing before the code exists. `kind` and
`source` are there so the operator can see what _sort_ of evidence is coming, and so the planner has to
think about where it would be read. The assessor is free to change both.

**One test decides whether a hint is required, and both halves read it.** `watchHintRequired`
(`src/plans/planning.ts`) is true when some environment declares a `watch`; `watchNote` is empty
exactly when it is false, and the planner's two submission paths — `plan_submit` and the plan file —
pass it to `validatePlanDocument` as `{ watchHintRequired }`, which refuses a document with no hint.
A hint that is present is held to its shape everywhere, required or not; what is _not_ required
anywhere else is its presence. An amendment, a regroup or a rewrite at the operator's own keyboard
is never asked for one, and a document without one **leaves the standing hint alone**, as an absent
`validation` or `watch` block leaves its rows alone. A replan that carries one replaces it.

**The `watch` block still parses, and is not asked for.** `watchNote` asks for the hint and
tells the planner not to write executable checks; the tool schema says the same of `watch`. A plan
that carries one anyway — a planner or a template override that predates the hint — is ingested and
dry-run, until [the assessor writes the checks](#the-assessor-on-delivered-writes-the-checks)
and the block goes.

**For a defect this is still the strong case: the bug report _is_ the signal.** A ticket reading _"job
X keeps timing out in proc Y"_ contains its own intent — job X stops timing out — and the planner can
write it before a line of the fix exists. That the defect is real and the query sees it is proved by
the authoring dry run, which reads
[the period before the merge](#until-and-the-baseline-that-ends-at-the-merge), when the defect was
still running.

#### The operator ticks the hint

The hint is a caveat on the approval card ([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)),
id `watch`, labelled **How we'll know it worked**, with the intents — one line each, `**signal** · logs —
The statement job stops timing out`, its `why` in brackets — or `Nothing to watch:` and the `none`
reason, as its detail (`watchHintDetail`, `src/plans/watchHint.ts`). `planCaveats` raises it from the
stored `plan.watchHint`, so a plan with no hint raises none. On a plan with a
[card](planning.md#what-the-operator-is-shown) it is a note, read on the plan page and holding nothing.
On one without, Approve is held until it is ticked, exactly as it is held for the planner's risks.

There it is the one caveat raised on **every** plan where a hint is required, and that departs on purpose
from the rule that a gate firing on every plan gets ticked blind. A tick there is not a warning being
acknowledged. It is the operator agreeing, before anything is built, what _worked_ is going to mean,
and that is the agreement the whole outcome is measured against. The detail is different on every
plan, which is what stops it becoming a reflex. A tick can carry words like any caveat's, kept on the
plan as any caveat's are, and they reach the watch's author with the hint — `watchAuthoringBriefing`
quotes every non-empty answer on the plan's `watch` caveat beneath it, as input.

On a deployment where no environment declares a `watch`, no hint is asked for, so no box is drawn
unless a planner volunteers one — and one volunteered is held to the same shape.

#### While the work happens, nothing is asked

No working agent is asked about the watch. Nothing about checks is appended to `plan-part`, and the
withdrawn `watch_declare` is in `RETIRED_TOOL_NAMES` ([tool-channel](tool-channel.md#retired-tools)),
answering with a refusal that points at `watch_plan` and at the pull request description. The hint
binds nothing, so an agent fixing a review comment or a red build has no earlier assessment to keep
true, and can make the fix the code needs. Being bound by the watch is exactly what this stage must
not do to it.

One sentence stays, appended to `plan-part` and the pull-request fix prompts (`pr-ci-fix`,
`pr-review-comment`) and never interpolated — `instrumentationNote` (`src/plans/planning.ts`), empty
where no environment declares a `watch`: _if you added a log line, a metric or an exception that says
whether this is behaving, say so in the pull request description_. The assessor reads the merged pull requests, and the message template is
in the diff either way. The sentence just makes it findable. It is the second-order reason this
subsystem exists: an agent with a reason to instrument its own work instruments it.

#### The assessor, on `delivered`, writes the checks

The assessor already casts the verdict and, on `delivered`, authors the validation
check set ([validation](validation.md#one-agent-two-outputs)). It writes the watch third, with
**`watch_plan`** (`src/mcp/tools/watchPlan.ts`), because it is the one agent standing in the merged
code with every part settled — the only point at which the message template, the operation name and
the shape of the fix are all known and none of them will move.

The order is the safety, as it is for the check set, and the fallback is the same shape:

| The turn ends                     | What stands             | What happens next                                   |
| --------------------------------- | ----------------------- | --------------------------------------------------- |
| Before the verdict                | Nothing decided         | Unchanged                                           |
| After the check set, before watch | Goal parked, watch owed | Rule `watch-plan` fires on the next pulse           |
| After all three                   | Parked, both authored   | `watch-plan` sees an authored watch and stands down |

Rule `watch-plan` (`src/dispatcher/rules/watchPlan.ts`, a `DISPATCH_PIPELINE` entry registered in
`STAGES`, ranked directly below `validation-plan`) is the catch-up, on the origin
`issue:<n>:watch-plan` declared in `src/issueOrigins.ts`, with its own `watch-plan` prompt. It
dispatches a code agent into a read-only checkout of the default branch, and it is gated on four
things: the goal is parked as delivered, it has a plan, its watch is **owed**, and some environment
declares a `watch` — the last as the rule's `enabled` condition, read off `watchPlanNote` being
non-empty, so `src/dispatcher/` never imports `src/environments/`. Its loop is `validation-plan`'s,
shared in `dispatchDeliveredAuthor` (`src/dispatcher/rules/deliveredAuthor.ts`).

**Owed is a written record, never a missing one.** The `watch_plans` row is written _owed_ —
`authored_at` null — at the moment the obligation arises: when the assessor's `delivered` verdict is
recorded (`recordAssessment`, `src/agents/agentVerdicts.ts`), and only where some environment declares a
`watch`, the goal has a plan and it carries no live checks yet (`watchAskedOnDelivery`). A goal that
already has a record keeps it, so a re-delivery re-asks only where something un-authored the watch on
purpose — the operator's send-back. **No row means never asked**: every goal delivered before the
assessor wrote watches, every goal delivered while nothing declared one, and every goal already carrying
live checks — a plan-time `watch` block, the operator's own — on
[validation's argument](validation.md#one-agent-two-outputs). None of those is ever dispatched for or
held, so taking the build needs no boot pass to keep the fleet from writing a watch for every goal it
ever delivered. A delivery the operator or a planner records asks nothing either: the obligation is the
assessor's verdict's.

`watchOwed` (`src/validation/watchAuthoring.ts`) is the one reading the rule, `assess_issue`'s reply,
`watch_plan`'s gate, the arrival hold and the outcome share: a row with no `authored_at`, on a goal
with a plan. The assessor's appendix asks one step earlier, before the verdict has written the row, so it
reads `watchAskedOnDelivery` — the same answer the verdict is about to write. Which two dispatches may
write the whole watch is declared once, in `watchAuthoringIssue`: the assessor (`issue:<n>:assess`) and
the catch-up (`issue:<n>:watch-plan`).

`watch_plan` declares the **whole** watch: omission is withdrawal, as with `validation_plan`. It is
parsed with `WatchSchema`, so every refusal below — `{since}`, a scalar tail, a signal with no
`presence`, a measure with nothing that could fail — holds the assessor exactly as it held the
planner. It requires a **`note`** on every call, saying where the checks departed from the hint and
why. _The plan said "stops timing out"; part 2 added a retry, so a timeout no longer means a failure,
and the honest check is "fails after all retries"._ An operator who ticked an intent is entitled to
see what became of it. It requires **`emptyReason`** on a call declaring no checks. It refuses a goal
with no standing delivery, so `more_work` writes nothing, and the code a check would be written
against cannot move under it. It writes only where the watch is owed, or authored and still proposed —
a second call in the same turn — and refuses a goal never asked (no row) and one whose watch is already
accepted, which is the operator's to edit; and a check id a live check already holds — the operator's
own, or a plan-time `watch` block's, whose row the set's insert would otherwise collide with. Each check may carry **`changedFromHint`**, the assessor's own sentence on how
it departs from an intent; it is stored on the row (`goal_watches.changed_from_hint`) and is what draws
the _changed from plan_ chip. The assessor says it rather than the harness guessing it: matching a
query to a prose intent is a judgement, and the one party that made the departure is the one that can
name it. A second call in the same turn replaces the whole proposed set, which is how a query the dry
run handed back is fixed.

The hint and the operator's words on its tick are appended to the assessor's prompt as an **input,
not an instruction**, by `assessWatchNote` and `watchBriefing` (the catch-up's briefing too) after the
check set's fold, only where some environment declares a `watch` and `watchAskedOnDelivery` says a
`delivered` would ask for it, and in
`authoringBriefing`'s words: check what the hint names where the merged code
says it still matters, drop what the code no longer does, add what the hint could not have known to
ask for, and say so in the `note`. What is refused is departing silently, never departing.

Each check is [dry-run](#the-dry-run) as `watch_plan` records it, and a measure's
[baseline](#until-and-the-baseline-that-ends-at-the-merge) is taken in the same spawn. A dry run that
hands a query back is answered to the assessor in the tool's reply, so it can fix the query in the
same turn. Because a prompt is overridable and the tool's answer is not, **`assess_issue`'s own reply
repeats the ask** on a `delivered` verdict that leaves the watch owed.

#### The operator accepts the set

What `watch_plan` writes lands **proposed**, not live: `goal_watches.live = 0` with `authored =
'assessor'`, the row itself being the declaration. Since `watch_declare`'s leftovers are deleted on boot,
`live = 0` is only ever the assessor's set, so _proposed_ is `isProposed` (`src/validation/watchProposed.ts`,
`!live`), the one spelling the cockpit and the window pass share; `listGoalWatches` stays live-only. Nothing a model wrote is put to an environment on a schedule until
a person has read it. The dry run is the one exception, and it always was.

The goal page's Signals card draws the set with the `note` above it, each check with its source, its
query, what its dry run read and — where it changed from the hint — a **changed from plan** chip.
Three answers (`POST /api/issues/:number/watch/accept` and `…/watch/send-back`,
[http-api](http-api.md)):

- **Accept** — the checks go live, together, keeping what their dry run read and the baseline it took. This is the second click of the flow, and it is the one
  that authorises a query to run against the operator's telemetry with the operator's credential, on
  a schedule, for days.
- **Edit** — the operator's own edit on one check ([below](#the-operator-at-any-point)), which leaves
  the rest proposed.
- **Send back**, with words — the watch is un-authored (`authored_at` cleared, `sent_back_words` kept,
  which is what reads as _sent back_) and `watch-plan` dispatches again with those words appended. The proposed rows stay as
  the account of what was refused until the next `watch_plan` replaces them. This is the check set's
  [send-back](validation.md#when-an-operator-sends-a-check-set-back), one record over.

**An arrival that lands before the accept is held, not lost.** A fast deployment can arrive before the
assessor has written anything — before it has even cast the verdict — and the rule that a window opens
only for a fresh arrival would otherwise mean the watch never ran on the one environment it was for. So
the arrival pass (`openableArrivals`, `src/environments/watchWindow.ts`) applies the hold **before** the
staleness cut, keyed on the goal's own record (`watchHold`): an arrival whose goal's watch is **owed** or
**proposed**, or whose goal has a plan, no live checks and **no delivery yet** — the verdict that will ask
for the watch is still to come — is left unstamped. The goal's record is what holds it, so a held arrival
needs no stamp of its own however long authoring and the accept take. **Proposed is read off the record** — authored, not accepted, not empty — never off a count of proposed rows, because an operator who edits every proposed check makes each one live and theirs, and a count would lift the hold with nothing accepted and lose the arrival. Once released, an arrival is fresh
if it was confirmed within the guard **or the goal's watch was accepted within it** (`acceptedAt`), and
anything else past the guard is stamped and opens nothing — a goal that was never asked for a watch
has no record and no hold, so its history is walked once. When the set is
accepted, the next pass opens the window sized from the **arrival**, and its first reading's `{since}` is
that arrival; a window whose whole length already passed during the wait settles on that same pass with
nothing read. An authored empty watch stamps the arrival and opens nothing. A goal with no plan holds
nothing. The desk's pass returns at once where no
arrival is unstamped, counts each goal's proposed checks once, and reads a goal's plan and the deliveries
only where its record leaves the hold open.

#### The operator, at any point

**Approves**, first: an agent-authored query is not run against an environment until the plan
carrying it is approved, and an amendment lands as a pending change rather than taking effect. That
approval is the whole of the authorisation story — the query runs inside the operator's own command,
with the operator's own credential.

And **writes, edits and deletes**, from the goal's own page — the Signals card
(`web/src/components/SignalsSection.tsx`, `PUT` and `DELETE`
`/api/issues/:number/watch/checks/:checkId`). A plan document is written once, weeks before the work
ships; a query that names the wrong operation is wrong for as long as it stands, and re-opening the
plan to fix one is not what happens. So the third writer is the one holding the running system, on
the page they are already on. A declaration written here is refused by `WatchCheckSchema` — the plan
document's own rules, so a signal still cannot be written without a `presence` query and a measure
still cannot be written with nothing that could fail it — and it **runs the dry run in the same
call**, exactly as accepting an agent's declaration does, which is what puts it to an environment
once and takes a measure's baseline.

**A check the operator wrote or edited is `authored: 'operator'`, and a replan does not touch it.**
This is the one exception to _a document speaks for the whole watch_
([`ingestGoalWatch`](#what-the-watch-stores)), and it is exactly as narrow as it needs to be: a check they
wrote was never in the document, so sweeping it would be a replan deleting somebody's work without
their seeing it, and a check they edited is a deliberate correction of the plan's wording, so the
plan's version of that id is dropped on the floor rather than restored on the next amendment. The
opposite reading — the plan wins — makes the goal page a surface whose edits quietly expire, which is
worse than one that cannot edit at all.

A **delete** takes any check, the planner's included, with the readings taken against it; the plan
re-declares its own on the next replan, because the document still says it. That is the honest
outcome rather than a surprise: what a delete removes is a check, not the plan's opinion. An **edit**
clears the dry run, the baseline and the window's readings **only where the query or the `presence`
query changed** — a reading is a reading of _that_ question, and a re-worded title or a moved
threshold is the same question. The distinction is load-bearing for one field only: a baseline is
read _before the work arrived_, and after an arrival it cannot be retaken.

The assessor's `watch_plan` is what speaks for the whole watch, and a check the operator wrote or
edited is left alone by it, on exactly this argument: a `watch_plan` call that omits an `authored:
'operator'` check does not withdraw it. An accepted set is `authored: 'assessor'`, and a replan that
still carries a plan-time `watch` block neither sweeps nor overwrites an assessor's row, for the
operator's row's reason — it is the later, better-informed writer. An operator's edit of a proposed
check makes that one check theirs and live, and leaves the rest proposed.

### The dry run

**A declared check is run once, immediately, against the environment it will watch** — at plan
submission, and again on each amendment. The reading is stored on the check and drawn on the plan
sheet.

With checks authored on `delivered`, the dry run is taken when `watch_plan` records them and when an
operator writes or edits one, and it is drawn on the Signals card beside the accept. `WatchDryRun`
reads `listDryRunWatches` — every check on the goal, the live ones and the assessor's proposed set,
`watch_declare`'s leftovers having been deleted on boot — because the dry run is the one thing a
proposal may do. A plan from a planner that still
writes a `watch` block is dry-run at submission as before. What a dry run proves, and the three
readings below, are unchanged.

Three outcomes, and each is worth something different:

| Presence | Signal | Means                                                                                                         |
| -------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| fires    | fires  | The query is proven live and the reported defect is proven real. This reading is the baseline.                |
| fires    | zero   | The code path runs and the thing being reported is not happening. Either the query is wrong or the ticket is. |
| zero     | —      | The telemetry has never heard of this code path. Wrong name, wrong application, or nothing instrumented.      |

A fourth reading is handed back the same way: a signal that answers **one row carrying one number**
and nothing else. That is the signature of a query that aggregated somewhere the schema could not
see it — inside an operator's wrapper, or in a tail the tail-detector does not know — and the dry run
is the cheapest place to catch it, before the operator spends a credential accepting it
(`scalarShaped`, `src/environments/watchResult.ts`). A signal legitimately matching one occurrence
with one numeric column is refused too, and told what to write; a second column is enough to say it
is rows.

Rows two and three are handed back to the author as a refusal it can act on, the way a schema
violation from `plan_submit` is. A syntactically valid query against a table that exists, matching
nothing, forever, is the failure this whole subsystem is most able to produce and least able to
notice — and the dry run is where it is cheap to catch, before an agent has spent a day on the work.

**It is put to one environment, not to all of them** — the first that declares an `observe`. A dry
run answers "does this query parse and resolve", which is a property of the query rather than of the
deployment, and asking every environment would spawn a process per environment per check on every
submission to learn the same thing several times over. Where the answer legitimately differs between
environments is exactly what `presence` is for, and that is asked at watch time, per environment.

An amendment re-asks. The reading is a reading of _that_ query, so a re-declaration clears the
columns rather than leaving the previous answer standing under new text — and a check an amendment
stopped declaring is dropped, because at this stage the row carries nothing but its declaration and
the dry run of it, both of which the amendment has replaced. (Once a window's readings hang off a
check, dropping the row would orphan them; the plan document records that as the open question it
is.)

**What a dry run proves is that the query parses and resolves, never that it will ever match.** The
operation it asks about may not exist until the change deploys. Syntax is settled here; whether the
pipe is live at watch time is `presence`'s job, below. Two failures, two guards, and neither folded
into the other.

#### `presence`, and why a signal is not trusted without one

A signal query naming an operation that does not exist returns zero rows. **Zero rows is
indistinguishable from a healthy release**, and it is the direction that reads as success — so the
harness would report a fix verified on the strength of a typo.

So a signal declares a second query whose only job is to prove the code path is running at all, and
a signal is allowed to report `clean` only while its presence query is answering. Presence zero is
`unknown`, and says so in words: _the watch could not read this environment — the job has not run
here_.

This is not hypothetical tidiness. The commonest real case is the first environment a goal reaches:
an acceptance environment where the scheduled job does not run, the queue is empty and no real
traffic arrives. Everything there answers zero. Without presence, every goal is verified on the
environment where nothing happened, and the card says so in the operator's own words.

#### The baseline, and why a measure is not trusted without one

A measure declared with `noWorseThan: "baseline"` has its query run at **declaration time**, days
before the arrival, and that reading is stored on the check (`goal_watches.baseline_value`). It is
the number the work has to beat, taken on the same query, from the same source, before anything
changed. Its period is **the window that ends at the merge** — `{until}` the merge and `{since}` one
`forMs` before it, the same length the window it will be compared against runs for, through
`watchWindowMs` rather than a second reading of that field — so the before and the after are measured
over spans of the same size, and the before holds none of the change however late it is taken. Before
the goal has merged it ends now, as set out in [`{until}`](#until-and-the-baseline-that-ends-at-the-merge).

**It rides the dry run rather than being a second call.** The dry run already puts the query to an
environment the moment it is declared, so the baseline is that reading kept rather than discarded —
one spawn, one answer, and no second code path free to ask a different question of a system that had
already changed. A dry run that did not answer therefore leaves the baseline null, which is
_never taken_ and not zero: a measure declaring `noWorseThan: "baseline"` with no baseline reads
`unknown`, because a comparison against nothing is not a comparison that passed.

An absolute threshold is allowed and is the right shape for new behaviour that has no before. It is
the wrong shape for an optimisation, where it is a number somebody guessed and where the interesting
comparison — did this actually get better — is available for free.

A measure declaring **neither** a threshold nor a baseline is refused at ingestion. It reads as a
check and cannot fail, which is the shape most likely to be written by somebody who meant to come
back to it — `arrival.opens: []`'s refusal, one document over.

### Asking the environment

`EnvironmentObserver` (`src/environments/observer.ts`), a seam beside `EnvironmentProber`, with a
scripted fake for the tests. One method: **run this query against this environment and give me back
what it said.**

`CommandEnvironmentObserver` runs the `observe` command of the [source](#sources) a check reads, in a
shell in `repoRoot`, exactly as `CommandEnvironmentProber` runs `at` (`src/environments/prober.ts`).

#### The query is passed by environment variable, and its return is verified

`LUBBDUBB_ENVIRONMENT`, `LUBBDUBB_WATCH_ID`, `LUBBDUBB_WATCH_SOURCE` (the source's name, so one
wrapper can serve several), `LUBBDUBB_WATCH_QUERY`, `LUBBDUBB_WATCH_SINCE` and `LUBBDUBB_WATCH_UNTIL`.
The operator's command is two lines and reads the query out of the variable. `{since}` and `{until}` are
already substituted in what `LUBBDUBB_WATCH_QUERY` carries — a wrapper has nothing to fill in, and the
instants are passed beside it only so one that assembles its own query can say what period it read.

A window's reading also carries **`LUBBDUBB_WATCH_COMMITS`**: the goal's landed commits, the ones its
arrival was confirmed on, space-separated. It names _the change_ rather than the build deployed now,
which is what lets a wrapper on a staged rollout bind "tenants on any build that contains every one of
these" ahead of the query — a hotfix mid-window is another build that contains them, not a narrower
reading. It is absent at the [dry run](#the-dry-run), which is taken before anything has landed, so a
wrapper that scopes on it must read unscoped when it is unset; the dry run proves syntax and nothing
more either way. The harness cannot check that a wrapper scoped on it — an id echo proves the query
was run, not how it was filtered — which is why a staged environment declares an
[exposure](#exposure) as well, and why that is the backstop rather than the prose.

This is a deliberate departure from `at`, which passes **nothing** in, and the reason for the
departure is worth stating because it is the rule that keeps it safe. `at` refuses a parameter
because an operator's command that never learned about a `{commit}` placeholder would silently
answer a wider question — the prompt-template failure in another costume
([dispatch](dispatch.md#prompt-templates)). A per-goal query is unavoidably a parameter, so instead of
avoiding the failure the harness makes it **observable**:

- the harness appends its own projection to a `kql` query it hands over, carrying the check's id
  (`idProjection`, `src/environments/watchResult.ts`), and a wrapper for any other language echoes
  `LUBBDUBB_WATCH_ID` into each row;
- a result that does not carry that id back is not an answer. It is `unknown`, with the detail _the
  command answered without the query it was given_.

The projection is written as a pipeline segment — `| extend lubbdubbWatchId = "<id>"` — and is
appended only where the source's language is `kql` ([what a language changes](#what-a-language-changes)).
That is the one place the harness has an opinion about a query language: every other source's wrapper
echoes `LUBBDUBB_WATCH_ID` itself, and the verification is identical either way.
Interpolating the id is safe where interpolating the query is not, and for a stated reason: the id is
the check's own slug, which the document schema holds to kebab-case, while the query is
agent-authored and reaches the shell only as a variable's value.

A stale wrapper script that ignores the variable and runs something hardcoded therefore fails loudly
on its first reading, where a dropped placeholder would have answered confidently and wrongly
forever. The same mechanism is also the injection boundary: agent-authored text reaches the shell as
a variable's value and never as part of a command string.

#### The output contract, which is all the schema the harness has

The harness knows nothing about Application Insights, Kusto, `customDimensions` or `exceptions`. It
imposes a shape on what comes back and reads nothing else:

- the command prints a **JSON array of rows** on stdout and exits 0;
- a **signal** answers with rows; the harness counts them, and renders up to two named label columns
  verbatim if present;
- a **measure** answers with **exactly one row** carrying a numeric `value`;
- every row must carry the id echo, in the column `lubbdubbWatchId`.

Anything else — a non-zero exit, a timeout, no output, output that is not a list of rows, three rows
where one was required, a `value` that is not a number — is the observation failing, which is
`unknown` and never `clean`. That includes the silent success, for `at`'s reason: a query with
nothing to report and a broken query print the same thing.

**An empty result carries no echo, and that is not a hole in the guard.** Zero rows is exactly the
answer a signal is not allowed to be trusted on alone, which is why it declares a `presence` query —
and a presence query's own rows are where the echo is checked, on the read that is not permitted to
come back empty. A wrapper that has stopped honouring `LUBBDUBB_WATCH_QUERY` therefore fails on the
first reading either way.

A reading is killed after 30 seconds, and the kill answers nothing.

#### From the project's extension

In `src/environments/extensionObserver.ts`, `"watch": { "extension": true, … }` hands an
environment's readings and its exposure to the project's extension, through the `watchReading` and
`watchExposure` slots of [extensions](extensions.md#the-slots). Only what answers changes: windows,
verdicts, the bench row and the cockpit are the same.

- **Opt-in per environment.** `RoutedEnvironmentObserver` is the one object that picks, per environment;
  the window's reading, the exposure probe and the dry run all ask through it. An environment without
  the key keeps its commands even when an extension fills the slots.
- **Sources stay.** Each keeps its name, `language` and `runBy`; a `harness` source declares no
  `observe`, and the extension answers it. `operator` sources are untouched — the harness still asks a
  person. With no `sources`, the key stands for one `kql` source named `logs`, as `observe` alone does,
  and `watch.queryUrl` stays its link. `resolveWatchSource` answers such a source with
  `the "watchReading" slot` in place of its `observe`, so every reader of a source (the dry run, the
  step capabilities, the authoring prompt) sees it as harness-read.
- **`watchReading`** is handed the request a command gets in its variables, as data: `environment`,
  `source`, `language`, `checkId`, `kind`, `since`, `until`, `commits` (null at the dry run) and the
  `query` — **prepared exactly as for a command**: a query without `{since}` is refused before the slot
  is asked, `{since}` and `{until}` are substituted, and a `kql` query carries the id projection. It
  answers a list of rows, which are read by `readWatchRows` — `parseWatchResult` without its text step, the command's own contract: **each row
  must carry `lubbdubbWatchId`**, a measure is one row with a numeric `value`. A typed input does not
  prove the query was run, so the echo is kept.
- **`watchExposure`** is handed `{ environment, commits }` and answers `{ share }`, 0 to 1. It is asked
  only where `watch.exposure` is declared, which with the key carries `atLeast` and `waitMs` and no
  `command`.
- **One owner.** The key beside `watch.observe`, any source's `observe`, or `exposure.command` refuses
  boot. The key with no loaded extension filling `watchReading` — or `watchExposure`, where exposure is
  declared — refuses to build.
- **Not-ok is `unknown`**: a failed, timed-out (30 seconds) or wrong-shaped reading is `unknown` with
  the slot's words, never `clean`; a failed exposure is _could not tell_, which holds the window unread
  as any exposure shortfall does. Recorded on the error log; never a fallback to a command.
- **`describe` stays a command.** It answers the author, not a reading, so the key does not cover it; an
  environment with no shell to run drops it and relies on `schema`.
- **A restart means nothing here.** Each call is one question and one answer; the next pass asks again.

#### How an author learns the schema

The harness does not know it and does not need to; the author does. Four sources, cheapest first,
and the dry run is the backstop that means none of them has to be complete:

- **The repository.** For a check about a line the agent just wrote, the message template is in its
  own diff. This covers the case nothing else can.
- **`schema`**, prose on the environment: what table structured logs land in, what the role names
  are, where properties live. Fifteen lines an operator writes once, appended to the prompt —
  appended, never interpolated ([execution](execution.md)).
- **`describe`**, an optional command whose output is cached and appended the same way. A schema
  query, a sample row, whatever answers "what does this look like" on that stack.
- **The repository.** What an author gets wrong once — a property that arrives as a string and needs
  casting — is something true of this deployment that the repository does not state, and the place
  for it is the repository's own documentation, written down once rather than rediscovered at full
  price by every agent.

### Sources

Everything above says _the_ `observe` command, which is one source. Real telemetry is not one thing. On a typical deployment, App Insights is reachable with
the `az` login the harness already runs under, and the SQL database behind it is not, because its
credential is a person's. So an environment declares **sources**, and a check names the one it reads.

```jsonc
"watch": {
  "sources": {
    "logs": {
      "language": "kql",
      "runBy": "harness",
      "observe": "./scripts/ai-query.sh liveUk",        // wraps `az monitor app-insights query`
      "queryUrl": "https://portal.azure.com/#…/{queryGzip}"
    },
    "sql": {
      "language": "sql",
      "runBy": "operator",
      "queryUrl": "…"                                      // optional: where a person runs it
    }
  },
  "schema": "…", "describe": "…", "forMs": 172800000
}
```

**The harness still holds no opinion about telemetry, and none about auth.** A source is a name, a
language and who can run it. Which credential a command uses, which workspace it reads and how it
signs in are the operator's command's business, as `observe` always was. A source that gains a
managed identity next quarter changes `runBy` from `operator` to `harness`, gains an `observe`, and
nothing else in the subsystem moves.

**`observe` alone is the shorthand for one source**: `{ "logs": { "language": "kql", "runBy":
"harness", "observe": …, "queryUrl": watch.queryUrl } }`. Every configuration written before sources
keeps working, and a check with no `source` reads the environment's only one. The shorthand is read in
one place — `watchSources` (`src/environments/watchSource.ts`) — and every reader of a watch's commands
goes through it, so nothing downstream sees `observe` and `sources` as two spellings.
`validateEnvironments` refuses an environment declaring both `observe` and `sources`, an empty
`sources`, a `harness` source with no `observe`, an `operator` source with one, a language not in the
list below, and a `watch.queryUrl` beside `sources` — a link there would be read by nothing, since each
source carries its own.

**A check names a source by name, and each environment maps names to its own commands.** `logs` on
`testUk` and on `liveUk` are different commands against different workspaces, and that is the point:
the check is the question and the source says where to ask it. An environment that does not declare
the source a check names does not read that check. On that environment the check is `unknown`, with
the reason _liveEu has no `sql` source_. That is never a clean reading and never a refusal of the
whole watch. A check naming **no** source on an environment that declares more than one is `unknown`
there too, naming the sources it could have meant — the harness does not pick one. Both are answered by
`resolveWatchSource` (`src/environments/watchSource.ts`), which the window's reading and the dry run
share; the column is `goal_watches.source`, written by all three writers.

The [dry run](#the-dry-run) puts each check to the **first environment that declares its source** — for
a check naming none, the first that watches at all — so a `sql` check on a deployment where only
`liveUk` has SQL is proved against `liveUk`.

**A check reading an `operator` source is never put to it by the harness.** `resolveWatchSource`
answers such a source as `operator` rather than with an `observe` command, and every reader takes that
as _ask a person_: the window's reading pass records nothing for the check, and the dry run records
`unknown` saying the source is read only through a person and is **not** a refusal handed back to the
author. The dry run resolves the source once, in `WatchDryRun.read`, which answers both the reading and
whether it is a refusal: the person-run branch is that method's first arm, not a guard beside it. What is asked instead, and when, is [the operator's source](#a-source-only-the-operator-can-run).
A measures-only language is refused first, whoever runs the source.

#### What a language changes

The language is what the refusals at ingestion read. Every one of them is about query shape, and
shape depends on the language:

| Language | `{since}` / `{until}` | Scalar-tail refusal                                 | Id echo                    | Kinds               |
| -------- | --------------------- | --------------------------------------------------- | -------------------------- | ------------------- |
| `kql`    | Required              | `aggregatingTail`, as today                         | `\| extend` projection     | `signal`, `measure` |
| `sql`    | Required              | `aggregatingTail`'s `select count(…)` arm, as today | The wrapper, or the person | `signal`, `measure` |
| `promql` | Required              | None can be written                                 | The wrapper                | `measure` only      |
| `other`  | Required              | None can be written                                 | The wrapper                | `measure` only      |

**A source whose aggregation the harness cannot see takes measures only.** An aggregating signal
query is the one mistake that defeats every guard ([above](#a-signal-query-returns-rows-never-a-count)),
and the refusal only works where the harness can read the query's tail. A metrics query aggregates by
nature, so in PromQL a signal's "count of occurrences" is a measure with an `under` anyway, and it
should be written as one.

Where that is refused depends on whether the configuration is to hand, because a language belongs to
an environment's source and not to the check. The operator's own edit
(`PUT /api/issues/:number/watch/checks/:checkId`) runs beside the configuration, so a signal naming a
`promql` or `other` source is refused there with a 400 (`watchSourceRefusal`), and the form refuses it
before it is sent. `watch_plan` refuses it the same way, since it is handed the configuration. The plan
document's `watch` block is parsed by `WatchSchema`, which sees no configuration, so such a signal is
stored — and **read `unknown` on each environment where
the source is measures-only**, saying so, with nothing put to the source. The dry run is that reading, so
its refusal comes back to the author at submission.

**The id projection is appended only to `kql`.** It is a pipeline segment and means nothing to
another language, so every other harness-run source relies on the wrapper echoing
`LUBBDUBB_WATCH_ID` into each row, and verification is identical either way. `LUBBDUBB_WATCH_SOURCE` is passed beside
the query, so one wrapper can serve several sources.

The fence on the bench row takes the source's language as its info string, ` ```sql `, so the copy
control and the wrap follow the language; the source's own `queryUrl` is the link under it. The Signals
card and the Watch card draw a **source chip** beside each check — `logs · kql`, dashed where a person
runs it, amber where the check names a source nothing declares or names none where there are several
(`web/src/components/WatchSourceChip.tsx`); the Watch card reads the chip against its own environment's
sources. The plan sheet draws the name of a source a check names. The operator's add and edit form
offers a source picker where the deployment declares more than one.

**The authoring prompt lists each environment's sources with their language and who runs them**, and
says plainly that a `harness` source costs nothing and an `operator` source costs a person's time —
two readings per environment ([below](#a-source-only-the-operator-can-run)). An `operator`
source is for a question no telemetry can answer, not for convenience. It is appended to `watchNote` and
`watchPlanNote` (`src/plans/planning.ts`) beside each environment's `schema`, never interpolated, and
names the measures-only languages where any environment declares one.

#### A source only the operator can run

The harness never spawns anything for a `runBy: operator` source. It cannot,
because it does not hold the credential, and a check that pretended to read on a schedule would read
`unknown` ninety-six times. Instead it asks a person **twice per environment**, at the two moments a
single reading is worth most:

| Ask          | When                                                        | Period                               |
| ------------ | ----------------------------------------------------------- | ------------------------------------ |
| The baseline | When the set is accepted (a signal's dry run asks here too) | Before the merge                     |
| The reading  | When that environment's window reaches `forMs`              | The arrival to the end of the window |

Each ask is a `human_tasks` row, `kind: 'watch_reading'`, one per check per environment per ask. Its
detail is the query **as it will be put**, with `{since}` and `{until}` already substituted, so it
runs as it stands. It is in a fence named for the language, with Copy, and the source's `queryUrl`
link where there is one — written by `watchCheckBlock` and `watchCheckQuery`, the bench row's own. A
signal's row carries its `presence` query under it, because the person is being asked both questions.

What each row asks is a `watch_asks` row keyed on the task — goal, check, environment, which ask, and
the `since` and `until` it was filed with — so an answer is judged against the period the person was
shown, never one recomputed after a merge moved. The table's unique key on `(goal, check, environment,
ask)` is what makes it one per check per environment per ask, and filing again for the same key
updates that row rather than adding one. The bench row's title carries the **check's id** as well as its
title, because `recordHumanTask` folds rows by title and titles are not unique: two checks titled alike
folded into one task would put two `watch_asks` rows on one `task_id`, a primary-key clash that throws
the whole pass on every pulse. All of it is `WatchAsks` (`src/environments/watchAsks.ts`),
the one object the window pass, the paste box and the desktop tool go through. It works out once, at
construction, which environments declare a source only a person can run, and on a deployment where none
does every method returns before reading anything; otherwise it walks only those environments.

**One rule says whether an ask still stands**, and the listing, an answer and the pass all go through
it (`resolve`): its check is still live, its environment is still declared, and the check still reads a
source only a person can run there. An ask that fails it is not listed, refuses an answer (409) and is
retracted by the pass.

**Filing is a plan, then its application**, the desks' pure-step arrangement (`watchFindings` and the
watch desk's apply loop): the pass and `askBaselines` decide `file`, `reopen` or `settle` steps off the
rows they read once, and `apply` writes them. **The harness re-opens only a row it settled itself**
(`deskSettled`) — a retraction for an extended window, a baseline its window outran. A row a person
answered (`done`) or declined is theirs and is never re-opened by the harness on its own — not on the
next pass, and not on any later one. A person's row comes back only when the question itself is gone,
and two things end a question, each cleared ask row letting the same title ask afresh: an edit that
changed the check's query, and the operator **extending** that window.

- **The baseline** is asked by `askBaselines`, which the accept route calls once the set is live, and
  which the dry run calls for a goal with live checks — so an operator's own edit and a plan document's
  `watch` block ask at their dry run, and a proposed set asks nothing until it is accepted. Its period
  is the dry run's: one window's length ending at the merge, or ending now before anything merged
  (`beforeMergePeriod`). A measure whose query carries no `{until}` is **not asked once the goal has
  merged**, and its dry run reads `unknown` with `missingUntilRefusal`, exactly as a harness-run one does:
  a person running it would read up to now, a baseline that includes the change.
- **The closing reading** is asked by the window pass, below settling, for each window that settled
  **within grace** — a window that settled longer ago than `operatorGraceMs` before this build files
  nothing, so turning the feature on does not ask a person about March. Its period is the window's own,
  arrival (or exposure) to the end (`settledWatchPeriod`). Asking it retracts any baseline ask still
  open for that check there. **An extend asks the closing reading again.** It is the operator's own
  click asking to watch longer, so a reading over the shorter period no longer answers it:
  `WatchAsks.extend`, which the extend route goes through, retracts the window's closing asks still open
  and clears every closing ask row on that window, answered or not. When the window settles again the
  pass files them over the new period — the same rows, re-opened — and the window is `awaiting` until
  they are answered or grace runs out. An answer from the old period stays in `watch_readings` as
  history, but the reading that stands for the window's outcome is the new answer, or `unknown` once
  nobody ran it.
- **An ask whose check was edited, dropped or moved off an operator source retracts itself**, with the
  harness's settlement prefix, and an edit that changes a check's query clears its asks with its
  readings so the dry run asks afresh.
- **A dry run never overwrites an answered baseline.** `WatchDryRun.run` puts every check on the goal
  through again — an edit to one check dry-runs its siblings — and a check on an operator source gets the
  placeholder dry run (_nothing was put to it_). That placeholder is written only for a check with no
  answered baseline: where its baseline ask settled `done` and the check still holds the dry run the
  answer wrote, the dry run leaves it alone. The ask row itself is the test that the query is unchanged,
  because an edit to the query, presence or source clears it; a check whose dry run was wiped by a plan
  document's re-ingest gets the placeholder back.

Two ways to answer it, and both land in the same place:

- **Paste the result** on the row: the rows as JSON, or, for a measure, one number. It goes through
  the same output contract as a harness reading, apart from the id echo (`parseOperatorAnswer`,
  `src/environments/watchResult.ts`). A person who copied the query and pasted its answer is the
  evidence the echo stands in for. An answer off the contract — two rows for a measure, a count for a
  signal, a signal without its presence rows — is **refused and records nothing**, because a person can
  paste it again and a reading of `unknown` they never meant would stand. → `POST
/api/watch-asks/:id/answer` ([http-api](http-api.md#post-apiwatch-asksidanswer))
- **Have Claude run it**: the desktop channel's `watch_reading` tool
  ([tool-channel](tool-channel.md#the-desktop-channel)) lists the open asks and records an answer. The operator's
  own Claude Code, on their own machine, holds the credential the harness does not, so it can run the
  query with the operator's `sqlcmd` or their client of choice and hand back the rows. It records
  `read_by: 'operator'`, because a person's session ran it under a person's credential.

A **closing** answer is the window's reading of that check, folded by `watchCheckVerdict` exactly as a
harness reading is, and written with `read_by: 'operator'`. A **baseline** answer is the check's dry run
(`dryRunOf`, `src/environments/watchDryRun.ts`): a measure's number is its baseline, and a signal's rows
are the dry-run count its outcome's _before_ is drawn from. Either way the row settles `done` with what
was recorded.

**An ask nobody answers is `unknown`, never clean.** The closing ask stays open for
`watch.operatorGraceMs`, 72 hours by default, after the window it belongs to. Past that, the check
settles `unknown` with the reason _nobody ran it_, and the row retracts itself (`DESK_SETTLED`). A
baseline ask unanswered by the time the window closes is retracted the same way and leaves the measure
`unknown`, for the reason any measure with no baseline is. A person who declines the row instead leaves
the check unread on that window, which the outcome reads as `unknown` — never clean.

**A window waits for its operator readings before its outcome, and for nothing else.** A window whose
every check reads through a person is skipped by the read pass once there is no exposure probe left to
run, so it neither probes on every pulse nor holds one of the pass's window slots. Harness-run
checks in the same window are read on the schedule and settle at `forMs` as they always have. The
window's [outcome](#the-outcome) is drawn when its operator readings are in or out of grace, so a goal
does not read _worked_ on its harness checks while the SQL question it was really about has not been
asked. `watchWindowReadings` marks a window `awaiting` while any closing ask on it is open — the open
ask is the whole test, because the pass retracts it the moment grace runs out — and its result carries
**`settled`**: settled _and_ not awaiting. The open asks are a required input (`openWatchAsks`), so no
reader can forget them. `settled` is the one settledness every reader of a window's answer goes by,
never `window.settledAt` alone: `watchOutcome` counts an unsettled window among the environments still
watching, the close-out's sentence says the watch is still open, and the bench row's detail says the
window is still open. A [`holds`](#it-holds-nothing-unless-asked) opt-in is not cleared by an awaiting
window either. Only a closing ask holds a window; a baseline never does.

### The window

Four files, split so the halves that decide things are pure. `src/environments/watchDesk.ts` is the
pass — a fifth on `EnvironmentDesk` and **below** its arrival pass, since a window opens on an
arrival the pass above records; `src/environments/watchWindow.ts` is the arithmetic of which arrivals
open one, which windows are due a reading and which have run out of time;
`src/environments/watchVerdict.ts` is the fold below; and `src/store/watches.ts` owns the tables.

The order inside the pass is load-bearing too: open, then settle, then read, then file. Settling
before the readings is what stops a window that ran out between two pulses collecting one more
reading past its own end; filing after them is what puts this pulse's reading on the bench rather
than the last one's.

Two more things about _when_ a window is read, both of which a second implementation would get wrong
quietly. `watchIntervalMs` is measured off **that window's own newest reading** rather than against a
shared clock, so a window opened mid-interval is read on its own schedule and a backlog deferred past
the cap keeps its place. And the **whole window is read at once**, not check by check on separate
clocks: one _last read_ per window is the reading an operator is shown, and staggered per-check clocks
would make the card a set of answers taken at different times.

#### Opening

A watch opens on an **arrival** — one goal's whole work confirmed in one environment
([environments](environments.md#what-an-arrival-means)) — and never on a merge. Between the two sit a
release train and an approval gate, and a watch opened at merge would spend its window asking a
question about code that is not running yet, then close before it arrives.

It opens **per environment**, so a goal travelling `testUk` → `liveUk` → `liveEu` is watched three
times, separately, with separate readings. That is not redundancy: the acceptance environment is
usually where presence is zero and the production one is where the answer is.

`for` is spelled `forMs`, declared on the **environment's** `watch`, and defaults to 48 hours
(`watchWindow.ts`). A goal whose subject is a scheduled job needs a window long enough to contain
several runs — and that judgement is made once per environment rather than once per goal, because
what it is really about is the release cadence and the traffic pattern of the deployment, which the
operator knows and a planner drafting a document does not. A per-goal `for` on the plan document was
considered and left out for that reason: it would be a second place to answer the same question,
answered worse, by the party with less of the information. The operator's file is the one answer.

The window is sized from the **arrival**, not from the pulse that noticed it, so a probe pass that
ran long does not extend a watch by the length of its own delay.

#### Only for an arrival the harness watched

The freshness guard from the announce pass applies, for the same reason: the first
pulse after an operator adds `watch` to an environment that has been probing for
a month would otherwise open a watch on **every goal that ever arrived** — hundreds of queries a
pulse, hundreds of bench rows, against work that shipped in March.

So a watch opens only for an arrival confirmed within two probe intervals of now, and every arrival
is **stamped** as considered either way — `goal_arrivals.watched_at`, beside `announced_at` and for
its reason. The stamp is what makes the next arrival the first one watched, rather than the whole
history arriving at once.

The stamp is spent only where the feature is on. An arrival on a deployment where no environment
declares a `watch` is left unstamped, because stamping it would burn the one guard that makes turning
the feature on next month safe.

Three things have to be true to open a window, and each is a different kind of no: the environment
declares an `observe`; the goal declares at least one check; and the confirming reading is fresh. A
goal that declares its first check _after_ it arrived somewhere is therefore not watched there, which
is the honest reading rather than a gap — the declaration is what the operator approved, and
approving it after the deploy is approving it for the next one.

That last sentence is not true of the assessor's set, which is written after the merge by design and
would otherwise miss every fast deployment. An arrival whose goal's watch is owed, proposed or not yet
asked is deferred unstamped, before the staleness cut, and opens its window when the set is accepted. →
[The operator accepts the set](#the-operator-accepts-the-set). The sentence still holds for a check an
operator adds by hand to a goal that has already arrived.

#### Exposure

On many deployments _deployed_ is not _exposed_. Each tenant — or customer, cohort, ring — moves onto a
new build only when its own upgrade, migration, flag flip or canary promotion happens, which can take
hours or days. Until then most traffic still runs the previous build and still produces the failure
the release fixed, so a signal reads _still failing_ for work that is fixed; and a presence query can
read zero because no upgraded tenant has run the path yet. **The invariant: on a staged rollout a
reading never comes out clean, or regressed, on traffic that does not run the change. Low exposure
reads `unknown`, never passed or failed.**

An environment declares it with `watch.exposure` (`src/environments/exposure.ts`):

- **`command`** runs as `observe` does, with `LUBBDUBB_ENVIRONMENT` and `LUBBDUBB_WATCH_COMMITS`, and
  prints **one JSON object**: `{"share": 0.42, "lubbdubbWatchCommits": "<the variable, verbatim>"}` —
  the share of traffic on a build carrying _every_ commit named, between 0 and 1. The echo is
  `observe`'s id echo for the same reason: a wrapper that ignores the commits and answers for whatever
  is deployed now answers a wider question confidently, and without the echo that answer is
  indistinguishable from the right one. Anything else — no echo, no number, a number outside 0–1, a
  non-zero exit — is the probe not answering, which is `unknown` and never full exposure.
- **`atLeast`** is the share below which a reading is `unknown`; it defaults to **1**, the only floor
  at which an unscoped query reads nothing but the change. An operator lowers it deliberately, beside
  queries scoped on `LUBBDUBB_WATCH_COMMITS`.
- **`waitMs`** is how long a window waits for exposure, defaulting to seven days.

The window pass asks the probe once per due window, before any query (`WatchDesk.exposed`). Below the
floor, every check is recorded `unknown` with the share in words and **no query is run** — not a
reading taken and then discarded, because a reading of the old build is not evidence about this one.
An `unknown` files no bench row, so a slow rollout is a card saying so, not an alarm. The probe is
asked again on every reading, including after exposure: a rollback that drops the share drops the
readings back to `unknown` rather than letting the old build's traffic re-enter the window.

The window **opens on arrival and is clocked from exposure**. It opens as any window does — the
freshness guard and the arrival stamp are unchanged — but on an environment declaring an exposure its
first end is `arrival + waitMs` rather than `arrival + forMs`. The first reading that clears the floor
stamps `watch_windows.exposed_at` and moves the end to `exposed_at + forMs`, once; and from then on
`{since}` is `exposed_at`, not the arrival (`watchPeriod`), so the hours the change spent reaching
tenants are outside every query, the bench row's query included. A window that never reaches the floor
settles at `waitMs` with every check `unknown`, which is what happened, and an operator can extend it.

The baseline is unchanged: it is taken at the dry run, over all traffic, before the work arrived — a
_before_ that no tenant of the change contributes to, which is the comparison it is meant to be.

#### Closing

At `for`, the watch **settles**: its readings stop, its verdict is fixed, and the rows stay on the
goal page as the permanent account of what production said about this work. A settled watch is never
re-opened by a later reading, for the reason a confirmed landing is never re-asked — this is a record
of what happened after a deploy, not a monitor.

An operator may **extend** a watch, which is the honest answer for a window that closed before the
weekly job ran. It **re-opens the window it names** rather than opening a second one, and that is a
decision rather than a shortcut: `watch_windows` is keyed on `(goal, environment)`, so a second
window is a different key and one goal's readings would be split across two rows nothing joins —
where the readings taken before it ran out are precisely the evidence behind whatever it says next.
The verdict that was fixed stays readable, in front of the ones it is about to take.

It is also the one thing in the subsystem that puts a settled verdict back in play, which is why it
is a click and never a rule. `settleWatchWindow`'s `settled_at IS NULL` guard is untouched by it and
still says what it always said: what that guard prevents is a _later reading_ moving a stamp the
harness already wrote, and an operator's decision is not a reading. The new end is measured from
**now**, by the environment's own `forMs` and through the one function the arrival pass sizes a
window with (`watchWindowMs`, `src/environments/watchWindow.ts`) — a second reading of that field is
one edit from a window extending by a different length from the one it opened with, with nothing
red. `watch_windows.extended_at` records that it happened, so the card can say why a window's end is
not the one its arrival would have given it. On a source only a person can run, the extend also
clears the window's closing asks, so the closing reading is asked again over the longer period when it
settles ([below](#a-source-only-the-operator-can-run)).
→ `POST /api/issues/:number/watch/:environment/extend` (`src/server/routes/watches.ts`)

A settled window is never pruned either, which is the other half of the same rule: its readings are
the evidence behind a verdict that is now permanent, and a retention rule that dropped them would
leave the verdict standing with nothing behind it. What bounds them is `for` over `watchIntervalMs`
— 96 rows per check per environment on the defaults — so the table grows with the fleet's work
rather than with time. The one case a reading is deleted is a check an amendment stopped declaring,
which takes its readings with it in the same transaction: neither a verdict nor its evidence is left
behind, because a reading of a check no document declares is a number with no rule.

#### A sheet does not read these checks

A remote validation sheet carries no `signal` or `measure` rows: reading them there would read them a
second time against each environment and approve them a second time per environment — one question
with two answers in two tables. The window reads them, on its own clock, and the
validation page draws the window's readings read-only. Nothing a sheet does is ever written into
`watch_readings`, and the window's findings stay on the `watch` row.
→ [remote-validation](remote-validation.md#the-watch-is-not-on-the-sheet)

### The watch's verdict

Per check, three-valued, and folded per environment:

| The reading says                                  | Verdict     |
| ------------------------------------------------- | ----------- |
| within what was declared, with presence answering | `clean`     |
| outside what was declared                         | `regressed` |
| the observation failed, or presence is silent     | `unknown`   |

Two rules, both of which a second implementation would get wrong quietly:

**`unknown` never folds to `clean`.** An expired credential, a missing binary, a job that never ran
and a genuinely quiet release all fail identically, and only the last is about the work. Read as
clean they are indistinguishable on the glass, and the cockpit states in the operator's own words
that a fix is verified for a reason that has nothing to do with the fix. This is
`GoalReachStatus`'s rule ([environments](environments.md#the-three-verdicts)) one layer up, and it is the
same rule because it is the same mistake.

**A watch does not roll up to a word.** The card draws every check. A goal whose signal passed and
whose measure failed is a fix that worked and a proc that is still slow, and a single `regressed`
would hide the half that is good news — which is the half the ticket was about.

It does roll up to a headline, [the outcome](#the-outcome), and the headline keeps this rule. It names
what passed as well as what did not, and the card under it still draws every check.

### The outcome

The goal page opens on one answer, drawn above everything else the watch shows,
because the question an operator brings to a delivered goal is _did it work_, and a set of per-check
rows is an answer to read and fold in one's head. A pure fold, `watchOutcome`
(`src/environments/watchOutcome.ts`), over the goal's settled windows, their newest reading per
environment and check, and the reason a watch was decided empty.

**Which reading stands is decided once.** The fold takes each window already resolved by
`watchWindowReadings` (`src/environments/watchFinding.ts`) — the same resolution the bench row, the
close-out's sentence and the cockpit's window view read — and never keeps a newest-reading map of its
own. Two copies of "the newest reading" are two answers waiting to disagree: the card saying _It worked_
above a window drawn regressed.

| Outcome                     | When                                                                                       | Drawn                   |
| --------------------------- | ------------------------------------------------------------------------------------------ | ----------------------- |
| **It worked**               | No check `regressed` anywhere, and every check settled `clean` on at least one environment | Green, with the numbers |
| **It made something worse** | Any check settled `regressed` on any environment                                           | Red                     |
| **Couldn't tell**           | Neither: some check is `unknown` everywhere it was read                                    | Amber, with each reason |
| **Nothing was measured**    | The watch was authored empty, or the hint was `none`, and the goal has landed work         | Grey, with the reason   |
| **Not yet written**         | The goal has landed work, no live checks, and its watch is owed                            | Grey                    |

Until a window has settled there is no outcome, only _watching_; once one has, the outcome is folded over
the settled windows alone, and the environments still open are named beside it. A goal with checks and
no window — nothing has arrived — has no outcome, and neither has a goal with no checks and no stated
reason: null, which draws nothing, because null is not clean. A check settled `unknown` on one
environment and `clean` on another counts as clean; `unknown` on all of them is the reason it couldn't
tell, and an environment whose window settled without reading the check says so in those words.

The fold takes one **standing** for a goal with no live checks — `{kind: 'none', reason}`, `{kind:
'owed'}` or null — rather than reading where it came from; `watchOutcomeStanding`
(`src/validation/watchAuthoring.ts`) decides it, for the snapshot and the discuss route alike. The reason
is the authored watch's — the assessor's [stated `none`](#declaring-nothing-is-a-legitimate-answer),
`watch_plans.empty_reason` — where a watch has been authored, and otherwise the plan hint's `none`
(`hintEmptyReason`, `src/plans/watchHint.ts`). Where there is neither and the watch is **owed** —
`watchOwed`, the one reading rule `watch-plan` and the arrival hold share — the goal reads _Not yet
written_, which is not the same as nothing measured: nobody has yet said what a running system should
show. A hint's `none` is the plan's own statement, so it is the reason until the assessor writes; an
authored watch with checks still proposed has no live checks and is not owed, so it has no outcome until
it is accepted; and a goal never asked — no row — has none either.

Both wait for a landing (`goal_landings`). Before anything merged, _Nothing was measured_ is a statement
about a watch that has had nothing to measure yet, so the builders pass no standing — and consider only
the plans and records of landed goals — and the goal has no outcome — a plan approved with a `none` hint does not
open on a grey verdict on day one.

It ships on `/api/state` as `CockpitState.goalWatchOutcomes`, one per goal with an outcome, folded
once on the server and absent where no environment declares a `watch`, for the windows' own reason.
`goalWatchOutcome` (`src/server/stateEnvironmentViews.ts`) is the one per-goal builder, gate included;
the snapshot's `buildGoalWatchOutcomes` calls it per goal off the windows it already resolved for the
window view, and the [discuss route](#discussing-an-outcome) calls it for its one goal — so the route
can never put to a discussion an outcome the cockpit does not draw.

The outcome carries what follows from it, decided in the fold so nothing downstream decides it again:
`headline`, the answer in words that the card and the discussion note both say (_It worked_, _It made
something worse_, _Couldn’t tell_, _Nothing was measured_, _Not yet written_, _Still watching_); `discussable`, true for
_It made something worse_ and _Couldn’t tell_; and `extendable`, the environments whose settled window
_Extend_ re-opens — every settled one for _Couldn’t tell_, none otherwise.

**The headline says what was measured, in numbers.** _Statement failures 37/day → 0; BuildStatement
p95 1,840 → 1,190 ms on liveUk over 48h._ For a measure that is before → after. For a signal it is
the rows the dry run read before the merge → what the window read. Each check's after comes from the
environment its verdict was read on, and the window's length is from its exposure (or opening) to its
settling, as `windowSpan`: whole hours, or minutes under an hour (_over 20m_, never _over 0h_). The before
is the dry run's, read on whichever environment the dry run picked (`beforeEnvironment`), which need
not be the window's: where they differ the numbers say so — _37 on staging before the merge → 2 on
liveUk over 48h_ — because two environments' numbers side by side, unlabelled, read as one moving. _It made something worse_ also
names any check that came back clean, which is the
[roll-up rule](#the-watchs-verdict) kept: one regressed check does not hide a fix that worked. Every check on
every environment is still drawn underneath.

**`unknown` never reaches _It worked_.** This is the verdict's own rule one layer up: a check that
was never read, read only on an environment where nothing ran, or left with an operator ask unanswered
has said nothing about the work. The outcome says _Couldn't tell_ and gives the reason in words.
_Extend_ is beside it, because the commonest cause is a window that closed before the job ran.

**The outcome holds nothing.** It is a reading, and readings never move the goal. That is
[a reading is never a `WorldEvent`](#a-reading-is-never-a-worldevent), and it is also an honest limit:
a number that moved after a deploy may have been moved by something else that shipped the same day
([what it does not see](#what-the-watch-does-not-see)), so the outcome can say what happened but cannot say
the change caused it. `holds` stays exactly as it was. It is the opt-in on settling, the outcome
neither reads it nor writes it, and it is off. Nothing in the fold, the snapshot or the discuss route
writes a window, a verdict or a `WorldEvent`.

#### Discussing an outcome

_It made something worse_ and _Couldn't tell_ carry **Discuss in Claude**, which is
where a person decides what the reading means. Was it us? Was it something else that shipped? Is it
fine? None of those is the harness's call ([cost](#what-is-deliberately-not-added-later)).

The click writes a `note` to the goal's discussion file ([discussions](discussions.md)) through
`DiscussionFiles`, authored `LubbDubb (watch)` (`POST /api/discussions/:number/watch-outcome`,
composed by `watchOutcomeNote`): the outcome, each check's expectation, its before and after, its query
in a fence named by its source's language with the period of the window it was judged on filled in,
and the goal's merged pull requests (its landings, `goalMergedPrs` in `src/environments/landings.ts`).
Each check is written by `watchCheckBlock`, the block the [bench row](#the-bench-row) writes a check
with, so the note carries the same heading, fence and `Run it on <environment> ↗` link. A check that
read `unknown` everywhere was judged on no one window, so its fence holds the declaration's own text
and no link — never a source borrowed from another environment. It refuses any outcome that is not
`discussable`, and it refuses (404) a number the last world snapshot does not list and no discussion
file holds — `knownDiscussionSubject` (`src/discussions/subject.ts`), the same check the desktop
`discussion_add` makes — rather than file an untitled story for it.

**One note per reading.** The note ends on its key, `watchOutcomeKey`: the answer and the windows it
was read off, as each settled. A press whose key a `LubbDubb (watch)` note in the file already carries
writes nothing and answers that note, so a second click, or a click from a second tab, is not a second
copy of the same numbers. A window that is extended and settles again is a new reading, and a new note.

**The deep link opens in the click.** The control is a link to `/lubbdubb:discuss <n>` through the
Discussion tab's existing deep link, and the click fires the note's POST without awaiting it. Opened
after the POST settled, the navigation is no longer inside the user's gesture, and a browser may drop
it; the note takes milliseconds to write, and the skill reads the file only once the conversation is
under way. A refused POST shows on the link the way any refused press does. The conversation starts from
the numbers, and the operator's Claude has the repository and, often, the credential to run the query
again. It ends one of three ways, all through what discussions already do:

- **It was us** — an idea turned into a story ([discussions](discussions.md#turning-an-idea-into-a-story)),
  related back to the goal by `IssueCreateInput`.
- **It was something else** — a decision recorded on the goal: _p95 moved with the index rebuild on
  the 12th, not this change_.
- **It's fine** — the same, and the bench row is settled.

Without `discussionsDir` the button is not drawn, rather than disabled. The bench row's
[Raise a bug](#the-bench-row) is unchanged, and stays the direct path for an operator who already
knows.

### What a finding does

Three outlets, and no fourth. `src/environments/` is a lens: nothing under `src/dispatcher/` may
import it, which is asserted structurally, so a watch **cannot** spend an agent even by accident.

- **A `human_tasks` row** on the goal, naming the check, what it expected, what it read, why the
  check was declared and the query that read it ([jobs-and-tickets](jobs-and-tickets.md#human-tasks)). One row
  per watch that settled or is settling regressed, never one per reading.
- **The goal page**, which draws every check on every environment whether or not anything is wrong,
  and puts a regressed one on the header's problem strip ([cockpit](cockpit.md#something-wrong-on-the-goal)).
- **A bug**, through the filing job that already exists (`src/tickets/bugFiling.ts`), behind an operator's
  click. The reading rides as the operator's own report, so the fleet is handed the numbers rather
  than a paraphrase, and the bug is related back to the goal by `IssueCreateInput` rather than by a
  sentence in a prompt ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)).

The click is the bound. Arms A and B of a shortfall are put to a person before they happen because
they spend a fleet ([jobs-and-tickets](jobs-and-tickets.md)); a watch that filed its own bugs is the same loop
with a log spike as its trigger and nothing on the outside of it.

#### The bench row

`kind: 'watch'`, filed by `src/environments/watchFinding.ts` from the pass that took the readings —
last inside `watchDesk.ts`, so it is filed off this pulse's reading rather than the one before it.

**One row per window, and this is the line the whole arm turns on.** A window is 96 readings per
check per environment on the defaults, and a row per reading is the Needs-you rail burying its own
asks under one goal's telemetry. The row is keyed on `(goal, environment)` through a title that
names the environment and never changes, so `recordHumanTask`'s dedup folds every later reading onto
the row the first one filed and rewrites its detail — which is what keeps the numbers on it the ones
the watch is reporting _now_.

**An `unknown` files nothing.** A window nobody could read has said nothing about the work, and a row
filed off one would put an expired credential in front of a person as though it were a regression.
It is the fold's own rule ([the verdict](#the-watchs-verdict)) one layer up, and the same mistake if it is
folded.

It wears the `DESK_SETTLED` marker like its siblings (`src/benchSettlement.ts`). A later reading in
an open window coming back clean says the obligation is not owed _right now_, which is a different
thing from a person saying they have dealt with it — so the harness retracts its own row and reopens
it if the reading regresses again, and an operator's own verdict stands for good. Without the marker
the dedup would refresh their settled row's detail and leave it settled, and the finding would come
back invisible.

The row carries the reading's own words and no summary of them, because no model read the numbers
and none will: where a number needs interpreting, that is a row on the bench with the number in
front of a person.

**And it carries the declaration the reading is measured against, because the person it is in front
of is the interpreter.** A number with nothing beside it is an alarm, not a finding: `7 rows where
the check declared no more than 3` says an operator must decide whether shipped work has regressed,
while telling them neither what the check was for nor how to look past the count. So the row draws,
per regressed check, the declaration's **`why`** — the sentence its author wrote about what the check
is watching for and why that matters ([the declaration](#the-declaration)) — and its **`query`**,
verbatim in a fence, which is the thing to run against the environment to see the rows the number
counted. Both are the declaration's own words, written before any reading existed, so neither is a
summary of the numbers; and `why` is optional on a declaration, so a check that declared none says
nothing rather than inventing one.

##### Each check is a heading, and its query is a `kql` fence

The detail is markdown and the cockpit's own renderer draws it
([cockpit](cockpit.md#agent-authored-prose)), which is what settles how much of this can be structure
rather than more prose. A check's **title is an ATX heading** (`### `), not another bold paragraph:
a window can regress on several checks at once, and until the titles were headings where one check
ended and the next began was a thing an operator worked out from the wording. The heading is what the
row's own stylesheet rules between.

The query goes in a fence that **names its language** — ` ```kql `, or whatever language the check's
[source](#sources) declares — which is what earns it the copy
control and the one-operator-per-line wrap
([cockpit](cockpit.md#a-fence-that-names-a-language-carries-a-copy-control)). The fence body is the query **as it was put to the environment** — the
declaration's own text with `{since}` substituted for the instant the work arrived, which is what makes
it runnable as it stands rather than a template the operator has to fill in. That is the invariant: the
wrap is the cockpit's, the copy is the fence's, and a fence rewritten here for any other reason would
hand an operator a query the harness never put to the environment. A dialect other than Kusto is a different info string, not a reflowed body.

##### Running it, where the environment said where

`queryUrl` on the check's [source](#sources) — `watch.queryUrl` beside the `observe` shorthand — is a
**URL template** an operator writes once, carrying `{query}`
(URL-encoded) or `{queryGzip}` (gzipped, base64'd, then URL-encoded — the shape the Azure portal's
Logs deep link wants). Filled per check by `watchQueryUrl` (`src/environments/watchQueryUrl.ts`), it
becomes a `Run it on <environment> ↗` link under the fence.

It is **optional and absent by default**, and no template draws **no link** rather than a dead one:
the harness has no idea where a given deployment's telemetry is read, and a guessed URL is a control
that goes somewhere wrong. `validateEnvironments` refuses a template carrying neither token, because
one that carries neither links every check on the deployment to the same page with nothing of its own
query in it — which reads as configured and is useless, the failure this document's refusals exist
for.

The tokens are declared once, in `watchQueryUrl.ts`, and the refusal imports them from there: the
substitution and the check on which substitutions exist cannot come to disagree.

It closes by saying what each of its three answers does — **Raise a bug** hands the fleet these
numbers as the operator's own report, **Done** says they looked and this is not a regression,
**Decline** says the same and that they are not acting on it — because the row's whole arm is the
click ([what a finding does](#what-a-finding-does)), and a click nobody can tell apart from its
neighbour is not a bound on anything.

#### It holds nothing, unless asked

The close-out is **not** held while a watch is open. A 48-hour hold on every delivered goal would put
every goal on the bench in a state nobody can act on, which is the rail burying its own asks — the
argument that keeps an environment gate off the Needs-you rail
([environments](environments.md#in-the-cockpit)).

What the close-out does carry, in its detail, is what the watch says: open and clean so far, settled
clean, settled regressed, or an environment nobody could read. A row settled early is closed in front
of that reading rather than past it, which is `validate`'s arrangement exactly
([validation](validation.md#saying-so-on-the-bench)) — the detail is rewritten on every pulse, so the
sentence an operator reads at the moment they close the ticket is the one the watch is saying then.

`holds` on an environment is the opt-in for a team that wants the stricter thing, and it is off. It
names the obligations an arrival's `opens` names — `close_out`, `validate` — and what clears one is a
window that has **settled**, not one that is open. That is not a detail: both obligations are filed
on the _delivery_, pulses or days before the work arrives anywhere, and both hold a **new** row only,
so a hold scoped to open windows would read as configured and withhold nothing ever.
`watchClearedGoals` therefore has `openedGoals`' exact shape, null and all — an empty set would
withhold the obligation on every deployment on earth and would look identical to the feature working
— and an operator's _not waiting on an environment_ clears a hold as it clears a gate, so a goal whose
work will never reach an environment does not sit delivered with an empty bench for good. A window still
waiting on a person's closing reading ([below](#a-source-only-the-operator-can-run)) has not answered,
so it clears nothing until the reading is in or its grace has run out; `watchClearedGoals` takes the open
asks as a thunk, read only where some environment declares a `holds`.

#### A reading is never a `WorldEvent`

Built, and the reason it had to be. The activity feed is the obvious place to put a regression, and `deliveryHold` expires a standing
delivery verdict on **any** world event matching the goal's issue ref
([world-model](world-model.md)) — so a watch reading written as one would un-park the goal it just reported
on and hand the finished fix straight back to the fleet to do again. Nothing errors, and the
re-dispatch of completed work looks like the harness deciding there is more to do. Watch readings
have their own table and their own wire list, and the cockpit merges them at the feed's door, which
is what arrivals already do and for this exact reason
([environments](environments.md#in-the-cockpit)). A remote validation reading is held to the same rule, for
the same reason and with the same consequence: no reading of any kind creates or clears a hold
([remote-validation](remote-validation.md#what-a-finding-does-and-what-it-must-never-do)).

### Cost

The subsystem is designed around the fact that monitoring is a **standing** cost and a model is a
per-call one.

**No model runs in the reading loop.** The dry run, the baseline, every reading, the comparison, the
bench row's wording and the cockpit's rows are a scripted pass on the pulse. The only model tokens
this feature spends are two riders on sessions that were already dispatched: a `watch` block in a
plan document the planner was already writing, and one tool call from an agent already at work. The
spend is at declaration, once, and never per reading — which is the whole difference between this
design and dispatching an agent to go and look, whose cost would grow with every goal ever shipped.

The optional third is the bug-filing job, which is an existing desk job and fires only on a click.

What is left to bound is process spawns and calls to the operator's telemetry:

- **`watchIntervalMs`, default 30 minutes**, and deliberately not `environmentProbeIntervalMs`. Five
  minutes is right for a local ancestry question and absurd for this: a percentile over a 24-hour
  lookback does not move in five minutes, and a 48-hour watch read that often is 576 readings per
  check to answer a question nobody asks more than twice a day.
- **Nothing is asked when no watch is open**, which is the steady state for most of a fleet's life.
- **A cap per pulse — twenty windows**, oldest first, deferring rather than dropping, so a backlog
  drains in a fixed order and nothing starves — `MAX_LANDINGS_PER_PULSE`'s arrangement, and
  deliberately smaller than it: what this bounds is a process spawn per open check against the
  operator's telemetry, not an argument list.
- One spawn per open check per interval, and open watches are bounded by `for`, so nothing
  accumulates.

#### What is deliberately not added later

Stated here so it is a settled decision rather than an obvious idea somebody has next quarter:
**nothing asks a model whether a reading is a real regression.** The expectation is declared, the
comparison is arithmetic, and a verdict that came from a judgement nobody can reproduce is worse than
no verdict — it costs money on every reading, it disagrees with itself between runs, and it is
unfalsifiable on the glass. Where a number needs interpreting, that is a row on the bench with the
number in front of a person.

### Configuring an environment's watch

`watch.sources` may stand in place of `watch.observe`, as set out in [Sources](#sources); `observe`
stays valid as the shorthand for one `kql` source run by the harness, so the example below is still a
correct configuration. `watch.operatorGraceMs`, default 72 hours (`operatorGraceMs`,
`src/environments/watchWindow.ts`), is how long a closing ask on an
[operator-run source](#a-source-only-the-operator-can-run) stays open after its window, and
`validateEnvironments` refuses one that is not a positive duration.

```jsonc
{
  "environments": [
    {
      "name": "testUk",
      "at": "az pipelines runs list --pipeline-ids 42 --status completed --result succeeded --top 1 --query '[0].sourceVersion' -o tsv",
      "arrival": { "opens": ["validate", "close_out"], "comment": true },
      "watch": {
        "observe": "./scripts/telemetry.sh testUk",
        "schema": "Structured logs land in `traces`, properties in `customDimensions`. Roles are orders-api, web, worker. SQL calls are in `dependencies` with type == 'SQL'.",
        "describe": "./scripts/telemetry-schema.sh testUk",
        "queryUrl": "https://portal.azure.com/#blade/Microsoft_OperationsManagementSuite_Workspace/Logs/query/{queryGzip}",
      },
    },
    { "name": "liveUk", "at": "./scripts/deployed-sha.sh uk", "watch": { "observe": "./scripts/telemetry.sh uk" } },
  ],
  "watchIntervalMs": 1800000,
}
```

`for` is spelled **`forMs`**, inside `watch`: the harness's other durations carry the suffix
(`environmentProbeIntervalMs`, `closedPrWindowMs`), and an unsuffixed one is exactly the unit
ambiguity the convention exists to remove — a window read in the wrong unit settles in two minutes or
in two months, with nothing red. Two things read it, and through one function
(`watchWindowMs`, `src/environments/watchWindow.ts`): the arrival that opens a window, and the
operator's click that extends one.

`watch` is optional per environment. An environment without one is observed for reach and nothing
more, and a goal whose environments declare no `observe` draws no watch surface at all — the same
off-by-default arrangement as `environments` itself.

`environments` is `fileOnly` in `CONFIG_FIELDS` and stays that way: `observe` is another shell
command the harness runs on a schedule, which is a thing to write deliberately in a file. No agent
can write it; nothing in `src/mcp/` touches config.

`validateEnvironments` (`src/environments/policy.ts`) grows the refusals whose absence is otherwise silent:

- an empty `observe` on a declared `watch`, which leaves every check unanswerable forever;
- a `holds` naming an obligation the harness does not file, so holding it would hold nothing;
- a `describe` without an `observe`, which is a schema for a question nothing asks;
- a `queryUrl` carrying neither `{query}` nor `{queryGzip}`, which links every check to the same page
  with nothing of its own query in it ([running it](#running-it-where-the-environment-said-where));
- an `exposure` with no `command`, an `atLeast` outside (0, 1] — `90` meant as a percentage would
  hold every reading at `unknown` for ever — or a `waitMs` that is not a positive duration.

A staged environment adds one block to its `watch`:

```jsonc
"watch": {
  "observe": "./scripts/telemetry.sh uk",
  "exposure": { "command": "./scripts/exposure.sh uk", "atLeast": 0.9, "waitMs": 432000000 },
}
```

**Query authors are told.** Where any watched environment declares an `exposure`, the watch note a
watch's author reads (`watchPlanNote`, `src/plans/planning.ts`) appends a paragraph naming it: every query — signal, measure and presence alike — is scoped to traffic on a build carrying
the change, as that environment's `schema` says to. Appended after the schema prose, never
interpolated ([dispatch](dispatch.md#prompt-templates)). Unscoped, "zero failures" may only mean nobody
has upgraded yet. The planner's `watchNote` carries the environments' schema prose and not this
paragraph: a hint has no query to scope. → [Exposure](#exposure)

### The watch in the cockpit

→ [cockpit](cockpit.md). Four surfaces and one changed reading.

Source chips are described [with sources](#what-a-language-changes).

**A reading only a person can take is a row on the Needs-you rail** (`WatchReadingAsk`,
`web/src/console/taskAsks.tsx`), ask kind `watch_reading`: its detail — the query, period filled in,
fenced in its language with the link to run it — then a box for what it returned, a second for a
signal's presence rows, and **Record the reading**, which posts through the route the desktop tool's
object shares. Done and Decline stay beside it, for a person who will not run it. The open asks ship on
the snapshot as `CockpitState.watchAsks`, each with its query and presence already substituted. The
Signals card marks a check whose baseline is asked and unanswered **waiting on you**, and counts them in
its heading; the Watch card draws a check whose closing reading is asked **waiting on you** in place of
its verdict, saying the outcome waits for it (`GoalWatchCheckView.waitingOnYou`).

**The Watch pane opens on the outcome card** (`web/src/console/goalWatchOutcome.tsx`), above the
Signals card: [the outcome](#the-outcome) in its hue — green, red, amber, and the inert grey for
_Nothing was measured_, _Not yet written_ and _Watching_ — with each check's numbers, the reasons for _Couldn't tell_ and
an **extend** per settled window beside them, and **Discuss in Claude** on _It made something worse_
and _Couldn't tell_ where `discussionsDir` is set ([discussing it](#discussing-an-outcome)). Every
check is still drawn on the cards under it.

**The plan sheet draws the hint** as a _How we'll know it worked_ section above the checks
(`web/src/components/WatchHintDigest.tsx`): each intent with its kind and source as chips, what it
`says`, and its `why` muted under it — or _Nothing to watch_ and the `none` reason. A plan with no
hint draws nothing there. The tick itself is the approval card's, beside the risks.

**The plan sheet** draws the watch beside the validation checks, each check with its query, its
expectation, and the dry-run readings under it (`web/src/components/WatchDigest.tsx`). Read-only, for
`ValidationDigest`'s reason: the sheet is where checks are _defined_, and approving the plan is what
authorises the query to run against the operator's own telemetry with the operator's own credential. A
check nothing has asked about yet says so, in those words — not yet put to an environment is not a clean
reading. The assessor's proposed set is
not drawn on the sheet at all (`isProposed` filters it out), because it is accepted on the Signals card.

`listGoalWatches` is **live-only**, and that is the guard rather than a filter: every reader that puts
a query to an environment on a schedule goes through it, so a query nobody accepted cannot reach the
operator's telemetry by a route somebody forgot to filter. The proposed rows are reached through
`listProposedGoalWatches`, which only the snapshot and the window pass's count read, and the dry run's
own `listDryRunWatches`. A replan's drop sweep skips the assessor's rows and the operator's, which were
never part of the document.

**The goal page's Signals card** draws the declarations themselves — every declaration on the goal, its
query, what it expects, and what the dry run read — with the controls that change them
(`web/src/components/SignalsSection.tsx`, embedded by `web/src/console/goalRunners.tsx`). Its count reads in **readings**, never in checks: a windowed reading and a point-in-time check are
different clocks, and one word for both is how the goal page came to mean four things by "check"
([cockpit](cockpit.md#one-noun-per-thing)). It sits on the **Watch** pane, above the window's own card,
which is the order the questions are asked in: this is _what should be true of it running_, and the
card below is _what has been read since_. The pane is the obligation and the two cards are its halves.
It is not a second copy of the plan sheet's block: the sheet draws a document under review at approval
time, and this draws a live goal being operated weeks later.

A check the operator wrote says so — a `yours` chip, which is the only place the replan rule above is
visible.

**The assessor's proposed set is drawn here, above its rows** (`web/src/components/AssessorWatch.tsx`,
its rows in `web/src/components/SignalRow.tsx`): the count, the `note` as markdown, and **Accept** and **Send back** — the second
opening a box for the words, which the route refuses empty. Each proposed row carries a `proposed`
chip, its dry-run reading, **Edit** and **Delete**, and — where the assessor said so in
`changedFromHint` — a **changed from plan** chip, its sentence drawn once, as a paragraph under the
query rather than repeated in the chip's tooltip. An authored
empty watch draws _Nothing to watch_ and its `emptyReason`, accepted or not; a sent-back watch draws
the words it went back with until the next author answers. The record reaches the cockpit as
`watchPlans` on the state snapshot, beside `goalWatches`.

**Nothing is drawn where nothing is declared and no plan could declare one**: a goal that declared no
checks reads null, and an empty card headed _Signals_ is a surface reporting the fleet verified. A
goal that has a plan draws the card with whatever list it has, because the add controls are how a
list starts.

**The goal page's Watch card** draws the window one environment's arrival opened, headed
`Watch · <environment>` (`web/src/console/goalEnvironments.tsx`, `web/src/console/console.css`). A
watch belongs to an arrival, and two surfaces drawn as siblings would be free to disagree about which
environment a reading came from. The heading carries that guarantee: the
environment is in the card's own title and in the tab above it, and a watch reading is never drawn
without the environment it was read in. The card is on the **Watch** pane, which exists only where
some environment declares a `watch` block and is named for the environment that declares it
([cockpit](cockpit.md#the-panes)) — so the pane, the tab's qualifier, the card's heading and the
readings are one environment all the way down.

**A window that has not opened says so, and is not an empty list of readings.** A window that never
opened and a window that opened and read nothing are different answers, and only the second is about
the work — the same distinction the unread check makes one level down. The card names the environment
and says nothing of this goal has arrived there yet.

The block says how long the window has left, or when it settled — and, where somebody extended it,
that it was extended, since otherwise the card states a window length no configuration would produce.
The **extend** control sits at the end of that line rather than among the readings, because what it
acts on is the window: a control level with the checks would read as an answer to one of them. Then
it draws **every check** —
whether or not anything is wrong, and with no roll-up to a word. A check nothing has read yet says
so, in those words, for the plan sheet's reason: not yet put to an environment is not a clean
reading.

A measure draws as a line of **expected, before, now**. The before is what makes the card worth
looking at — a p95 of 310ms means nothing alone and everything beside the 8,400ms it replaced — and
it is available precisely because the baseline was taken at declaration. A measure whose baseline was
never taken says _before: never taken_ rather than printing a number with nothing beside it.

**An `unknown` says why in words**, on the row, and never in the vocabulary of a clean one. Every
colour on the block is a `--cn-*` token: a literal would be a surface that stays dark when somebody
switches to Light, and nothing in `npm run check` reads the stylesheets but
`test/cockpitTheme.test.ts`.

**The Needs-you rail** carries one row for a settled-regressed watch, with the reading in it and the
bug-filing control beside it (`src/asks/inboxAsks.ts`, `web/src/console/taskAsks.tsx`). It is a
`human_tasks` row like every other on the rail, so it folds off the reading the desk already took
rather than computing a second one — which is the disagreement the strip's fold exists to prevent,
made once for the whole cockpit.

Its detail is the markdown the desk wrote, drawn by `renderMarkdown` like every other bench row, so
the row's structure — a heading per check, the query in a `kql` fence with **Copy** beside it, and the
`Run it on …` link where the environment named a `queryUrl` — is authored in one place and read in
one. Nothing about the row is assembled a second time in the cockpit: a surface that rebuilt the
reading from the snapshot would be free to disagree with the sentence beside it, which is the whole
argument for the row being a `human_tasks` row in the first place.

The control opens the bug modal already holding the row's own detail: the check, what it expected and
what it read. A **seed rather than a payload** — it lands in the editable box every bug is composed
in, so what is filed is still what the operator sends, and the numbers ride as their own report
rather than as a paraphrase somebody would have had to retype. It is drawn only where there is a
tracker to file into and a goal to relate the bug back to, and a false draws no button rather than a
disabled one.

**The track strip's Environments stage** gains the watch's reading — `reached liveUk · watch clean` —
folded off the card below it rather than computed a second time, which is the strip's existing rule
([cockpit](cockpit.md), `web/src/view/goalStages.ts`). This is the one place a watch is reduced to a
word, and the reduction is one-directional: `regressed` is answered first, then anything not `clean`
reads _watch not read_, and only a window whose every check came back clean says so. A row with space
for one reading must never fold an unread environment into an all-clear — the card underneath still
draws every check.

With no environment declaring a `watch`, none of this renders: not an empty card, not a row of
question marks. A goal that declared no checks renders nothing either, because null is not clean.

### What the watch does not see

- **A regression outside what was declared.** This is the design's central trade. A watch answers
  the questions somebody wrote down and is blind to everything else, which is why it is a complement
  to the team's own alerting and not a replacement for it.
- **Attribution when two goals arrive together.** A release train carries four goals to production at
  once; each is watched separately, but a reading that regressed cannot say which of the four did it.
  The card reports what the goal's own declared checks say, and says nothing about causation.
- **A rollback.** A settled watch is not re-opened, so an environment that goes back past the commit
  keeps the verdict taken while it was there. An open window on an environment declaring an
  [exposure](#exposure) does see one — its readings drop back to `unknown` — and one without does not.
- **Whether a query was scoped.** `LUBBDUBB_WATCH_COMMITS` reaches the wrapper; nothing proves the
  wrapper filtered on it. The exposure floor is what bounds the cost of an unscoped query.
- **Anything finer than `watchIntervalMs`.** A spike that opens and closes between two readings did
  not happen, as far as this is concerned.
- **A check whose telemetry is correct and whose question is wrong.** The dry run catches a query
  that resolves nothing; it cannot catch one that resolves the wrong thing confidently. That is what
  the operator's approval is for, and it is a human check by design.

### What the watch stores

→ [store](store.md). Five tables, owned by `src/store/watches.ts` and reached as `store.watches`,
per the store's composition rule.

| Table            | One row per                   | Written                                                                                                              |
| ---------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `goal_watches`   | `(goal_ref, check_id)`        | `OR REPLACE` on the declaration; the merge key is the slug, and `authored` says which writer's it is                 |
| `watch_windows`  | `(goal_ref, environment)`     | `OR IGNORE` — an arrival opens one window, and re-arriving is not a second; an operator's extend re-opens _that_ row |
| `watch_readings` | `(window, check_id, read_at)` | append-only, and pruned only with the check an amendment dropped                                                     |
| `watch_plans`    | `goal_ref`                    | upserted by `watch_plan`; stamped by the operator's accept, cleared by their send-back                               |
| `watch_asks`     | `task_id`                     | one per `(goal_ref, check_id, environment, ask)`; a refile for the same key moves its task and period                |

`goal_watches` also carries the dry run — the environment it was put to, when, what the check's own
query and its `presence` query each answered, the row count, and a measure's baseline. On the check rather than in a
readings table because it is a reading of the _declaration_, taken before any window exists, and it
is cleared by a re-declaration for the same reason.

Every column added to these tables after they were created is declared in `WATCH_COLUMNS`
(`src/store/watches.ts`) and registered in `src/store/store.ts`; a table being new once does not keep
it exempt from the next column ([store](store.md)). Without the entry a column is invisible on an
older database — a threshold that reads `undefined` is a measure that can never fail, on exactly the
deployments with a history, and nothing errors. `goal_arrivals.watched_at` is a column on the
arrivals table and carries its own entry, in `src/store/environments.ts`.

No column needs a backfill, and each for a stated reason — what its null means:

- **`goal_watches.baseline_value`** null is **never taken**, which the fold reads as `unknown` rather
  than as clean. `expect_baseline` and `live` carry SQL defaults that are the honest reading of a row
  without them: a signal declares no baseline, and a check the operator's plan approval authorised is
  live. `authored` defaults to `'plan'` — the wrong default is the expensive one here, since a
  database whose rows all read `operator` is a fleet no replan can amend.
- **`goal_watches.source`** null is _the environment's only source_ ([sources](#sources)).
- **`goal_watches.changed_from_hint`** null is _no departure stated_.
- **`goal_arrivals.watched_at`** null is _not considered yet_, and an arrival considered for the first
  time opens a window only if its confirming reading is fresh — so a database full of nulls is walked
  once, stamped, and opens nothing for work that shipped months ago.
- **`watch_windows.settled_at`** null is **still watching**, a null that means something: a column
  added to this table that needed a backfill would have to be gated on `ensureColumns`' report, or
  it would reopen every settled window on boot ([store](store.md)). `extended_at` null is **never
  extended**.
- **`watch_windows.exposed_at`** null is _the rollout has not cleared the floor_, which holds every
  reading at `unknown` and keeps `{since}` at the arrival. It is read only where the environment
  declares `watch.exposure`; an operator who adds one to an environment with open windows has those
  windows probed on their next reading, and the first that clears the floor restarts its clock at
  `forMs`.
- **`watch_readings.read_by`** is `'harness'` or `'operator'`; null reads as `'harness'`.
- **`plans.watch_hint`** is the hint as JSON, in `PLAN_COLUMNS`. Null is a plan with no hint: none is
  drawn and no box is ticked. It is written only by `setPlanWatchHint` from `ingestPlanDocument`, and
  only when the document carries a hint.

**`watch_plans`**, one row per goal (`src/store/schema/watches.ts`, owned by `WatchStore`):
`authored_at`, `note`, `empty_reason`, `accepted_at` and `sent_back_words`, written through one upsert.
`validation_plans`' shape is the model. A row is written **owed** — `authored_at` null — when the
assessor's `delivered` verdict is recorded where the watch is asked ([above](#the-assessor-on-delivered-writes-the-checks));
a missing row is _never asked_, and nothing reads a missing row as owed, so no `watch-plan` agent is
dispatched and no arrival held for a goal without one. **`watch_asks`** likewise: a missing row is an
ask never filed, and a `watch_reading` task with no row is retracted as one whose check is gone.

`watch_declare`'s pending rows (`live = 0`, `authored = 'plan'`) are deleted on every boot with their
readings, an idempotent predicate that needs no one-shot id; `goal_watches.proposal` is read by
nothing.

`watch_readings` is bounded by `for` rather than by a retention rule: a window's readings are the
evidence behind its verdict, and a rule that dropped them would leave the verdict standing with
nothing behind it. At 30-minute intervals over 48 hours that is 96 rows per check per environment,
which grows with the fleet's work and not with time. → [Closing](#closing)

### The watch's tests

At the `buildSystem` seam with `FakeEnvironmentObserver` injected beside `FakeEnvironmentProber`
([development](development.md)), plus unit tests on the pure halves — `test/watchResult.test.ts`,
`test/watchDryRun.test.ts`, `test/watchVerdict.test.ts`, `test/watchWindow.test.ts`,
`test/watchDesk.test.ts` and `test/watchFinding.test.ts`. The ones that earn their place are the silences:

- a signal with zero rows and **zero presence** is `unknown`, not `clean`;
- an observation that fails, times out, or answers without the id echo is `unknown`, not `clean`;
- a measure answering with two rows is `unknown`, not the first row;
- a measure whose baseline was never taken is `unknown`, not clean — it has nothing to compare
  against;
- a measure declaring neither a threshold nor a baseline is refused at ingestion;
- an **aggregating signal query is refused at ingestion**, through `WatchSchema` and through
  `WatchCheckSchema`, and a `summarize … by` is not (`test/watchAggregation.test.ts`);
- a signal whose reading is one row carrying one number is handed back by the dry run —
  `FakeEnvironmentObserver` answers an aggregating query as an engine does, one row whatever it was
  scripted with, so the guard has something to catch;
- `watch_plan` with no checks and no `emptyReason` is refused and authors nothing; it refuses a goal with
  no standing delivery, and any origin but the assessor's and the watch author's; omission withdraws
  except an operator's check; a set takes effect on nothing until it is accepted, `listGoalWatches`
  never returns it before then, and its dry run answers the author; an assessor whose turn ends after
  the check set leaves the watch owed and rule `watch-plan` dispatches for it, through the candidate
  list, with the hint and the tick's words appended; a goal with no row — delivered before the watch was
  asked — gets no author; a send-back re-dispatches with the operator's words; the `delivered` verdict
  writes the row owed only where a `watch` is declared and the goal is planned and carries no checks; an
  arrival before the verdict, and one long past the guard while the watch is owed, is **deferred, not
  stamped**, and opens a window sized from the arrival on accept, while a never-asked goal's stale one is
  stamped; `assess_issue` repeats the ask; `watch_declare` answers with the retirement refusal; and every
  boot deletes `watch_declare`'s leftover rows with their readings and nothing else
  (`test/watchPlan.test.ts`, with the arithmetic in `test/watchWindow.test.ts`);
- a watch does **not** open for an arrival older than two probe intervals, and the arrival is stamped
  anyway;
- presence answering zero reads `unknown` in the goal page's own words, end to end — the case that
  reads as success;
- a settled watch is not re-opened by a later reading;
- a goal with no declared checks reads null, and draws nothing;
- a settled-regressed watch files **one** bench row, and a second reading files no second one;
- a settled-**unknown** watch files nothing — it is not a finding;
- the close-out's detail carries what the watch says and does **not** hold it with `holds` absent,
  and does hold it with `holds: ["close_out"]`;
- a goal delivered with a watch still open closes in front of the reading rather than past it;
- `extend` re-opens the settled window it names and nothing else, and the verdict that was fixed is
  still readable under it (`test/watchFinding.test.ts`);
- **no `WorldEvent` is written by any of it**, asserted against the world's own list;
- a watch opens **per environment**, so a goal travelling `testUk` → `liveUk` is watched twice with
  separate readings;
- the per-pulse cap defers rather than drops, oldest window first;
- nothing under `src/dispatcher/` imports the module, asserted structurally with the existing lens
  assertions;
- a measure without `{until}` is refused by every writer and a signal without it is not; after the
  merge the dry run and baseline put `{until}` at the merge and `{since}` one window before it, and
  before it they fall back to the window ending now; a measure from before the token reads `unknown`
  on that dry run with no baseline; the observe command is handed `LUBBDUBB_WATCH_UNTIL`; and the merge
  is the provider's instant with `recorded_at` standing in (`test/watchUntil.test.ts`).
- a plan document with neither `watchHint.intents` nor `watchHint.none`, or both, is refused wherever
  `watchNote` is appended, and accepted with neither where it is not; the approval is held until the
  `watch` caveat is ticked, and a plan with no hint raises none; `plans.watch_hint` reaches a database
  from before it (`test/watchHint.test.ts`).
- a check naming a source its environment lacks reads `unknown` there, with the source named; a check
  naming none where there are several does too; an `operator` source spawns nothing and the harness
  records no reading of it on the schedule;
  a `promql` source refuses a signal at the operator's edit and reads it `unknown`; the id projection is
  appended to `kql` alone; `LUBBDUBB_WATCH_SOURCE` reaches the command; the bench row's fence takes the
  source's language; `goal_watches.source` reaches a database from before it; and `validateEnvironments`
  refuses each source shape that would read nothing (`test/watchSources.test.ts`).
- `watchOutcome`: any `regressed` reads _made something worse_ and still names the clean checks;
  `unknown` everywhere is never _worked_; only settled windows count; an empty watch reads _nothing
  measured_ with its reason, the assessor's `emptyReason` over the hint's `none`; an owed watch on landed
  work reads _not yet written_, a goal never asked reads nothing, and before a landing reads nothing; **Discuss in Claude** writes one note authored `LubbDubb (watch)` and no
  `WorldEvent`, is refused with discussions off, and draws no button without `discussionsDir`; and the
  outcome changes no hold, asserted with `holds` absent and present (`test/watchOutcome.test.ts`).
- an `operator` source spawns nothing and files one `watch_reading` baseline ask per check per
  environment, at the dry run and at the accept and never for a proposed set; a closing window files one
  closing ask, from the arrival to the end of the window, and the outcome reads _watching_ until it is
  answered; a pasted answer is recorded `read_by: 'operator'`, a pasted baseline sets the measure's
  baseline, and a paste off the contract is refused recording nothing; an unanswered closing ask settles
  `unknown` after `operatorGraceMs` and retracts itself; an ask whose check is dropped retracts itself;
  an answered closing ask is not re-opened on the next pass nor when its window settles again, while an
  unanswered one its window outran is re-opened with the new period; an answered baseline is asked afresh
  once an edit changes its query; a `holds` opt-in is not cleared by a window awaiting a closing reading;
  the desktop `watch_reading` tool lists the asks and records through the same object; and
  `watch_readings.read_by` reaches a database from before it (`test/watchOperator.test.ts`).
