---
summary: 'The error log and fault reports, the decision log, activity, usage accounting, per-goal spend, the burn watch, remedies, the runtime watch and debug logging'
area: core
owns:
  - src/errorLog.ts
  - src/debug.ts
  - src/faultReports/**
  - src/remedies/**
  - src/review/areas.ts
  - src/server/fleetHistory.ts
  - src/insights/spendBurn.ts
  - src/insights/spendBurnDesk.ts
  - src/insights/issueSpend.ts
  - src/insights/descriptionAggregate.ts
  - src/store/remedies.ts
  - src/store/apiErrors.ts
  - src/types/observability.ts
  - src/wire/observability.ts
---

# Observability

The records the harness keeps about the **fleet**, plus one live output stream, one debug channel and
one [runtime watch](#the-runtime-watch) on the harness's own event loop.

| Record        | Answers                               | Table                             | Where it is read |
| ------------- | ------------------------------------- | --------------------------------- | ---------------- |
| Decision log  | What did the harness decide, and why? | `decisions`                       | The record       |
| Activity feed | What did the _world_ do?              | `world_events`                    | The record       |
| Error log     | What failed?                          | `error_events`                    | Faults           |
| Usage         | What did it cost?                     | `usage_events` + the `agents` row | Usage chip       |

Cost is asked two ways off that one record: **when** it was spent (the rolling account windows) and
**what it was spent on** (per goal). The second is derived rather than stored — see
[Per-goal spend](#per-goal-spend). The Insights page folds these records into its readings rather than
keeping copies beside them ([insights](insights.md)).

All of that is retrospective. The [burn watch](#the-burn-watch) is the one reading taken while
the money is still being spent — it acts on nothing and files a visible obligation to go and look.

## Invariants

- **Every caught failure is recorded through `errors.record`, whose event is `logged`, never `error`** — an unlistened `error` event throws, and recording a failure must never throw. → [§](#the-error-log) · `test/errorLog.test.ts`
- **The stderr mirror writes one line per entry, flattening the header and indenting `detail`, while the stored entry keeps its exact text** so a newline in an outside value cannot forge a second log line. → [§](#the-stderr-mirror-sanitises-and-only-the-mirror-does) · `test/errorLog.test.ts`
- **A fault report keeps a word only if LubbDubb's own source contains it, keeps only stack frames inside LubbDubb's tree, and is withheld whole when any instance term survives** — an allow-list, never a deny-list, because a scrubber that removes what it recognises sends everything it does not. → [§](#reporting-a-fault-to-lubbdubb) · `test/faultReports.test.ts`
- **Only executed dispatches count as attempts for the re-dispatch cooldown** because a deferred one never ran. → [§](#the-decision-log) · `test/dispatchCooldown.test.ts`
- **The first cycle over a fresh store records only the baseline**, never an "everything is new" flood of world events. → [§](#the-activity-feed) · `test/worldEvents.test.ts`
- **Spend is added in one place: `sumUsageCostSince` reads the agents' deltas, the local runs' and the supervisors' wakes, `listUsageEventsSince` the agents' alone** — another source added anywhere else is money the cockpit states nowhere. → [§](#two-tables-of-deltas-added-in-one-place) · `test/usage.test.ts`
- **The cache split is parts of `inputTokens`, never siblings of it, and is null on a row from before the columns** so an unmeasured run never reads as a cache miss. → [§](#the-cached-share-is-stored-not-inferred) · _no test_
- **Per-goal spend is derived, never stored; spend reaching no goal ships as `unattributedCostUsd`, and an unmeasured goal is `null`, never `$0`** so the per-goal figures stay a partition of fleet spend. → [§](#per-goal-spend) · `test/issueSpend.test.ts`
- **The burn watch compares a run with the median of its own rule-and-profile bucket, and a null is never a zero on any axis** — a mean raises its own threshold, and a null read as zero puts every unmeasured run infinitely over. → [§](#three-axes-because-money-alone-cannot-see-a-cheap-runaway) · `test/spendBurn.test.ts`
- **The burn watch files one note per run under one title for every axis, and kills nothing** — a title naming the axis files a second notice about one agent. → [§](#the-ceilings-and-why-the-runtime-one-is-on) · `test/spendBurn.test.ts`
- **The kind, the pull request and the checks of a remedy are never claimed by the agent**, and nothing gates on a remedy. → [§](#the-remedies-record) · `test/remedies.test.ts`
- **A review thread's area is derived from its stored path at read time, never stored.** → [§](#the-area-is-derived-at-read-time-never-stored) · `test/reviewThreadLabels.test.ts`
- **`GET /api/health` carries the last cycle's step timings and the recent `/api/state` build times, held in memory and bounded — the last cycle only, and the last 50 builds.** A slow cockpit otherwise has no reading of whether the time went to a desk, the provider or the snapshot. → [§](#where-the-time-goes) · `test/runtimeHealth.test.ts`

## The error log

**`src/errorLog.ts` is the one error-recording path.** Anything that catches a failure calls
`errors.record(...)`, which:

1. persists the entry to `error_events`, so it survives a reload;
2. mirrors it to stderr, so headless runs still see it;
3. emits `logged`, which the `Hub` fans out over WebSocket as `error:logged` plus a `dirty`.

`ErrorRecorder` is the narrow `{record}` seam handed to consumers, so they stay decoupled from the
emitter and tests can pass a plain capture object.

The log is the one record an operator can **clear** (`POST /api/errors/clear`, the cockpit's
Faults head): it is a list read and cleared rather than a record anything **decides** on, so the only
thing a clear can lose is a row nobody had read. The other three tables have no such button, because
every one of them is read back by something a decision depends on. Clearing stops nothing: the next
failure records as usual.

**Two things read it back, and neither decides anything.** Insights counts the week's entries by
fault code ([insights](insights.md#what-keeps-going-wrong)), and the pool's digest arm counts them per
code per UTC day into the `byFault` section of the fleet's published digest, which other fleets mirror
so the pool can say which faults are common ([pool](pool.md#the-faults-section)). Only the code and the
count leave the fleet, never the message. Each is a reading and never a trigger, and a clear therefore
costs it exactly what it costs the
panel — which is why the published table says under itself that a quiet quarter may be a cleared one,
rather than the clear button acquiring a warning about a file somewhere else.

The event is named **`logged`, not `error`**: an unlistened `error` event throws on an EventEmitter,
and recording a failure must never throw.

**A refused dispatch is deliberately not one of these.** `ensure` refusing a lease is a decision the
harness made and audits as such, and the failure mode worth catching is not the refusal but its
_repetition_ — which the queue rail derives from `decisions`
([execution](execution.md#a-refusal-that-keeps-repeating)). Recording it here instead would put a hundred
rows an hour of one standing fact into the one list whose shape means "something threw once", in the
one record an operator clears. What the log does get is the fleet-wide consequence, once: the
[stalled-fleet watch](pulse.md#when-the-fleet-stops-dispatching) writes one entry per
episode of work waiting, room free and nothing started, however many refusals it spans.

### Fault codes

A fault's **code** is `<source>.<cause>` (`faultCodeOf`, `src/insights/faultCodes.ts`): the entry's
`source`, then the first cause its message and detail match, in a fixed order — `rate-limit`, `auth`,
`disk-full`, `network`, `timeout`, `server-error`, `push-rejected`, `database`, `permission`,
`not-found`, `git`, `parse`, `agent-exit`, `event-loop`, else `other`. Two wordings of one failure get
one code, so it can be counted across days and across fleets. The list is closed: a new cause is added
to it, never invented at a call site, and `other` is the list's gap made visible ("Not yet given a
code").

### Who records what

| `source`   | Recorded by                                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cycle`    | The harness's cycle `catch` (message + stack); plan-reconciliation fetch and status-comment failures; the plan ref-collision guard; the stuck-cycle watchdog; the [stalled-fleet watch](pulse.md#when-the-fleet-stops-dispatching), once per episode. |
| `provider` | Provider snapshot `catch`es, via the optional `errors` in `IntegrationContext`; an Azure request that spent every retry (a recovered one records nothing); GitHub rate-limit notices.                                                                 |
| `agent`    | Spawn failures; terminal `failed` agents (with the exit code and an output tail); worktree removal failures; terminal-runtime warnings; invalid or unreadable `plan.json`; MCP channel/config/frame failures.                                         |
| `server`   | The Fastify `setErrorHandler` (method, URL, message, stack).                                                                                                                                                                                          |
| `boot`     | Each agent found orphaned at boot (a crash, not a clean shutdown); a failed restore.                                                                                                                                                                  |
| `runtime`  | The [runtime watch](#the-runtime-watch): a blocked event loop; a slow store read.                                                                                                                                                                     |

**Do not add new swallowed `catch`es — route them here.** Tests silence the stderr mirror with
`buildSystem(config, { errorMirror: () => {} })`.

### The stderr mirror sanitises, and only the mirror does

The mirror writes **one line per entry**, so a newline in a value could end that line early and forge
a second `[lubbdubb:error]` one — and both halves of the header arrive from outside the harness: an
agent id off a request path, a provider name and exception text off the world.

- **The header is flattened** (`oneLine`), which costs nothing, since a `message` is a sentence by
  contract.
- **`detail` is indented, not flattened.** It is deliberately multi-line — that is what it exists for
  — so it keeps its shape while a forged header line is made visibly a continuation.

The **stored** entry keeps its exact text. The store is structured rows rather than a line-oriented
stream, and the cockpit renders the value as DOM text, where a newline forges nothing. Sanitising on
the way in would corrupt the record to protect a transport that is not the record.

### Reporting a fault to LubbDubb

`src/faultReports/`. The fault log is about LubbDubb's own failures, so the person best placed to fix
one is LubbDubb's author — but every entry is written from the operator's own world: repo names, issue
titles, paths, hosts. `GET /api/errors/reports` turns the log into reports that are safe to hand over,
and the cockpit's Faults panel offers each one as a prefilled issue on LubbDubb's tracker or as text to
copy ([cockpit](cockpit.md)). Nothing is sent by the harness itself; the operator reads the report and
presses.

**The scrub is an allow-list.** A word survives only if it appears in LubbDubb's own source
(every `.ts` and `.tsx` file under the install's `src/`, its text and its path, read asynchronously once per process by `FaultReporter`; the build and the leak terms below are read afresh on every request, so a live-applied config change is checked for); every other word becomes `‹…›`. Quoted
values, URLs, emails, paths and numbers are replaced by kind (`‹…›`, `‹url›`, `‹email›`, `‹path›`,
`‹n›`) whatever they contain, because a quoted value is data even when its words are ours. A
stack trace keeps only its first line's error class (a standard one, or a name from the source) and
the frames whose file sits under the install's `src/`, `dist/` or `web/`, as repo-relative paths with
their function names — every other line of `detail`, output tails included, is dropped. A deny-list
would be the wrong shape: it removes what it was taught to recognise and sends the rest.

**A word that is both ours and theirs goes.** A project called `billing` reads as the source's own
word `billing`. That is accepted rather than fought: such a word is common enough to sit in a public
codebase, so on its own it identifies nothing.

**Then a leak check fails closed.** Every string in the loaded config (keys and values), the host
name, the home directory and `USER`/`LOGNAME`/`HOSTNAME`/`PWD` are split into words; each one of three
or more characters that is _not_ a source word is an instance term. A composed report containing any
of them is **withheld whole** — empty text, no URL, a reason — rather than trimmed, because a term that
got past the scrub means the scrub is wrong, and a second guess at what else it missed is not a
guarantee. It catches what the scrub does not touch: the build string, a frame path.

**Grouping and the report.** Entries group on source, scrubbed message, error class and top frame,
so one fault firing every cycle is one report with a count. The body carries the source and top
frame, the count and how many days ago it was first seen, the build (`harnessBuild`) and the Node
major and OS family, the scrubbed message and frames, and a **Where to start** list: the top frame's
file, the spec that owns the source, and a note when values were withheld. That list is the review:
it is derived, not an agent's, because an agent reading the raw log would know exactly what the
report must not carry.

**Off a git checkout there are no reports** — `unavailable` says so — because there is no source to
check words against, and without one the allow-list would be empty or guessed.

## The decision log

Every action outcome is written by `Store.recordDecision`, which **lifts `action.rule` into the `rule`
column** so the audit log can answer "which rule fired" first-class rather than only "what did it say".

| Outcome    | Written when                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `executed` | The effect happened (including a no-op, and an escalation raised to put an act to you).          |
| `deferred` | Held by the branch gate, the pause gate or the cap gate.                                         |
| `rejected` | Malformed action, or the effect failed.                                                          |
| `skipped`  | The origin already has an active task, the target agent is not live, or the cycle rationale row. |

Each cycle also records its dispatcher rationale as a `no_op`/`skipped` row detailed
`` `[${source}] ${rationale}` ``, so an idle cycle is as explainable as a busy one.

When any provider served a last-good slice, the detail carries `[stale: <integration ids>]`
between the source and the rationale ([world-model](world-model.md#worldsnapshot)). The cycle still decides
— a stale world is the best available one — but the row says what it decided against, because a
decision that looks wrong months later is most often a decision taken against a world that had
stopped updating, and the error log recording the provider failure is not what a reader of the
Decision log is looking at.

`DISPATCH_RULES` ships in the state snapshot, so the cockpit expands a decision's rule id into the
rule's name, number and standing rationale — the reason the rule exists, independent of any one firing.

The log is also **read back as memory**: `DispatchContext.recentDecisions` (the last 200 rows) is what
the re-dispatch cooldown counts attempts from, and what the branch-notify de-duplication reads.
Only **executed** dispatches count as attempts, because a deferred one never ran.

`EscalationInbox.dismissEscalationsForAgent` also writes decision rows, under the synthetic cycle id
`agent-lifecycle`, recording why an orphaned escalation was auto-dismissed — whether it was reached by
a terminal-state listener or by the pulse's `tidyDeadAgents` sweep
([runtime](runtime.md#the-questions-a-dead-agent-leaves-behind)).

## The activity feed

`world_events` is the world's counterpart to the decision log: what changed out there, rather than what
the harness chose. Rows are produced by the pure `diffWorlds` and stamped by the store. See
[world-model](world-model.md) for the full event vocabulary and the two rules that shape it (a new object
emits only its appearance; a removal emits nothing).

The very first cycle over a fresh store records **only** the baseline — no diff, no "everything is
new" flood.

## Usage accounting

Two sources that must not be conflated, both off the stream transport.

- **Per-turn spend** — each `result` event's cumulative `total_cost_usd` / `usage` / `num_turns` is
  recorded by `store.agents.recordAgentUsage`: the cumulative values onto the `agents` row (cache tokens
  folded into input, **and** kept apart beside it — see below), and the cost **delta** as a
  timestamped `usage_events` row.
- **The account's usage windows** — every stream agent's `rate_limit_event` carries them, and they
  land in `account_rate_limits` as one row for the fleet
  ([runtime](runtime.md#the-account-usage-windows)) **and** in `rate_limit_readings` as a series
  ([store](store.md#the-accounts-usage-windows-and-their-history)). The chip reads the row; the
  allowance vital's runway reads the series ([insights](insights.md#vitals)).

`buildUsage` in the snapshot therefore ships both: `windows.fiveHourCostUsd` and
`windows.sevenDayCostUsd` are `Store.sumUsageCostSince` (available in every mode, because it is
self-computed), and `rateLimits` is `store.rateLimits.readRateLimits()` — the freshest reading any agent has
reported, or `null`.

**The Usage chip on the top bar draws them**, and it is the only reader either has
([cockpit](cockpit.md#the-usage-chip)). It draws **both** windows as percentages — either one parks the
fleet, and a chip carrying the five-hour alone reads fine on the morning a weekly allowance runs out —
in a fixed order, with the one nearer its limit lettered at full strength. It falls back to the
five-hour cost only where `rateLimits` is null altogether, which is the rule the shape of the reading
forces: that is API-key auth, an older CLI and a fleet that has not run yet, and a chip that went blank
there would leave the operator's spot on the bar empty in the deployments least able to spare it. And it
renders `capturedAt` — see below.

**The limits reading is turn-bound and the cost windows are not.** A reading arrives only when an
agent takes a turn, so an idle fleet's `capturedAt` ages while the account's real window keeps moving.
That is a staleness to render, not to hide behind a freshening probe.

### Two tables of deltas, added in one place

A local run is a session too, and its money is dated the same way — but in
`local_run_cost_deltas` rather than `usage_events` ([local-runs](local-runs.md#what-it-costs)). Two tables,
because `usage_events.agent_id` is `NOT NULL` and is the **join** from a dollar to the agent that spent
it: a local run id in that column would be a row that can never match, dressed as one that should.

So the addition happens once, in `src/store/store.ts`:

- `sumUsageCostSince` is every source, because the question it answers — what has this deployment spent
  in this window — has one answer. It is what the gauges draw and what the pets' beats are earned from
  ([pets](pets.md#the-two-economies)).
- `listCostDeltasSince` is every source, merged and dated, for the timeline.
- `listUsageEventsSince` is the **agents' alone**, deliberately, for the readers that need to know
  whose: the pool digest (`src/pool/digestArm.ts`) and Insights (`src/insights/readInsights.ts`).

A supervisor's wake is the third source. It starts no agent, so its cost is on its
`supervisor_wakes` row rather than in `usage_events`; both sums add it, dated at the wake's start and
counted once the wake ends — the goal supervisors', the fleet's, the features' and the modules'
alike. The priorities, standup and signals turns record a cost on their own rows too, and are **not**
added: those rows are removed on the feed's window ([store](store.md#history-retention)), so an
all-time sum over them — the pets' — would fall as they went.

Any other source of spend is added in that method, or it is money the cockpit states nowhere while
claiming to state all of it.

### Dollars are net of cache, tokens are gross

The two halves of a usage report are **not** two views of one measurement, and every figure derived
from them inherits the difference.

- **`costUsd` is the provider's own price.** It is `total_cost_usd` off the `result` event, which
  already prices a cache read at a fraction of a fresh input token and a cache write at a premium.
  Nothing in the harness re-derives a price from tokens, and nothing should: the rate card is the
  provider's and it changes without us.
- **`inputTokens` folds `cache_creation_input_tokens` and `cache_read_input_tokens` into input**
  (`resultUsage`, `src/agents/streamJsonSession.ts`). With caching on, bare `input_tokens` is a tiny
  residue and would wildly under-report what a turn actually consumed, so the sum is the honest
  reading of _volume_ — and it is deliberately not a reading of _price_.

The consequence is that **cost ÷ tokens is not a rate card**: the discount lands in the numerator and
never in the denominator, so a fleet with warm caches reads as far cheaper per million tokens than
any published price. It is a proxy for how much cache the fleet is getting, and the split below is the
measure.

`usage_events` rows carry the same net-of-cache dollars, so the rolling windows and the daily trend
inherit this without further comment.

### The cached share is stored, not inferred

`resultUsage` also keeps `cache_read_input_tokens` and `cache_creation_input_tokens` **apart** from
the sum, as `cacheReadTokens` / `cacheCreationTokens` on `AgentUsage` and the `agents` row. They are
**parts of `inputTokens`, never siblings of it** — nothing that already sums the gross figure changes
meaning, and fresh input is the subtraction.

The reason is that the two components are priced an order of magnitude apart, so the gross figure
cannot distinguish the two fleets an operator most needs to tell apart: one reading 90% of its input
from cache, and one reading none. They report identical `inputTokens` and very different bills — and
because `costUsd` arrives with the discount already applied, no figure derived from cost can separate
them either. This split is the only reading in the harness that can, which is what makes it the one
token figure a deployment can act on.

Both are **null on a row from before the columns existed**, and that is load-bearing rather than
incidental: those runs measured a gross figure and nothing about its cache share. A hit rate is
therefore a fraction of the gross input of the runs the split was measured on, never of all input —
read against every run, the unmeasured ones would count as misses.

## Per-goal spend

`rollUpIssueSpend` (`src/insights/issueSpend.ts`) answers what a **ticket** cost — the unit an operator
budgets in, and the one thing the tracker names. It is pure, computed each snapshot from three lists
`buildStateSnapshot` already holds (`agents`, `tasks`, and the work graph), and ships as
`Issue.spend` on every enriched issue — live issues and retained runs alike, through the same
`enrichIssue` path.

**Derived, never stored.** No table, no migration, no reconciliation: cost is already durable on the
`agents` row, the origin is durable on the `tasks` row, and the lineage between them is durable in
`work_nodes`. A `issue_costs` table would be a fourth copy of a number the other three already
determine, and the one thing it could add — drift.

An agent knows only the origin it was dispatched against, and that is rarely the issue. Two ways an
origin reaches a goal, and everything else is the remainder:

- **By name** — the whole `issue:<n>` subtree. Deliberately the whole subtree rather than the roles
  `issueOriginRole` classifies: a planner that cost $4 and cut the goal into one part spent that
  money on the goal, whatever it did or did not build. Deliberation is spend.
- **By lineage** — everything else, by walking `parentRef` up the durable work graph. `pr:41`'s
  parent is the part or issue that produced it; a job's is the issue that adopted it. Sub-refs
  (`pr:41:ci`, `pr:41:comments`, `pr:41:mergeable`) are reduced to `pr:41` first, since only the bare
  PR is ever a node. The graph is read rather than the world because it **never forgets**: a goal's
  total must not fall when its pull requests age out of `closedPrWindowMs`.

**The remainder is shipped, not swallowed.** Spend reaching no goal — an operator's job the graph
never linked, an agent dispatched against no origin — lands in `usage.unattributedCostUsd` rather
than being dropped. That is what makes the per-goal figures readable as a _partition_ of fleet spend:
a new origin shape that lands nowhere shows up as a growing remainder instead of as goals that
quietly under-report. Nothing in the harness reads any of this; it is an operator reading, like the
error log.

**Null is not zero.** An agent that measured nothing — a runtime that reports no usage — contributes
no row and no agent count, and a goal worked entirely by such agents has `spend: null`. The cockpit draws nothing there rather than `$0.00`, which would describe an unmeasured
goal as a free one. `costUsd` is a **running** total: it climbs while agents work and stops when the
last one ends.

## How a description stood

`GET /api/insights/descriptions` folds every
description a desktop session checked, under two rules:

- **Never keyed by author.** The aggregate is keyed by goal, and scoring people is out of scope. A
  description accuracy keyed by person is a performance metric on an engineer, which is a different
  product from this one.
- **Never a bare percentage.** Below `DESCRIPTION_AGGREGATE_THRESHOLD` — ten checked descriptions,
  fixed — the counts are withheld and the n stands in their place. A rate over four descriptions is
  noise wearing a percentage. It is a constant rather than a key: one table's bar is no reason to keep
  a config key.

It also drops the description's **text**. A description is published, so reading it leaks nothing; it
is dropped so that no panel downstream can quote an operator back at themselves.

`contradicted` is counted apart from `gaps` and is the figure worth reading on its own: it counts the
pull requests that would have carried a false sentence into somebody's review. A single "wrong"
column would bury it inside the gaps, which is the reading this aggregate exists to surface. `clean`
is counted too, because a description checked and found sound is a different outcome from one nobody
checked and the denominator has to say so.

`questionsRaised` is last and is deliberately weak. It counts how often a finding happened to name
one of the four questions — but the questions are hints under the field rather than the shape of a
check, most findings name none of them, and a panel leading with it would be reporting on the four
things a check is _not_ keyed by. → [pull-request-descriptions](pull-request-descriptions.md#a-check-is-findings-not-four-answers)

## The burn watch

Every reading above is a post-mortem, read by an operator who went looking. `burnPass`
(`src/insights/spendBurn.ts`) is the one cost reading taken **while the money is still being spent**:
`recordAgentUsage` folds a cumulative report onto the `agents` row on every `result` event, so
`Agent.costUsd` climbs turn by turn, and a run that is going to cost forty dollars is answerable long
before it settles.

`SpendBurnDesk` runs it once a pulse from `Harness.runCycle`, beside the other bookkeeping desks and
deliberately not in the dispatcher: it staffs nobody, holds nothing, and no rule reads what it
writes. It is handed the cycle's own `agents` and `tasks` rather than taking its own reads, so the
pulse walks those two tables once. Configured by `spendBurn` ([configuration](configuration.md#spendburn)).

### Three axes, because money alone cannot see a cheap runaway

The watch reads **spend, steps and runtime**, in that fixed order, and a run trips it on the first
axis that is past. They are three readings of one question — is this run going far beyond what this
work takes — and each covers a blind spot in the others:

- **Spend** is `Agent.costUsd`, folded on from each `result` event.
- **Steps** is `Agent.steps`, one per `activity` event: the runtime's own statement that the agent
  did something ([runtime](runtime.md#the-session-contract)).
- **Runtime** is wall-clock from `Agent.startedAt`, which needs no reporting from the agent at all.

**Spend on its own is blind to exactly the run this exists to catch.** `recordAgentUsage` lands only
on a `result` event, which closes a **turn** — so a run grinding away inside one long turn has
reported nothing at all, and the money arm skips it on `costUsd === null` for as long as it is the
run most worth looking at. That is not a tuning problem and no threshold fixes it. Steps and runtime
are both readable mid-turn, and that is why they are here.

**And a cheap model's runaway is cheap.** A run looping for ninety minutes on the cheapest profile can
cost less than the bucket median while doing so, so the money arm would not flag it even reporting
perfectly. Steps and runtime are what make the failure visible.

**A parked run is not judged on the clock.** An agent `waiting` on a person, or on an allowance
window to turn over, is already a row an operator can see, and the hours it spends there are nobody's
runaway — read on wall-clock it would file a second notice about the same standstill, every pulse,
for as long as the operator took to answer. Spend and steps are still read: those only move when the
agent does.

**A null is never a zero, on any axis.** A run that reports no spend, or that the mock runtime never
counted a step for, is skipped on that axis rather than read as having spent or stepped nothing —
otherwise every unmeasured run would sit infinitely over its median. Runtime is the one axis always
available, because the harness itself holds both ends of it.

**The comparison is against the run's own kind of work, and the bucket is the rule _and_ the
profile.** That pairing is not a refinement — it is what stops the check being useless. A goal pinned
to a deep profile legitimately costs several times the same rule on a cheap one, so a rule-only
baseline would flag every pinned run on the deployment and nothing else. Both halves are already on
the task, resolved once at dispatch.

**The median, never the mean.** The runaway this exists to catch is exactly the observation that
drags a mean upwards, so a fleet that had three expensive afternoons would quietly raise its own
threshold until nothing could trip it. A per-run mean answers "what does this cost me", which is a
different question and wants every run in it, so the watch does not take one.

**Three things must hold together** on each axis, because a multiple on its own fires constantly:

- **`minimumRuns` settled runs in the bucket**, or there is no median worth the name. Below that the
  bucket is **absent rather than zero** — a zero would make every live run in a young bucket
  infinitely over its median. The count is per axis, since a bucket can have five runs that reported
  spend and none that counted steps.
- **A floor in absolute terms** — `floorUsd`, `floorSteps`, `floorMinutes`. Four times the median of
  a rule that costs eight cents is thirty-two cents, and a notice about that is the one that teaches
  an operator to dismiss the next one unread.
- **`multiple` itself**, kept generous and shared by all three axes: the spread inside one bucket is
  real work, not noise.

### The ceilings, and why the runtime one is on

Each axis also has a flat ceiling — `ceilingUsd`, `ceilingSteps`, `ceilingMinutes` — which fires with
no bucket behind it at all. This is the arm for the deployment with no history, where the first
runaway is also the first run, and it is the reason the watch can say anything on a young fleet:
with 50 dispatch rules crossed with profiles, most buckets never reach `minimumRuns`, so a deployment
relying on the baseline arm alone is a watch that never fires.

**`ceilingMinutes` is the one ceiling on by default.** The others stay `null` for the reason they
always did — the right number of dollars or steps is a property of the deployment's work and nothing
here can guess it. An hour of wall-clock is different: it is a number an operator can hold an opinion
about without knowing anything about the work, and "no run should go an hour without somebody
looking" is true of every deployment. A run legitimately past it costs one dismissed notice.

**One title, every axis and both arms.** `recordHumanTask` dedups on `(agentId, originRef, title,
kind)`, so a title naming the axis would file a _second_ row the moment a run already flagged on
spend also went past the runtime ceiling — two notices about one agent. The title names the rule and
nothing else; the **detail** says which axis led, whether it was a baseline or a flat ceiling, and
carries every figure. A ceiling notice still says out loud that it is not a comparison, and the other
axes' readings ride along beneath it, because "ninety minutes" and "four hundred steps" are one
diagnosis and either alone is half of it.

**The detail names the rung above the run's own profile**, where the ladder has one. That is the
whole point of flagging a cheap runaway: the operator's next move is usually to lift the run rather
than to kill it ([10](runtime.md#lifting-a-live-run-to-another-profile)), and a notice that makes them
go and work out which profile is next has spent the attention it just asked for. The cockpit draws
the same judgement as a button on the row ([needs-you](needs-you.md)).

**It files a note and kills nothing.** An expensive run is not a wrong run, and this module cannot
tell the two apart — a bucket mixes a one-line fix with a goal that touches nine files. Killing on a
threshold would eventually kill work that was going to land. Lifting on one would be worse: it throws
away the work in flight and spends more money to redo it. The verdict is a `burn` human task
([jobs-and-tickets](jobs-and-tickets.md#human-tasks)): visible, holding nothing, and answered the same two ways
a bench row is. What the operator lacked was not the stop button but the prompt to go and look.

**The title carries no figure and the detail carries all of them.** The same dedup that forces one
title also refreshes the detail in place, which is what makes the figure an operator reads the one
that is true _now_ rather than the one that tripped the watch.

**It settles itself**, for the close-out sweep's reason — the run it names is a thing it watches every
pulse — with a resolution naming what the run finally cost, how long it ran and how it ended. A notice
the operator already settled is not re-filed while the run continues. Turning the watch off files
nothing and **still settles what is standing**, or a row about a run that ended last Tuesday would
have no way left to close.

**A run that reports no usage and counts no steps** is seen by the runtime axis alone. That is the fail-open direction and the only safe one:
unmeasured is not free, and a watch that cannot see must not be allowed to conclude anything — in
either direction.

## The remedies record

A flaky runner, a stale assertion, a missing `.js` extension and a real defect are the same red, the
same dollars and the same row everywhere else the harness draws one. `remedies` is the record that says
**why** the fleet came back to a pull request (`src/remedies/remedies.ts`, `src/store/remedies.ts`).

**The agent that fixed it writes it.** `report_remedy` ([tool-channel](tool-channel.md)) is called at the end
of a `pr:<n>:ci` or `pr:<n>:comments` dispatch, and the knowledge is at its cheapest exactly then:
that agent read the failing assertion the harness put in its prompt
([pull-requests](pull-requests.md)) and then made the fix. A post-hoc classifier over CI logs would be a
_second_ opinion about a call the first one already made.

**Two axes, because a cause and a preventability are different questions.**

- **`cause`** — what was actually wrong. Two taxonomies, one per kind, in
  `src/remedies/remedies.ts`: a CI failure may be `flake`, `environment`, `inherited`, `stale_test`,
  `missed_gate`, `contract_drift`, `defect` or `other`; a review round may be `missed_requirement`,
  `convention`, `approach`, `scope`, `docs`, `clarity`, `defect` or `other`. They are split rather
  than shared because a review round is never a flake and a red check is never a matter of taste, and
  a taxonomy nobody can hold in mind is one where everything lands on `other`. `defect` and `other`
  appear in both under **one name**: a bug the suite caught and a bug a reviewer caught are the same
  fact about the fleet, and two names for it would split the count that matters most.
- **`guard`** — what would have caught it before the push: `local_check`, `documented`,
  `undocumented`, `unpreventable`, in that order, which is the order of what it costs an operator to
  act on each. This is the axis that answers _how do we get fewer of these_, and it is why the record
  is two enums rather than one.

**The review taxonomy and the guards have a second writer.** A retrospective records its goal's
misses in the same vocabulary — review's causes, all four guards, and the file a miss was about —
when it is written ([repo-lessons](repo-lessons.md#retrospective-misses)). So a change to `CAUSES_BY_KIND.review`
or `GUARD_ORDER` changes what `retro_submit` accepts too. Those misses are not remedies: they are not
an account of a return, carry no cost and are never counted as one.

**The kind, the pull request and the checks are never claimed.** `remedyOrigin` resolves the first
two from the caller's own task origin and refuses every other caller by name; the checks come from
`Task.ciChecks`, which is what the harness dispatched that agent about. A `kind` an agent could
assert is a column reporting whatever each agent took it to mean, and the counts would be worth
nothing.

**`undocumented` names something written down nowhere**, and the guard is where the agent says so —
plainly, for the operator deciding what to write down. The remedy is the **event record** of one return
to a pull request and nothing else: it keeps its counts and its dollars, and nothing is derived from
anything an agent filed beside it.

**Nothing gates on a remedy.** No gate reads the table and no work waits on a row; a pull request
goes green whether or not one was ever filed, and an agent that files none costs the account and
nothing else. There are two readers: the prior-remedy note below, and — **only where an
operator has set `lessons.minGoals`** — the repo-lesson desk ([repo-lessons](repo-lessons.md)), whose
grouping is what puts an agent on drafting a fix to the repository. That last reader acts on `cause`
and `guard`, which are an agent's word rather than the harness's reading, and it is kept safe by three
things rather than by the word being right: a group must span at least two distinct goals before
anything is drafted, the feature is off until an operator turns it on, and the only thing it can
produce is a pull request (or a ticket) a person reviews.

Any count of causes is **derived, never stored**: a pre-summed table would go stale the moment one more
account landed.

### The note a later dispatch carries

`src/remedies/priorRemedies.ts` renders the record back into the prompt of the **next** agent
dispatched for a red or a review ([dispatch](dispatch.md#the-rule-book)), which is the half that
reduces the work rather than merely measuring it. The saving is the one `ciEvidence` already argues
for — **turns, not bytes**: an agent handed "the last three reds on `format:check` were line endings"
goes to the formatter, where an agent handed the check name alone reproduces the whole gate to find
out what a person already found out three times.

It is **evidence, never instruction**, framed by its own header (`src/remedies/priorRemedies.ts`) for this reason: a
wall of assertions read as orders makes every agent worse the moment one goes stale, silently, with
no test able to see it. Every line is attributed to its pull request, ordered newest first, and the
header says out loud that the code in front of the agent is the authority.

Three bounds, and the last is the point. The CI note shows only accounts naming a check that is red
**now** — an account of `knip` is noise on a dispatch about `test`. The review note is not filtered at
all, because there is no review equivalent of a check name and filtering to this pull request would
leave it empty on the first review of every branch. And **what the cap dropped is named**, never
silently cut, exactly as `ciEvidenceNote` names its own: an agent that reads a partial record as a
whole one concludes something from the absence of an entry that was merely trimmed.

The note and the **ask** are separate, and both are appended rather than interpolated
([dispatch](dispatch.md#prompt-templates)). The ask — "call `report_remedy` before you finish" —
renders unconditionally, because the account is the thing being asked for and a fleet with nothing
recorded yet is the fleet that most needs it. One sentence of it is conditional: where `lessons.minGoals`
is on, it says the same miss on several goals is what a later agent drafts a fix to the repository
from ([repo-lessons](repo-lessons.md#the-record-and-the-desk)); with lessons off it says nothing of a feature
that is not running. The `report_remedy` description itself names no feature — it says other features
may act on these accounts. The note renders only when the record says something,
so a deployment with an empty table produces byte-identical prompts to a build without the feature.

### Did a repo lesson work

`buildLessonInsights` reads the `lesson_drafts` rows beside the remedies and counts, for each adopted
lesson, its group's misses per same-kind return dispatch over the 30 days either side of the merge.
The reading is [repo-lessons](repo-lessons.md#did-it-work)'s.

## Which part of the code a review thread was about

Remedies say why the fleet came back. They cannot say **what the reviewer was talking about**, and they
cannot say it at the right grain: a `pr:<n>:comments` dispatch answers every unhandled thread on a
pull request at once and files **one** remedy, so `clarity` on that row means "something in this
round was about naming, comments or structure" and nothing more. The question "how much review time
goes on code comments, and where in the tree" is a count of **threads**, so it is recorded where
threads are answered one at a time — on `reply_to_review` ([tool-channel](tool-channel.md#reply_to_review)).

`pr_thread_labels` is the record. Insights reads it ([insights](insights.md)), and so does the
repo-lesson grouping ([lessons](repo-lessons.md)).

**One row per thread, not per reply.** The fleet may be sent back to a thread several times, and the
count wants that thread once — so the row is keyed `(pr_number, thread_id)` and the last answer
replaces the one before it. How often the fleet came back is a different number and already has a
record: `pr_replies_sent` holds a row per reply that actually left, and the reading joins the two to
say how many threads took more than one round.

**The agent answers two things; the harness works out the rest.** `about_comment` and `changed_code`
are judgements only the answering agent can make, and it makes them having just read the thread and
the code. The **path** is not a judgement — it is on the thread already, put there by both providers
(`src/integrations/github/sourceControl.ts`, `src/integrations/azure/sourceControl.ts`) — so the
harness reads it off the world baseline at record time rather than asking. An agent asked which area
a file is in would answer, and would drift between dispatches.

### The area is derived at read time, never stored

The row stores the **path**; `areasForPath` (`src/review/areas.ts`) turns it into areas when the
reading is built, against the `reviewAreas` rules from config ([configuration](configuration.md)). Stored
labels would freeze a mapping that is certain to be revised — the first time a directory is decided to
belong somewhere other than where the rules put it, every row written before the fix keeps the old
answer and the back-catalogue is unusable. Derived, a corrected rule corrects the whole history.

This is the opposite of the two booleans, which **must** be stored: nothing can recompute a judgement.

**Areas overlap, and null is not an area.** A path may match several rules and is counted under each,
so the rows do not sum to the total — a test for UI code is both, and a single `area` enum would force
a false choice. A thread anchored to **no file** — a comment on the pull request rather than on a line
— is `unanchored` and belongs to nothing; a thread on a file no rule claims is `unplaced`. Folding
either into whichever area is listed first inflates that one with nothing red. Same three-valued
habit as a reach verdict ([environments](environments.md#the-three-verdicts)) and `fleetCanStart`
([validation](validation.md#who-carries-a-step)).

### The denominator is threads the fleet answered

Not review comments left, and the cockpit says so on the panel rather than leaving it to be assumed.
Rule `pr-review-comment` dispatches only for threads that are not `handled`
([pull-requests](pull-requests.md#attribution-is-a-record-never-an-identity)), so a thread the reviewer
resolved themselves, or one the operator answered, never reaches an agent and is counted nowhere
here. A share read as "of all review comments" would be wrong by however much of the review traffic
people settle without the fleet.

### Telling a person from a machine

The thread's **author** is kept for the same reason the denominator is stated: a review bot and a
person leave very different comments, and a single number that merges them answers a question nobody
asked. It is a count beside the others, never a classification of who is worth listening to.

The hard case is not a bot that announces itself — it is **a machine posting as a human**: a service
account on a personal access token, a review bot commenting under an ordinary user. `authorKind`
(`src/review/authors.ts`) answers it from three sources, in this order.

1. **The provider's own word.** A GitHub App posts as `type: "Bot"` and cannot hide it, so
   `GhReviewComment.authorIsBot` carries it onto the thread. Azure DevOps reports nothing here, and
   `undefined` means _it did not say_ rather than _a person_.
2. **The stamp the project declared.** `review.publishedThreadProperty` (with `.role`) is the key a
   project's **own** review tooling marks its threads with in the provider's per-thread property bag,
   and it already exists — the merge gate's `addressed` arm reads it
   ([pull-requests](pull-requests.md#a-thread-the-harness-stamped)). It is the same question asked twice, so
   it is **one predicate**: `threadStamped` in `src/review/prReviewState.ts`, read by both. Two copies
   of the `.role` rule would let one reader count a summary thread the other does not.
3. **The names the repository gave.** `review.machineAuthors` — regular expressions over the login —
   for the poster neither of the first two can see. It sits beside `publishedThreadProperty` in
   `lubbdubb.project.json` for the same reason that one does: which machines comment on a repository
   is a fact about that repository, and a committed file means every clone reads the same list.

**The first two are stored, the third is derived.** A provider's word and a stamp are facts at
observation time and nothing can recompute them, so `recordThreadLabel` folds both into
`author_is_bot` as the reply is made. The name list is config, so it is applied when the reading is
built — same split as the areas, and for the same reason: a list corrected next month corrects the
whole back-catalogue.

**An unlisted author reads as a person, and that is an assumption rather than a finding.** A third
`unknown` bucket was the alternative and is worse: with the stamp and the provider covering the
declared machines, everything left is people plus whatever nobody has named yet, so `unknown` would
swallow every real person and the reading would say nothing until the config was exhaustive. What
keeps it honest instead is that the reading draws **authors by name**: a machine sitting in the People
row is visible to anyone reading the rows, where a single merged total would hide it. The cockpit's
method note says which three sources decided it.

## API errors

A turn the model API refuses — `API Error: …`, most visibly a safeguards flag such as
``Details: `[reasoning_extraction]` `` — is recorded, so how often it happens is a number rather than
a feeling. `StreamJsonSession` checks each `result` event's text (or, without one, the turn's
assistant text) for a line starting `API Error` and emits `apiError` with a **kind** (`safeguards`
when the text says the safeguards flagged it, `other` otherwise), the bracketed **code** from
`Details:`, and the message. `AgentManager` writes one `api_errors` row per refused turn, stamped with
the agent, task, origin and model, and also records it in the error log (`source: 'agent'`) so it shows
up in Faults straight away.

**The count lives in its own table, not the error log,** because the log is the one record an operator
clears, and a frequency that a clear resets is not a frequency. No route reads the table back; a
reading of it divides by the agents started in the same span, since a busy day has more refusals for
no other reason. Nothing gates on a row; the harness's handling of the turn (it stalls like any other
turn with no sentinel) is unchanged.

## The runtime watch

On a long-lived deployment the harness can freeze without failing: a synchronous SQLite read that has
grown with its table holds the event loop, `/health` takes 22 s to answer, and an operator reads it as
a crash because nothing turned red (#1159). `RuntimeHealthWatch` (`src/runtimeHealth.ts`) is the
signal for that. It is built in `buildFoundation`, exposed as `system.runtimeHealth`, and **started
and stopped by `main`** — beside the harness, never by `buildSystem`, so a test's `System` carries no
running timer.

**What it reads.** Two things, folded once per 30 s window on an `unref`'d interval:

- **Event-loop delay** — `perf_hooks.monitorEventLoopDelay` at a 20 ms resolution, a histogram of
  how late each of the sampler's own timers fired. The window closes into an `EventLoopWindow` (mean,
  p50, p99, max, in ms) and the histogram is reset. A delay is measured even while the loop is held:
  the late timer records it when the loop comes back.
- **Slow store reads** — the `SlowReadTally` every memoised `get`/`all` reports to
  ([store](store.md#reads-are-timed)), drained per window: count and longest time per statement,
  keyed on the whole statement with its whitespace collapsed, cut at 200 characters. Not the first line: a store
  statement's first line is often a column list or a `WITH` clause, which names no table and folds two
  different queries into one count.

**When it turns red.** A window is a fault when its **p99 ≥ 1 s or its max ≥ 5 s** — the max because a
single 22 s stall is one sample among ~1,500 and moves no percentile; the p99 because a loop that is
late by a second all window long has no single dramatic stall. A slow read is a fault at **≥ 250 ms**.
Either is an error-log entry with `source: 'runtime'`, which is what puts it in Faults, on stderr and
on the WebSocket like any other failure. The thresholds are `RUNTIME_THRESHOLDS`, not config: they
describe when a Node server is unwell, not a deployment's policy.

**Grouped, so a stuck loop is one entry rather than one a window.** Each key — `event-loop`, or the
statement's key — records at most once per **15 minutes**; occurrences inside that quiet
period are counted, and the next entry says how many it held back. The grouping is in memory, so a
restart may record one more; the error log is the record an operator clears
([above](#the-error-log)), and a fault worth the list is one that comes back after a clear.

**What it shows.** `GET /api/health` ([http-api](http-api.md#get-apihealth)) carries
`RuntimeHealthReading`: the last closed window and the slow statements seen since boot (the 20 most
recent), so a probe that answers can say how close to the line the loop is, and a probe that times out
is the reading itself.

**Why a signal, not a cure.** Moving SQLite off the main thread was considered and rejected: writes
are synchronous by design, which is what keeps the harness race-free
([store](store.md#reads-are-timed)). The reads are being made smaller and the tables retained
instead; this watch is the guard that says when that has not been enough.

**Testing.** Nothing in it depends on real time. `buildSystem` takes `loopDelaySampler` (any object
shaped like the `IntervalHistogram` members it reads) and `timingClock` (the clock reads are timed on,
shared with [the timings below](#where-the-time-goes));
the watch takes a `clock` for its quiet period; and `tick()` is public, so a test closes a window by
calling it rather than by waiting for one (`test/runtimeHealth.test.ts`).

## Where the time goes

The runtime watch says the loop was blocked; it cannot say by what. `TimingLedger`
(`src/runtimeHealth.ts`) holds the two readings that answer the usual question — why the cockpit is
slow — and `GET /api/health` ships them beside the event-loop window:

- **`lastCycle`** — the last cycle that ran: its id, source, total, and every step in the order it
  ran, `{ phase, step, ms }` — the provider read as `read:world` (absent for a
  [local cycle](pulse.md#the-local-cycle), which reads nothing), each pulse pass under its
  phase, then `dispatch:decide` and `dispatch:execute`. The read is a step like any other, so it is
  ranked among `slowestSteps` when it is what the cycle spent its time on. How the steps are marked is [pulse](pulse.md#where-a-cycles-time-goes).
- **`lastWorldCycle`** — the last cycle that read the world, the one with a `read:world` step; null
  until one has. It is kept apart because `lastCycle` is whichever cycle ran last, and a cheap
  `local` cycle — a few milliseconds, triggered by every agent that finishes — would otherwise
  replace the slow world-reading one seconds after it ran, which is exactly the cycle the operator is
  asking about.
- **`slowestSteps`** — the five slowest steps of `lastWorldCycle`, slowest first, or of `lastCycle`
  before any cycle has read the world: the line an operator reads first.
- **`stateBuilds`** — `/api/state`'s build time in two windows of the last 50 requests each:
  `whole` for whole snapshots and `sections` for sectional builds, each `samples`, `lastMs`, `maxMs`,
  `p95Ms` and null until that kind has been asked for. Two windows because the two differ by an order
  of magnitude and the cockpit asks for sections far more often: one window would let the cheap
  sectional builds dilute a slow whole snapshot out of its p95. Only the build is timed — the
  handler's call into `stateSnapshot.ts` — not serialisation or the socket.

**In memory, bounded, and cheap.** Two cycles and a hundred numbers; nothing is written to the store, and a
restart starts the readings over. It is a reading of now, not a history: retention of cycle timings
would be a table and a retention policy, and nothing yet needs one.

**Testing.** `buildSystem` takes `timingClock` — one monotonic clock for store reads, cycle steps and
state builds, `performance.now` otherwise — so a test reads durations off a clock it ticks. Store
reads tick it too, so an end-to-end test asserts whole ticks rather than exact figures; the exact
arithmetic is pinned on a `TimingLedger` built directly (`test/runtimeHealth.test.ts`).

## Live agent output

`agent:output` carries an agent's raw output, chunk by chunk, to the sockets subscribed to that agent
— the open drawer — and to nobody else ([http-api](http-api.md#server-events)). It is **ephemeral**: it
lives in the cockpit's live feed only, so a reload or a drawer opened mid-run starts from the next
chunk. Nothing derives a fleet-wide "last line" from it: a frame per chunk to every socket is the
largest traffic the socket could carry, for a line no surface draws. `note_progress` (see
[tool-channel](tool-channel.md#note_progress)) is the durable, attributed account of what an agent is doing, and
the harness's progress reading the measured one.

## Debug logging

`src/debug.ts` provides `debugEnabled()` and `debugLog(scope, message)`, gated on `LUBBDUBB_DEBUG`.
Scopes in use: `agent` (spawn/resume, including the events dir), `fileEvents` (drains, per-write
classification, plan ingestion, and the hook's own breadcrumbs at teardown), and `mcp` (the socket).

With debug on, `LUBBDUBB_EVENTS_DEBUG` is also exported to agents, so the file-events hook records a
breadcrumb per fire. Empty breadcrumbs when a write clearly happened localise the fault to `--settings`
not taking effect, rather than to draining or classification.
