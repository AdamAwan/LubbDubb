---
summary: 'The executor: outcomes, the dispatch gates, authorizing an outbound act, what a dispatch prompt carries'
area: core
owns:
  - src/executor/**
  - src/briefing/**
  - src/goalInstructions.ts
  - src/proposals/{proposals,proposalDesk}.ts
---

# Execution

`src/executor/actionExecutor.ts` turns a validated action plan into real effects, applying the guard
rails. Every decision — executed, deferred, rejected or skipped — is written to the audit log with its
reason, so "why did (or didn't) this happen" is always answerable.

## Invariants

- **A dispatch that throws after its task row is written settles that row `interrupted`.** A `queued` row is active, so left alone it holds its origin, its branch and whatever its job stands in for shut for good. → [§](#a-failed-dispatch-settles-its-task-row) · `test/dispatchFailure.test.ts`
- **The harness authorizes no outbound act on its own judgement, and nothing automatic can reject.** The only authorities are a stack landing, `sendPrRepliesWithoutApproval` and a kind's merge switch, all three accept-only and all the operator's, and the proposal row is written either way as the audit trail. → [§](#2-the-standing-authorities) · `test/outboundAuthority.test.ts`
- **A rejection stands until a world event on its item arrives after `decidedAt`, and there is no timer arm.** One predicate serves the dispatcher and the executor, so the two cannot disagree about a hold. → [§](#a-rejection-expires-on-signal) · `test/proposals.test.ts`
- **A rejection's note is appended to the next dispatch on the exact origin ref, never interpolated.** An override that never learned a new placeholder would silently drop the operator's words. → [§](#a-rejections-reason-reaches-the-next-agent) · `test/proposals.test.ts`

## Outcomes

| Outcome    | Meaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| `executed` | The effect happened.                                                 |
| `deferred` | Deliberately not now; the same action will be re-planned next cycle. |
| `rejected` | Malformed, or the effect failed.                                     |
| `skipped`  | Not needed — the work is already being done, or the target is gone.  |

`ExecutionSummary` counts `executed`, `deferred` and `rejected` (skips are recorded but not counted).

## Order of processing

1. **Rejected items first.** Everything `parseActions` refused is audited as `rejected` with the zod
   error and the raw JSON, and never run.
2. The live count (`live.count`) is read once from `store.agents.countLiveAgents()` and incremented locally
   as agents spawn, so the cap holds within a single cycle's plan.
3. Each validated action is handled by type: `perform` switches on the action's `type` and hands it
   to the one handler for that type — both agent dispatches share one, as do the two outbound acts
   (`reply_on_pr`, `merge_pr`) — together with the cycle's shared `ActionRun`: its readying hold, the
   live count and the `record` / `tally` that write the decision and count it.

The loop is **strictly serial**, and that is what
[What is being readied](#what-is-being-readied) exists to make visible: an action holds it for as long
as its own awaits take, and every action behind it in the plan waits.

## What is being readied

An action the executor has picked up but not yet turned into an agent is on the **readying board** —
`ReadyingBoard` (`src/executor/readying.ts`), shipped on the state snapshot as `readying`. The cockpit reads it to count a goal as
staffed; no page draws it as a row ([cockpit](cockpit.md#what-ships-and-nothing-draws)).

It exists because the serial loop's waits are long. The slow one is
[handing a slot over](worktrees.md#handing-a-slot-over): a `git clean -ffdx` plus a cold checkout, which on a large
target repository is around two minutes **per dispatch**. A cycle that plans three dispatches with
full headroom starts them minutes apart, and without the board the Up next queue would show all three
`dispatching` while the Fleet card showed one agent, with nothing saying the other two were being
readied.

**Every action goes on the board, not only the dispatches.** The row says _the executor is working on
this action_, which is the honest answer to why the queue appears to stall: `ciEvidenceFor` and
`authorize` are awaited in the same serial loop, and a plan whose first action is a merge waiting on an
authorization read holds its dispatches exactly as a handover does. The step says which wait it is:

| Step            | What it is waiting on                                                |
| --------------- | -------------------------------------------------------------------- |
| `picked-up`     | Nothing yet — the action is in hand and has not reached an await.    |
| `ci-evidence`   | `ciEvidenceFor`: the failing check output, read out of the provider. |
| `slot-handover` | `workingDirectory` → `WorktreeManager.ensure`. The minutes-long one. |
| `authorizing`   | `authorize`: whether the outbound act is already authorized. A read. |

**Each step carries its own duration.** A row has `stepStartedAt` for the wait it is in and `elapsed`
for the ones behind it, so the reading answers _which_ wait rather than only _that_ there is one — the
two are different questions, and the step name alone never distinguished a two-minute handover from a
two-minute authorization read that preceded it. The Fleet row draws both.

**And the audit keeps the breakdown after the row is gone.** The board is in memory and a row leaves
the moment the agent starts, so a finished wait would be unreadable ten seconds later — the reason
nobody could say where a slow dispatch spent its time. `readyingBreakdown` renders the steps onto the
decision the executor already writes (`Spawned code agent … Readied in 2m 3s (slot-handover 2m 1s).`),
on the rejected path as well as the executed one, since a handover that took two minutes and _then_
threw is the reading that matters most. Steps under 100ms are left out: a dispatch that waited on
nothing should audit as it always did.

The synchronous steps between them are deliberately unnamed: nothing yields there, so no reader can
observe one. An action whose whole body is synchronous therefore goes on and off the board inside a
single tick and is never drawn — which is correct, since nothing was waiting for it.

**It is in memory, and it must be.** Every entry has a live `await` in this process behind it; the
moment the process is gone, so is the truth the row asserts. A table would outlive it — a crash
mid-dispatch would leave a row nothing ever clears, drawn as work in flight forever, and the recovery
desk would have a second kind of orphan to learn about for no gain. Losing the
readings on a restart costs nothing: the actions they described died with the process, and the next
pulse re-plans them.

**A row is released from a `finally`.** The throwing path is the one that matters — an `ensure` that
cannot wipe a slot is the failure that actually happens — and it leaves the board through the same
release as the success. Nothing else may remove an entry.

**Nothing on the board is a slot.** It is not consulted by the cap, by `countLiveAgents`, or by any
dispatch gate; it is a reading. What keeps two agents out of one directory is still the
[lease](worktrees.md#the-lease).

## The dispatch gates

For `dispatch_code_agent` and `dispatch_desk_agent`, in this exact order:

### 1. Origin gate — `skipped`

`store.tasks.findActiveTaskByOrigin(originRef)`. If an active task already holds the origin, the action is
skipped: _this work is already being done._

### 2. Branch gate — `deferred` (code dispatches only)

`store.tasks.findActiveTaskByBranch(action.branch)`. If a live task holds the branch, the dispatch is
deferred with the holding task's id and origin in the detail.

For every world-driven rule origin and branch are 1:1, so the origin check above already **is** a
branch check and this one is a no-op for them — `test/jobQueue.test.ts` asserts exactly that against a
broad world, so a later rule that broke the 1:1 property fails a test rather than quietly sharing a
checkout. One path reaches here with a branch the origin does not determine: **rule `manual-job`**, whose
`job.branch` is a free string the operator supplies. `WorktreeManager.ensure` is reuse-first, so
letting it through would put two live claude processes in one worktree directory — the same files on disk, with no merge anywhere to reconcile
them.

**Deferred, not skipped, deliberately.** `skipped` is the origin gate's word and means "this work is
already being done"; that is not what happened. A job is distinct work that merely names a busy
branch. Every active task ends, so the collision is transient and the honest reading is "not yet": the
job stays `queued` (nothing calls `markJobDispatched`) and the gate re-tests next cycle, for one audit
row per cycle. An operator who does not want to wait cancels it.

The same predicate is asked earlier, at queue time, by `POST /api/jobs`, which **409s** a colliding
branch. Two call sites, one predicate — that is what keeps them from disagreeing. They differ only in
_when_, which is why the earlier one refuses (nothing has been promised yet) and the later one defers
(a queued job the operator is entitled to have retried).

### 3. Pause gate — `deferred`

`runtime.paused` → `Deferred: dispatch is paused; will retry when resumed.` Read by reference, so a
runtime change takes effect immediately.

### 4. Cap gate — `deferred`

`live.count >= runtime.cap` → `Deferred: concurrency cap N reached; will retry next cycle.` The harness
also advertises zero headroom while paused, so this is belt and braces. An action carrying `pushed: true`
skips this gate, the operator's push over the cap ([dispatch](dispatch.md#pushing-one-item-through)), and
starting one spends the pushes that cover its origin.

### 5. Spawn

`recordDispatchTask(action)` — which, for a code dispatch on a `pr:<n>` origin, also stores the pull
request's head in the world as the task's `start_head`, so the supervisor can later tell a worker that
pushed nothing ([supervisor](supervisor.md#events)) — then `workingDirectory(task, action)`, then `agents.spawn(task, cwd)` —
with the readying board moved to `ci-evidence` and then `slot-handover` as the two awaited steps are
entered, so the wait is visible while it is happening. On success:

- `live.count` increments.
- `if (action.jobId) store.jobs.markJobDispatched(jobId, task.id)`.
- `if (action.partId) store.plans.markPartDispatched(partId, task.id, branch)`.

Both marks happen **only after the agent actually spawns**, so a dispatch the cap or pause gate held
leaves the job `queued` and the part `ready` for a later cycle.

A throw from any of the three steps is caught and audited as
`rejected: Failed to start agent: <message>`, and the task row the dispatch already wrote is settled —
see [A failed dispatch settles its task row](#a-failed-dispatch-settles-its-task-row).

### A failed dispatch settles its task row

A dispatch that throws after `recordDispatchTask` leaves a task row behind, and that row is **not**
inert: `queued` is deliberately an active status (`src/tasks.ts`), because the row is written before
the worktree and the agent exist and has to hold the claim across that window. Left alone it is a
permanent claim on

- its **origin** — `findActiveTaskByOrigin` and the dispatcher's `activeOrigins`,
- its **branch** — `findActiveTaskByBranch`,
- and, when the dispatch came from a job, **whatever that job stands in for**. The claim on
  `job:<id>` is what stops rule `manual-job` re-dispatching it, so the job never leaves `queued` — and
  a queued job with an `originRef` stands in for that origin (`STANDING_SQL`, `src/store/jobs.ts`),
  which wedges a second piece of work behind the first. The same holds down the other arm of that
  query: a `dispatched` job whose task is active keeps standing for its origin.

So `ActionExecutor.abandonUnstarted(task)` settles it as **`interrupted`** — the word a recovery
`remove` verdict already writes for work that was claimed and never done — which is terminal to all
three gates. Only when the row is still active: `AgentManager.spawn` settles its own task as `failed`
when the session fails to start, which is a more specific reading of the same failure and is not
overwritten.

Nothing else is unwound, because nothing else was done: `markJobDispatched` and `markPartDispatched`
run only after the spawn, so the job is still `queued` and the part still `ready`, and the next cycle
re-dispatches the same work. One transient `worktrees.ensure` failure therefore costs a cycle rather
than wedging a chain of work shut for the life of the database (`test/dispatchFailure.test.ts`).

### A refusal that keeps repeating

One rejection costs a cycle and nothing else, which is exactly right and is why the executor writes a
`decisions` row and no more. **A refusal that repeats every pulse is a different thing**, and on its own it
reaches nobody: no error is recorded, no escalation is raised, the task row it made was
settled `interrupted` on the way out, and the two surfaces that carry `decisions` neither raise nor
sort by it. What a fleet stuck that way presents as is a fleet with nothing to do — nothing paused,
nothing red, an "Up next" queue that keeps refilling, and no symptom but work not happening.

So the cockpit derives a **`dispatch` row on the queue rail** ([cockpit](cockpit.md#the-ask-queue))
from the decision log it is already shipped: a dispatch whose origin has been `rejected` on **three
separate pulses running** raises an ask naming the origin, the refusal in the words the thrower wrote,
and how long it has been going on.

Three things about that shape are load-bearing:

- **It keys on the outcome, never on the message.** Both refusals the worktree pool raises — a branch
  checked out where the pool cannot lease it, and a pool with [nothing left to give](worktrees.md#exhaustion) —
  are `rejected` dispatches with different sentences, and so is whatever the next one turns out to be.
  A surface matching the sentence would cover only the failures that have already happened.
- **`deferred` is not a refusal.** The [branch](#2-branch-gate--deferred-code-dispatches-only),
  [pause](#3-pause-gate--deferred) and [cap](#4-cap-gate--deferred) gates defer by design and clear
  themselves on a later pulse. Counting those would raise an alarm every time the fleet ran at its
  cap, which is the fleet working.
- **The run must be unbroken at the head of that origin's history**, rather than a count over the
  window the snapshot ships. That is what makes the row clear itself the instant one dispatch for the
  origin gets through; a count would go on drawing "stuck" until the old rows aged out, some minutes
  after the operator had fixed it.

**The refusal itself does not change, and must not.** `checkedOutElsewhere` and the exhaustion message
are correct to reject, correct to say what they say, and correct to let the next cycle try again — the
whole of what was missing was somewhere for that to be read. It is deliberately **not** routed through
`errors.record` either: the error log is a list an operator clears
([observability](observability.md#the-error-log)), and a per-pulse recording of a standing condition is a
hundred rows an hour of one fact, in the one place shape means "something threw once".

## Task materialisation

The row and the directory are separate steps, so the executor holds the created task when the
directory step throws and can settle it:

- **Code** — `store.tasks.createTask({kind:'code', …, branch})`, then
  `worktrees.ensure(action.branch, action.base ?? defaultBranch)`. A stacked plan part names the branch
  it forks from; everything else takes the configured integration branch.
- **Desk** — `store.tasks.createTask({kind:'desk', branch:null})`, then `mkdirSync(resolve(deskRoot, task.id))`.

The task carries `originTitle`, `originSummary` and `dispatchReason` from the action, so the cockpit
can explain a running agent without re-fetching from the provider. Its **prompt** is the action's plus
anything an operator said when they refused an act for the same origin — see
[A rejection's reason reaches the next agent](#a-rejections-reason-reaches-the-next-agent) — plus what
the earlier agents on the same goal worked out, see
[What earlier agents worked out reaches the next one](#what-earlier-agents-worked-out-reaches-the-next-one),
plus the images the operator attached to it, see
[An operator's attachments reach the agent](#an-operators-attachments-reach-the-agent).

## Authorizing an outbound act

`reply_on_pr` and `merge_pr` — the two acts the harness can publish — both go through
`ActionExecutor.authorize`, the one place an outbound act is authorized. They differ only in `kind`,
`ref` and escalation payload; there is not a path per act, and there is not a path per authority.

Both authorities settle the same record. A human clicking approve and a cleared confidence gate are
the same verdict reached two ways, so the gate does not call the sink itself: it **writes a proposal
and immediately settles it** through the same one-way `Store.decideProposal` a click uses, then
performs it through the same `runAuthorized`. What this buys is the audit log answering "who
authorized this outbound act" one way for both.

In order:

### 1. The hold — `skipped`

`proposalHold(kind, ref, proposals, {rejectionSignals})` (`src/proposals/proposals.ts`). A standing
verdict governs **before** the gate is asked, so it applies regardless of which decider would answer
next. Refs are `pr:<n>:merge` and `pr:<n>:comment:<id>` (or `pr:<n>:reply` when untargeted), so one
PR can be the subject of a merge and a reply at once without the two holding each other.

| Standing verdict | Held for                                                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending`        | Until answered. Asking again is the duplicate that filled the inbox.                                                                                                                                       |
| `rejected`       | Until something happens to the world item (below).                                                                                                                                                         |
| `accepted`       | `SETTLE_WINDOW_MS` (15 min, deliberately `DEFAULT_COOLDOWN` — the same statement), then it stops, so a _failed_ act is re-proposed while a successful one is not re-proposed before the world reflects it. |

Rule `pr-merge-ready` suppresses itself off the same predicate, so on the default path the question is asked once —
but it is repeated here because it must hold for _every_ path that reaches the executor, the LLM
dispatcher's prose-composed `reply_on_pr` included. Two call sites, one predicate.

### 2. The standing authorities

**The harness authorizes no outbound act on its own judgement.** Every authority here is the
operator's; there are three of them, and they are three because they are different promises.
`standingAuthority` (`src/executor/standingAuthority.ts`) asks them in this order.

| Authority                                        | Reaches                                              | The operator said                                                            |
| ------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Stack landing** — `store.standingLandingForPr` | the merges of named rungs                            | _these pull request numbers_, clicked once over the chain                    |
| **`sendPrRepliesWithoutApproval`** — the config  | every reply the fleet drafts                         | _this class of act_, in advance — **and by default**, until they turn it off |
| **A kind's merge switch** — `Autonomy`           | the merges of that kind's goals a release gate holds | _this kind of work's merges_, in advance, where customers cannot see them    |

A **merge switch** is the operator letting one kind of work's merges go
([autonomy](autonomy.md#the-merge)). It is asked only after a landing, and it lets a merge through
only where the project's `release-gate` script answers `gated` — a merge that reaches no customer
until a person turns its flag on. Anything else asks, as it does without the switch.

A **stack landing** is the operator's authorization over a chain, clicked once over the pull request
numbers it covers ([pull-requests](pull-requests.md#landing-a-stack)). Its scope _is_ those numbers: it is asked only of a
merge, and a landing says nothing about replies.

**`sendPrRepliesWithoutApproval`** is the operator authorizing a class of act ahead of any particular
one: while it is on, a drafted reply is sent rather than put to them. It is the wider promise of the
two — nothing about it names a pull request — which is why it is scoped to **replies only** and why
its config entry says plainly what it does: prose an agent wrote, onto a thread the operator does not
control, signed as the harness.

**It is on by default.** A reply to a reviewer is how a pull request's conversation moves, and what
`reply_to_review` ([tool-channel](tool-channel.md#reply_to_review)) settles is **who sends it**: the harness,
signed, recorded, held by a standing rejection, and carrying a proposal row that names the authority.

`false` is the stricter setting — it buys a click on every reply. An operator who wants that sets one key, and every draft waits in
the inbox again — the arm below, unchanged. A merge is not in it (the landing and the merge switch are the better-scoped
answers), and neither is a plan: a plan is always put to a human, permanently, because
the undo for a plan that started itself is a replan ([planning](planning.md#the-approval-gate)).

All three are asked _after_ the hold, so a rejection the operator gave still governs — "you do not need to
ask me" is not "ignore what I said no to" — and _before_ the escalation, so an authorized act does not
fill the inbox with the questions the authority exists to answer.

**There is no confidence gate.** What authorizes a reply or a merge is a switch an operator sets. There is no
number, no score and no gate: the harness never forms an opinion about whether an act is good enough
to send, it only reads back an authorization somebody gave it. What a kind has _earned_ is shown
beside its switch and never turns it ([autonomy](autonomy.md#earned)).

**Nothing here can reject.** Only a human can, because a rejection is durable and a machine "no"
would mean the question is never put to anyone. That holds for the config key as much as the landing:
they are accept-only authorities. Unauthorized means "not mine to authorize", which is exactly what a
pending proposal already says.

### 3. Either a standing authority or an ask

- **Covered by a standing authority** → `store.escalations.createProposal(…)`, then
  `decideProposal(id, 'accepted', note, 'stack_landing' | 'auto_send' | 'autonomy')`, then
  `runAuthorized(accepted, cycleId)`. No escalation: nothing is being asked of anyone. One appears only
  if the act then fails. The proposal row is written **either way** — it is the audit trail, and a send
  with no row is an outbound act with no record of what authorized it — and its `note` names _which_
  authority: the landing and when it was clicked, the config key by name, or the switch, who let it
  go and when, and what the release gate said holds it. A merge a switch let through also records a
  pass for the daily spot-check ([autonomy](autonomy.md#the-spot-check)). Six weeks later that note
  is the only thing that can tell a reply the operator clicked from one their config sent.
- **Everything else** → an escalation (`approve_change` for a merge, `review_reply` carrying the
  draft) plus a **pending** proposal hanging off it, audited `executed` — an escalation did happen.
  Accepting performs the act; rejecting records the reason and stops.

### Where a `reply_on_pr` comes from

Two things raise one, and neither of them sends anything:

- **A dispatch rule**, on the pulse, through `execute`.
- **An agent**, through the `reply_to_review` MCP tool ([tool-channel](tool-channel.md#reply_to_review)), which
  calls `ActionExecutor.proposeReply` and returns. The pull request comes from the caller's origin,
  never from an argument.

The tool takes this route rather than the sink because everything above is what makes a reply the
_harness's_: the hold that stops one thread being asked about twice, the rejection the operator
already gave and the re-ask that names it, their authority, the sign-off `CompositeConnector.signed`
applies on the way out, and the escalation if the send fails. An agent that posts to the thread itself
— with the tracker's CLI and the operator's credential, which a deployment's `agentAllowedTools`
commonly makes possible — gets none of it, and the reply is unsigned, unrecorded by the harness, and
attributed to the operator rather than to the fleet. Nothing about that is red, which is why the
prompt appendix says not to as well as the tool description
([dispatch](dispatch.md#prompt-templates)).

## Performing an authorized act

`ActionExecutor.runAuthorized(proposal, pulseCycleId?)` is the one place an accepted proposal becomes
its effect _and_ its audit row. An accept that goes against what was proposed never reaches it: a plan
whose choices were [picked against](planning.md#picking-against-the-planner), like a check set with every
row declined, is settled as a reject. `ProposalDesk.accept` calls it with no cycle id; `authorize` calls it
with the pulse's.

`readProposedAct(proposal)` re-reads the stored action into one of three `ProposedAct`s, re-checking
the fields the effect is about to be handed rather than trusting a round trip through JSON and SQLite:

| Act           | Effect                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `merge`       | `sink.mergePr({prNumber, method})`                                                                         |
| `reply_draft` | `sink.postPrReply({prNumber, commentId, body})`, then `sink.resolvePrThread(…)` when the act says to       |
| `plan`        | `releasePlan(store, planId, originRef)` — publishes nothing; see [planning](planning.md#the-approval-gate) |

`plan` is checked **before** the PR number, or an approved decomposition audits as "names no PR
number". A malformed payload is reported, never guessed at.

### Resolving the thread the reply answers

A `reply_on_pr` carries `resolve`, and it comes from the agent that wrote the reply
(`reply_to_review`'s `resolved`, [tool-channel](tool-channel.md#reply_to_review)). Where it is set and the act
names a thread, `runAuthorized` resolves that thread through `ActionSink.resolvePrThread` immediately
after the reply lands, and says which happened as a clause on the reply's **own** audit line: one act
was authorized, and this is the rest of it. Absence — on a row written before the flag existed, or on
a reply the agent left open — is "leave the thread as the reviewer left it".

It rides on the reply act rather than being an act of its own because the reply is what the
resolution claims to justify: the operator approving the answer approves closing the thread the
answer is about, which is one question rather than two. A thread resolved with no reply in it is a
thread a reviewer has to reconstruct from the diff.

**A failed resolve is swallowed, and that is load-bearing.** A throw would land in `runAuthorized`'s
catch, which reads every failure as "the send failed" — so a reply already posted and visible in the
thread would be escalated for the operator to send by hand, and re-proposed once its settle window
lapsed. The reviewer would read the same answer twice because the harness could not close a thread.
An unresolved thread is the safe direction instead: it is recorded through `errors`, said in the
decision line, and rule `pr-review-comment` dispatches for the thread again, which is visible and
cheap. A provider that cannot resolve at all (`canResolvePrThread()` false) is a shape rather than a
fault and is likewise stated in the line.

**This is the only way a thread gets resolved.** An agent has no credential of its own to click with,
and the prompt tells it not to reach for the operator's — so before the flag existed, routing replies
through the harness meant threads the fleet genuinely dealt with stayed open in front of the
reviewer, and the fleet came back to them.

`authorityOf(proposal, pulseCycleId)` decides the whole decider → cycle id → wording chain at once,
because the three are a chain and not three facts:

| Decider         | Cycle id                                                                          | Reads as                                  |
| --------------- | --------------------------------------------------------------------------------- | ----------------------------------------- |
| `human`         | `human:<proposal id>` — a decision made outside the pulse, like `agent-lifecycle` | `authorized by you`                       |
| `stack_landing` | the pulse's own cycle id                                                          | `authorized by you, landing the stack`    |
| `auto_send`     | the pulse's own cycle id, or the agent's call                                     | `authorized by auto-send`                 |
| `autonomy`      | the pulse's own cycle id                                                          | `authorized by you, letting the merge go` |

A standing landing accepts _inside_ a cycle, so its row stays grouped with the pulse that produced
the action and **cannot** carry the `human:` prefix the cockpit badges "you · accepted" off — that
prefix marks a click being applied at a route, and this one was clicked earlier, over the chain.

`auto_send` is what `sendPrRepliesWithoutApproval` writes, and the proposal's own note names the key.

A reply the key authorizes at an agent's call has no pulse to belong to, so its cycle id is
`agent-reply:<agent id>` — the same shape as a human accept's `human:<proposal id>`, and deliberately
neither the pulse's nor the `human:` prefix the cockpit badges "you · accepted" off. It was neither.

**The failure path is one path for every decider.** A send that throws creates an escalation and
audits `rejected` (the act did not go out) — including one the config key authorized, which is one of
the reasons `reply_to_review` must not call the sink itself.

A merge's failure carries `autoMergeFailed` on its escalation context. The proposal stays
`accepted` — it _was_ accepted — and once its settle window lapses the gate re-proposes if the world
still warrants it. That is the recovery; it needs no new state.

## A rejection expires on signal

A "no" is not durable forever. That would be the safe direction and not the right one: the world
moves and the verdict doesn't, so a merge refused because the PR needed one more commit would stay refused
after the commit lands, and the only way to make the harness act is to do it by hand — the inert-approval
failure mirrored.

A rejection therefore stands until the **world item it concerns** changes, and then stops standing.

- **What counts.** Any `WorldEvent` on the item, `createdAt` strictly after `decidedAt`. A proposal
  names an _act_ (`pr:42:merge`) and an event names an _object_ (`pr:42`), so `proposalWorldRef` maps
  one to the other — in one place, used both to match events and to ask for them, because two matchers
  over two views can drift apart. Any transition rather than a per-kind
  list: the rules that would re-propose re-evaluate on exactly these events, so a filter here would be
  a second opinion about which changes matter, sitting nowhere near the rule it second-guesses.
- **No timer arm.** A time-only expiry re-asks a question the world has not changed its answer to,
  which is "not this second" under a longer name. If both existed signal would dominate anyway, so a
  timer could only ever delay an expiry the signal already granted. The asymmetry with the `accepted`
  window is intended: an accepted act waits on the world to _reflect_ something done (a duration), a
  rejected one waits on it to _become_ something else (an event).
- **It cannot flood.** Expiring only un-holds the rule; the rule's own preconditions still decide, and
  the fresh pending proposal holds the ref again. So the act is re-proposed **once**, not once per
  pulse — and the most common signal on a refused PR, a new review comment, un-holds rule `pr-merge-ready` and then
  fails its first merge-readiness test.
- **The re-ask says why it is being asked twice.** `reaskContext` prefixes the escalation with the
  refusal, its note and the transition that ended it; without it a second ask reads as the harness
  having forgotten the first.
- **Reading the signals.** `rejectionSignalQuery(proposals)` derives `{since, refs}` from the standing
  rejections and `Store.listWorldEventsSince(since, refs)` reads them — bounded by time and item, not
  by row count, so a rejection older than a window is a case that cannot arise. Nothing standing, no
  query, no read. The harness wires it into `DispatchContext.rejectionSignals` and the executor asks
  the same question off the same predicate, so the two cannot disagree about a hold.
- **`planProposalHold` does not inherit it**, and could not: it holds on `pending` only, so there is no
  rejected hold for a signal to end. See [planning](planning.md#the-approval-gate).

Expiry governs re-_asking_, not the verdict: the row stays `rejected`, and the operator's reason keeps
being delivered (below).

## A rejection's reason reaches the next agent

`rejectionGuidance(originRef, proposals)` is the second half of "a rejection is usable signal". The
reason was already captured, rendered into a hold string and written to the audit line — and read by
no agent at all, so refusing a draft with _"too defensive — just fix the lint"_ left the next agent on
`pr:<n>:comment:<id>` starting from the prompt that produced the draft you refused.

`recordDispatchTask` appends it to the dispatch prompt when the standing verdict for the action's
**exact** origin ref is a rejection carrying a note.

- **In the executor, not the dispatcher.** Every dispatch passes here whatever composed it, so the
  note reaches an agent whether the act was proposed by a rule or authorized outside the pulse.
- **Appended, not filled in.** Prompt templates are operator-overridable and the loader only rejects
  _unknown_ placeholders, so an override that omitted a new `{rejection}` token would silently drop a
  human's words — on exactly the deployments that customised the prompt most. Appending has no
  fallback to get wrong.
- **Exact ref, not the world item.** A rejected `reply_draft`'s ref _is_ rule `pr-review-comment`'s dispatch origin, so
  this is a lookup. Widening it to the PR would put a refusal to _merge_ in front of an agent fixing
  CI, as guidance it can neither act on nor tell apart from its own task — so a rejected merge reaches
  no agent, because no agent's job is to hear about it.
- **Attributed, and quoted.** The note is free text a human typed, passed through verbatim and framed
  as _their_ words about what was refused, never as the harness's own instruction, because an agent
  will act on it. An **empty note appends nothing**: the prompt is byte-identical to one with no
  rejection behind it.

## What earlier agents worked out reaches the next one

Every stage of a goal is a fresh agent with no memory of the last. The appraiser read the ticket against
the repository, the planner read the repository and argued for a shape, a part agent hit a constraint
and wrote it on the pad — and the agent dispatched after them started from a template holding a title,
a body and a branch name, paying again for what the one before it learned. The knowledge was not
missing; it was in the store, and nothing handed it over. The scratchpad's own doc says it is written
"for whoever works this goal next", and its only reader was the retrospective — the one agent on a goal
that does none of the work.

`recordDispatchTask` appends `priorWorkBriefing(...)` (`src/briefing/priorWork.ts`, pure) to the dispatch
prompt.

- **Only what no prompt already renders.** The rule that stops it becoming a second account of things
  the harness already says. It carries the **pad**; the planner's **`document` / `risks` /
  `outOfScope`**, which reach the plan sheet and no agent — and on a one-part plan are the entire
  product of a code agent that read the whole repository, while rule `plan-part`'s prompt carries only
  the plan's reason and the part's scope; a part's **`rationale` / `acceptance`**, stored and rendered nowhere at all; the **prose
  behind each standing verdict** (appraisal, conclusion, delivery, shortfall); **the paths the goal has
  been edited in**; and **the retrospectives of the goals that have been in those same paths**. It
  therefore omits
  `plan.reason` (rendered by `currentPlanSummary` to a replanner and as `{plan}` to a part agent) and a
  part's status, branch and PR number (`currentPlanSummary`, `siblingContext`).
- **What the operator answered at the approval** rides beside the planner's own prose, as its own
  section under the plan's. It is what they wrote next to a caveat's tick box when they released the
  plan ([planning](planning.md#a-tick-can-carry-words)) — an option picked on the plan's card, or a
  question left open — and it is later than everything else in the briefing, so where it and the plan
  disagree the section says which was said last. Answered caveats only: an untouched box leaves no row,
  and a plan released without a word says nothing here.
- **No world facts.** A pull request's state is live through `world_read`; pasted into a prompt it would
  be a stale second reading of something the agent can ask about properly.
- **Files this goal has been edited in** is the one section that is stored _fields_ rather
  than stored prose, and it sits last — the sections above it are the argument, this is the index. One
  line per path, most recent write first, attributed to the origin that wrote it, from
  `Store.listGoalFiles` ([store](store.md#flags-and-files)). Three things about it, each answering
  a rule it sits against:
  - **It is still a join, never a judgement.** A path is `agent_files.path` quoted back and the order is
    a stored timestamp. Ranking, relevance scoring or "the files you probably want" would be the second
    opinion about somebody else's decision that this module and `retroDossier` both refuse.
  - **It is not a world fact.** A pull request's state is a fact about the world _now_, which
    `world_read` answers better than a paste; this is a fact about the goal's **own history**, like the
    pad, and no live tool answers it. A path written on a sibling's branch may not exist on this
    dispatch's branch, and a rename leaves the record pointing at nothing — which is testimony going
    stale, covered by the heading's own framing rather than by a softer sentence of the section's.
  - **Promoted paths are in it and unmarked**, and it **stays on for a part dispatch**: `forPart`
    suppresses the parts section alone, because `siblingContext` renders what a sibling was _for_ and
    nowhere renders where it has been.
- **Other goals that have been in these same files** is that join asked once more
  with a goal on the far side of it, and it sits last of all — under the index it is derived from. One
  line per neighbour: the paths in common, then its retrospective summary quoted whole, from
  `Store.listGoalNeighbours` ([store](store.md#flags-and-files)). It answers the same two rules
  the same way, and settles three things of its own:
  - **"Closed" is spelled `has a retrospective`, and that is the world-fact rule rather than a
    shortcut.** Whether an issue is closed is a fact about the world _now_; a retrospective is a row
    this database owns, written by rule `issue-retro` only once a goal is done. So it is the harness's
    own stored answer to the same question, and it is the thing being handed over besides — the gate
    and the payload are one join. A goal still being worked is therefore absent with no second liveness
    predicate: `detectFileOverlaps` owns "is this happening now"
    ([artifacts](artifacts.md#file-overlap-detection)), and a briefing with an opinion on that
    would be the drift both modules exist to avoid.
  - **It is not sorted by overlap.** Neighbours come back by the recency of their last write, a stored
    timestamp, and the number of shared paths is _stated_ rather than allowed to rank — "most
    overlapping" is a relevance score, which is the judgement the section above refuses in the same
    words.
  - **The summary is quoted, not pointed at**, because no tool an agent has reaches another goal's
    write-up — `scratch_read` is scoped to the caller's own pad. The sentence is therefore the whole
    delivery, and the document stays where it is. The section **stays on for a part dispatch** for a
    stronger version of the file list's reason: it is about goals no sibling was ever part of, so there
    is no surface it could duplicate.
- **The neighbour query is seeded from two places**, `neighbourSeedPaths`: the paths this goal has been
  edited in, and the paths its plan cites as `evidence`. The second exists because the first is empty on
  exactly the dispatch the lookup is worth most on — a goal's file rows appear only once an agent has
  written under it, while a plan's evidence is written before any part is dispatched. They mean
  different things and neither is widened into the other; what keeps that honest is that the section
  names the paths a neighbour **shares** and never claims this goal edited them.
- **Scoped by `goalOriginFor`, not a fresh predicate** — already the harness's answer to "which goal is
  this agent working": the `issue:<n>` root plus its `:plan`, `:appraisal`, `:assess` and `:part:<slug>`
  arms. Everything else (a PR concern, a job, a filing) is handed nothing, which is the rejection note's
  widening rule at the level of a whole goal.
- **Four families under a goal are excluded though `goalOriginFor` accepts them**, declared as one set
  (`WITHOUT_PRIOR_WORK` in `src/executor/dispatchBriefing.ts`, keyed on `parseIssueOrigin`'s family so a
  hand-rolled origin match can never drift from the vocabulary — [dispatch](dispatch.md#the-issue-origin-vocabulary)).
  Each is an agent that does none of the goal's work and reads none of its pad, and for each the briefing
  is either a second copy or a briefing about the wrong ticket:
  - **`retro`** — `retroBriefing` already hands it the pad and the whole dossier, both bounded on their
    own terms ([dispatch](dispatch.md#what-it-is-bounded-by)).
  - **`split`** — rule `pr-split` already interpolates the plan as `{plan}`, rendered for a corrector by
    `currentPlanSummary`, so the briefing's plan section is the same document twice. The agent reads a
    diff to say whether a pull request holds one concept; the pad is not its input.
  - **`summary`** and **`sequence`** — the origin's issue number is a **Feature's**, not a goal's, so
    `goalOriginFor` resolves to the Feature ticket. Their real input is appended separately
    (`renderFeatureDossier`, and `sequenceBriefing` — [story-sequencing](story-sequencing.md)); what the briefing
    would add is whatever happens to be stored against the Feature ticket, which is not the work being
    summarised or ordered.
- **A part agent gets no parts section**, because `plan-part` renders every sibling through
  `siblingContext`; and the conclusion is omitted when the outstanding-work note already carries it, so
  one fact is never rendered twice in one prompt.
- **Appended, not filled in**, for the rejection note's reason, and **it derives nothing** — every line
  is a stored field quoted back, `retroDossier`'s rule.
- **Bounded, and it names what it dropped.** Appended text lands after the cached prefix, so a briefing
  is fresh input tokens on every dispatch. An untouched goal renders the empty string, so a first
  agent's prompt is byte-identical to one with no such section; the pad is capped at the most
  recent 15 entries, the file list at the most recent 25 paths, the neighbour list at 4 goals of 4 named
  paths each and the write-up at 4 000 characters, with the elision stated and `scratch_read` named, or
  a partial record reads as the whole one. The file cap is tight because it is the section that scales
  with the **size** of the work rather than with what anyone chose to write down; the neighbour cap is
  tighter still, because each of its lines carries a whole summary and is a pointer to work done
  somewhere else.

## The atoms of a part reach its agent

A part's prompt carries three declarations its planner wrote, all **appended** by
`partDeclarationNote` (`src/plans/parts.ts`) rather than interpolated, for
[dispatch](dispatch.md#prompt-templates)'s reason — a `{token}` an override never learned is dropped in
silence, on exactly the deployments that customised most. Two of them are old: **the paths the part
owns**, and **what it is done when**. The third is the atoms it carries
([planning](planning.md#atoms--the-pieces-a-part-is-made-of)): each atom's title, the intent behind it,
its paths and its own acceptance, in the order the part carries them — followed by the convention that
**each atom becomes one commit**, and the message the declaration already writes: the atom's slug and
title as the subject, its intent as the body. Stated once, in the note, so the agent does not invent a
format per part.

The note is a pure function of the part and the plan's atoms, so it is derivable — and asserted —
without dispatching anything. The atoms reach rule `plan-part` as `DispatchContext.planAtoms`, filtered
to the plan, the way `planParts` already does; a slug with no atom row behind it is dropped rather than
half-declared.

**The commits are the journey, not the boundary.** The part is what gets merged, and `merge_pr`
squashes by default, so the series does not survive the merge and nothing after it needs one. What it
buys is a reviewer who can walk the change in the order it was reasoned, before opening anything else.

Which is why **nothing enforces it**, and that is a decision rather than an omission. No check counts
the commits against the atoms, no dispatch is refused for a series that does not line up, no verdict
reads it and no cockpit surface draws it as a record. Each of those would turn a reading into a gate,
and this is a gate the harness cannot actually hold: an agent that finds the work has a different shape
than the plan declared should write the commits the work has and say so, which the note tells it to do.
A gate would instead teach it to bend the series back to a declaration that turned out wrong — the
false record being worse than no record, for the reason a stale spec is worse than no spec.

**A part with no atoms appends nothing.** `part.atoms` absent (a plan from before atoms), empty, or
naming only slugs the plan does not hold all render the note byte-for-byte as it rendered before atoms
existed. A human-authored pull request, a replan of a live plan and a deployment mid-upgrade all pass
through this code.

## Where a goal's merges are reaches the assessor

Rule `issue-assess` reads the story again against the code, from a read-only checkout of the default
branch. **What was done for the goal it already has**: its template sends it to `world_read`, whose
issue read carries the plan graph and the whole work subtree — every delivering pull request as a node
with its title, its status and its `observed` / `inferred` provenance
([tool-channel](tool-channel.md#world_read)). Restating that in the prompt would be the second account of
something the harness already says that the prior-work briefing refuses, and the staler one besides.

Two fields are not in that subtree, and they are the two that turn a pull request number into
something the agent can look at. `recordDispatchTask` appends them as
`deliveredWorkBriefing(...)` (`src/briefing/delivered.ts`, pure): one line per pull request, the
merge commit and the branch.

- **The merge commit, because git cannot recover it.** A squash merge leaves the branch with no
  ancestry link to its base ([environments](environments.md#recording-a-landing)), so an assessor holding
  `#40 (merged)` and standing on the default branch has no route from the number to the diff but to
  search the log for it. The harness read the SHA once, when it saw the pull request close, and
  `pr_archive` ([store](store.md)) keeps it.
- **The branch**, as the fallback where no merge commit was reported and the only route for a pull
  request that was abandoned.
- **It is an index, not an account.** Every line is a stored field quoted back — a number, a commit, a
  branch. No summary, no ranking, no titles: what each pull request was _for_ is the work graph's to
  serve, and a block with an opinion about whether the story was met would answer the question the
  assessor was sent to ask.
- **The archive is read first and the world's window second**, so the fresher of two readings of one
  pull request wins — the cockpit's ordering in `closedPrs`, for its reason. Open pull requests are
  not unioned in: the rule fires only for a goal that has none, and one appearing between the decision
  and the read is work in flight rather than something that landed.
- **Which pull requests are the goal's is `issueForPr`** (`src/pr/prIssue.ts`), the harness's one answer
  to that question, plus the plan's part rows — the arm `issueForPr` cannot supply, for a part whose
  branch follows no convention or whose pull request the provider never linked. The parts are read for
  their numbers and nothing else.
- **The outcome is three-valued**, `GitObserver.contains`' rule
  ([environments](environments.md#the-three-verdicts)): merged, closed without merging, and _the harness never
  recorded how it ended_ for a row whose last reading was open. Folding the third into the second tells
  an assessor that work which in fact shipped was abandoned, and it writes that up as a shortfall
  against a delivered goal.
- **Keyed on the exact assess origin**, `retroBriefing`'s scoping and for its reason: this is an index
  into a run the harness believes is over, and in front of a part agent still writing that run's code
  it is a stale reading of work in flight. `assessIssueNumber` (`src/delivery/assessment.ts`) owns the
  ref shape, beside the `assessOrigin` that builds it.
- **Appended, not filled in**, for the rejection note's reason, and **bounded**: over 25 pull requests
  the oldest go and the count that went is stated, with `world_read` named as the whole subtree, or an
  assessor concludes from the absence of a pull request that was merely trimmed. A goal the harness
  recorded nothing for renders the empty string, so its prompt is byte-identical to one with no
  such section.

## The operator's own instructions reach the agent

The cockpit's **More work** control writes what the operator wants done on a goal, in their words —
_change the button to primary_, _the permission is wrong_, _the loading icon spins forever, fix it_.
Without their words the next agent would re-read the same ticket that had already produced the thing
the operator was unhappy with. The rows are in
[store](store.md#operator-instructions-on-a-goal); the routes that write them are in
[http-api](http-api.md#post-apiissuesnumberinstruction).

**Writing one also restarts the goal**, and that half belongs to the route rather than to this note.
An operator presses **More work** on a goal that looks finished, which is precisely a goal the funnel
has parked — a standing delivery, or a plan that has rolled up `complete` — so for as long as the
route only wrote rows, the words reached the cockpit and no agent. The route therefore writes the
`more_work` conclusion whatever verdict is standing (which retracts a delivery) and sends a settled
plan back to a planner. What that costs and why it is the honest reading is argued where the route is
specified, in [http-api](http-api.md#post-apiissuesnumberinstruction).

`recordDispatchTask` appends `operatorInstructionsNote(...)` (`src/goalInstructions.ts`, pure) to the
dispatch prompt whenever the goal carries an instruction nobody has concluded yet.

- **A supervisor's word has its own section.** An instruction a supervisor above the goal wrote (its `by`)
  is quoted apart from the operator's, without the operator's standing: it does not win over the ticket,
  and the agent is told not to edit the ticket to match it ([guidance](guidance.md#a-block)).
- **First among the appended blocks.** It is the only one of them that changes _what the work is_ —
  the rejection note, the outstanding-work note, the briefing and the attachments all describe work
  already asked for.
- **They accumulate, and they stand until an agent concludes the goal.** Two things wanted before
  anyone worked it are two things; a conclusion is one overwritten row, so the note could not have
  lived there. `conclude_work` settles every instruction standing on the goal, whichever verdict it
  casts — the agent's note is the answer to them, and it reaches the next agent through
  `outstandingWorkNote` ([tool-channel](tool-channel.md#conclude_work)). **Not settled at dispatch**: an agent
  that died before doing anything would take the operator's words with it, silently.
- **Scoped by `goalOriginFor`**, the attachments' rule for the attachments' reason — an instruction is
  about the goal, and the agents that work it are dispatched for `:plan`, `:appraisal`, `:assess` and
  `:part:<slug>`. An exact match would put _change the button to primary_ in front of nobody at all on
  a decomposed goal. A pull request's dispatch (`pr:<n>:…`) has no goal in its origin, so it is
  resolved through `goalOfPr` (`src/asks/lines.ts`): its plan part's goal, the issue that links it, or
  its `issue/<n>` branch. Without that, a review or CI worker on a part's pull request never heard an
  operator release the part. The retro origin is deliberately **not** excluded the way the briefing excludes
  it: a retrospective that did not know what was asked for mid-run would write up a different run from
  the one that happened.
- **Appended, not filled in**, for the rejection note's reason, and **quoted and attributed** — but
  framed as _instructions_ where the outstanding-work note is framed as a report. That inversion is the
  point: this is the operator, it postdates the ticket, and where it disagrees with the ticket, the plan
  or an earlier agent's note, it wins.
- **The agent updates the ticket, and the harness does not.** An instruction that changes what the goal
  asks for has to reach the record every later agent, every assessor and every human reads — and the
  agent is the only party that can tell "this changes the goal" from "this says how to do work the goal
  already asks for". So `ticketAmendCommands(config, number)` supplies the one thing an agent cannot
  infer (which tracker, read-then-write, both halves) and the judgement stays the agent's. That is
  `trackerCoordinates`' arrangement exactly ([jobs-and-tickets](jobs-and-tickets.md)). Null under the `fake`
  provider, where the note says there is nothing to update rather than naming a command that would
  fail.
- **An untouched goal appends nothing**, so its prompt is byte-identical to one with no such
  section.

## Nothing fleet-wide is appended

There is no block about what other agents have run into, keyed or blanket. The claim store that
injected one fleet-wide is gone, and so is the obstacle board that appended the rows whose keys
matched a dispatch: a goal one agent could not get past is now parked for the operator
([issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)), and what reaches the next agent on it is the
reason that agent gave, carried as an instruction once the operator releases it
([above](#the-operators-own-instructions-reach-the-agent)). Blanket context at these sizes is skimmed
rather than read, and adding to it makes every line already in it worth less.

## An operator's attachments reach the agent

A brief launched from the cockpit may carry images — a screenshot of the panel to
change, the broken screen, a before/after pair. They are written once under `attachmentRoot`
(`src/jobs/attachmentFiles.ts`) and recorded in `job_attachments`, keyed on the ref they belong to —
`job:<id>` for a brief that dispatches, and the `issue:<n>` it was filed as for one that becomes a
ticket. See [store](store.md#brief-attachments) for the rows, and
[http-api](http-api.md#launching-a-brief) for how they arrive.

`recordDispatchTask` appends `attachmentsNote(...)` (`src/jobs/attachments.ts`, pure) to the dispatch
prompt: one line per image giving its **absolute path**, the mime **sniffed from its bytes**, and the
operator's own filename as a label.

- **Appended, not filled in**, for the rejection note's reason.
- **One canonical file, not a copy per dispatch.** A copy into each agent's cwd would risk the
  screenshot being committed onto a branch and would duplicate it once per agent on a goal. The single
  file is readable instead through a `permissions.additionalDirectories` grant on every launch, see
  [runtime](runtime.md#reading-outside-the-worktree).
- **Scoped to the goal, not to the exact origin.** The lookup is `goalOriginFor(originRef) ?? originRef`
  — the harness's own spelling of "which goal is this origin inside": the issue half of `padOriginFor`,
  which decides who shares a scratchpad, so the two cannot drift. The pull request half is not a goal
  ([tool-channel](tool-channel.md#forks-on-the-pad)), so a `pr:<n>:*` concern still resolves to itself here. It has to be: a filed brief's images are keyed `issue:<n>`
  while the agents that go on to work it are dispatched for `issue:<n>:appraisal`, `:plan`, `:part:<slug>`
  and `:retro`. An exact match would put the screenshot in front of the filing agent alone, the one
  agent that writes no code. An origin outside any issue subtree — a `job:<id>` brief that
  dispatched directly, because no tracker is configured — falls back to itself, which is an exact match.
  - Within a goal the append is **unconditional**: a part agent working something the screenshot has
    nothing to do with is still shown it. That is the trade the prior-work briefing already makes, and
    the alternative is guessing which part an image is "about", which the harness has no basis for.
- **The label is quoted as the operator's**, never as an instruction — a filename is not a directive,
  and it is never used to build a path.

## `update_pr_branch` — the base merge without an agent

The `behind` arm of rule `pr-base-update` ([dispatch](dispatch.md#pr-base-update--two-arms)), performed
here rather than dispatched. `sink.updatePrBranch({prNumber, base})` asks the provider to merge the
base branch in on its own machines: no worktree, no model, no cold read of the repository, for a merge
the provider itself reported as clean.

Not authorized and not proposed, which is deliberate on both counts. It is mechanical in
`set_work_item_state`'s sense, and beyond that it is a write to a branch the harness owns that the
agent path took without asking anyone — a cheap path that asked a human what the expensive one never
did would be a new gate wearing an optimisation's clothes.

It re-checks the **branch gate** first, for the reason the dispatch path re-checks it: every path
reaching the executor must be covered, not only the one that checked first. An agent holding the
branch has a worktree cut from a commit this merge would move out from under it. That is a
`deferred` — the collision is transient — and deliberately not a `skipped`, which is the word the next
pulse reads as "the cheap path is unavailable here".

Then three outcomes, and the difference between the last two is the whole reason the sink answers
rather than throwing:

| Result      | Decision   | Error log | Meaning                                                                 |
| ----------- | ---------- | --------- | ----------------------------------------------------------------------- |
| `ok: true`  | `executed` | —         | The base is merged in; the next snapshot stops reporting the PR behind. |
| `ok: false` | `skipped`  | —         | This provider has no such operation (Azure DevOps). A configuration.    |
| _throws_    | `rejected` | recorded  | The provider has it and would not do it.                                |

Either unperformed row is the dispatcher's memory on the next pulse: it reads them back out of
`recentDecisions` and builds the concern as the code agent it always was, so the PR is never left
sitting behind its base. The error entry is `source: 'provider'` and carries what happens next in its
detail, because a failure the harness recovers from on its own must still be visible as a failure
([observability](observability.md)).

## `requeue_ci_check` — the expired build without an agent

The expired arm of rule `pr-ci-gate` ([dispatch](dispatch.md#pr-ci-gate-a-check-that-waits-rather-than-fails)),
performed here rather than dispatched. `sink.requeueCiCheck({prNumber, check, requeueRef})`
asks the provider to run the policy's build again: no worktree, no model, no cold read of the
repository, for a gate whose cause the provider itself reported and whose resolution the harness
already knew.

Not authorized and not proposed, for `update_pr_branch`'s reasons exactly. What it does **not** carry
is that act's branch gate, and that is not an omission: a requeue writes to a policy evaluation, not
to the branch, so nothing an agent's worktree was cut from moves and there is no collision to defer
for. The rule reaches this act only for a free branch anyway — a staffed one gets the note.

The action names every expired check on the gate, so the executor loops and one decision row covers
the lot:

| Result                 | Decision   | Error log | Meaning                                                                            |
| ---------------------- | ---------- | --------- | ---------------------------------------------------------------------------------- |
| every check `ok: true` | `executed` | —         | A run is queued; the next snapshot reports the checks pending rather than expired. |
| any check `ok: false`  | `skipped`  | —         | The provider has no such operation, or has it and declined. A configuration.       |
| _throws_               | `rejected` | recorded  | The call itself failed.                                                            |

A throw is whole-act even where earlier checks in the list were queued — the ones that took stop being
expired and drop out of the gate by themselves, so the agent the next pulse dispatches is left with
exactly the ones that did not. Either unperformed row is the dispatcher's memory on the next pulse,
which builds the concern as the code agent it always was.

**A 200 is not a requeue**, and that is the one thing this act knows that the base update does not.
Azure answers with the evaluation record whether or not it restarted anything, so a record that comes
back still `isExpired` is one it declined — a token without **Build (execute)**, a definition it
cannot queue. The Azure integration reads that off the answer and returns `ok: false`, which is what
sends the gate back to an agent rather than leaving it waiting on a build nobody started
([integrations](integrations.md#the-azure-provider)).

## `set_work_item_state` — not authorized, just done

Mechanical bookkeeping (move a work item to "In Review" once its PR is open), not a publish-to-the-
world action, so it runs directly. It is idempotent, so a repeat before the next snapshot reflects the
change is harmless. A failure is audited as `rejected`.

The plan status comment (`upsertIssueComment`) is likewise not gated, for the same reason, and is
called by the plan reconciler rather than the executor.

## Other actions

- **`escalate_to_human`** — creates the escalation via `EscalationInbox.create`; always `executed`.
- **`propose_plan`** — the one proposal with no outbound act. It creates an `approve_change`
  escalation plus a `plan` proposal (ref `issue:<n>:plan`), or is `skipped` when
  `planProposalHold` finds a pending verdict for that plan. Accepting it runs through the same
  `ActionExecutor.runAuthorized` an accepted merge does — `readProposedAct` yields a `plan` act,
  checked before the PR number so an approved decomposition cannot audit as "names no PR number" —
  and releases the plan row rather than calling the sink. See [planning](planning.md#the-approval-gate).
- **`respond_to_agent`** — `agents.respond(agentId, response)`. `executed` when the agent is live,
  `skipped` (`Agent <id> not live; nothing typed.`) when it is not.
- **`no_op`** — recorded as `executed` with its reason, so idleness is auditable.
