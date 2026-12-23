---
summary: "The harness cycle: the heartbeat, ordering and the pass registry, local cycles, hot and cold reads, cadence, the scan countdown's card"
area: core
owns:
  - src/system/{pulseDesks,pulseLedger}.ts
  - src/{harness,heartbeat,cycleTrigger,fleetStall,runtimeHealth,runtimeControl,harnessCycleReadings}.ts
  - src/world/readPlan.ts
  - web/src/console/PulseTip.tsx
  - web/src/view/pulseView.ts
---

# The pulse

`src/harness.ts` is the pulse and `src/heartbeat.ts` is the timer that drives it. One cycle is one
read of the tracker, then every pass in `PULSE_PIPELINE` (`src/system/pulseDesks.ts`) in phase order,
the dispatch decision ([dispatch](dispatch.md)) and the execution ([execution](execution.md)). A pass
can run **less often than every cycle**, and the harness **records what each pass did**, which the
cockpit shows when you hover over the scan countdown.

## Invariants

- **A pass runs when it is on, the cycle has the read it needs, and its cadence has come round, and only then**; the first check that fails is the reason recorded. → [§](#when-a-pass-runs) · `test/pulseCadence.test.ts`
- **A pass with a cadence runs on the first cycle after boot.** A cadence delays the repeat, never the first run. → [§](#cadence) · `test/pulseCadence.test.ts`
- **Every pass names the dependency whose absence turns it off, or says it needs none, and the harness is handed every one of them.** A pass whose dependency is never handed is off for good without anything failing. → [§](#when-a-pass-runs) · `test/pulseCadence.test.ts`
- **A pass that paces itself is never counted as run by the cockpit.** The card lists it under _own clock_, not among the passes that ran or the slowest. → [§](#in-the-cockpit) · `test/pulseView.test.ts`
- **The ledger is in memory.** A restart runs every pass with a cadence on its next cycle. → [§](#what-each-pass-did) · `test/pulseLedgerRestart.test.ts`
- **An operator's `manual` cycle refused because one is in flight is run once more as soon as that cycle ends.** Without the trailing edge, a write landing mid-cycle waited for the next heartbeat with nothing saying why. → [§](#the-trailing-edge) · `test/manualCycle.test.ts`
- **A coalesced cycle reads no world, so a route that changed the outside world folds the change onto the baseline itself.** A `manual` cycle started on a busy fleet runs without fetching anything. → [§](#coalescing) · _no test_
- **A route or tool that changed something starts its cycle with `harness.startCycle` and replies without waiting for it; only `POST /api/pulse` awaits one.** A reply held for a whole cycle is a button that hangs for the length of a provider read, and a background cycle that rejects is recorded through `errors.record`, never left an unhandled rejection. → [§](#what-triggers-a-cycle) · `test/backgroundCycle.test.ts`
- **Every cycle that runs has its steps timed — the provider read, each pulse pass, the dispatch decision and the execution — and the last cycle's timings, and the last world-reading cycle's, are on `GET /api/health`.** Without them a slow pulse has one symptom, a cockpit that lags, and no reading of which desk spent the time. → [§](#where-a-cycles-time-goes) · `test/runtimeHealth.test.ts`
- **The crash-recovery hold is asked before the world is fetched and holds the whole pulse, local cycles included.** The harness's model of its own fleet is a fiction while orphaned rows are undecided. → [§](#the-crash-recovery-hold) · `test/crashRecovery.test.ts`
- **A local cycle skips every pass the pulse registry declares `readWorld: true`, and no other.** The line is held as data on the registry entry, so a new pass cannot be written without stating it. → [§](#what-runs-and-what-does-not) · `test/pulsePipeline.test.ts`
- **A local cycle with no baseline refuses (`unbaselined`) rather than deciding against a synthesized empty world.** An empty world reads to every rule as a tracker that has just gone dark. → [§](#the-guards) · `test/localCycle.test.ts`
- **The dispatcher skips a pull request whose reading predates a task on it reaching a terminal, and those refs go on the next real read's `fresh` set.** Resolving a review thread moves no `updated_at`, so without both halves a second agent answers the same comments. → [§](#where-the-world-is-the-memory) · `test/readingBehindFleet.test.ts`
- **`HydrationCache` holds no age policy of its own; the caller passes the bound its lane gives it.** A cache constant beside the lane is a second clock that silently defeats it. → [§](#who-owns-the-cold-lane-interval) · _no test_
- **The pulse takes the fast interval while the fleet is busy — a live agent, a queued job, a candidate the fleet itself holds, a build in flight — and the slow one otherwise; a candidate held `unapproved` is not busy.** A fleet stuck on the slow interval with work queued has no other symptom. → [§](#the-adaptive-cadence) · `test/pulseLanes.test.ts`
- **Pulse pass order is declared once in `PULSE_PIPELINE`, grouped by phase, and its load-bearing orderings are asserted by id.** Moving a pass below what it must precede — `environments` immediately under `graph`, `closeOuts` under `validationReady` — otherwise breaks silently. → [§](#the-pulse-registry) · `test/pulsePipeline.test.ts`
- **A cycle that never returns is reported once by the watchdog, with where it is stuck, and shown live as `inFlightCycle`.** A hung `cycleInFlight` otherwise stops all dispatch while every reading looks like an idle fleet. → [§](#when-a-cycle-does-not-come-back) · `test/stuckCycle.test.ts`
- **`fleetStallCycles` cycles running with a `dispatching` candidate, the fleet unpaused, no agent parked on the usage limit and no dispatch executed raise the fleet as stalled — once per episode, cleared by the first cycle that is not one.** It reads the symptom, never a cause, so a silent failure nobody has named yet still turns something red. → [§](#when-the-fleet-stops-dispatching) · `test/fleetStall.test.ts`

## When a pass runs

For each entry of the phase being walked, `runPulse` asks in order:

1. **Off?** The entry's `uses` names a `PulseDeps` member (by default the one named like the pass
   itself; `null` for a pass that reads only the store). If that member is absent the pass is `off`.
2. **No read?** A `readWorld: true` pass on a cycle that did not read the tracker is `noRead`
   ([a local cycle](#the-local-cycle)).
3. **Not due?** A pass with `every` that ran less than `every` ago is `notDue`.

Otherwise it runs, and the harness records when it started and how long it took.

## Cadence

Cadence lives on the registry entry, not in the desk. A desk that keeps its own finer clock declares
`pacesItself` so the cockpit does not read it as running every cycle. No test can hold this: a clock
kept inside a desk is invisible from the registry.

`every` is in milliseconds. Three passes have one. `pool` (five minutes) fetches the shared pool
document on every pass, and nothing it reads moves faster than that. `trackerFields` (a minute)
writes a goal's fields onto its tracker item ([tracker-fields](tracker-fields.md#the-desk)).
`autonomy` (a minute) takes a switch back where the record says to and raises the day's spot-check,
whose once-a-day clock is kept in the store ([autonomy](autonomy.md#the-spot-check)).

Most passes that make their own outside reads already keep their own clock inside the desk, and
are marked `pacesItself`: `schedules` and `botPrRisks` (cron), `updates`
(`selfUpdate.checkIntervalMs`), `environments` (the health interval), `appErrors` (its read
interval), `discussionPulls` (five minutes per discussion), `retention`, `recordingRetention` and
`v1BackupRetention` (daily), `cloneUpkeep` (a minute, repack hourly) and `areaPaths` (an hour, retried sooner after a
failure). They run every cycle and return at once when not due.

`reviewedElsewhere` has no clock: it runs the configured command once per pull request needing
review, on every cycle that read the tracker. It is left so because it runs before the dispatch
decision on the same cycle, and a cadence would let a new pull request be dispatched for review
before it is checked.

## What each pass did

`PulseLedger` (`src/system/pulseLedger.ts`), built with the foundation and handed to the harness as `pulseLedger`, keeps for
each pass its last outcome (`ran`, `notDue`, `noRead`, `off`), when it last ran, how long that took,
and for a pass with a cadence when it is next due. `/api/state` ships it as `pulse`, beside the last
cycle's timings ([where a cycle's time goes](#where-a-cycles-time-goes)).

## In the cockpit

Hovering over (or focusing) the scan countdown in the top bar opens a card
(`web/src/console/PulseTip.tsx`, summarised by `web/src/view/pulseView.ts`):

- the countdown's own line: next scan, paused, or held;
- how long the last scan took, and whether it read the tracker or used the last read;
- how many passes ran, with the three slowest, leaving out any that paces itself;
- the passes that pace themselves and were called, under _own clock_: called is all the registry
  can see of them, not whether their own clock let them work;
- how many were skipped, by reason;
- the passes with a cadence that are due soonest;
- the slowest step of the last cycle.

`src/harness.ts` is the pulse. `src/heartbeat.ts` is the timer that drives it.

## The heartbeat

`Heartbeat` is deliberately dumb: it knows nothing about dispatch, and nothing about what makes a
fleet busy. `start()` arms a `setTimeout`; each fire re-arms the next one; `stop()` clears it;
`trigger()` fires one immediately. Node timers keep the process alive, which is what an always-on
server wants.

**The interval is a thunk, not a number**, and that is the whole of the [adaptive
cadence](#the-adaptive-cadence). A `setInterval` fixes its period at `start()`, so a harness that
decided to slow down would have had to stop and restart the timer — and every path that forgot to
would keep the old period with nothing red. Re-arming with a fresh reading after each fire has no
such path.

`fire()` holds a `running` flag and returns immediately if a cycle is already in flight, so cycles
never overlap.

## Coalescing

`Harness.runCycle` holds a second guard, `cycleInFlight`. A call that arrives while a cycle is running
returns a report with `cycleId: 'coalesced'` and a zeroed summary rather than queueing. Both guards
exist because a cycle can be started two ways: by the timer (through `Heartbeat`) and directly by a
route calling `harness.startCycle('manual')` ([below](#what-triggers-a-cycle)).

A cycle's `source` is `'timer'`, `'manual'`, `'boot'` or [`'local'`](#the-local-cycle).

### The trailing edge

**A refused `manual` cycle is run again as soon as the one in flight ends.** `runCycle` sets a
`pendingManual` flag on the refusal and, in the same `finally` that clears `cycleInFlight`, fires one
more `manual` cycle — not awaited, since the route that asked has already replied and what it is
owed is a cycle that _starts after its write_, not a response held open for two of them.

Without it the operator's request would be lost. `local` owns a `CycleTrigger`
(`src/cycleTrigger.ts`) that retries a refusal a second later; `manual` is the one source with no
trigger, because it is started straight off a route — so a "more work", a watch or an unblock that
landed inside a running cycle would wait for the next heartbeat, thirty seconds on a busy fleet and
five minutes on an idle one, with nothing anywhere saying why. A cycle being in flight is not the rare
case, either: it is most of a real pulse's duration on any deployment that talks to a provider.

One flag rather than a queue, for the coalescing guard's own reason: what the operator needs is a
cycle that begins after their write, and one cycle is that for any number of refusals. It is cleared
by `stop()`, so nothing is fired into a store on its way closed — `main.ts` stops the harness first
and closes the store last. A `held` refusal queues nothing: the recovery hold stands until a person
answers it, and the heartbeat re-asks.

**A coalesced cycle reads no world.** That is what stops a route from using the cycle it starts as
its way of making its own write visible: on a busy fleet most manual calls land inside a running
cycle and are coalesced without fetching anything, so the baseline the
cockpit is served still describes the world as it was before the write. A route that has changed the
outside world folds the change onto the baseline itself and then broadcasts — see the watch routes
([http-api](http-api.md#why-both-watch-routes-patch-the-baseline)).

The [local cycle](#the-local-cycle) below does not weaken that. It is a third kind of thing rather than
a manual cycle that skipped its fetch, it says so on its own report, and a route that has changed the
outside world still has to fold the change onto the baseline itself.

## The one thing above the hold

`runCycle` opens with a single write: `localRun.noteAlive()`, which dates the local dev environment
this process is holding, if it is holding one ([local-runs](local-runs.md#coming-back-after-a-restart)).
It is above everything below — the hold included — because what it records is that the **harness was
alive on this beat**, which is true of a held pulse as much as a working one. A harness sitting on a
recovery decision for three hours is a harness that was up for three hours; dated from the last cycle
that reached the work, a run killed at the end of that would read three hours stale and never come
back. One `UPDATE` on one row, and none at all while nothing is held.

## The crash-recovery hold

Before the coalescing guard, and **before the world is fetched**, `runCycle` asks
`recovery.pendingCount()` (see [runtime](runtime.md#crash-recovery)). While any work orphaned by
the previous run — a dead agent, or a task no agent was ever started for — is still awaiting an
operator's restore / requeue / remove verdict, the call returns a
report with `cycleId: 'held'`, a zeroed summary and a rationale naming the count — and nothing else
happens: no snapshot, no reconciliation, no dispatch, no outbound act.

It holds the whole pulse rather than dispatch alone because the harness's model of its own fleet is
wrong while those rows are undecided — agent rows saying `running` with no process behind them, and
`queued` tasks holding an origin and a branch shut that nothing is working — so
every verdict a pulse would reach is reached against a fiction, not just the dispatch ones. Work already
in flight gets its decision before anything new is queued in front of it.

The hold is re-asked every beat, so it lifts by itself the moment the last decision lands; there is no
un-hold call and no restart. It emits neither `cycle:start` nor `cycle:end`, for the same reason the
coalesced return does not: no cycle ran.

## The local cycle

`runCycle('local')` runs the whole decide/execute sequence against the **cached baseline world** — the
snapshot the last real cycle already read and stored — and calls `connector.getState()` not at all.

It exists because most of the latency an operator feels is internal rather than external. An agent
finishing frees a slot, and nothing about that is a fact any provider holds; before the local cycle
nothing reacted to it at all, so the slot sat idle for up to a full heartbeat — five minutes on the
default deployment — with work queued in front of it. A cycle that reads no world is cheap enough to
fire on an event ([runtime](runtime.md#an-ending-is-what-refills-the-slot)).

**It is honest about what it is.** `CycleReport.readWorld` is `false`, `source` is `local`, and the
audit row's rationale is prefixed `[local]` like any other source — so "was this decided against a
fresh reading" is answerable from the record rather than inferred. A local cycle's world is as fresh
as the last real read, which since the change-gated hydration may be very fresh indeed; it is still
not a new read, and nothing here pretends otherwise.

### What runs, and what does not

A local cycle runs **everything derived from the store** — the plan funnel, the verdicts, the fleet,
the queue, the parks with an ending nobody has to decide, `dispatcher.decide` and `executor.execute` —
and skips **every pass whose subject is the world snapshot**:

`connector.getState` and `recordWorldChanges` — plus every pass the
[pulse registry](#the-pulse-registry) declares `readWorld: true`, which today is `plans`, `prWatch`,
`prWorkItems`, `naming`, `branchReaps`, `updates`, `environments`, `appErrors`, `appErrorTracker`, `remoteValidation`,
`pool` and `discussionPulls` ([discussions](discussions.md#pulling-tracker-comments-in)) at the `reconcile` phase, and `appraisals`, `areaPaths`,
`closedBlocks` ([issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)),
`settledPrAsks` ([pull-requests](pull-requests.md#an-ask-about-a-problem-that-has-gone)), `reviewedElsewhere` and `tickets` at the phases below it.

Each of those already ran against this exact world, on the cycle that read it, and each is idempotent —
so re-running them can produce provider traffic and never a new verdict. `recordWorldChanges` is skipped for the other half of its job: re-stamping the baseline onto itself
would be a write, on every local cycle, asserting the world was read when it was not.

The line is held as **data, not as line shape**: each pass declares `readWorld` once in the registry
and the walk skips it, so there is no `if (readWorld)` for a new one to be written without. The only two guards left are the world reading itself — `connector.getState` and
`recordWorldChanges`, which are not passes over the world but the reading of it and the record of
what it changed.

**Why deciding against a cached world is mostly safe.** Almost every gate that stops the fleet doing a
thing twice — the tasks, the agents, the recent decisions and their cooldowns, the verdict tables — is
read from the store, which is fresh. There the world contributes the _subject_ of a decision, not the
memory of whether it has already been taken. And the dispatcher must already be idempotent over an
unchanged world, because two consecutive real pulses over a settled world are indistinguishable from
one real cycle followed by a local one: a rule that would misfire there is a rule that already
misfires on every quiet beat. What a local cycle can therefore reach that the real cycle before it did
not is exactly what the _store_ has changed — a freed slot, an operator's verdict, a queued job.

### Where the world _is_ the memory

The exception is the [pull-request concerns](dispatch.md), and it is worth stating plainly. `pr-review-comment` asks whether a review thread is
`handled`, which the provider answers from the thread's resolution and the author of its newest reply;
`pr-ci-failing` asks the check runs; `pr-base-update` asks `mergeableState`. Those are not descriptions
of a subject the store remembers a verdict about — **they are the memory**, they live out there, and
an agent working the branch is what changes them.

So the window a local cycle opened is precisely: an agent answers three review threads, exits, and a
quarter of a second later the fleet decides against a reading taken before it replied — in which those
three threads are still outstanding and the branch is now free. It dispatched a second agent to answer
the same three comments. Nothing was red; the run was a real agent doing real, redundant work, and the
attempt cooldown only hid it for runs shorter than its gap.

Two things hold it, both derived from `refsFinishedSince` (`src/world/readPlan.ts`) — the entities a
task reached a terminal on _after_ a given reading was taken:

- **The dispatcher does not act on such a reading.** `StageContext.readingBehindFleet` answers it per
  pull request and the concern pass skips that pull request whole — the reading is what is stale, not
  one field of it. It costs one cycle, on one entity, and only ever the cycle straight after an agent
  ended on it.
- **The next real read replaces it.** The same refs go on the read plan's `fresh` set, which defeats
  the change-gated reuse rather than merely bounding it. That half is not optional: **resolving a
  review thread moves no `updated_at`**, so the one fact that retires the concern is invisible to the
  token the hydration cache gates on, and without it the next _real_ cycle reuses the same hydration
  and reaches the same wrong answer.

Both are self-clearing and neither is remembered anywhere: a real read moves `takenAt` past the task's
`updatedAt` and the entity drops out on its own, so a restart loses nothing.

**What it is not for.** A decision whose correctness needs a _fresh_ provider reading — has this check
gone green, has this pull request merged, has this ticket been closed — is not one a local cycle can
improve on, and no such pass runs on one. And a route that has just changed the outside world still
cannot use a local cycle to make that change visible, for the coalescing paragraph's reason above: it
folds the change onto the baseline itself.

### The guards

Both refusals above are asked before a local cycle exactly as they are before a real one. It must not
run while `recovery.pendingCount() > 0` — the harness's model of its own fleet is wrong while orphaned
rows are undecided, and that is no less true for a cycle that read no world — and it must not run
while `cycleInFlight`, which would be two cycles deciding at once.

It has a third refusal of its own: with **no baseline at all** — a fresh store before its first real
cycle — there is nothing to decide against, so it returns `cycleId: 'unbaselined'` and emits nothing,
in the shape of the other two. Synthesizing an empty world instead would read to every rule as a
tracker that has just gone dark.

`CycleTrigger` (`src/cycleTrigger.ts`) is what asks for one. It debounces by 250 ms, because an
ending arrives as up to two events and a fleet's endings arrive together, and it retries a **refused**
cycle a bounded number of times — a refusal means the freed slot is still empty, and the blocker (a
cycle in flight) usually clears in seconds. After ten attempts it gives up and the heartbeat is the
backstop again, so a recovery hold that stands until somebody answers it is not a busy loop. Both
values are constants in that module and stay constants: they are mechanism — the width of one burst
of endings, and how soon to re-ask a blocker that clears in seconds — not a policy anyone deploys
differently. Neither is a thing an operator can reason about from outside, and every key is a support
question ([configuration](configuration.md#the-cadence-keys)).

## Hot and cold

Not every entity deserves the same clock.

The world read is **change-gated** ([integrations](integrations.md#reading-less-before-retrying-harder)):
what the last fan-out derived per entity is held beside a change token read off the cheap list
payload, and a snapshot that finds the token unmoved reuses it and issues no request. That gate is
never suppressed by anything here. A token that moved is a hydration that would contradict the cheap
fields fetched on the same pulse, and serving it is how a cache starts lying.

What a lane governs is the other half: the **age backstop**, the bound on reuse for the fields no
token covers at all — a base branch advancing under a pull request, an administrator reconfiguring a
branch policy, a cross-reference an issue gained because a pull request elsewhere named it. Those
change with nothing on any payload moving, so a reading of them is only ever as good as its age.

`src/world/readPlan.ts` classifies every entity in the **previous** reading, once per pulse, from
what the harness already knows. An entity is **hot** when:

- its last-read CI is not settled — anything short of `passing`/`failing` is a build that will finish
  with no token moving anywhere, and finishing it usually moves the merge state too;
- its merge-readiness is in flux — approved (so the harness may be about to merge it), or already
  reported `behind`/`dirty`, which is the field the base branch advances underneath;
- **the fleet is on it** — an active task naming its origin (`issue:12`, and anything below it), or
  working its branch. That covers a just-dispatched issue, whose linked pull request is the next
  thing to appear on it;
- **it moved recently** — a `world_event` on that ref inside the cold lane's own interval. An entity
  something is happening to stays hot until it has been quiet for as long as the slow lane is.

Everything else is cold. Before the first real cycle the plan is `'all'`: the cache holds nothing, so
there is nothing for a lane to govern. The classification is deliberately generous, because the two
errors are not the same size — a wrong _hot_ costs one entity's fan-out on one pulse, a wrong _cold_
costs freshness on something the fleet is about to act on.

**Cold is never invisible.** A cold entity is listed by the cheap payload every pulse, carries its
title, state, labels and head commit fresh every pulse, and is in the world snapshot the dispatcher
reasons over every pulse — the whole world is read, always. What it does not get is a per-entity
fan-out more often than its lane allows. There is no filtering anywhere in this: `ReadPlan` reaches
the providers as a **cost** hint, and the population that comes back is identical either way.

### The fresh set

Above both lanes sits `ReadPlan.fresh`: the refs this read must re-hydrate whatever their change token
says and whatever lane they are on. It is asked before the lanes and answers an age bound of zero,
which is always past, so the cache drops exactly those entries and re-reads them.

Its one writer is **the fleet's own finished work** — the entities a task reached a terminal on since
the last reading (`refsFinishedSince`). That names a fact the change token does not report: an agent
that answers a review thread changes the field the concern is gated on, and **resolving a thread moves
no `updated_at`**, so the token cannot report it. Without this the real cycle after an agent ends
reuses the hydration that describes that agent's work as still to do.
→ [Where the world _is_ the memory](#where-the-world-is-the-memory)

It beats the lane rather than widening it, for the same reason: an entity it names is usually one whose
token has not moved, so anything short of overriding the reuse entirely would change nothing at all.

**The plan reads only the tasks it can use.** Both questions it asks of `tasks` — which are active, and
which changed since the last reading — are answered by `listTasksTouchedSince(previous.takenAt)`, an
indexed read of the active set plus every row whose `updated_at` is past that instant, rather than by
the all-time `listTasks` filtered in JS ([store](store.md#tasks)). The instant is normalised to
the store's own ISO form first, because the comparison is a string one.

### Who owns the cold-lane interval

**The lane does, and the cache owns nothing.** An expiry of the cache's own would be a second clock
for one decision: under a slower lane it would defeat it silently — every entity re-hydrating on the
cache's schedule whatever the plan said, with nothing red — and set faster than the lane it would
never fire at all. So there is one clock: the caller
passes the bound its lane gives it (`hydrationMaxAgeMs`) and the cache holds no policy.

The default cold lane is **five minutes**, the idle heartbeat, so the slowest thing the fleet reads is
read as often as an idle fleet reads everything, while the hot handful are five times fresher. A
longer cold lane is a blind spot that would arrive silently — which is why it is a number an operator
sets deliberately rather than one derived from the heartbeat.

Both bounds are config (`hotReadMaxAgeMs`, `coldReadMaxAgeMs`), and zero is meaningful on either: an
age bound of zero is always past, so that lane pays its fan-out every pulse.

## The adaptive cadence

The pulse runs at `heartbeatIntervalMs` (30s) while the fleet is **busy**, and
`idleHeartbeatIntervalMs` (5 minutes) while it is not. `CycleReport.nextIntervalMs` says which the
harness is on — the one observable that catches a fleet stuck on the slow interval with work queued,
which has no other symptom.

Busy is decided at the end of each cycle from that cycle's own inputs, so the cadence can never be
decided against a different pulse than the dispatch was. It is busy when any of these hold:

- a live agent;
- a queued job;
- a candidate in the Up next plan the **fleet itself** is holding — dispatching, `waiting` on
  headroom, `cooldown`, or `capped`. A candidate held `unapproved` does not count: it is waiting on a
  _person_, and a fleet that polls every thirty seconds because somebody has not clicked yet is a
  fleet that never goes idle. The click is not a thing any provider read can discover;
- a build in flight — a pull request whose CI is `pending`. A check going green is the commonest
  thing an idle-looking fleet is actually waiting for, and it arrives with no token moving anywhere.

An idle fleet still looks, because what ends the idleness is usually outside it: an issue filed, a
review left, a check that went red on somebody else's push. It just does not have to look every
thirty seconds.

`idleHeartbeatIntervalMs` below `heartbeatIntervalMs` is read as equal to it rather than refused: a
slow lane faster than the fast one is a setting with no meaning, not a boot the operator should lose.

The cockpit's countdown draws `heartbeatIntervalMs` — the busy interval — so on an idle fleet the
"next pulse" ring wraps and sits at due rather than counting a longer wait. That is a deliberate
non-change: the harness section of the state snapshot is what an operator's deployment _is_ and is
invalidated by nothing routine, and a live cadence shipped through it would be right only until it
was not.

## Ordering

`runCycle` performs exactly this sequence. The order is load-bearing at five points, noted below. A
[local cycle](#the-local-cycle) performs the same sequence with the world-facing passes skipped; the
list of them is above, and no step below reads differently for it.

```mermaid
flowchart TD
    T(["Heartbeat timer · POST /api/pulse · boot"]) --> SEEN
    L(["an agent ended — CycleTrigger, debounced"]) --> SEEN
    SEEN["localRun.noteAlive() — date the environment this process holds"] --> RH{"recovery.pendingCount() > 0?"}
    RH -- yes --> HELD(["cycleId: held — no snapshot, no dispatch, no act"])
    RH -- no --> CF{"cycle already in flight?"}
    CF -- yes --> CO(["cycleId: coalesced"])
    CO -. "manual only" .-> PEND["pendingManual — one more cycle<br/>the moment the flight ends"]
    CF -- no --> BL{"local, and no baseline yet?"}
    BL -- yes --> UB(["cycleId: unbaselined"])
    BL -- no --> START["emit cycle:start with the new cyc_* id"]

    subgraph BODY ["one cycle"]
        direction TB
        START --> PLAN["build the read plan — which entities are hot this pulse<br/><i>local: skipped; there is no read to plan</i>"]
        PLAN --> W["snapshot the world — connector.getState(plan)<br/><i>local: the stored baseline, unread</i>"]
        W --> DIFF["diff against the last baseline<br/>persist world events, emit world:events, replace the baseline<br/><i>local: skipped, with every other world-facing pass</i>"]
        DIFF --> REC["reconcile plans — before decide, so a part moved to ready<br/>is dispatchable this same cycle"]
        REC --> SEED["tag the harness's own pull requests — once each, so an un-watch sticks"]
        SEED --> NAME["rename PRs onto the convention — idempotent bookkeeping"]
        NAME --> VASK["file the validation resource asks — the fixtures and accounts<br/>a delivered goal's checks need and the planner could not produce"]
        VASK --> VREADY["file and settle the validate rows — a delivered goal's checks<br/>are now somebody's to run, and the bench is where they say so"]
        VREADY --> CLOSE["file and settle close-outs — the step after the validation:<br/>the ticket is still open, and only a person can close it"]
        CLOSE --> SCHED["fire due schedules — a recurrence queues an ordinary job,<br/>above the read below so it dispatches this same pulse"]
        SCHED --> BPR["open a bot PR risk run when its schedule comes round,<br/>and settle the one whose agent has ended"]
        BPR --> GRAPH["record the work graph — after the reconciler, before decide"]
        GRAPH --> LIMIT["end the usage-limit parks whose window has turned over,<br/>above the read below so a woken agent reads as running this pulse"]
        LIMIT --> STALL["settle the stall parks whose countdown has run out —<br/>an unanswered stop is recorded done, and its slot goes back to the fleet"]
        STALL --> TIDY["tidy the inbox — dismiss the questions whose agent has died,<br/>immediately above the read that ships them"]
        TIDY --> READ["read the fleet and the store<br/>tasks, agents, escalations, queued jobs, plans and parts,<br/>verdicts, proposals, overrides, the last 200 decisions"]
        READ --> ANN["announce the appraisal's question on the ticket · record issue runs"]
        ANN --> HR["compute headroom — paused ? 0 : cap - live agents,<br/>both read by reference"]
        HR --> SPLIT["split the world for dispatch<br/>hide unwatched PRs · add the runs the tracker forgot"]
        SPLIT --> DEC["dispatcher.decide(ctx)"]
        DEC --> RW["take the runway reading — is there work left,<br/>and is the reason there is not upstream of the fleet"]
        RW --> UP["cache the Up next plan · reconcile priority overrides"]
        UP --> RAT["record the rationale as a no_op decision — an idle cycle audits too"]
        RAT --> EXEC["executor.execute(cycleId, plan)"]
    end

    EXEC --> CAD["set the next interval — busy or idle, from this cycle's own inputs"]
    CAD --> END(["emit cycle:end with the CycleReport"])
    HELD -.-> NONE(["no cycle:start, no cycle:end — no cycle ran"])
    CO -.-> NONE
    UB -.-> NONE
    BODY -. a throw anywhere .-> ERR["errors.record({ source: 'cycle' })<br/>zeroed summary, the next pulse tries again"]
    ERR --> END
```

1. **Emit `cycle:start`** with the new `cyc_*` id and the source.
2. **Snapshot the world** — `connector.getState()`.
3. **Record world changes** — diff against the previous snapshot, persist the events, emit
   `world:events`. See below.
4. **Tag and link the harness's own pull requests** — `prWatch.run(world)`, then
   `prWorkItems.run(world)`. See [the watch split](#the-watch-split) and
   [linking the work item](pull-requests.md#linking-the-work-item). Two passes in one register:
   one says the pull request is the fleet's, the other says which work item it is for. Both are
   idempotent, so a settled world writes nothing. A pull request reached here is worked from the
   _next_ pulse, since the snapshot below was read before either write landed — the same lag the
   retarget and the reap accept, and one nothing pays on the ordinary path, where `open_pr` did both
   at creation.
5. **Reconcile plans** — `plans.reconcile(world)`. This runs **before** `decide`, so a part it moves
   to `ready` is dispatchable in the same cycle. Safe because every fold is idempotent.
6. **File what a delivered goal owes a person**, in the order the person does it.

   `validationAsks.run()` files the fixtures, reference material and accounts its validation plan says
   it needs and the planner could not produce ([validation](validation.md#resources)). A check is executed
   against the delivered goal, so this is the first pulse on which that ask is one anybody can act on.
   It writes `human_tasks` rows and nothing else — no dispatch, no sink, and no rule reads what it
   writes — and is idempotent by `recordHumanTask`'s refresh, so a pulse over a goal it has already
   asked about writes nothing new.

   Below it in the same pulse — not adjacent to it, since the graph, the environments and the sheet
   run between the two — `validationReady.run(world)` files the obligation those resources are _for_:
   a delivered goal with checks a person still has to run says so on the bench
   ([jobs-and-tickets](jobs-and-tickets.md#the-other-step-after-the-launch-the-validation)). It settles itself as
   the results are recorded, the close-out's asymmetry — the check rows are ones the harness reads
   every pulse. Re-filed on every pulse it is still owed rather than only when absent, which is what
   keeps the row's detail stating what is outstanding _now_.

   And then `closeOuts.run(world)`: a goal with a standing delivery whose tracker item is still open
   owes a person one close, and that obligation is a `close_out` human task
   ([jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out)). The pass files one, and
   settles a standing one the moment the tracker stops listing the item open.

   **The close-out is last, and that ordering is load-bearing.** It is not filed while the goal's
   `validate` row is still open, so run above the validation desk it would read a bench that row had
   not been filed onto yet and ask for the close on the very pulse the delivery landed — the two rows
   arriving together, which is what the sequence exists to stop.
   → [environments](environments.md#the-bench-asks-for-one-thing-at-a-time)

7. **Fire due schedules** — `schedules.run()`. A recurrence whose slot has come round queues a `jobs`
   row ([jobs-and-tickets](jobs-and-tickets.md#schedules)). Positioned **above** step 8's `listQueuedJobs`, which
   is what makes a firing dispatch on the pulse it fires rather than the next one; and beside the other
   bookkeeping rather than in the dispatcher for `closeOuts`' reason — it staffs nothing, and what it
   writes is an ordinary job that rule `manual-job` drains under the same cap and pause flag as one the
   operator launched by hand. A schedule that throws is recorded through `errors.record` and the rest
   still fire.

   `botPrRisks.run()` sits immediately below it, for the same reason and in the same spirit: it settles
   a bot PR risk run whose agent has ended and, when `botPrs.riskSchedule` has come round, opens the
   next one. Opening one is a provider sweep — the bot listing, each pull request's files, release
   notes — so the pass **starts it and does not wait**: the pulse carries on, and the run it opens is
   dispatched on the next pulse after it lands. A pulse held on a changelog fetch is a fleet held on
   one.
   → [bot-prs](bot-prs.md#the-risk-summary)

8. **Record the work graph** — `graph.record(world)` folds the world plus the store's own rows into
   node observations and upserts them (see [store](store.md#work-graph)). Positioned here for
   both neighbours: **after** the reconciler, so the part→PR observations it just made are the ones
   recorded, and **before** `decide`, which is where a later stage would read the graph from. A failure
   is recorded through `errors.record` and never fails the cycle — nothing reads the graph for a
   decision, so it must not be able to break the pulse.

   `environments.run(world)` sits **immediately below the graph record**, and that ordering is
   load-bearing: merge attribution walks `parentRef` up to the goal, so a graph one pulse stale
   resolves nothing for a pull request whose issue is already closed
   ([environments](environments.md#recording-a-landing)).

   Then the rest of the bookkeeping desks, all of them **above `decide` and above the executor**,
   and none of them in the dispatcher — for `closeOuts`' reason: each staffs nobody, holds nothing,
   and no rule reads a fact any of them writes. Where a position below is called load-bearing, the
   reason is one of two, and they recur:

   - **The block a dispatch carries is rendered at launch**, a few steps below. A fact committed
     above that line reaches the agents dispatched on this pulse; one committed under it does not,
     and one settled under it is still told to them.
   - **A desk that reads a diff is handed the pair step 2 took it from**, so it is **skipped on a
     local cycle**: a local cycle takes no diff, and run with `previousWorld === world` it would read
     every transition as new, or every one as none.

   In order — the order itself being a [registry entry](#the-pulse-registry) each, all of them at the
   registry's `reconcile` phase, not a line in `runCycle`:

   `pool.run()` is the distance above `fleet`: what other fleets have vouched for, landed here, and
   what this fleet has vouched for, sent out ([pool](pool.md)). Above the launch line,
   so an arrival that carries a local claim to `lookup` on this pulse is a claim the agents
   dispatched on this pulse can be answered with. Awaited but never blocking: a fetch that fails leaves the last-known-good mirror in
   place, and a publish that fails leaves the document dirty for the next pulse. A fleet with an
   unreachable pool works exactly as a fleet without one.

9. **Read the fleet and the store** — tasks, agents, queued jobs, plans, plan parts, the verdicts,
   the retrospective origins, the issue runs, the reviews and their routes, and the most recent 200
   decisions. These are the rows the **pulse itself** works from: the sweeps are handed them, `busy`
   and the runway reading are computed from them, and the dispatch inputs take them as given. Every
   other row the dispatcher wants is read one step below, at
   [`buildDispatchInputs`](dispatch.md#assembling-the-context). **Each of these rows is read
   once per cycle and the result reused.** Nothing inside a cycle writes them — the issue runs
   recorded above are the cycle's only write to a table it goes on to read, and that write is above
   the read — so a second read of `listAllPlanParts`, `listIssueRuns`, `listPrReviews` or
   `listPrReviewRoutes` could only ever return the same rows, at the cost of another query and of a
   reader having to wonder which of the two the decision was made against. `tasks` is the exception
   that proves it: the cycle's own passes _do_ write it (a park resumed, a stall completed, a dispatch),
   so its readers are not handed one early copy. They each ask `listTasks`, which is memoised in the
   store and cleared by every task write ([store](store.md#tasks)) — a cycle that writes no task
   reads the table once however many desks ask, and one that does reads it again only after the
   write, which is the read a stale hand-me-down would have got wrong. Immediately **above** the whole read,
   `fleet.resumeExpiredParks()` ends every usage-limit park whose reset time has passed, so an agent
   the account stopped mid-turn comes back on its own rather than waiting for someone to notice a
   clock ([runtime](runtime.md#ending-it-on-the-clock)). Its position is the point: an agent it
   wakes must read as `running` for the rest of this pulse, not appear parked to the burn watch and
   the state snapshot one more time. It claims no headroom — a parked agent counts as live throughout
   its park, so it has held its own slot since it was dispatched — and a resume that fails is recorded
   through `errors.record` with the park put back for the next pulse. Immediately below it,
   `fleet.completeExpiredStalls()` does the same job for the other park with an ending nobody has to
   decide: an agent that stopped without saying why, was asked and did not answer, and has since stood
   in front of the operator for `agentStallParkMs` is recorded `done` — the click they were going to
   make, made for them ([runtime](runtime.md#when-nobody-answers-the-stop)). Its position is the
   resume's argument in reverse: an agent it settles must **stop** counting as live for the rest of
   this pulse, so the slot it was holding is one the dispatch below can use. It settles agents and
   dismisses their inbox rows; it staffs nobody, and no rule reads what it writes. Above the
   escalation read the dispatch inputs take,
   `escalations.tidyDeadAgents()` dismisses every open question whose agent has left the fleet — the
   backstop to the terminal-state listeners in `src/system/system.ts`, so a dead agent's un-answerable card is
   off "Needs you" on this pulse rather than never
   ([runtime](runtime.md#the-questions-a-dead-agent-leaves-behind)). It settles inbox rows,
   decides no dispatch, and writes nothing over a clean inbox.
   `escalations.tidySettledMerges()` runs beside it and in the same register, for the other card
   nobody can answer: a merge ask whose pull request has already merged
   ([pull-requests](pull-requests.md#a-merge-ask-outlives-its-pull-request)). It reads the work graph, so its
   position is below `graph.record` above and above the escalation read the dispatch inputs take.

   Each of these — and the burn watch, the review waits, the appraisal
   announcement, the issue runs, the reviewed-elsewhere probe, the local validations and the ticket
   filer below the executor — is a [registry](#the-pulse-registry) entry rather than a line in
   `runCycle`, and which gap in the read it sits in is the `phase` it declares.

10. **Compute headroom** — `paused ? 0 : max(0, cap - countLiveAgents())`, reading `cap` and `paused`
    **by reference** from `RuntimeControl` (never a copy taken at wiring time).
11. **Split the PR world** — partition open PRs into the dispatch world and `hiddenPrs` (below), on
    the watch tag and on whose pull request it is.
12. **Assemble the context and `dispatcher.decide(ctx)`** — `buildDispatchInputs(store, pulse)`
    ([dispatch](dispatch.md#assembling-the-context)) takes the readings above as `pulse` and reads the
    rest of the `DispatchContext` itself. Every one of those reads is of a table nothing between step
    9 and here writes, so it is the same row set step 9 would have read.
13. **Take the runway reading** — `runway.run()` asks whether there is anything left for the fleet to
    do, and whether the reason there is not is upstream of it ([supply](supply.md)). Positioned
    **below `decide`** for both neighbours: it needs every read `decide` needs — the plan funnel, the
    verdicts, the decision window — so this is the first point in the pulse where they all exist, and
    running it after the decision means a lens about supply can never delay a dispatch however long
    its walk over the issues takes. It reads the pre-dispatch headroom, so a goal this pulse is about
    to start still counts as queued; one pulse of lag, in the safe direction. Store-only, beside the
    other bookkeeping and not in the dispatcher for `closeOuts`' reason.
14. **Cache the Up next plan** — `plan.upcoming` becomes `harness.upcoming`, tagged with the cycle id
    and the world's `takenAt`. Null before the first cycle, since the plan is a per-pulse projection
    rather than a persisted queue. The operator's queue arrangements are then reconciled
    (`reconcileArrangements`): `store.reconcilePriorityOverrides` refreshes every origin still queued in the plan or staffed by an
    active task and prunes any untracked longer than `upNextOverrideTtlMs`, so a stale override never
    lingers forever; profile overrides and pushes are swept the same way.
15. **Record the rationale** — a `no_op` decision with outcome `skipped` and detail
    `` `[${source}] ${plan.rationale}` ``, so even an idle cycle leaves an audit row.
16. **`executor.execute(cycleId, plan)`**.
17. **Emit `cycle:end`** with the report.
18. **Clear `cycleInFlight`** and the [watchdog](#when-a-cycle-does-not-come-back), and fire the
    [trailing `manual` cycle](#the-trailing-edge) if one was refused while this one ran.

### The pulse registry

Every pass the cycle makes over its own bookkeeping — the desks between the world reading and the
store read, and the sweeps between those reads and `decide` — is **declared, not written out**:
`src/system/pulseDesks.ts` holds `PULSE_PIPELINE`, one entry per pass **in the order they run**, and
`runCycle` walks it. It is the same answer `DISPATCH_PIPELINE` (`src/dispatcher/rules.ts`) gives one
layer over, for the same reason — an order that is load-bearing must be a thing a test can read — and
it is derived the same way: the ordered array **is** the registry, so there is no second list of ids
to fall out of step with it.

There is one entry type, because a desk is a sweep that runs at its own phase. An entry declares:

- **`id`** — what the pass is called. It is usually its dependency's name on `PulseDeps` (which
  `HarnessDeps` extends, so the composition root is unchanged), but it need not be: one dependency can
  carry two passes at two positions — `fleet` carries `parks` and `stalls`, `escalations` carries
  `deadAgents` and `settledMerges` — so the registry names the passes, not the deps.
- **`phase`** — the gap in the cycle's own reads the pass sits in, written **once per phase rather than
  once per pass**: the entries are grouped by a `phase(name, [...])` helper that stamps the phase onto a
  run of passes and splices them into the one flat array in order, so the phase is stated eight times and
  not thirty-six, and the list stays the single ordered source of truth. `runCycle` reads the store between
  the passes, and [those reads happen once](#ordering) with the result reused — the pulse's own reads,
  that is; the dispatcher's are taken together below the last phase. So the walk is run once per phase,
  handed that phase's reading: `reconcile` first, above everything the cycle reads off the store, where
  the desks run against the world and the world before it; then `open` before the store read, then
  `afterTasks`, `afterAgents`, `afterVerdicts`, `afterOrigins`, `afterReviews`, and `afterExecute` below
  the executor, where the ticket filer runs. A pass is handed what the cycle has already read rather
  than reading it again, which is what keeps "which of the two reads was this decided against?" a
  question nobody has to ask. The reading each phase is handed is its own — `PulseReadings` maps phase
  to reading, so `reconcile`'s `{ world, previousWorld }` costs the other seven nothing.
  `PULSE_PHASES` states the phase order and `test/pulsePipeline.test.ts` asserts the pipeline is
  grouped by it, so a pass given the wrong phase is a failing test rather than a pass that quietly
  moved.
- **`readWorld`** — whether the pass's subject is the world snapshot, and so whether it is skipped on a
  [local cycle](#what-runs-and-what-does-not). One flag per pass, in one place, instead of the guard
  repeated at every call site.
  The walk **awaits every pass**, sync or async alike, and there is no flag to opt out of that. A pass
  with work the pulse must not block on starts that work itself and returns — `cloneUpkeep` does, for a
  repack ([git](git.md#the-clones-object-store)), `botPrRisks` for its provider sweep, `appErrorTriage` for the
  linked read its triage run is assembled from ([app-errors](app-errors.md#the-pulse-never-waits-on-the-clone)), and `retention` for the
  batched history sweep ([store](store.md#history-retention)) — which keeps the
  decision beside the call it is about rather than in a registry flag every other pass has to be read
  against.
- **`run(deps, at)`** — how the pass is called, through `deps.<id>?.`, so a pass the deployment does not
  wire is skipped and never an error. The desks that take a **narrowed** view of the world
  (`ValidationReadyWorld`, `CloseOutWorld`) keep it: a full snapshot structurally satisfies the narrow
  type, and widening them to `WorldSnapshot` to make the entries look alike would give each desk reach
  it has no use for.

**`test/pulsePipeline.test.ts` is what makes the order safe.** It asserts the orderings below **by id
against the declared list**, so moving a pass that must stay below another fails a test instead of
breaking silently:

| Constraint                                         | Why                                                                                                                                                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `graph` → `environments`, immediately              | merge attribution walks `parentRef`, so a graph one pulse stale resolves nothing ([environments](environments.md#recording-a-landing))                         |
| `environments` → `remoteValidation`                | a sheet is assembled off the arrivals the environment desk records ([remote-validation](remote-validation.md))                                                 |
| `environments` → `appErrors`                       | an error read is held against the head the environment desk's probe just recorded ([app-errors](app-errors.md#the-deploy-window))                              |
| `appErrors` → `appErrorTracker`                    | the tracker is searched for the groups the read just moved ([app-errors](app-errors.md#the-tracker-lock))                                                      |
| `appErrorTracker` → `appErrorTriage`               | a triage run's briefing names a returned group's tracker ticket, so it is assembled after the search for it starts ([app-errors](app-errors.md#agent-triage))  |
| `graph` → `lessons`                                | a lesson pull request's merge or close is read off the graph, and each remedy's goal is walked up it ([repo-lessons](repo-lessons.md#the-record-and-the-desk)) |
| `remoteValidation` → `validationReady`             | the validate row's detail carries **this** pulse's sheet                                                                                                       |
| `validationAsks` → `validationReady` → `closeOuts` | the bench asks for one thing at a time ([environments](environments.md#the-bench-asks-for-one-thing-at-a-time))                                                |
| `plans` → `graph`                                  | the part→PR observations the reconciler just made are the ones recorded                                                                                        |
| `prWatch` → `prWorkItems`                          | one pass says the pull request is the fleet's, the other which work item it is for                                                                             |

The same test asserts the walk reaches every entry in the declared order, and that no id is walked
twice — a duplicate is what would make a position, and so every one of those constraints, mean
nothing. It need not assert that a registry and an ordering agree: there is one list,
so a pass wired in `src/system/system.ts` and left out of it cannot sit there dead, and a pass declared and
never walked cannot exist. Adding a pass is therefore two things and no more: a field on `PulseDeps`,
and an entry in its phase's group at the position it should run.

A pass that records its own failures does so inside its own body — `parks` recording a resume that
failed, `issueRuns` its `errors.record` around the whole loop — for the reason every other caught
failure is recorded rather than swallowed ([observability](observability.md)).

## Failure handling

The whole body is wrapped. A throw anywhere is recorded through `errors.record({ source: 'cycle' })`
with the message and stack, `cycle:end` is emitted with a `cycle failed: <message>` rationale and a
zeroed summary, and the next pulse tries again. Timer cycles run via `void fire('timer')`, so an
uncaught throw would otherwise vanish as an unhandled rejection. `cycleInFlight` is cleared in a
`finally`.

## When a cycle does not come back

The coalescing guard assumes a cycle ends. A cycle that never returns — one `await` on a promise that
never settles — leaves `cycleInFlight` true for good, and the harness stops dispatching **with nothing
red**: no throw, so the failure handling above never runs and `error_events` gets nothing;
`this.lastPlan` is only assigned after `decide` returns, so `upcoming` stays `null` and reads exactly
like a harness that has only just started; `fleet_status` goes on reporting the right cap, `paused:
false` and real headroom. An operator reading the fleet honestly concludes there is nothing wrong.

**Nothing else is left to notice it.** `Heartbeat.arm` re-arms its timer in the `finally` of
`fire('timer')`, so a hung cycle stops the clock as well: no later pulse arrives to take the coalesce
branch and see how long this one has been going. The one thing that still fires is a timer armed
_before_ the cycle's first `await`.

So `runCycle` records the cycle in flight — its id, source, start and **where it is sitting** — and
arms a watchdog for it:

- **`inFlight.where`** is set on the way past: `reading the world`, `pass "<id>" of the <phase> phase`
  (`runPulse` takes an optional `mark` callback and calls it with each entry's id, and `null` when the
  phase is through), `the dispatch decision`, `executing the plan`. It is the whole of the diagnosis:
  "stuck at pass `updates` of the reconcile phase" names the desk, and from there the subprocess.
- **The watchdog** fires once, at `max(heartbeatIntervalMs × 10, 5 minutes)`, and records
  `errors.record({ source: 'cycle' })` naming the cycle, how long it has been going, where it is stuck,
  and that nothing is being dispatched behind it. Once, not repeatedly: the live standing is the other
  half, and a log that repeats is a log that is scrolled past. It is `unref`'d, so it never holds the
  process open.
- **`harness.inFlightCycle`** is the live standing — `{cycleId, source, startedAt, elapsedMs, where,
overdue}`, null between cycles. `overdue` is the same threshold. `fleet_status` ships it as `cycle`,
  and when the queue is empty _because_ of it the queue's note says so rather than repeating "no cycle
  has run since the harness started".
- **A coalesced report's rationale** carries it too, so a route that asked for a cycle and got
  `coalesced` is told what it is waiting behind.

`HarnessDeps.stuckCycleAfterMs` overrides the threshold and is injected by tests through
`BuildOptions`; nothing else sets it.

None of this unwedges anything — it makes the wedge legible. What stops the commonest cause of one is
the deadline on every git subprocess ([git](git.md#a-git-that-never-exits)): a hung git now
rejects, `gitOrNull` catches it, the pass completes and the cycle ends.

## When the fleet stops dispatching

The watchdog covers a cycle that never ends. The commoner wedge is cycles that end every time and
start nothing: a worktree pool bound snapshotted at boot refusing every lease
([worktrees](worktrees.md#exhaustion)), a provider that cannot report label authorship
([issue-pickup](issue-pickup.md)), a fold of a three-valued gate into `false`. Each has its own cause and
its own guard; they share one symptom — **a full Up next queue, an idle fleet, nothing red** — and
`FleetStallWatch` (`src/fleetStall.ts`) reads the symptom, so the next such failure, the one no guard
names yet, is caught too.

A cycle is **starved** when, all four at once:

- the cycle's own plan (`harness.upcoming`, with its `cycleId`) has at least one item at status
  `dispatching` — above the headroom cut-line, which already means headroom was above zero;
- the runtime is not paused;
- no agent is parked on the account's usage limit — a limit park explains an idle fleet, and is its
  own ask ([runtime](runtime.md#the-limit-park));
- not one `dispatch_code_agent` / `dispatch_desk_agent` decision the cycle recorded is `executed`.

Anything else ends the episode. `fleetStallCycles` (default `10`, `0` off —
[configuration](configuration.md#loop-and-capacity)) starved cycles running make it a **stall**. Counting cycles
rather than time keeps it out of the adaptive cadence's way: a fleet with a `dispatching` candidate is
busy, so it pulses on `heartbeatIntervalMs`, and ten is about five minutes at the default. A coalesced
or held cycle never reaches `cycle:end`, and a failed one whose plan was never set has no plan to
read, so neither counts in either direction.

What it does:

- **Once per episode** it records `errors.record({ source: 'cycle' })` with the count, the candidates
  above the cut-line, and the detail of the newest refused dispatch the stalling cycle recorded, which
  is usually the cause in its own words. Once: an hour of a standing fact as an hour of rows is the log
  an operator learns to scroll past ([observability](observability.md#the-error-log)).
- **For as long as it lasts** it is `fleetStall` on the `harness` section, and a `fleet_stall` row on
  the Needs you rail — `blocking`, `now`, red ([cockpit](cockpit.md#the-ask-queue)). The row
  is derived from the reading, so it goes the cycle a dispatch is executed, without anything to
  dismiss.

It overlaps the rail's `dispatch` kind on purpose. That one is per origin and needs the same origin
refused three pulses running; the stall is fleet-wide, needs no refusal at all — a dispatch that is
never attempted reads `no dispatch was attempted` — and names the state the operator is in rather than
one of its causes. The watch is in memory: a restart begins a fresh count.

## The world baseline

`recordWorldChanges` keeps the harness's memory of the last world:

- The previous snapshot is `this.prevWorld`, falling back to `store.world.getWorldBaseline()` on the first
  cycle after a restart — so a restart neither blinds the diff nor floods the feed with "everything
  is new".
- With no baseline at all (a fresh store), **only** the baseline is written: no diff, no events.
- Otherwise `diffWorlds(prev, world)` runs, non-empty results are persisted via
  `store.recordWorldEvents`, and `world:events` is emitted for the cockpit's Activity feed.
- The baseline is then replaced with this cycle's world, both in memory and in the store.

The cycle is the baseline's main writer but not its only one: `Store.patchWorldLabels` folds a label
a route has just had the provider accept onto the stored snapshot, and `Store.patchWorldState` folds a
work-item state the same way, so the cockpit sees either without waiting a pulse. Between them they
write labels and one state field and nothing else, and the next cycle's reading overwrites both
either way — observation always wins over the fold, which is what keeps the tracker the source of
truth.

The persisted baseline is also what the `world_read` MCP tool reads, so an agent sees exactly the
world the dispatch decision was made against.

## The watch split

Pull requests are opt-in, exactly as issues are: only one carrying `${labelPrefix}-watch` is acted
on. Two predicates partition the open list — `isPrWatched(pr, label)`, and `isSomeoneElsesPr(pr)`,
which takes out the pull requests a colleague opened however they are tagged
([pull-requests](pull-requests.md#whose-pull-request-is-it)): `ownWorkOnly` deliberately fetches the ones a
person **assigned** the operator, and without that second gate rule `pr-review-comment` answers
another team's reviewers under the operator's own account.

- `dispatchWorld.pullRequests` — the PRs rules may act on: watched, and the fleet's own.
- `ctx.hiddenPrs` — the rest, passed alongside.

Hidden PRs are **hidden from dispatch but still open**, and that distinction matters: gates that
must not read "absent from the world" as "merged" — issue pickup (`openPrForIssue`), the work-item
state back-off, base-PR attribution for stacks — resolve against the combined list. Without it, a
hidden PR would read as merged and its issue would get a second agent onto the very same branch.

The world used for diffing and for the baseline is untouched, and the cockpit's state snapshot reads
the connector directly, so a hidden PR stays fully visible with its health verdict and its tags.

**The harness tags its own.** A gate this shape would otherwise stop the fleet acting on the pull
requests it opened itself, so the pulse seeds the tag: `open_pr` writes it as it creates one, and
`PrWatchDesk` catches every other way one appears on a branch only a dispatch cuts — `issue/<n>`,
`issue/<n>/<slug>`, `job/<id>`. Once per pull request, recorded in `pr_watch_seeds`, because an
operator who takes the tag off must not have it written back on the next pulse.
→ [pull-requests](pull-requests.md#watching)

**And links its own.** The pass beside it answers the other question a pull request the fleet opened
owes an answer to — which work item it is for — by writing the tracker link, on the same terms and for
the same reason: `open_pr` links as it creates, `PrWorkItemDesk` catches the strays, once per pull
request, recorded in `pr_work_item_links`. It exists because Azure's linked-work-items policy blocks a
pull request without one, and a dispatched agent is too dear a way to clear it.
→ [pull-requests](pull-requests.md#linking-the-work-item)

## `CycleReport`

Returned by `runCycle` and carried on `cycle:end`:

```ts
{ cycleId, source, readWorld, nextIntervalMs, rationale, summary: { cycleId, executed, deferred, rejected }, at }
```

`nextIntervalMs` is the gap before the next timer cycle as this cycle's outcome left it — the busy
interval or the idle one ([above](#the-adaptive-cadence)). A refusal reports it as it stands, having
changed nothing.

`readWorld` is false for a `local` cycle and for all three refusals, where no cycle ran at all. It is
carried rather than derived from `source` at each reader, so a second world-less source added later
cannot be missed by one of them. `cycleRan(report)` answers the other question — the refusals are the
reports whose ids are not `cyc_*`.

## Events

`Harness` emits three typed events, consumed by `Hub` and fanned out to cockpit sockets:

- `cycle:start` — `{ cycleId, source }`
- `cycle:end` — the `CycleReport`
- `world:events` — `{ events }`, only when the diff produced any

## What triggers a cycle

- The heartbeat timer.
- `harness.runCycle('boot')` once at startup.
- `POST /api/pulse`, which awaits the cycle and answers its report — the one route that does, because
  running a cycle is the whole of what it was asked.
- **An agent reaching a terminal state** — `done` or `reaped`, through `CycleTrigger`, as a
  [local cycle](#the-local-cycle), so the slot it freed is refilled in a moment rather than at the next
  beat.
- `POST /api/jobs`, `POST /api/plans/:id/replan`, each of the
  watch/exclude label toggles, and every other route that changes what the dispatcher would decide —
  each kicks a cycle so the change takes effect immediately.

### A route starts its cycle and replies

**A route calls `harness.startCycle('manual')`, never `await harness.runCycle('manual')`, and its
reply carries its own write and nothing the cycle decided.** Nothing reads a cycle report off a
route's reply: the cockpit refetches on the `dirty` the route broadcasts and on the cycle's own
`cycle:end`. So awaiting buys nothing and costs a whole cycle — a provider read plus every pass — on
top of the write itself, which on a deployment that talks to a real tracker is seconds per click.
Whatever the cycle changes reaches the cockpit the way any cycle's does.

`startCycle` is the one way to do it. It calls `runCycle` and does not wait, and a rejection — the
body's own failures are already caught and recorded inside `runCycle`, so this is only what escapes
that — is recorded through `errors.record({ source: 'cycle' })` rather than becoming an unhandled
rejection, which Node treats as fatal. A bare `void harness.runCycle(...)` at a route would have no
such guard, which is why there is one helper and not forty call sites.

The desktop MCP tools that call `deps.runCycle()` still await it: their answers say "a cycle has run",
and some read the store after it — a tool result describing the cycle's outcome is the one caller
that consumes what awaiting bought.

**Nothing starts once the harness has stopped.** `harness.stop()` sets `stopped`, and from then on
every `runCycle` — a route's `startCycle`, a desktop tool's, a trailing coalesced `manual` — is
refused as `stopped` before it begins. A click that lands during shutdown would otherwise start a
cycle against a store about to close.

**The shutdown waits for the cycle already out.** A route-started cycle is detached, so
`app.close()` draining the routes no longer drains it. `main.ts`'s `shutdown` awaits
`harness.idle()` after `app.close()` and before `system.store.close()` — `idle()` settles once no
cycle is in flight, including the trailing `manual` one a coalesced call queued — bounded by
`withDeadline` at ten seconds, because a stuck cycle ([above](#when-a-cycle-does-not-come-back)) must
not hang a Ctrl-C or an upgrade. Past the deadline the store is closed under it and the overrun is
recorded through `errors.record({ source: 'server' })`.
→ [self-update](self-update.md#where-the-shutdown-handlers-are-registered)

**A test awaits `harness.idle()`** after such a route when what it asserts is what the cycle did, or
before it closes the store.

## Where a cycle's time goes

Each cycle that runs carries a `CycleStopwatch` (`src/runtimeHealth.ts`) on its in-flight record.
The same `mark` that sets `inFlight.where` closes the step that was running and opens the next, so
every pulse pass is timed with no change to `runPulse`. The awaited stages — the provider read
(`read:world`), the dispatch decision (`dispatch:decide`) and the execution (`dispatch:execute`) — run
through one wrapper, `Harness.timed`, which sets `where`, opens the step, and closes it when the
`await` settles, thrown or not; so a stage cannot be timed without being named to the stuck-cycle
watchdog, nor leave a step open behind it. A [local cycle](#the-local-cycle) reads nothing and has no
`read:world` step. The `finally` that clears `cycleInFlight` hands the result to the `TimingLedger`,
which keeps **only the last cycle**, and beside it the last cycle that read the world: it is a
reading for an operator asking "where does a pulse spend its time", not a history. `GET /api/health`
ships them as `lastCycle` and `lastWorldCycle`, and the world-reading one's five slowest steps as
`slowestSteps` ([observability](observability.md#where-the-time-goes)) — a `local` cycle finishing a moment
later does not hide where the slow one went. A refusal — coalesced, held,
unbaselined — starts no cycle and records nothing.

The clock is the ledger's (`performance.now`), injected by tests through `BuildOptions.timingClock` —
the same seam the store's slow-read tally is timed on, so a test has one monotonic clock to drive.
