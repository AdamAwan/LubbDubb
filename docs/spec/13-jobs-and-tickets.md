# 13 — Jobs, tickets and human tasks

Three operator-facing queues, split by **who acts on them**. A **job** is work the operator asked
for, done by an agent — queued by hand, or by a **schedule** on a clock. A **filed ticket** is work
handed to the tracker so it waits its turn there with everything else. A **human task** is work only
a person can do, and the operator is the one who does it.

**Three of what used to be here have gone.** A **finding** was a claim an agent filed and an operator
ruled on; a **lesson** was a claim of a different kind — what working a goal taught about working this
repository; both folded into one **claim store**, which has since gone too, and so has the obstacle
board that replaced it. An agent stopped by something that is not its goal concludes `blocked` and the
goal waits for the operator ([06](06-issue-pickup.md#blocked-parks-the-goal-for-you)); nothing files a
ticket for what an agent hit.

## Invariants

- **A job is marked `dispatched` only after its agent spawns; a dispatch that throws leaves it `queued` with its task row settled.** Otherwise the job is retried for ever against a claim only it holds. → [§](#dispatch--rule-manual-job) · `test/dispatchFailure.test.ts`
- **A requeued job stands in for its `originRef` while it is queued or its task is active, asked through one predicate by dispatcher and executor.** Without it the rule that dispatched the original puts a second agent on the same work. → [§](#standing-in-for-another-origin) · `test/crashRecovery.test.ts`
- **A requeue behind a still-queued job files nothing and hands that job back.** A requeue standing in for a queued job grows a chain in which only the newest link can ever run. → [§](#why-a-requeue-never-stands-in-for-a-queued-job) · `test/requeueChain.test.ts`
- **No two live tasks share a branch: `findActiveTaskByBranch` refuses at the route and defers in the executor.** `manual-job` is the one path where origin and branch are not 1:1, and reuse-first worktrees make the collision silent. → [§](#the-branch-invariant) · `test/jobQueue.test.ts`
- **A schedule firing only writes an ordinary `jobs` row, with no branch and nothing added to the prompt.** Every gate between a queued job and an agent stays untouched, so a clock adds a way for work to arrive and none for it to run. → [§](#it-queues-and-that-is-all-it-does) · `test/jobSchedules.test.ts`
- **A missed window fires once, rescheduled from now, and a schedule never has two of its own jobs in flight.** → [§](#firing--the-scheduledesk-once-a-pulse) · `test/jobSchedules.test.ts`
- **What a filed ticket carries — type, labels, assignee, relation — is an argument to `createIssue` resolved by `ticketFiler`, never a sentence in a prompt.** A brief's ticket without its watch label is created, shown complete and never dispatched for. → [§](#filing-a-ticket) · `test/ticketFiling.test.ts`
- **A standalone human task blocks nothing; only a plan part a task backs holds work off the fleet.** → [§](#how-it-blocks-work-through-a-plan-part-and-only-there) · `test/humanTasks.test.ts`
- **The close-out sweep's "gone from the open set" arm is skipped on an empty issue list.** A provider down on first boot returns nothing, and settling every obligation off that is wrong at scale. → [§](#the-step-after-the-launch-the-close-out) · `test/deliveryCloseOut.test.ts`
- **A desk-settled bench row carries the `DESK_SETTLED` marker and is reopened when its obligation returns; a row without it is a person's answer and stands for ever.** Read off status alone, one shortfall round trip removes the validation ask for good. → [§](#the-other-step-after-the-launch-the-validation) · `test/validationReady.test.ts`

## Jobs

A job is an ad-hoc prompt queued from the cockpit. Unlike a `Task` — created the instant an agent
spawns — a job persists **ahead of** dispatch, so it can sit in a queue when the fleet is at capacity.

```ts
interface Job {
  id;
  title;
  prompt;
  kind: 'code' | 'desk';
  branch: string | null; // code jobs; null => derived job/<id> at dispatch
  status: 'queued' | 'dispatched' | 'cancelled';
  originRef: string | null; // the work this job stands in for; null for an ordinary job
  taskId: string | null; // set once dispatched
  createdAt;
  updatedAt;
}
```

### Queueing — `POST /api/jobs`

Body `{prompt, title?, kind?, branch?}`. `prompt` is required and non-empty; `kind` defaults to
`'code'` and must be `code` or `desk`. When no title is given, one is derived from the prompt's first
non-empty line, capped at 80 characters with an ellipsis.

For a **code** job naming a branch, `Store.findActiveTaskByBranch` is asked up front and a collision
**409s** with the holding task's id and origin. The executor's identical check remains the real gate —
a branch can go busy between queueing and dispatch, so this one cannot be the only one — but a 409 now
is worth far more to the operator than a deferral they would have to read out of the decision log hours
later. The two cannot drift apart because they ask the same predicate; they differ only in _when_,
which is why this one rejects (nothing has been promised yet) and the executor's defers (a queued job
the operator is entitled to have retried).

Desk jobs skip the check entirely: rule `manual-job` ignores a desk job's branch.

The route creates the job, broadcasts `world:changed`, and kicks a cycle so a job dispatches
immediately when there is headroom.

### Briefs become tickets — `POST /api/jobs`, the code arm

A code job injected from the cockpit is a **brief**, and it enters the workflow through the same
door as a ticket rather than being dispatched straight onto a branch (issue #198). When a tracker is
configured (`trackerCoordinates(config) !== null`), the route does not queue a code job on the raw
prompt; it files a **watched ticket** so the work flows through the whole planning funnel — the goal
appraisal, the planning agent, the plan's parts — exactly like a picked-up issue. The workflow's two entry
points ("start with a prompt", "start with a ticket") are drawn converging on _find-or-create a ticket,
then the funnel_; this is the prompt arm wired to that convergence.

- **The harness files it, on the request.** No job is queued and no agent is dispatched for it
  ([filing a ticket](#filing-a-ticket)). This arm is the one that made the case: the ticket must carry
  the effective `${labelPrefix}-watch` label or the watch gate never picks it up, and an agent that
  forgot it left the item created, the filing shown complete in the cockpit, and **nothing ever
  dispatched** — no error, nothing red. A `labels` array the harness passes cannot be forgotten. The
  empty case is a `[]` rather than a sentence: `labelPrefix: ''` turns the watch gate off (the harness
  acts on every open issue), so there is nothing to tag and nothing is written.
- **The body was never being delegated.** It is the operator's own request, verbatim — the only
  judgement a desk agent added was a title, and the request's first line is that. The wording stays
  overridable through the `brief-ticket-body` template, whose pure fields come from
  `briefTicketFields(request)` (`src/tickets/briefTicket.ts`); `body.title` on the launch still wins
  over the derived one.
- **The whole transform is at route time; rule `manual-job` is untouched.** That is a clean recursion
  boundary: only an operator-injected code brief via this route becomes a ticket, and there is no
  second job for the transform to reach again.
- **No filing row.** One existed only so `link_ticket` could resolve the created issue back from the
  filing agent's credential, and there is no filing agent. The route answers `{ok, ticketRef}`, and the
  issue stands up in the graph from the world on the next pulse like any other.
- **Attachments are written under the ticket** (`issue:<n>`), not under a job and then moved. The
  harness knows the number before any byte is written, so an image is the goal's from the moment it
  lands — every agent the funnel dispatches for the issue is handed it
  ([12](12-artifacts-and-files.md)). A create that succeeds and an attachment write that fails is
  recorded, not raised: the ticket is what the operator asked for, and losing a screenshot's onward
  visibility is the smaller failure.

**Fallbacks are today's behaviour.** A **desk** brief (a direct answer, a report) is dispatched as
asked. A code brief with **no tracker** (`fake`/unconfigured) has nowhere to file, so it too
dispatches directly — and the branch-collision 409 above applies only on this arm, since a filed
brief's branch is meaningless (the funnel works `issue/<n>` branches later).

Tests: `test/briefTicket.test.ts`, `test/attachmentsSurviveTicket.test.ts`.

### Dispatch — rule `manual-job`

`DispatchContext.queuedJobs` is wired from `store.jobs.listQueuedJobs()` (oldest first). The dispatcher
pushes them onto the **front** of the candidate list, **before any world-driven rule**, so the headroom
cut dispatches them first: a manual request takes the next free slot. A job below the cut shows as
`waiting` in the Up next queue and is retried next cycle.

- The origin is `job:<id>`; a job whose origin already has an active task is skipped.
- The branch is `job.branch ?? "job/<id>"` for code jobs, `null` for desk.
- **No cooldown throttle applies** — a job is a one-shot request, not a persistent signal.
- The emitted action carries `jobId`, and the executor calls `Store.markJobDispatched(jobId, task.id)`
  **only after** the agent actually spawns, so a job the cap or pause gate held stays `queued`.
- A dispatch that **throws** — a worktree `ensure` that fails, a session that will not start — also
  leaves the job `queued`, and the executor settles the task row it had already written so the job's
  own `job:<id>` origin is claimable again next cycle. Without that settlement a job is retried
  forever against a claim only it holds, and the harness reports "nothing actionable" while its queue
  stands still; see
  [09 — A failed dispatch settles its task row](09-execution.md#a-failed-dispatch-settles-its-task-row).

### Standing in for another origin

`Job.originRef` is the work a job **redoes**, and only a crash recovery's requeue sets it (see
[10](10-agent-runtimes.md#crash-recovery)): the retired task's origin, `issue:41:retro` or `pr:42:ci`.
It is not the job's own origin, which stays `job:<id>` — that is what the dispatch is keyed on, what
`markJobDispatched` matches, and what the work graph folds the job's PR onto.

It exists because the gates that stop two agents landing on one piece of work read **origins**. A
requeued retro's task says `job:<id>`, so without this field the rule that dispatched the original
sees nothing in flight and dispatches a second agent onto the same goal — which is what happened to
issue #249, where two retro agents ran at once and both would have called `retro_submit`.

A job **stands in** for its origin while it is `queued`, or while the task it became is still active
(`dispatched` is terminal for a job, so the task is the only thing that says whether the work is
still going on). That predicate is stated once, in `src/store/jobs.ts`, and asked by both readers:

- `DispatchContext.standingJobs` (`store.jobs.listStandingJobs()`) is folded into the dispatcher's
  `activeOrigins`, so no rule even produces a candidate for work a requeue is redoing.
- `store.findStandingJobByOrigin` is the executor's half of the same gate, which closes the window a
  requeue filed **after** the snapshot the dispatcher decided on opens.

The origin is claimable again the moment the requeued job's task ends — the requeue holds the work,
it does not retire it.

The cockpit reads the field for a second reason: a `job:<id>` origin names the work in no way an
operator can follow, so every surface that draws or routes on a dispatch origin resolves it through
`standsFor` first — see [17](17-cockpit.md#a-job-origin-stands-in-for-other-work).

#### Why a requeue never stands in for a _queued_ job

The gate is transitive, and that is what makes it dangerous in one specific shape. A job's dispatch
task carries origin `job:<N>`, so a requeue of that task files a job whose `originRef` is `job:<N>` —
and if job N is **itself still queued**, job N+1 now stands in for it and `manual-job` skips N for as
long as N+1 sits in the queue. Repeat the failure and the queue grows a chain
(`Requeued: Requeued: Requeued: …`) in which only the newest link can ever be tried, and no older one
can run or expire. Observed on one branch for two days.

The gate is right and is not weakened. The chain is prevented one step upstream, in
`RecoveryDesk.decide`: a job leaves the queue only through `markJobDispatched`, which runs after the
spawn succeeds, so a predecessor still `queued` means **no agent ever ran and the queue already holds
the request**. There is nothing to redo. The verdict files nothing and hands that job back as the
requeue — see [10](10-agent-runtimes.md#the-three-verdicts). A `dispatched` predecessor still gets a
real new job, and locks nothing: no rule dispatches a dispatched job, and the requeue is reached under
its own `job:<N+1>` origin, which nothing stands in for.

A chain already written to a database predates the collapse and stays locked until its newest link is
cancelled.

### The branch invariant

Rule `manual-job` is the **one** dispatch path where origin and branch are not 1:1, so it is the one that needs
the property enforced rather than merely observed. `job.branch` is a free string the operator supplies
while the origin `job:<id>` is unique by construction, so `activeOrigins` and `findActiveTaskByOrigin`
— which gate the branch for free everywhere else — are both blind to it. `WorktreeManager.ensure` being
reuse-first makes the failure silent rather than loud: two live agents land in **one worktree
directory**, editing the same files with no merge anywhere to reconcile them.

Closed with one predicate, `Store.findActiveTaskByBranch`, asked in two places: the route (409) and the
executor (deferral). It is a **no-op for every world-driven rule** — that is the point, and
`test/jobQueue.test.ts` asserts it: a broad world, then two assertions, that the gate never fired and
that no two live tasks share a branch. A later rule that broke the 1:1 property fails a test instead of
quietly sharing a checkout.

### Cancellation — `POST /api/jobs/:id/cancel`

`Store.cancelJob` drops a still-`queued` job. A job already dispatched **cannot** be cancelled here —
it is a live agent, so kill it instead. The route 409s when the job is absent or no longer queued.

`jobs` was a fresh `CREATE TABLE`, but `origin_ref` post-dates it, so it has a `JOB_COLUMNS` entry
([14](14-persistence.md#migrations)). Tests: `test/jobQueue.test.ts`.

## Schedules

A **schedule** is a job the operator wants queued on a clock rather than by hand: "sweep the
dependencies every Monday at 09:00", "review the open pull requests every night". It is the same
prompt, the same composer, the same queue — with a `when` attached.

```ts
interface JobSchedule {
  id;
  title; // what each firing's job is called; derived from the prompt when omitted
  prompt; // what each firing's job says, verbatim
  kind: 'code' | 'desk';
  cron: string; // five fields, read in the harness process's local timezone
  enabled: boolean;
  nextRunAt: string | null; // null while disabled, and for an expression that never matches again
  lastFiredAt: string | null;
  lastJobId: string | null; // the job the last firing created
  createdAt;
  updatedAt;
}
```

### It queues, and that is all it does

**A firing writes an ordinary `jobs` row.** Rule `manual-job` drains it exactly as it drains one the
operator launched from the composer: under the same cap, the same pause flag, the same Up next queue
and the same branch invariant. So a schedule adds a way for work to **arrive** and no way for it to
be **run** — every gate that stands between a queued job and an agent is untouched, and none of them
knows or cares that a clock queued this one.

That is the whole containment argument, and it is why there is no config key, no per-schedule
concurrency limit and no "scheduled" flag anywhere downstream. A recurrence that could dispatch
around the cap would be a capability escalation — work on the fleet that no rule in the pipeline
proposed and no headroom cut bounded ([05](05-dispatcher.md#the-rule-book)); one that queues is
just an operator who is asleep.

### The expression

Five fields — `minute hour day-of-month month day-of-week` — each a star, a number, an `a-b` range, a
`/n` step on either, or a comma-separated list of those. `src/schedules/cron.ts` parses and steps
them, and it is the only thing in the harness that knows what an expression means.

- **Written rather than depended on.** The syntax is fixed by forty years of crontab and is a hundred
  lines to implement; a dependency would be a supply-chain surface and a version to carry for
  something no upstream is going to change.
- **Names (`MON`), `@daily` aliases and a seconds field are refused**, not half-supported. An
  expression that parses to something other than what its author reads is worse than one that will
  not parse at all, so every refusal is one sentence naming the field and what that field accepts —
  handed back verbatim by the route and printed under the input by the cockpit.
- **Fields are read in the harness process's local timezone.** That is what an operator means by
  "weekdays at 09:00": the machine the fleet runs on is the one they are sitting at. The two days a
  year it differs from any other clock behave the way their own crontab does, because the search
  steps a real `Date` rather than doing arithmetic on epoch milliseconds.
- **Vixie's day rule holds**: with _both_ day fields restricted the match is their union, so
  `0 9 1 * 1` means "the 1st, and every Monday". It is the one part of the syntax that surprises
  everybody, and the surprise is silent, so it is stated in the parser, the spec and a test.
- **An expression matching no future minute** (`0 0 30 2 *`) resolves to a null `nextRunAt` rather
  than being re-asked every pulse forever.

### Firing — the `ScheduleDesk`, once a pulse

`schedules.run()` sits with the other bookkeeping passes in `Harness.runCycle`
([04](04-harness-cycle.md#ordering)), a few lines **above** the `listQueuedJobs` the dispatcher
decides from — so a firing is dispatched on the pulse it fires rather than waiting for the next one.
Every decision is in the pure `schedulePass` (`src/schedules/schedule.ts`); the desk is the store
round trip around it, the shape `DeliveryCloseOutDesk` already has.

Three properties, all of them about a harness that was **not running** when a slot came round — which
is the normal case for a laptop, not an edge case:

- **A missed window fires once, not once per slot.** `nextRunAt` is recomputed from **now**, never
  from the slot that fired. A nightly schedule on a machine that was off for a week queues one job
  when it comes back; firing seven agents for the seven mornings nobody was there is a bill, not a
  catch-up.
- **A schedule never has two of its own jobs in flight.** If the job the last firing created is still
  queued, or the task it became is still active, the schedule is **rolled forward** to its next slot
  without firing. Rolled forward rather than deferred, so a 3am job does not arrive at 11am because
  last night's overran — the cadence the operator asked for is the one they get. The predicate is
  `listStandingJobs`' reasoning asked of one job: `dispatched` is terminal for a job, so the task it
  became is the only thing that says whether the work is still going on.
- **At most one firing per schedule per pulse**, which falls out of taking the next slot after `now`
  rather than draining every slot before it.

A failing schedule fails only itself: each firing is recorded through `errors.record` and the loop
carries on, because the alternative is one bad row taking the pulse that would have fixed it.

**The granularity is the pulse, not the minute.** A `0 9 * * *` schedule fires at the first pulse at
or after 09:00 — never before it, and by default up to `idleHeartbeatIntervalMs` after, since a fleet
with nothing to do is exactly the state a 09:00 firing arrives in (five minutes, as it was when that
was the only interval; 30s once anything is running). A recurrence is a "some time this morning" instrument, and an operator who
needs the minute lowers the heartbeat. A **paused fleet** is the same shape from the other side: the
firing still queues, headroom is zero so nothing spawns, and the in-flight rule then holds every later
slot behind it — so a week of pause is one job waiting, not two thousand.

### What a firing does _not_ carry

- **No branch.** Each firing takes the derived `job/<id>` of its own job, so two firings can never
  share a worktree — the failure `WorktreeManager.ensure` makes silent. A fixed branch on a
  recurrence is that collision waiting for the first job that runs long.
- **Nothing interpolated into the prompt** — not the schedule's name, not the time, not "this is a
  scheduled run". An operator's prompt is theirs, and a harness sentence prepended to it is a
  sentence they did not write being read by an agent they cannot see. What connects the two is
  recorded instead: the schedule keeps `lastJobId`, and the job's own `job:<id>` origin is what
  everything downstream is keyed on.
- **No ticket, unlike a code brief from `POST /api/jobs`.** That route's convergence
  ([above](#briefs-become-tickets--post-apijobs-the-code-arm)) is for a one-off intention
  entering the funnel. A recurrence is a standing one, and filing a fresh ticket every Monday would
  fill the tracker with copies of one sentence for the appraisal and the planner to judge identically
  each time. A firing is dispatched as the job it is.

### The four routes

`POST /api/schedules` writes one, `POST /api/schedules/:id` edits it (every field optional, so the
pause toggle and a reworded prompt are one call), `POST /api/schedules/:id/run` fires it now, and
`DELETE /api/schedules/:id` ends it. See [16](16-http-api.md#schedules).

Two decisions worth keeping:

- **The next slot is recomputed from now whenever the recurrence itself changed**, and cleared when
  it is paused. A schedule moved from 09:00 to 21:00 that kept yesterday's `nextRunAt` would fire at
  the old time once more, which is the edit visibly not taking; and a resume that fired instantly off
  a slot long past is not what a toggle means.
- **"Run now" ignores both gates the pulse applies on the operator's behalf** — a paused schedule
  still runs, and a previous firing still in flight does not hold it — because those exist to stop
  agents stacking up unattended, which a click is not. It deliberately does **not** move `nextRunAt`:
  running early is not a change of cadence.

### Deleted, not tombstoned

Unlike a rejected claim or a settled human task, a schedule is **deleted**. Those carry somebody's
judgement about a piece of work and a row that vanished would take the note with it; this carries an
intention that has ended, and there is no verdict to lose. Its history survives anyway — every job it
ever queued is still in `jobs`, with the agents and decisions that came of them.

`job_schedules` was a fresh `CREATE TABLE`, and `src/store/schedules.ts` declares an empty
`JOB_SCHEDULE_COLUMNS` anyway, for `human_tasks`' reason: a table being new **once** does not keep it
exempt. → [14](14-persistence.md#migrations)

Tests: `test/jobSchedules.test.ts`.

## Filing a ticket

Six things file a tracker item: unrecorded **work**, a **brief**, a **bug** an operator raised, an
**app error** pressed on the Errors tab ([39](39-app-errors.md#the-presses)), a **repo lesson**
too large to make as a pull request ([41](41-repo-lessons.md#a-pull-request-or-a-ticket)), and a
**local validation that failed on the integration branch**, filed as a bug against its goal
([32](32-local-validation.md#when-it-fails)). All six go through `ActionSink.createIssue`
([15](15-integrations.md)), and none of them asks a model to run a `gh` / `az` command any more
(issue #394).

- **What the harness must supply is the one thing nothing else can infer: which tracker.**
  `trackerCoordinates(config)` (pure, `src/mcp/findings.ts`) names it from the same config block the
  **`issues` provider** is built from — so a ticket lands where the harness reads issues from and
  nowhere else. It returns null for `fake`, or for a provider selected without its config; every one
  of the four routes then 409s, and the snapshot ships `config.canFileTickets: false` so the cockpit
  hides the buttons rather than offering a click that cannot work. One predicate, four surfaces.
- **The type, the labels, the assignee and any relation are decided by the harness.** `ticketAssignee`
  (`src/tickets/ticketAssignment.ts`) reads `userId` ([02](02-configuration.md#userid)); `filingType` /
  `bugFilingType` (`src/tickets/ticketTypes.ts`) read `issueFilingTypes` and `issueBugType`
  ([02](02-configuration.md#what-type-a-filed-item-is)). Each of those was a sentence in a prompt, and
  a sentence is only as reliable as a model's memory of it: a brief's ticket without its watch
  label is never dispatched for, an Azure bug without its relation cannot be traced back to its story,
  and a create with no `--type` is refused outright, taking the ticket with it. `ticketFiler`
  (`src/tickets/filing.ts`) resolves all four per call, so every arm files identically.
- **An app error's key is a field too.** `searchKey` on the filing reaches `IssueCreateInput` and the
  provider carries it where its search finds it — an Azure DevOps tag, lines in a GitHub body
  ([39](39-app-errors.md#the-key-on-the-ticket)). The field is optional and provider-neutral: a repo
  lesson's ticket carries `lesson:<groupKey>`, every other arm leaves it out, and nothing in a provider
  knows whose key it is. It is the cross-fleet lock: a bug filed without it is
  invisible to every other fleet's search, so it is never left to a template or a prompt.
- **The wording stays operator-overridable**, because how a ticket reads _is_ house style. Three arms
  render a ticket **body** from the template book — `work-item-ticket-body`, `brief-ticket-body` and
  `app-error-ticket-body` — and two keep an agent to write one. Nothing about the change moves that judgement into the harness.
- **A repo lesson's ticket carries the lesson label and never the watch label.** Both are arguments to
  `ticketFiler`, from `lesson_conclude` (`LessonOutcomeDesk`, `src/lessons/outcomeDesk.ts`): the
  operator decides whether the fleet takes a lesson's refactor on, so filing it must not also dispatch
  for it. Its body is the agent's account of the change and the harness's evidence.
  → [41](41-repo-lessons.md#the-outcome)
- **One arm keeps a desk agent, and three do not.** Where the whole body is already harness- or
  operator-composed text (unrecorded work, a brief, an error group's telemetry), a desk agent was
  spending a slot on one API call. Where the body is a judgement — writing up a symptom an operator
  observed, which no agent on the goal can derive because none of them ran it — the agent stays,
  narrowed to composing the title and body and handing both to `link_ticket`
  ([11](11-mcp-tools.md)).

**The claim's own arm is gone with the store behind it**, and the obstacle's arm with the board.
`finding-ticket`, `obstacle-ticket-body` and `docs-change` are marked `retired: true` in the template
book rather than deleted, which is the rule for every `PromptId`
([05](05-dispatcher.md#prompt-templates)): removing an id turns every deployment that overrode it into
a harness that will not boot.

### Filing one from the desktop channel

The operator's own Claude Code files through the **brief** arm — `job_create` with `kind: "code"`,
which is `POST /api/jobs`'s code arm reached over the socket ([11](11-mcp-tools.md#the-desktop-channel)).
Nothing about the filing differs, and that is the point: the session at the operator's keyboard has a
shell, a `gh` on the path and a repository open, which is three ways to file a ticket the harness
will never read. `ticket_target` is the answer to all three at once — one read-only call, pure over
the same config block, naming the tracker, the watch tag, the assignee, the type, the container types
and the pickup states, plus **`blockers`** (nothing can be filed from this deployment) and
**`cautions`** (it can be filed and still never worked).

- **The session cannot see which tracker it is.** It is open on `repoRoot`, and a deployment whose
  code is in git and whose work items are in Azure DevOps is ordinary. "The repo I can see" is the
  confident wrong answer, and `trackerCoordinates(config)` is the only right one.
- **`cautions` exist because the silent failures are not refusals.** A watch label under
  `ownWorkOnly` counts only where the harness's own `userId` added it
  ([06](06-issue-pickup.md)) — an operator hand-labelling the ticket they were shown leaves it
  unwatched, created, and dispatched for never. Pickup states do the same one layer over. Both are
  states a filed ticket can sit in for good with nothing red, so they are read **before** the draft
  rather than diagnosed after the silence.
- **The type is the operator's to choose, on the one tracker that has types.** A backlog holds more
  than stories — bugs, features, tech debt, whatever a process template adds — and a brief that could
  only be filed as the head of `issueFilingTypes` made every other kind a story somebody had to
  retype by hand. `job_create` takes an optional `type`, sent to Azure verbatim; `ticket_target`
  lists the ones the config already names (`filingTypes`: `issueFilingTypes`, `issueBugType`,
  `issueContainerTypes`) so the session can offer them. The list is a hint, not a gate: Azure refuses
  a type the project does not have, loudly, which is the failure worth having. On a tracker whose items
  are not created _as_ anything (GitHub) a `type` is **refused**, not dropped, because dropping it
  files a story the operator was told was a bug (`chooseFilingType`, `src/tickets/ticketTypes.ts`).
- **The brief's body is the request and nothing else.** `brief-ticket-body` used to open with a
  paragraph saying the item came from a brief, then "the request, verbatim:" — on a ticket the
  operator wrote, every one of them started with two sentences about the harness before the work.
  The sign-off already says who filed it ([15](15-integrations.md#signing-what-the-harness-says)).
- **`job_create`'s answer names what the item actually carried** — the tracker, the tag, the assignee,
  the type — rather than asserting a watch tag it may not have written. On `labelPrefix: ''` there is
  no tag and the gate is off, and a fixed sentence saying "carrying the watch tag" was a claim the
  call could not make good.

The `file` skill ([20](20-validation.md#the-skill)) carries the rubric a ticket has to meet, which is
the goal check's bar ([06](06-issue-pickup.md#the-comment-on-the-ticket)) and the same one `clarify`
rewrites against — written in `file` because that is where a ticket is drafted, and copied word for
word into `clarify`, because a plugin skill cannot include another's text. The two are edited
together ([11](11-mcp-tools.md#the-plugin)).

### The other filing kind — a bug the operator raised

`POST /api/issues/:number/bug` ([16](16-http-api.md#post-apiissuesnumberbug)) is the same machinery
with a different author. A claim is an agent's testimony and a work-item filing is the harness
accounting for its own work; this one is the **operator's** — they ran the thing and it does not do
what they expect, which is the one fact about a goal no agent on it can derive, since none of them ran
it. Everything the claim arm establishes holds: the same tracker gate, a desk job, an overridable
template (`raise-bug`), two statuses, and `link_ticket` closing the loop from the credential by
carrying the title and body the agent wrote.

It has a **second door**, and the same one: a post-deploy watch's bench row offers the control beside
its verdicts, and it opens this modal already holding the reading — the check, what it expected and
what it read. A seed rather than a payload, because what is filed still has to be what the operator
sends, and because the point of carrying the numbers is that the fleet is handed them rather than a
paraphrase somebody retyped. Nothing about the arm changes: the relation back to the story is a field
on `IssueCreateInput` there as here, and never a sentence in a prompt.
→ [29](29-post-deploy-watch.md#what-a-finding-does)

Four things differ, each for a reason worth keeping:

- **It needs two writes to be correct, and that is why it does not file itself.** A bug that is not
  linked back to its story is a bug nobody can trace. On Azure that is a `related` relation — `related`
  and not parent/child, which is legal whatever process template the project runs, where a parent link
  from a User Story to a Bug is refused outright by some of them. On GitHub it is a `#<story>`
  cross-reference in the body, which GitHub draws on both issues. Both are `relatedTo` on
  `createIssue` ([15](15-integrations.md)) and neither is a sentence an agent could drop. The type is
  `issueBugType` rather than the head of `issueFilingTypes`: what a process calls its bug type is
  exactly what varies (the Basic process calls it "Issue"), and matching on the word would file a
  story as a bug on the one project it is wrong for.
- **The row is keyed on the job, not on a target** (`issue_bug_filings`, [14](14-persistence.md)), so
  a story can carry several bugs. A story can be wrong in more than one way and each is its own bug;
  refusing the second would be a rule nobody asked for, and it is why this is a table of its own
  rather than a fourth use of `work_item_filings`.
- **The operator's report is required and rides only in the prompt.** It is not stored a second time:
  the job's prompt carries it verbatim and is durable, and two records of one sentence are free to
  drift.
- **It decides nothing about the story it came from.** No verdict is written, no state moves. The bug
  carries the work, which is also the only arrangement in which the fleet is handed the operator's
  own words as the goal.

Tests: `test/raiseBug.test.ts`.

## Human tasks

Every unit of work the harness spawned was dispatched to an agent. Work only a **person** can do —
flipping a setting in a console nobody gave the fleet an account for, plugging in hardware, looking
at a rendered screen and saying whether it is right, signing off that a goal is actually met — had no
representation at all. An agent that hit one could only escalate, which is a different shape.

```ts
interface HumanTask {
  id;
  title; // the ask, one line — validation refuses a newline
  detail: string | null; // what to do and how to know it is done, markdown
  originRef: string | null; // the work it belongs to: "issue:12", "issue:12:part:schema", "pr:42"
  partId: string | null; // the plan part this task *is*, when a planner declared a step for a person
  kind: 'ask' | 'close_out' | 'burn' | 'validate' | 'supply' | 'watch' | 'unwatched'; // who it is for the harness — see below
  agentId: string | null; // the requesting agent, from the credential; null when nobody individual asked
  taskId: string | null;
  status: 'open' | 'done' | 'declined';
  resolution: string | null; // the operator's note — required on `declined`
  createdAt;
  updatedAt;
  resolvedAt: string | null;
  dismissedAt: string | null; // when the operator cleared the settled row off the bench
}
```

`human_tasks` was a fresh `CREATE TABLE`, and `src/store/humanTasks.ts` declared an empty
`HUMAN_TASK_COLUMNS` anyway: a table being new **once** does not keep it exempt. `kind` and
`dismissed_at` are the columns that collected on it — `kind` with a `'ask'` default, so every row
written before the close-out existed reads as what it is, and `dismissed_at` nullable with none,
because null is already true of every row from before there was a way to dismiss one.
→ [14](14-persistence.md#migrations)

### It is not an escalation, and the difference is not a nuance

Both put something in front of a human, and that is the whole of what they share. They were kept
apart because every other property differs, and because a mechanism that answered to both would have
to be honest about neither.

|                             | Escalation                                       | Human task                            |
| --------------------------- | ------------------------------------------------ | ------------------------------------- |
| What it is                  | a question                                       | a unit of work                        |
| Who is blocked              | one running agent, holding a slot and a worktree | nobody, unless a plan part names it   |
| How it settles              | typing an answer into the parked session         | doing the thing, then marking it done |
| Outlives its agent          | no — it dies with the session                    | yes, and a restart                    |
| Can other work depend on it | no                                               | yes, through a plan part              |
| Costs, while open           | a fleet slot and a checkout                      | nothing                               |

An agent that needs an **answer** to carry on escalates: it parks, and one reply unparks it. An agent
that needs a person to **do something** — which may take until Tuesday — requests a human task and
gets on with, or concludes, whatever it can. Holding a slot and a worktree open for a day waiting on
a console change is the cost that makes the two worth telling apart at all.

It is also why a human task is **not** drawn in the "Needs you" inbox. Filing the two together would
put a thing that costs ten seconds beside a thing that costs an afternoon, under one heading that
could only be honest about one of them. → [17](17-cockpit.md)

### How it blocks work: through a plan part, and only there

The one thing a human task can hold off the fleet is a plan part it backs, and no new scheduling
machinery was added for it. A planner declares `expectedKind: 'human'` on a part
([08](08-planning.md#a-step-for-a-person)); ingestion backs that part with a `human_tasks` row keyed
on `part_id`; and from there the existing graph does the work:

- Rule `plan-part` produces **no candidate** for a human part — `partIsHuman` filters it out before
  anything else looks at it. → [05](05-dispatcher.md#the-rules-in-evaluation-order)
- A human part has no branch, so `dependencySatisfied` is false for anything that named it until it is
  `partSettled`. **Dependents stay `pending` with no new code at all.**
- Marking it **done** settles the part `concluded` with `outcomeKind: 'human'`, so `partSettled` is
  true and readiness releases the dependents on the next pulse.
- **Declining** it leaves the part `blocked` rather than concluded — see below.

**An ask is only ever as long-lived as the part it is keyed on.** Whatever retires the part — an
amendment that dropped the step, or a refusal that sent the whole plan back
([08](08-planning.md#the-approval-gate)) — declines the row with it, through the one
path both reach. A retirement that left the row open would put a step no plan schedules on the bench
with nothing able to settle it, and it would be indistinguishable there from an ask the operator still
owes.

**A standalone human task blocks nothing.** It is a visible obligation, not a gate. That line is what
keeps the capability an agent gains to "ask a person" rather than "stop the fleet": the blocking half
only ever arrives through a plan, and a plan is already gated by an operator's approval.

### Declining is a settlement, not a failure

`declined` carries a required note, and the note is the point: a planner shown only "declined" has no
reason to decide differently to the way it just decided.

**The backing part is deliberately not concluded.** Concluding it would make `partSettled` answer
true, and every dependent waiting on the thing that was refused would be released to an agent — a
plan completing on work nobody did. So the part stops where it is, `PlanReconciler` writes it
`blocked` with its own account of why, its dependents stay `pending`, and the two ways out are the
ones already on the panel: **Replan**, or **abandon the decomposition**. No escalation is filed for
the decline itself — the operator is the one who declined, and the buttons are in front of them.

An amendment that drops a human part settles its open task `declined` too, with "an amended plan no
longer includes this step". Declining rather than deleting for the reason a rejected claim stays
on the page: the alternative is an open obligation pointing at a part no plan schedules, which
nothing will ever settle.

### The step after the launch: the close-out

The harness delivers a goal; it does not close the item in the tracker. That is settled and stays
settled — a close is _admin work anyone can do at any moment_, and promoting it to the harness's own
verdict is what issue #234 exists to stop ([17](17-cockpit.md)). What was missing is the other half:
nothing recorded that the close was still **owed**. The Signal post said "Update the ticket" and the
run carried on regardless, which is a reminder rather than an obligation — nothing holds it, nothing
settles it, and nothing says on Thursday that it never happened.

`DeliveryCloseOutDesk` runs once a pulse ([04](04-harness-cycle.md)) and files a `close_out` task for
every goal with a standing delivery whose tracker item is still open. It is **standalone** — no
`part_id` — so it blocks nothing, and the rule above holds: only a plan-declared part ever holds work
off the fleet.

**Two things hold the filing back, and neither holds the settling.**

The first is the goal's own validation. The close is not asked for while the goal's `validate` row is
still open, because the bench asks for one thing at a time: filed together, the two rows say "run
these checks" and "close this ticket" in the same breath, and the second is an invitation to skip the
first. It is read off the **bench** rather than off the verdict — a `flagged` verdict would hold the
close for good on a goal with one failing check, and the operator's way of saying "I am done with
this" is the row, marked done or declined. That is also why `ValidationReadyDesk` runs above this desk
in the pulse. → [24](24-environments.md#the-bench-asks-for-one-thing-at-a-time)

The second is an environment gate, where one is configured: with `arrival.opens` naming `close_out`,
the row waits until the goal's work has actually reached somewhere a person can look at it. Nothing
gates it on a deployment that configured no environment, which is the default.
→ [24](24-environments.md#what-an-arrival-means)

A third exists and is **off**: an environment declaring `watch.holds: ["close_out"]` withholds the row
until its post-deploy watch on that goal has settled. It is the stricter thing a team opts into, and
it is off for the reason the gate is kept off the Needs-you rail — a 48-hour hold on every delivered
goal would put every goal on the bench in a state nobody can act on. What the row carries by default
instead is a sentence saying what the watch is reporting.
→ [29](29-post-deploy-watch.md#it-holds-nothing-unless-asked)

Both hold the **file** arm only, and only for a row that does not exist yet. Everything that settles a
row still runs, so a ticket closed by hand while a goal is held still discharges an obligation filed
before the hold began — and a hold that arrives after the row does never un-files it.

**An owed row is filed on every pulse, not only the first.** Idempotence here is `recordHumanTask`'s
dedup, which folds the repeat onto the row it already keyed and rewrites `detail`; it is not the pass
going quiet once a row exists. Only a **settled** row is skipped, because an answer is the last thing
said about a row. `ValidationReadyDesk` works the same way and for the same reason — a pass that files
once has frozen its detail at the instant it filed, which is the one thing the detail below must not
be.

**Why this one may settle itself.** Every other human task is settled by a person clicking Done,
because the harness cannot observe a console switch being flipped. This one names an item the harness
already refetches every pulse, so leaving it to a click would ask the operator to tell the harness
something it can see. That asymmetry is the whole of what `kind` discriminates — and it is a column
rather than a title match, because recognising its own row by the sentence it wrote is parsing prose
the harness composed.

**It carries the goal's validation flag.** When the goal's validation plan is not clear, the task's
detail states the counts and lists what is outstanding with its reasons — refreshed every pulse, since
`recordHumanTask` updates the detail on a repeat, so it says what is outstanding _now_ rather than
when the row was filed. That is the moment worth putting it: a chip on a screen is something an
operator may not be looking at, and this row is put in front of them at the point they are about to
close the ticket. Marking it done then costs a note. It blocks nothing.
→ [20](20-validation.md)

**"Closed" is read as "no longer in the open set", two ways**, because the providers disagree about
what a closed issue looks like. Azure DevOps keeps reporting the work item with a closed state;
GitHub's issues provider fetches open issues only, so a closed one stops appearing. Reading only the
first leaves every GitHub task open forever; reading only the second never fires on Azure. Both mean
the same thing about _this_ obligation — nothing is left for a person to close — and the resolution
note says which was observed rather than claiming who closed it. The gone-arm is skipped entirely on
an **empty** issue list: a provider whose snapshot failed returns its last good read, but one that is
down on a first boot returns nothing at all, and settling every standing obligation off that is the
one way this can be wrong at scale.

The same reading is what stops it filing noise. A GitHub issue a merged `Closes #12` took with it is
never in the open set, so nothing is ever owed for it.

**The row can also do the close itself.** The obligation is a close in the tracker, so the row that
states it carries the button that takes it: **Close on GitHub** / **Close on ADO** posts
`POST /api/human-tasks/:id/close-ticket` ([16](16-http-api.md)), which closes the item through the
same outbound seam the plan back-out uses (`ActionSink.closeIssue`, reason `completed`) and settles
the row with it. What it saves is the round trip — the operator was being asked to leave the cockpit,
click once in a tracker, and come back to a row that would settle a pulse later.

Three things about it are deliberate:

- **It is the act, not a third verdict.** Done and Decline still say what they always said, and the
  sweep above is still what settles a close taken anywhere else. This is the only one of the three
  that changes the tracker.
- **It settles the row itself rather than waiting for the sweep.** The sweep is idempotent against a
  settled row, and leaving it to the next pulse would leave an obligation standing in front of the
  operator who has just discharged it. The resolution is worded as the act — "Closed #12 in the
  tracker from the cockpit" — and deliberately does **not** carry the `DESK_SETTLED` prefix: a person
  pressed this, so it is an operator's answer, and the reopen arm must not treat it as the harness's
  own.
- **It is offered only where the tracker can take it.** `ActionSink.canCloseIssue()` is asked of the
  connector — per pulse for the row's own wording, and once per snapshot for `config.canCloseIssue`,
  which is what decides whether the cockpit draws the button ([17](17-cockpit.md)). Where it answers
  false the row reads exactly as it did before the button existed: close it in the tracker, and this
  settles itself. The route checks the same capability, because `closeIssue` throws where nothing
  implements it and an operator would read that as the write failing rather than as the deployment
  not having the operation.

The note the validation flag costs is asked of this verb too, for the reason it is asked of Done: the
flag is about the goal, not about which verb settles the row, and a button that closed the item in
silence would be the way around the rule. → [20](20-validation.md)

**Clearing the delivery retracts it.** An operator who deleted the row put the goal back into
production, and an open obligation to close its ticket then points at work that is not finished. The
task is settled `declined` with that as its note — declined rather than deleted, the settlement an
amended plan already uses on the human part it dropped.

The retraction reads the **standing rows**, not the deliveries, which makes it the one arm with work
to do when nothing is delivered at all — a harness working one goal at a time is in that state every
time it clears one. A short-circuit on an empty delivery list therefore has to read the bench too, or
the retraction happens only while some unrelated goal is still parked.

Tests: `test/deliveryCloseOut.test.ts`.

### The other step after the launch: the validation

A delivered goal usually owes a person two things, and until this existed only one of them was
written down. The other is the validation plan: an ordered set of checks a planner declared weeks
earlier, which become runnable at exactly one moment — the delivery — and which announced that moment
to nobody. The goal sheet drew a chip and the close-out obligation carried a line, and both are
surfaces an operator reaches _after_ deciding to go and look. That is a reminder rather than an
obligation, the close-out's own shortfall one step back: nothing held it, nothing settled it, and
nothing said on Thursday that nobody ever ran them.

`ValidationReadyDesk` runs once a pulse ([04](04-harness-cycle.md)) and files a `validate` task for
every goal with a standing delivery whose checks include one a **person** still has to run. Standalone
— no `part_id` — so it blocks nothing, which is also what validation itself promises
([20](20-validation.md)): a row on a list starts nothing and holds nothing.

**What counts as a person's.** Everything outstanding except an unrun check the fleet holds
(`fleetHolds`) — handed over by an operator, or the planner's nomination over steps the fleet carries:
rule `validate-check` or the goal's sheet run is about to read that one, and a bench row asking a
person for it is a row that answers itself. A sheet run that could not decide it, or handed back a
screen to judge, gives it back to a person. A **failed** check counts, because somebody has
to do something about it, and a **deferred** one counts, because letting deferral take a check off
the bench would make it the quiet exit the verdict already refuses to let it be. A hand-back puts the
check straight back on, with the agent's own sentence about what stopped it.

**Why this one may settle itself.** The close-out's asymmetry, argument for argument: the harness
cannot watch a console switch being flipped, but the check rows are ones it reads every pulse and the
operator records through its own cockpit. Leaving it to a click would ask them to say the same thing
twice, and the second telling is the one that gets forgotten. It settles `done` the moment nothing is
left for a person — every check passed, waived, or handed to the fleet — and the note says which of
those it was.

**The detail is refreshed on every pulse**, which is the one place this differs in shape from the
close-out: the row is re-filed while it is still owed, and `recordHumanTask` folds the repeat onto it,
so it lists what is outstanding _now_ rather than on the day it was filed. A row **an operator**
settled is left entirely alone — re-filing would rewrite the detail underneath their own verdict.

**Clearing the delivery retracts it**, the close-out's rule and for its reason: the goal went back
into production, so there is nothing delivered to validate and the checks will be asked for again
against whatever is delivered next. Settled `declined`, with that as the note. And for the close-out's
other reason too: it is the arm that runs when nothing is delivered, so the sweep's own short-circuit
must read the standing rows before it takes it.

**And "asked for again" means the row is reopened**, which needs saying because nothing else does it.
`recordHumanTask`'s dedup ignores status and both titles are deliberately stable, so a re-file folds
onto the declined row and refreshes its detail — leaving it declined. Read off status alone the
retraction is therefore permanent, and delivered → shortfall → replan → delivered is the ordinary
assessor loop rather than an edge: after one round trip the surface written to announce that
validation has become runnable is gone for that goal, for good, with everything else on the goal still
reading correctly. What the passes need is who settled the row, and the resolution says so — a desk
prefixes `DESK_SETTLED` (`src/benchSettlement.ts`), the same marker `runwayPass` already tells its own
supersedes by. A row wearing it is **reopened** when the obligation comes round again; a row without
it is a person's answer and stands forever. Absent reads as the operator's, which is the direction
that leaves standing answers standing.

Tests: `test/validationReady.test.ts`.

### The seven arms that file one

- **`request_human_task`**, the MCP tool: `{title, detail?}` and nothing that names work. Identity is
  structural, as for every write tool. It queues nothing and blocks nothing, and the response says so
  outright — an agent that believed filing this arranged something would sit waiting for it.
  → [11](11-mcp-tools.md#request_human_task)
- **The close-out sweep**, the harness's own: `kind: 'close_out'`, a null `agentId` because nobody
  individual asked, and one of the two arms that file without anyone typing anything. See above.
- **The validate sweep**, the harness's third: `kind: 'validate'`, a null `agentId` for the close-out
  sweep's reason, and settled by the check rows rather than by a click. See above.
- **The burn watch**, the harness's other: `kind: 'burn'`, and the one arm whose `agentId` is not the
  agent that _asked_ but the agent the row is _about_ — a live run spending far past what its kind of
  work costs. It settles itself when that run ends, for the close-out's reason. It holds nothing and
  stops nothing; what it buys is that somebody looks. → [18](18-observability.md#the-burn-watch)
- **The post-deploy watch's finding**, the harness's newest: `kind: 'watch'`, a null `agentId` for
  the close-out sweep's reason, and **one row per window rather than one per reading** — a window is
  96 readings per check per environment on the defaults, and a row apiece is the rail burying its own
  asks under one goal's telemetry. It is filed only for a `regressed` reading: an environment nobody
  could read has said nothing about the work, and a row filed off an `unknown` would put an expired
  credential in front of a person as a regression. It settles itself when a later reading comes back
  clean, wearing the `DESK_SETTLED` marker so an operator's own verdict is never overwritten by one.
  It holds nothing and dispatches nobody — the one thing it offers that costs the fleet anything is a
  **bug**, behind an operator's click, and that click is the whole bound on the subsystem.
  → [29](29-post-deploy-watch.md#the-bench-row)
- **The unseen-story report**: `kind: 'unwatched'`, a null `agentId` for the close-out sweep's
  reason, and **one row per Feature rather than one per story** — a cascade that missed four stories
  is one thing an operator does about it, and four rows would be the rail burying one press under
  its own arithmetic. Its title carries the Feature's number and not its count, because the count
  moves and the title is the dedup key. It settles itself when the last story is tagged or the
  Feature loses its own watch tag, wearing `DESK_SETTLED` so an operator's own Done is never
  overwritten, and it holds nothing and dispatches nobody.
  → [06](06-issue-pickup.md#a-watched-feature-reports-the-children-nothing-can-see)
- **The runway watch**: `kind: 'supply'`, a null `agentId` and a **null
  `originRef`** — it is the one row that is about the fleet rather than about a piece of work, so an
  origin here would file it onto whichever goal happened to be last in the world. Exactly one is ever
  open: a change of state settles the standing row and files the new wording, which is also what
  gives the notification chain one banner per transition rather than one per pulse. It holds nothing
  and stops nothing. → [25](25-supply.md#what-it-files)
- **`POST /api/human-tasks`**, the operator's own: the same row with no agent behind it, which is
  exactly what a null `agentId` means. There is no `requestedBy` column, so nothing can disagree with
  the ids beside it. Both arms validate through the same pure `validateHumanTask`
  (`src/mcp/humanTasks.ts`) — a one-line title is a property of the panel row, not of who typed it.

A **repeat** (same agent, same origin, same title, same kind) refreshes the row without resetting status,
`recordFinding`'s rule and for its reason. Better instructions overwrite thinner ones; a task **a
person** declined and which is asked for again stays declined. The exception is a row a desk settled
itself, which is not a person saying anything about the obligation — see the retraction above: those
are reopened through `Store.reopenHumanTask`, never through a repeat, precisely because a repeat
cannot reset status.

### Settling — `POST /api/human-tasks/:id/done` and `/decline`

Both are compare-and-set against `open` in the write, the discipline `decideProposal` and
`link_ticket` already use: a second click settles nothing and cannot overwrite the first verdict with
the second. A `done` on a task backing a part settles the task **first** and the part second — a
failed part write then leaves a settled task an operator can see, where the other order would leave a
concluded part nothing accounts for.

Settled tasks stay in the list rather than being deleted, for the reason a rejected claim does: a
row that vanished on being settled would take the operator's own note with it, and on a decline that
note is the whole account of why the work below it stopped.

**Two surfaces settle a row, and the settlement is one function.** The routes above are the cockpit's;
`human_task_settle` on the desktop channel ([11](11-mcp-tools.md#a-bench-row-is-not-an-escalation-and-does-not-answer-to-one))
is the operator answering from their own Claude, and both call `settleHumanTask`
(`src/humanTaskSettle.ts`). What is decided there is the whole of what settling means — the
close-out's required note, the part concluded on `done`, the part deliberately left alone on
`declined` — and the caller keeps only what is its own: the broadcast, and the cycle it runs when a
part moved. A second copy on the channel would be free to conclude a part the cockpit would have left
blocked, releasing the dependents of work that was refused with nothing red.

**The bench row is answered by its own verb, on both surfaces.** `escalation_answer` handed a
`hum_…` id says so and names `human_task_settle`, rather than the "no escalation" that reads as a
lost row: the two objects are as different as the table above says, and a session that has just been
shown both lists is exactly who reaches for the wrong one.

### Getting it off the bench — `POST /api/human-tasks/:id/dismiss`

A settled row is a record, and a record you cannot put down is a permanent fixture. The close-out
sweep files _and settles_ its own rows without anyone touching them, so on a repo delivering steadily
the bench fills from underneath with the account of work nobody did — and until this existed there
was nothing an operator could do about it.

**It is not a third verdict, and `dismissed_at` is not a fourth `HumanTaskStatus`.** What a person is
owed and whether they have finished reading about it are two questions, and one column cannot answer
both: the reconciler asking whether a part was declined must not have to learn a value that says
nothing about the part. So the dismissal takes no note, concludes no part, runs no cycle and leaves
the status and the resolution exactly where they were.

**Only a settled row can be dismissed** — 409 otherwise — and that guard is what keeps it from
becoming a quiet way to make an obligation go away. An open task has two answers and hiding it is
neither. Compare-and-set on both halves (`status<>'open' AND dismissed_at IS NULL`), so a second
click dismisses nothing.

**The row is updated, never deleted**, and here that is load-bearing rather than sentimental: the
close-out sweep recognises its own row by finding it again, so a delete has it file the same
obligation on the next pulse and the button reads as one that does nothing. The snapshot keeps
shipping the row — the goal floor's close-out station reads it, including a decline no reading of the
tracker can see — and it is the **bench** that stops drawing it. → [17](17-cockpit.md)

Tests: `test/humanTasks.test.ts`, and the sweep's side in `test/deliveryCloseOut.test.ts`.
