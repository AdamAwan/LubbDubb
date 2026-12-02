# 18 — Observability

Four durable records answer four different questions, plus one live output stream, one debug channel and
one [runtime watch](#the-runtime-watch) on the harness's own event loop.

Every one of them is about the **fleet**. What the harness asked of a _person_ and what they did
about it is [34](34-usage-metrics.md), which folds these records rather than adding to them — plus
one table of its own, `surface_reach`, for the one signal none of these hold: what an operator
actually looked at.

| Record        | Answers                               | Table                             | Panel        |
| ------------- | ------------------------------------- | --------------------------------- | ------------ |
| Decision log  | What did the harness decide, and why? | `decisions`                       | Decision log |
| Activity feed | What did the _world_ do?              | `world_events`                    | Activity     |
| Error log     | What failed?                          | `error_events`                    | Errors       |
| Usage         | What did it cost?                     | `usage_events` + the `agents` row | Usage chip   |

Cost is asked two ways off that one record: **when** it was spent (the rolling account windows) and
**what it was spent on** (per goal). The second is derived rather than stored — see
[Per-goal spend](#per-goal-spend).

Three operator readings are folded out of those records rather than kept beside them: the
[spend breakdown](#the-spend-breakdown), which asks where the money went, the
[reliability breakdown](#the-reliability-breakdown), which asks what it bought, and the
[throughput breakdown](#the-throughput-breakdown), which asks how much came out. None has a table.

All of that is retrospective. The [burn watch](#the-burn-watch) is the one reading taken while
the money is still being spent — it acts on nothing and files a visible obligation to go and look.

## Invariants

- **Every caught failure is recorded through `errors.record`, whose event is `logged`, never `error`** — an unlistened `error` event throws, and recording a failure must never throw. → [§](#the-error-log) · `test/errorLog.test.ts`
- **The stderr mirror writes one line per entry, flattening the header and indenting `detail`, while the stored entry keeps its exact text** so a newline in an outside value cannot forge a second log line. → [§](#the-stderr-mirror-sanitises-and-only-the-mirror-does) · `test/errorLog.test.ts`
- **A fault report keeps a word only if LubbDubb's own source contains it, keeps only stack frames inside LubbDubb's tree, and is withheld whole when any instance term survives** — an allow-list, never a deny-list, because a scrubber that removes what it recognises sends everything it does not. → [§](#reporting-a-fault-to-lubbdubb) · `test/faultReports.test.ts`
- **Only executed dispatches count as attempts for the re-dispatch cooldown** because a deferred one never ran. → [§](#the-decision-log) · `test/dispatchCooldown.test.ts`
- **The first cycle over a fresh store records only the baseline**, never an "everything is new" flood of world events. → [§](#the-activity-feed) · `test/worldEvents.test.ts`
- **Spend from the two delta tables is added in one place: `sumUsageCostSince` reads both, `listUsageEventsSince` the agents' alone** — a third source added anywhere else is money the cockpit states nowhere. → [§](#two-tables-of-deltas-added-in-one-place) · `test/localRun.test.ts`
- **The cache hit rate is a fraction of `cacheMeasuredInputTokens`, never of total input; rows from before the split are null and left out** or unmeasured runs read as cache misses. → [§](#the-cached-share-is-stored-not-inferred) · `test/spendInsights.test.ts`
- **Per-goal spend is derived, never stored; spend reaching no goal ships as `unattributedCostUsd`, and an unmeasured goal is `null`, never `$0`** so the per-goal figures stay a partition of fleet spend. → [§](#per-goal-spend) · `test/issueSpend.test.ts`
- **An allowance fall contributes zero, and a rise in an interval with no fleet spend is attributed to nobody** — netting a reset against rises reports a fleet that spent almost nothing. → [§](#a-fall-is-a-reset-a-gap-is-not) · `test/allowance.test.ts`
- **The burn watch compares a run with the median of its own rule-and-profile bucket, and a null is never a zero on any axis** — a mean raises its own threshold, and a null read as zero puts every unmeasured run infinitely over. → [§](#three-axes-because-money-alone-cannot-see-a-cheap-runaway) · `test/spendBurn.test.ts`
- **`GET /api/health` carries the last cycle's step timings and the recent `/api/state` build times, held in memory and bounded — the last cycle only, and the last 50 builds.** A slow cockpit otherwise has no reading of whether the time went to a desk, the provider or the snapshot. → [§](#where-the-time-goes) · `test/runtimeHealth.test.ts`
- **The burn watch files one note per run under one title for every axis, and kills nothing** — a title naming the axis files a second notice about one agent. → [§](#the-ceilings-and-why-the-runtime-one-is-on) · `test/spendBurn.test.ts`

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

**One thing does read it back, and it decides nothing.** The pool's digest arm counts the log per
`source` per UTC day into the `byFault` section of the fleet's published digest, so a person opening
the fleet's `digest.md` in the pool repository can see what has been going wrong without a cockpit in
front of them ([28](28-cross-fleet-pool.md#the-faults-section)). It is a reading and never a trigger,
it is never mirrored to any other fleet, and a clear therefore costs it exactly what it costs the
panel — which is why the published table says under itself that a quiet quarter may be a cleared one,
rather than the clear button acquiring a warning about a file somewhere else.

The event is named **`logged`, not `error`**: an unlistened `error` event throws on an EventEmitter,
and recording a failure must never throw.

**A refused dispatch is deliberately not one of these.** `ensure` refusing a lease is a decision the
harness made and audits as such, and the failure mode worth catching is not the refusal but its
_repetition_ — which the queue rail derives from `decisions`
([09](09-execution.md#a-refusal-that-keeps-repeating)). Recording it here instead would put a hundred
rows an hour of one standing fact into the one list whose shape means "something threw once", in the
one record an operator clears. What the log does get is the fleet-wide consequence, once: the
[stalled-fleet watch](04-harness-cycle.md#when-the-fleet-stops-dispatching) writes one entry per
episode of work waiting, room free and nothing started, however many refusals it spans.

### Who records what

| `source`   | Recorded by                                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cycle`    | The harness's cycle `catch` (message + stack); plan-reconciliation fetch and status-comment failures; the plan ref-collision guard; the stuck-cycle watchdog; the [stalled-fleet watch](04-harness-cycle.md#when-the-fleet-stops-dispatching), once per episode. |
| `provider` | Provider snapshot `catch`es, via the optional `errors` in `IntegrationContext`; an Azure request that spent every retry (a recovered one records nothing); GitHub rate-limit notices.                                                                            |
| `agent`    | Spawn failures; terminal `failed` agents (with the exit code and an output tail); worktree removal failures; terminal-runtime warnings; invalid or unreadable `plan.json`; MCP channel/config/frame failures.                                                    |
| `server`   | The Fastify `setErrorHandler` (method, URL, message, stack).                                                                                                                                                                                                     |
| `boot`     | Each agent found orphaned at boot (a crash, not a clean shutdown); a failed restore.                                                                                                                                                                             |
| `runtime`  | The [runtime watch](#the-runtime-watch): a blocked event loop; a slow store read.                                                                                                                                                                                |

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
copy ([17](17-cockpit.md)). Nothing is sent by the harness itself; the operator reads the report and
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
between the source and the rationale ([03](03-world-model.md#worldsnapshot)). The cycle still decides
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
([10](10-agent-runtimes.md#the-questions-a-dead-agent-leaves-behind)).

## The activity feed

`world_events` is the world's counterpart to the decision log: what changed out there, rather than what
the harness chose. Rows are produced by the pure `diffWorlds` and stamped by the store. See
[03](03-world-model.md) for the full event vocabulary and the two rules that shape it (a new object
emits only its appearance; a removal emits nothing).

The very first cycle over a fresh store records **only** the baseline — no diff, no "everything is
new" flood.

## Usage accounting

Two sources that must not be conflated, both off the stream transport.

- **Per-turn spend** — each `result` event's cumulative `total_cost_usd` / `usage` / `num_turns` is
  recorded by `Store.recordAgentUsage`: the cumulative values onto the `agents` row (cache tokens
  folded into input, **and** kept apart beside it — see below), and the cost **delta** as a
  timestamped `usage_events` row.
- **The account's usage windows** — every stream agent's `rate_limit_event` carries them, and they
  land in `account_rate_limits` as one row for the fleet
  ([10](10-agent-runtimes.md#the-account-usage-windows)) **and** in `rate_limit_readings` as a series
  ([14](14-persistence.md#the-accounts-usage-windows-and-their-history)). The chip reads the row; [the
  allowance](#the-allowance) reads the series.

`raw`, the mock runtime, reports neither: it runs no model, so there is nothing to price.

`buildUsage` in the snapshot therefore ships both: `windows.fiveHourCostUsd` and
`windows.sevenDayCostUsd` are `Store.sumUsageCostSince` (available in every mode, because it is
self-computed), and `rateLimits` is `Store.readRateLimits()` — the freshest reading any agent has
reported, or `null`.

**The Usage chip on the top bar draws them**, and it is the only reader either has
([17](17-cockpit.md#the-usage-chip)). It draws **both** windows as percentages — either one parks the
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
`local_run_cost_deltas` rather than `usage_events` ([23](23-local-runs.md#what-it-costs)). Two tables,
because `usage_events.agent_id` is `NOT NULL` and is the **join** the reliability breakdown prices a
pull request's CI through: a local run id in that column would be a row that can never match, dressed
as one that should.

So the addition happens once, in `src/store/store.ts`:

- `sumUsageCostSince` is both tables, because the question it answers — what has this deployment spent
  in this window — has one answer. It is what the gauges draw and what the pets' beats are earned from
  ([22](22-pets.md#the-two-economies)).
- `listCostDeltasSince` is both, merged and dated, for the timeline.
- `listUsageEventsSince` is the **agents' alone**, deliberately, for the one reader that needs to know
  whose.

A third source of spend is added in that method, or it is money the cockpit states nowhere while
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
any published price. That ratio was for a long time the only measure the harness held of how much
cache the fleet was getting; it is a proxy, and it is no longer the reading the panel leads with.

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
incidental: those runs measured a gross figure and nothing about its cache share, so they are left
out of the fraction rather than counted as misses. `buildSpendInsights` therefore ships
`cacheMeasuredInputTokens` — the gross input of the runs the split is summed over — beside the two
figures, and the hit rate is a fraction **of that**, never of `totals.inputTokens`. It is the same
stance `unmeasuredRuns` takes one grain coarser: a figure that is silent about how much of the fleet
it speaks for reads as complete.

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

**Null is not zero.** The mock runtime reports no usage at all ([above](#usage-accounting)), so an
agent that measured nothing contributes no row and no agent count, and a goal worked entirely on it has
`spend: null`. The cockpit draws nothing there rather than `$0.00`, which would describe an unmeasured
goal as a free one. `costUsd` is a **running** total: it climbs while agents work and stops when the
last one ends.

## The window

`src/insights/insightsWindow.ts`. Every reading the Insights page draws is measured over one stretch of time,
chosen by the operator and resolved here — the key comes in on the query string of the three fetched
routes ([16](16-http-api.md#the-fetched-routes)), and the resolution is passed down to every fold under
them.

Before this, each reading picked its own span and none of them lined up: six hours for the production
graph, five and seven days for the spend tiles, a fortnight for the spend timeline, another fortnight
for CI health, eight weeks for the trend — and all-time for the run half of reliability and for the
spend totals. Two figures side by side on one surface described different stretches of the fleet's life,
and nothing said so. A number moving in one panel could not be read against a number in another, which
is what made the whole set feel inert.

Six windows, each with the resolution it is drawn at:

| Key       | Span                    | Timeline     |
| --------- | ----------------------- | ------------ |
| `session` | the account's 5h window | 20, computed |
| `6h`      | 6 hours                 | 12 × 30m     |
| `24h`     | 24 hours                | 24 × 1h      |
| `7d`      | 7 days                  | 28 × 6h      |
| `30d`     | 30 days                 | 30 × 1d      |
| `all`     | unbounded               | 26, computed |

**The bucket count is stated rather than derived** from `span / bucket`, because the two must agree and
a derived count hides the disagreement: a span that is not a whole number of buckets silently draws a
final bar covering less time than the ones beside it — a bar shorter for a reason nothing on the glass
gives.

**`all` is genuinely unbounded**, which is what makes it worth having: it is the reading the panels gave
by default, and folding it into a long fixed span would quietly drop the deployment that has been
running since March. `ResolvedWindow.startMs` is `null` for it and every fold reads that as "no lower
bound" rather than as a date; the store reads take `sinceOrEpoch`, written once so that a route reaching
for `?? new Date(0)` itself cannot spell the same decision differently. A _timeline_ still needs two
ends, so `timelineSpan` takes the earliest datum the caller actually holds and divides what it finds —
the buckets describe the history that exists rather than a span guessed at here, and a harness that
started last Tuesday does not draw twenty-five empty buckets in front of itself.

**"The earliest datum" means the earliest across every population the timeline buckets**, not the
earliest of whichever one is handiest. `buildSpendTrend` folds its closures and its runs together for
this; `buildReliabilityInsights` folds its agents and its `pr_ci` events. Off one of two, the headline
figures — which are counts over the unbounded window — include history the axis beneath them starts
after, so the graph disagrees with the number printed above it on the one window whose entire purpose
is to show everything. Nothing throws and no row is malformed; it only shows when the two populations
have different oldest members, which no fixture stamping everything at one clock ever does.

**A run counts where it ended**, and where it started only while it is still going (`runInstant`). A run
that opened before the window and finished inside it spent its money inside it, and counting it at its
start would leave a nine-hour agent out of the six-hour window it in fact dominated.

**This is the one rule every per-run figure on the page is priced by** — the spend totals and phase rows,
and reliability's run outcomes and `ciCostUsd` alike. A run's whole `costUsd` lands in the window its
`runInstant` falls in. CI cost was once summed from dated `usage_events` instead, so one CI run that
straddled the window's start read $11 on Economics and $1 on Reliability for the same phase, same window,
same page. Only the spend _timeline_ buckets dated deltas, because a bar is a stretch of time rather than
a set of runs; its sum is not the headline total and is not meant to be.

**A run that has not ended is inside every window that ends at `now`** (`runInWindow`), whatever its age
— which is the same sentence read to its conclusion. `runInstant` dates a live run at its start because
the start is the only end it has, and that is right for placing it on a timeline; it is wrong as a cut,
because the money that run is spending is being spent inside every window drawn now. An eight-hour agent
still out, read at its start, fell out of the six-hour window while the top bar's chip showed the money
it had spent — and the Economics tab, short-circuiting on `measuredRuns === 0`, drew "No agent ran in
this window" over a working fleet. A local run is the case that meets this normally: it is held open for
as long as somebody is looking at it ([23](23-local-runs.md#what-it-costs)), so outliving the window is
what it does.

### The session window

`session` is the one window here that is **not measured from `now`**. The other five are spans an
operator picked; this one is a stretch the _account_ is keeping, and the question it exists to answer —
where did the five hours go — is only answerable against the account's own boundaries. A window that
resets in ninety minutes opened three and a half hours ago, and a breakdown of the last five hours is
a breakdown of a different five hours: overlapping, plausible, and not the one the limit is being
applied to.

So it is anchored to the five-hour reset the CLI reports, off `account_rate_limits`
([10](10-agent-runtimes.md#the-account-usage-windows)) — the one datum in this module the harness did
not compute and cannot recompute. `sessionAnchor` is three-valued for
[the reach verdict's reason](24-environments.md#the-three-verdicts): a deployment that has never
reported a window (`unreported` — API-key auth, PTY, no turn taken yet) and one whose last reading has
since expired (`stale`) are different facts, and folded together they become "the last five hours"
wearing the account's name.

**A reading is usable only while the reset it names is still ahead and no further off than a window is
long.** Both halves are one check because both are the same failure: a `resetsAt` in the past means the
window turned over since an agent last took a turn and nothing observed where the new one began; one
further off than five hours cannot be describing a five-hour window at all. Anchoring on either would
open the window at an instant nothing reported, and the split beneath it would be as plausible as it
was wrong.

**Where it cannot anchor, the reading is still given and the _label_ changes.** `Last 5h` rather than
`5h session`, on the control itself as well as in the caption — the rows are still the ones worth
looking at, and a caption alone is not enough to stop a reader taking the window's name off the button
they pressed. `resolveSession` owns that pairing, so the fallback span and the fallback lettering
cannot be applied separately.

**The span is what has elapsed, never the whole five hours.** The unspent part of a window holds
nothing by construction, and drawing it puts empty buckets on the right of every timeline — read as a
fleet that stopped, which is precisely the sentence this page exists to let an operator make correctly.
The elapsed part is cut into twenty buckets with a thirty-minute floor, on `all`'s reasoning at the
other end of the scale: a window that reset four minutes ago is four minutes of history, and twenty
buckets of it is a graph of twelve-second bars.

**The trend's period is a whole window, and its axis ends at the reset.** `ResolvedWindow.period` states
one period and where the last one closes, rather than leaving the trend to derive it from `spanMs`:
for every other key the two are the same number, and for this one they must not be. Derived, the tab
would draw eight bars of whatever fraction of a window the page happened to be opened in — bars whose
width moved with the clock, compared against each other as though it had not. Ending at the reset
rather than at `now` puts each bar on the account's own boundaries, which is the only division of them
the limit was ever applied over.

**The anchor rides on `InsightsWindowView`**, so the page states which of the three cases it drew, when
the window opened, when it resets, and what percentage the account reported _as the fold measured it_.
That last is not the top bar's figure and must not be taken from it: the chip is the freshest reading
whenever it was read, and this is the one the rows underneath were actually anchored on.

**What the limit meters is not what the split measures.** The account's percentage is a quantity
Anthropic does not publish and this harness cannot see; cost is the only dated per-run measure it
holds. The two move together and are not the same thing, and an operator reading `$4.10` beside `86%`
will divide them unless told not to — so the page says so, in the same caption, every time. The
percentage is drawn there anyway for exactly that reason: the comparison is going to be made, and it
is better made against the reading the fold anchored on than against a chip read at some other moment.

**`limits` is a required argument to `resolveWindow`**, not an optional one, though five of the six keys
ignore it. A route that forgot it would still answer `?window=session` — over a rolling five hours,
labelled as the account's, with nothing red. A caller that genuinely has no reading passes `null` and
says so.

`defaultWindow` — the window a reading with no control of its own took — **went with its last caller**,
the Knowledge page's cost figure. That page and the injected block it priced are gone, and every reading left here has a time bar of
its own. A reading that needs one again brings it back rather than reaching for `resolveWindow`
directly: a caller with no time bar quietly acquiring the `session` window is exactly what the required
`limits` argument above exists to stop.

**The window is shipped back on every payload** as `InsightsWindowView`, and the page draws that rather
than the key it asked with. A caption computed in the browser from the key is free to disagree with the
buckets the server actually cut, and the caption is the half a reader would believe.

**The `window` query parameter is declared with the rule, not in the routes.** `InsightsQuery` lives in
`src/insights/insightsWindow.ts` beside the union it validates, for the reason `ShortfallBody` lives with the
shortfall rule: three routes take it and all three must accept exactly the set the cockpit can offer.
The default is applied there too, so a route reached without one answers for the same stretch the page
opens on rather than for whatever that route's author picked.

## The spend breakdown

`buildSpendInsights` (`src/insights/spendInsights.ts`) answers the question a cost figure raises and cannot
hold: **where did it go**. It is served by `GET /api/spend` ([16](16-http-api.md#the-fetched-routes))
and drawn by the Insights page's Economics and Work mix tabs ([17](17-cockpit.md#economics)). Three
splits of one pot of money, plus the coverage caveat:

- **By phase** — `deliberation` (`:plan`, `:appraisal`), `build` (the pickup root, every `:part:`, and
  `:validate-local-fix:` — an agent writing and pushing code, whatever prompted it),
  `ci` (`pr:<n>:ci`, `pr:<n>:ci-gate`), `landing` (every other `pr:*`), `evidence` (`:assess`,
  `:retro`, `:validate:`, `:validate-failure:`, `:validate-local:`), `local` (a local run — the
  environment itself, where the validation driving it is the `evidence` beside it), `obstacle` (`obstacle:<id>` — a repair the retired obstacle board
  dispatched; nothing spends here now, and the phase stays so that spend already recorded still reads
  as what it was, [05](05-dispatcher.md#the-rule-book)), `job` (`job:*`) and `other`. A partition: they sum to
  the fleet total. The issue-subtree phases are `issueOriginRole`'s vocabulary rather than a second one, so **a
  new origin suffix is classified in exactly one place** — an unrecognised suffix surfaces as `other`
  rather than being folded into whichever neighbour looked closest. `local` is the one phase that is
  **not** read off an origin ref, and `phaseOf` is not asked about it: a local run carries the goal's
  own ref, which is the one shape that would classify as `build`.
- **By goal** — `rollUpIssueSpend`'s own per-issue totals, ranked, with the phase split inside each
  row and `unattributedCostUsd` as the last row rather than a footnote.
- **Over time** — rolling buckets over `usage_events` at [the window](#the-window)'s own resolution.
  Rolling rather than calendar buckets: a calendar day needs a timezone the harness has no opinion
  about, and the last bucket is therefore "up to now" — still filling, which is why the page draws it
  hollow.
- **By task type** and **by failing check** — `rollUpTaskTypes` and `rollUpChecks`
  (`src/insights/taskTypeSpend.ts`), the grain below `phases`. See below.
- **`landed` and `lostCostUsd`** — the two figures the Economics headline's ratio needs beside the
  total: pull requests merged inside the window, and what the runs that failed or crashed inside it
  cost. They ride on **this** payload rather than being fetched from the reliability one because
  "$26 of $118 never landed" is one sentence, and fetching its two halves from two routes is how they
  end up describing two windows. `lostCostUsd` counts `failed` and `crashed` only: a killed run is a
  steer, and counting an operator's own change of mind as waste makes every steered fleet look broken.

**The window is applied once, at the top of the fold**, and everything below reads the list it
produces. Applying it per split would put the same filter in five places for four of them to get subtly
different — and the way that shows up is a phase table whose costs do not add to the total beside it.

### By task type, and by check

A phase is the coarsest useful grain and stops one question short of the operator's: not "what does
landing cost" but **"what is `dotnet test` costing me, and what are review comments costing me"**.
Two rollups answer it, both keyed on columns the dispatcher writes at dispatch time:

- **`Task.rule`** — the `DISPATCH_RULES` id that proposed the task. A partition of every measured
  **agent** run (each has one rule, or `null`, which is a row and not a silence), so review comments
  get a figure of their own that no phase can give them. Labels come from the registry, never
  restated. Nothing dispatched a local run, so it can hold none — and the panel states that remainder
  under the table rather than letting a rule-keyed partition read as the whole of the money.
- **`Task.ciChecks`** — the checks a CI dispatch was sent to answer, as the provider names them.

**`decisions.rule` already recorded the same id and could not be used.** A decision row has no link
to the task it created, so it can say a rule fired and never what that firing cost. The column on
`tasks` is what closes that gap.

**A check's cost is a share, not a receipt.** One agent is dispatched for every red check on a PR at
once, and nothing in the harness records which of them it actually spent its turns on — so a run's
cost is **split evenly** across the checks it named. That keeps the rows a partition of
`attributedCostUsd`; charging each check the whole run would read better per row and add up to more
money than the fleet spent. `soleRuns` is shipped per check so a row that never shared can be told
from one that always did. CI money on runs that named no check is `unnamedCostUsd` — a remainder,
never dropped, for `unattributedCostUsd`'s reason exactly.

**The read path never parses a dispatch reason.** `ciDispatchReason` names the failing checks in
prose too, and reading that back is the defect `ciStatusOf`'s one-matcher rule exists to prevent: a
reader that re-derives a format reports zero, silently, the first time the wording changes — and a
spend table quietly reading `$0.00` is worse than a missing one. It is parsed **once**, by
`backfillTaskDispatchKind` at boot, to seed the runs that predate the columns. There, the risk is
bounded and visible: a sentence it does not recognise leaves the row null and lands in
`unnamedCostUsd`, which the panel states. The backfill only ever fills nulls, so it is idempotent and
cannot overwrite what the dispatcher recorded properly; the `rule` half of it is structural (each of
the four PR origins is minted by exactly one rule) rather than parsed at all.

**One attribution, not two.** The goal totals are the roll-up's, taken whole, and the phase split
rides on the `attribution` map it returns rather than on a second walk of the work graph. The panel
and the goal card state the same goal's cost inches apart in the cockpit, and a second lineage walk
would be a second opinion about which goal a pull request belongs to — free to disagree, silently, on
exactly the origin shapes the two readings classify differently. That is the sharp edge here: **a
change to how spend finds its goal belongs in `rollUpIssueSpend` and nowhere else.**

**Derived, never stored,** for per-goal spend's reason exactly. **Fetched, never polled**, for the
work graph's: it reads every agent the harness has ever run, and `/api/state` comes round every
couple of seconds for every open cockpit. What the _indicators_ need is already on the snapshot.

**`ci` and `landing` are separate from `build`** although all three are work on the same code,
because they fail differently and an operator acts on the difference: build is what a goal cost to
write, and the other two are what it cost to get through. A goal whose CI dwarfs its build is a flaky
pipeline, not an expensive goal.

**`ci` is split out of `landing` because it is the one an operator can act on alone.** Answering
review comments is the cost of being reviewed and a fleet cannot decline it; re-running failing
checks is the cost of a broken suite, which is a bug with a price — folded together the two are one
number that cannot say which it is. `pr:<n>:ci-gate` (checks waiting on an action rather than
failing) counts as `ci` too: same pipeline, same money, and a phase per dispatch state would rank
states instead of causes.

**`landing` is the remainder of `pr:*`, not a list of suffixes.** `merge`, `mergeable`, `comments`,
`comment:<id>`, `reply` and the bare `pr:<n>` all fall to it, and so does a concern nobody has
invented yet. Only `ci` is matched by name, because only `ci` is being lifted out — **a new pull
request concern must not need a change in `phaseOf` to be counted at all.** That is the opposite
stance to the issue subtree, and deliberately: there, an unnamed suffix means a _role_ nobody
decided, which is worth surfacing as `other`; here it means one more thing a pull request needed
before it landed, which is exactly what `landing` is.

**Unmeasured runs are counted, once.** A run that reported nothing appears in no figure on the panel
— the same silence the roll-up keeps — and `totals.unmeasuredRuns` is shipped beside the totals so
the panel can say how much of the fleet it is speaking for. Without it, a fleet run entirely on the
mock runtime draws a complete-looking breakdown of nothing.

**The goal rows are their own fold.** `buildSpendGoals` produces the ranked per-issue rows, the phase
split inside each and the `attribution` map behind both; `buildSpendInsights` calls it and so does
the trend below. Its own function because two readings want the goals and only one of them wants a
run ranking and a check table — and because the alternative, a second roll-up in the trend module, is
the second opinion this section spends four paragraphs refusing to have.

**A goal is named from the world, then from the run record.** The world baseline is the tracker's
_open_ set, so every goal that has closed, been retired or been dismissed is missing from it — while
the money the fleet spent under it stays on the table forever. `buildSpendGoals` therefore takes
`runs` as well as `issues`: a live issue's title wins, because it is the current one, and a goal the
world has forgotten is named from the run record the harness minted while it _was_ live
([03](03-world-model.md)), which is never rewritten. `title` stays nullable and the panel still has a
fallback, but it now means one thing only — a goal older than the run record itself.

## The spend trend

`buildSpendTrend` (`src/insights/spendTrend.ts`) answers the question the breakdown cannot, being a single
stretch: **is what I did working**. It is served by `GET /api/spend/trend`
([16](16-http-api.md#the-fetched-routes)) and drawn by the Insights page's Trend tab
([17](17-cockpit.md#the-trend-tab)). Eight buckets, three readings, one shared axis.

**A bucket is one window, and there are eight of them.** The axis is the last eight windows _of the
length the operator picked_ (`trendSpan`) — `7d` gives eight weeks, `24h` gives eight days — which is
what keeps one control meaningful on the one tab that is inherently about change. It has a second
payoff: the comparison a headline draws against "the previous window" is literally the last two bars
here, rather than a second notion of "before" for a reader to reconcile. The route's `since` therefore
comes from `trendSince` rather than the window's own, which would fetch a single period and draw seven
empty bars.

**Cost over time is not the answer, which is why this is not a token timeline.** A fleet's bill falls
when it is idle exactly as readily as when it is efficient, so a total per day says nothing about
whether an optimisation worked. Every reading here is therefore a **rate over a unit of delivered
work**.

**The unit is a goal that closed, never a run.** Every per-run rate the harness could report is
gameable for free: split the same work across twice as many smaller agents and input-per-run halves
while nothing whatever improves. A closed goal cannot be subdivided by a dispatch change. It is the
more awkward denominator — goals differ in size — so the **whole cohort's costs are shipped**
(`SpendTrendBucket.costs`) rather than only the median, and the panel draws the spread as points. A
median with no spread beside it lets a week that happened to close three small goals read as
progress.

**A goal lands in the week it closed and carries spend from whenever that spend happened.** The last
closure per goal, so a goal that came back and landed again counts once and in the week it finally
landed.

**Closures come from the ticket mirror, not from `world_events`.** `Store.listTicketsClosedSince`
([14](14-persistence.md#the-ticket-mirror)) returns the `tracker_items` rows in the closed state whose
`changed_at` falls inside the window. The obvious source — the `issue_closed` world event — is the one
that has nothing in it on a real deployment: `diffWorlds` emits that event only for an `open → closed`
transition seen **in place**, and both real issue providers snapshot the tracker's open set
(`listOpenWorkItems`, `listOpenIssues`), so a closed item simply leaves `next.issues` and the
transition is never evaluated. `FakeIssuesIntegration` keeps closed issues in its world, which is why
the suite was the only place the cohort ever filled. The mirror is fed by
`listTicketHistory`, which asks by last-changed and returns both states, so the closures are already
there on every existing database — no migration, and nothing to wait a sweep for.

**`changed_at` is a last-modified, not a close date, and that is the trade.** The tracker gives no
close timestamp to mirror and inventing a column would only date closures from the day it shipped, so
a closed item edited afterwards drifts to a later week. A cohort a few items out of place is what this
is measured against — the alternative on every real deployment is no trend at all.

`issue_closed` still exists and is still read elsewhere — the [activity feed](#the-activity-feed) and
anything else that consumes the world's event kinds ([03](03-world-model.md)). Nothing in the trend
depends on it.

### Cohort and period are different weeks

Two kinds of reading share the axis and the difference is stated on every field, because the shared
axis actively invites comparing them:

- **Cohort** — a property of the goals that closed that week, counting spend from wherever it
  happened: `medianCostUsd`, `medianInputTokens`, `costs`, `byPhase`, `reopened`.
- **Period** — what was observed inside the week itself: `settled`, `completed`, `lostCostUsd`,
  `reds`.

**CI reds are a period reading on purpose.** Attributing a red to the goal it eventually belonged to
would need every red inside every goal's lead time, which reaches back further than any window this
module can ask for — and would silently under-report exactly the early weeks it has no history for.
`redsPerGoal` is reds observed that week over goals delivered that week: a rate of pipeline noise
against delivered work, needing no lineage walk.

### Absolutes ride with every share

`byPhase` is **dollars per goal**, not a share, and `SpendTrendPhaseShift` ships both. This is the
reading the whole tab exists for: a fleet that plans more in order to review less shows a rising
deliberation _share_ and a falling deliberation _cost_, and a share column on its own reports that
as a regression. A share is only ever drawn next to the absolute it is a share of.

### What is withheld, and why

**The current week is partial and is dropped from the comparison.** Goals are still closing into it,
so every cohort figure on it is an under-count by construction; folding it into the recent half is
exactly the shape that makes a fleet look like it improved on the day it was read. The panel draws
that bucket hollow.

**`comparison` is null below two complete weeks a side.** A comparison drawn off one week of goals is
noise with a percentage sign on it, and withholding it from the payload is the only way the panel can
be made not to draw it. The weeks counted are the ones that **closed a goal**, not the buckets on the
axis: `trendSpan` returns a fixed eight buckets whatever the data, so a count of buckets is a
condition with one answer and withholds nothing — which is how "$20, was $10, +100%" off one goal a
side reached the headline tile.

**Goals that closed with no measured spend are counted apart** (`goalsUnmeasured`) and appear in no
figure, for `totals.unmeasuredRuns`' reason exactly.

**Reopened goals are read from the world, not from an event.** `diffWorlds` has no `closed → open`
transition to emit, so a goal that came back is only visible as one that closed inside the window and
is nonetheless open in the baseline. It is the one reading here that can contradict the other two: a
fleet that got cheaper by closing goals it had not finished looks like progress on every other chart
in the tab.

**Derived, never stored** — and, unlike a token timeline, **it works on every database from before it
was written.** `usage_events` dates dollars and has never dated tokens, so a per-day token trend
would start empty on the day it shipped; a goal's tokens come off the `agents` rows and are as old as
the goal. That is a large part of the argument for cohorting goals rather than bucketing tokens.

**Fetched on the tab's first visit**, not with the breakdown: it reads two months of world events and
the closed end of the ticket mirror on top of the same all-time agent walk, and a tab an operator
never opens should cost nothing.

## How a description stood

`GET /api/insights/descriptions` folds every
description a desktop session checked, under two rules:

- **Never keyed by author.** The aggregate is keyed by goal, and scoring people is out of scope. A
  description accuracy keyed by person is a performance metric on an engineer, which is a different
  product from this one.
- **Never a bare percentage.** Below `DESCRIPTION_AGGREGATE_THRESHOLD` — ten checked descriptions,
  fixed — the counts are withheld and the n stands in their place. A rate over four descriptions is
  noise wearing a percentage. The threshold was `predictionAggregateMinGoals`, borrowed from the
  prediction aggregate; it became a constant when predictions were removed, since one table's bar is
  no reason to keep a config key.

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
things a check is _not_ keyed by. → [07](07-pull-requests.md#a-check-is-findings-not-four-answers)

## The allowance

`src/insights/allowanceInsights.ts`, `GET /api/allowance`, the Insights page's Allowance tab
([17](17-cockpit.md#allowance)). The chip says how much of the five hours is gone and can say nothing
else, because `account_rate_limits` keeps one row and overwrites it on every turn. This is the series
behind that number, drawn four ways: the percentage over the window with the agent runs beneath it,
the same rise apportioned to the goals that spent it, the weekly burn-down, and allowance per landed
change.

**A percentage is apportioned, never measured, and the two words are not interchangeable.** A goal's
_cost_ is measured — every dollar has an agent's name on it. The account's percentage has no name on
it at all: it is one global counter moved by every agent at once and by the operator's own Claude Code
on the same credential, and no event says which turn moved it. Every per-goal figure on this reading
is therefore a share, and the surfaces that draw it say so. A tab that printed an apportioned
percentage in the same voice as a measured dollar would be the one misreading this whole reading can
cause.

### Attribution is per interval, never per window

The rise is taken between **consecutive readings**, so the unit of attribution is the few minutes
between two turns rather than the whole span. Each interval's rise is split between the goals whose
agents reported cost inside _that_ interval, by their share of it.

Per window instead — one division of the total by each goal's share of the window's spend — is the
obvious shape and is wrong twice. It absorbs a model-mix shift silently, because the points-per-dollar
rate is not constant across a window in which the fleet changed what it was running. And it charges a
goal that ran for ten minutes of a five-hour window for the other four hours and fifty, in exact
proportion to its spend, which is a number that looks entirely reasonable and describes nothing.

### An interval with no fleet spend attributes nothing

If nothing measured went out inside an interval, the whole of its rise is unattributed. That is the
operator's own session on the same account, or an agent the harness cannot see, and it is carried as
`unattributedPoints` rather than divided among whichever goals happen to be in the window — the same
decision `unattributedCostUsd` makes about the same kind of remainder
([the spend breakdown](#the-spend-breakdown)).

A local run's money is in the interval's **denominator** and never in a goal's share: it moved the
account, so leaving it out would inflate the goals around it, but its dated deltas carry no run id
([14](14-persistence.md)) so it can name no goal. Its share lands in the residual.

`pointsPerUsd` — the window's rise over its measured spend — is shipped beside the split because it is
the calibration the split rests on and is worth reading on its own: it moves with the model mix, and a
figure that drifts is telling an operator that something outside the fleet is eating the account.

### A fall is a reset; a gap is not

The five-hour window refills four or five times a day, and a refill is a **fall** in the percentage. A
delta taken blind nets those falls against the rises and reports a fleet that spent almost nothing —
the most plausible-looking wrong number this fold can produce. Every fall therefore contributes zero
and the window's total is the sum of its segments, which is what "spent in this window" means when the
allowance refilled inside it.

A **gap** is the opposite case and is treated the opposite way. A reading arrives only when an agent
takes a turn, so an idle fleet produces none while the real window keeps moving. The rise across such
a gap is _counted_ — it happened — and attributes to nobody, which is exactly how the operator's own
session shows up. What the gap changes is the drawing: `afterGap` tells the cockpit not to join two
readings an hour apart with a line claiming to know what happened between them.

### The burn-down is always about the week

The projection answers whether the current pace reaches the weekly limit before the limit resets, and
it is built over the seven-day window whatever span the page is on — an operator who cuts the cap
because of it cuts it for the week, not for the afternoon. Its rate is fitted over the last two days
rather than the whole seven, and **from the most recent reset onwards** where there is one: a quiet
Monday folded into the average is how a fleet that has been flat out since Thursday reports days of
headroom it does not have, and a fit taken across a refill averages a spent allowance against a fresh
one.

A flat or falling fit names no exhaustion at all. A rate of nearly zero arriving in four hundred hours
is a date that is worse than no date: it renders, and it is read. `fittedFrom` ships with the verdict
so the cockpit can say how few readings it is standing on.

## The burn watch

Every reading above is a post-mortem, read by an operator who went looking. `burnPass`
(`src/insights/spendBurn.ts`) is the one cost reading taken **while the money is still being spent**:
`recordAgentUsage` folds a cumulative report onto the `agents` row on every `result` event, so
`Agent.costUsd` climbs turn by turn, and a run that is going to cost forty dollars is answerable long
before it settles.

`SpendBurnDesk` runs it once a pulse from `Harness.runCycle`, beside the other bookkeeping desks and
deliberately not in the dispatcher: it staffs nobody, holds nothing, and no rule reads what it
writes. It is handed the cycle's own `agents` and `tasks` rather than taking its own reads, so the
pulse walks those two tables once. Configured by `spendBurn` ([02](02-configuration.md#spendburn)).

### Three axes, because money alone cannot see a cheap runaway

The watch reads **spend, steps and runtime**, in that fixed order, and a run trips it on the first
axis that is past. They are three readings of one question — is this run going far beyond what this
work takes — and each covers a blind spot in the others:

- **Spend** is `Agent.costUsd`, folded on from each `result` event.
- **Steps** is `Agent.steps`, one per `activity` event: the runtime's own statement that the agent
  did something ([10](10-agent-runtimes.md#the-session-contract)).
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
threshold until nothing could trip it. `rollUpTaskTypes`' `perRunUsd` is a mean and is deliberately
not reused here; it answers "what does this cost me", which is a different question and wants every
run in it.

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
with 37 dispatch rules crossed with profiles, most buckets never reach `minimumRuns`, so a deployment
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
than to kill it ([10](10-agent-runtimes.md#lifting-a-run-mid-flight)), and a notice that makes them
go and work out which profile is next has spent the attention it just asked for. The cockpit draws
the same judgement as a button on the row ([17](17-cockpit.md#needs-you)).

**It files a note and kills nothing.** An expensive run is not a wrong run, and this module cannot
tell the two apart — a bucket mixes a one-line fix with a goal that touches nine files. Killing on a
threshold would eventually kill work that was going to land. Lifting on one would be worse: it throws
away the work in flight and spends more money to redo it. The verdict is a `burn` human task
([13](13-jobs-and-tickets.md#human-tasks)): visible, holding nothing, and answered the same two ways
a bench row is. What the operator lacked was not the stop button but the prompt to go and look.

**The title carries no figure and the detail carries all of them.** The same dedup that forces one
title also refreshes the detail in place, which is what makes the figure an operator reads the one
that is true _now_ rather than the one that tripped the watch.

**It settles itself**, for the close-out sweep's reason — the run it names is a thing it watches every
pulse — with a resolution naming what the run finally cost, how long it ran and how it ended. A notice
the operator already settled is not re-filed while the run continues. Turning the watch off files
nothing and **still settles what is standing**, or a row about a run that ended last Tuesday would
have no way left to close.

**The mock runtime reports no usage and counts no steps** ([above](#usage-accounting)), so only the
runtime axis can see a `raw` run at all. That is the fail-open direction and the only safe one:
unmeasured is not free, and a watch that cannot see must not be allowed to conclude anything — in
either direction.

## The reliability breakdown

`buildReliabilityInsights` (`src/insights/reliabilityInsights.ts`) answers the question the spend breakdown
stops one short of: the money bought _something_, and **did it work**. It is served by
`GET /api/reliability` ([16](16-http-api.md#the-fetched-routes)) and drawn by the Insights page's
Reliability tab ([17](17-cockpit.md#reliability)). Two halves, and they are the two halves of one
funnel:

- **Run outcomes**, over the window. Every agent the harness settled inside it, split by how it ended (`done`,
  `failed`, `crashed`, `killed`, `interrupted`) and by the **spend panel's own phases** — the same
  `phaseOf` classifier, imported rather than re-written, so a row here and a row there are about the
  same set of runs. Plus what the faults cost, the median run length per phase, and the origins the
  harness went round more than once.
- **CI health**, over the same window. Transitions into failing and into passing, the red rate over
  them, how long a pull request stays red, which pull requests went red repeatedly, and what the `ci`
  and `landing` phases each cost inside the same window — fleet-wide as `ciCostUsd`, and **per pull
  request** as `CiSubject.costUsd`, so a count of reds and the money it took to answer them sit in
  one row.

**The two windows differ on purpose.** A completion rate is a property of the harness and wants every
run it has ever done behind it. A red rate is a property of a pipeline _as it stands_, and folding in
a suite that was fixed a month ago describes a repository that no longer exists. `windowDays` is
shipped so the panel states the window rather than assuming it.

**Faults and stops are different counts.** `killed` and `interrupted` are an operator's decision, and
a fleet someone steers is not an unreliable one — only `failed` and `crashed` count against
`completionRate`. Stopped runs still carry their cost, because money spent on a run someone stopped
is money spent.

**Live runs are in no rate.** An unfinished run has no outcome, so `settled` is the denominator
everywhere and `live` is reported beside it. A rate that folded live runs in would fall every time
the fleet got busy.

**Cost per red is per verdict, not per fix.** `CiSubject.costUsd` over `reds` is what the panel
draws, and one CI agent often answers several reds at once — a pull request that went red four times
and was fixed once divides the same money four ways. It prices the pipeline breaking, not a repair.
Both figures are whole agent rows, windowed by [the window's one rule](#the-window), so
`ciCostUsd` is always the spend panel's `ci` phase row for the same window. A CI run
whose pull request reported no verdict inside the window reaches `ciCostUsd` and no row: **the total
is over the fleet, the rows are a ranking**, the same stance every other table here takes about its
cap.

**A red is a CI verdict, not a pull request.** One pull request that failed nine times is nine reds;
`prsAffected`/`prsObserved` is the other reading and both are shipped. `pending` and `unknown` are not
verdicts and count as neither — crucially, a rerun passing through `pending` on its way back to green
does **not** end the red span, or every retry would read as an instant recovery. A red with no green
after it is still red _now_, so its span runs to the read rather than to its last event: otherwise the
pull request nobody has fixed shows the least red time on the board.

**Two classifiers, both borrowed.** Phases come from `spendInsights.phaseOf` and CI statuses from
`worldDiff.ciStatusOf`; neither is re-derived here. `ciStatusOf` is the sharp edge — `world_events`
stores a kind, a ref and a _sentence_, so the status a transition carried survives only inside that
sentence. **The matcher that writes it and the matcher that reads it are the same regexp in the same
module**, for the sentinel scanner's reason: a reader that re-derived the format for itself would report
zero failures, silently, the first time the wording changed.

**One fold behind the headline counts.** `tallyRunOutcomes` is exported and called twice — by
`buildStateSnapshot`, which puts `runOutcomes` on `/api/state`, and by this module, which spreads it as
the tab's headline counts over the windowed run list. Two counts of one population written a hundred
lines apart is the disagreement this reading is least able to survive, and agreement by construction is
the only kind that holds.

**Both halves take the window, and that is the change.** The run half used to be all-time and the CI
half a rolling fortnight, so a completion rate and a red rate sat side by side describing two different
stretches of the fleet's life with nothing on the glass saying so. The cut is made **once**, at the
door of `buildReliabilityInsights`, and every fold under it reads the list that produces: applying it
per fold would put the same filter in four places for three of them to get subtly different.
→ [the window](#the-window)

**Derived, never stored,** and **fetched, never polled**, for the spend breakdown's reasons exactly.
Everything it folds — the `agents` rows, `usage_events`, and the `pr_ci` rows of `world_events` — is
already durable, already dated, and pruned by nothing.

**The CI read is ordered, and the order is load-bearing.** `listWorldEventsOfKindsSince` returns
**oldest first**, unlike its two neighbours in `WorldStore`, because the fold pairs each failing with
the _next_ passing. A descending read pairs every red with the green that preceded it and reports the
flakiest pipeline in the repository as recovering instantly.

## The throughput breakdown

The spend breakdown asks where the money went and the reliability breakdown asks whether the runs it
bought worked. Neither answers the question an operator asks first about a fortnight: **how much came
out** — how many pull requests opened and merged, how much review the fleet drew and answered, how
many issues opened and closed. `buildThroughputInsights` (`src/insights/throughputInsights.ts`) is that
reading, served by `GET /api/throughput` ([16](16-http-api.md#the-fetched-routes)) and drawn by the
Insights page's Throughput tab ([17](17-cockpit.md#throughput)).

**It is a fold and adds no measurement.** Every count comes from
[the activity feed](#the-activity-feed) — the `world_events` rows `diffWorlds` already writes — plus
`pr_replies_sent`, the record [07](07-pull-requests.md#attribution-is-a-record-never-an-identity)
keeps of the replies that actually left through the sink. Those rows were already durable, already dated and pruned by
nothing, and the only fold that had ever asked them a question read `pr_ci` alone; this reading is the
rest of the feed being asked one rather than scrolled.

### The vocabulary is a measure, and the kinds are declared once

`ThroughputMeasure` is eight named measures, and `THROUGHPUT_EVENT_KINDS` is the list the route hands
`listWorldEventsOfKindsSince`. **The two are one declaration in one module**, so a `WorldEventKind`
added to the feed is either given a measure or deliberately not counted — rather than silently
excluded by a `SELECT` in a route that nobody thinks to revisit. `pr_mergeable` and `issue_linked`
are the two the fold deliberately holds no measure for: neither says anything came out.

### Counts, never money

The reading holds no dollars at all, and that is the point. `landed` already lives on the spend
payload beside the total it is a ratio of ([the spend breakdown](#the-spend-breakdown)), and a second
count of merges here with a cost column beside it would be a second opinion about a figure already
measured — the failure this repo keeps writing paragraphs about. What a fortnight of work cost is one
tab over; what it produced is this one.

### The merge rate's denominator is what settled

`mergeRate` is `merged / (merged + abandoned)` over the window — **not** merges over openings. The two
are different populations: a window that opens mid-flight sees merges of pull requests opened before
it, so a rate over openings can exceed one, and one that closes mid-flight sees openings that have
not settled yet, so the same rate reads as failure. This is the reliability breakdown's stance about
`settled` exactly, and `opened` is shipped beside the rate rather than under it.

### Time to merge is paired inside the window, and says how many pairs it had

`medianToMergeMs` pairs each `pr_opened` with the **next** `pr_merged` for the same ref, which is the
CI fold's technique and depends on the same ordering: `listWorldEventsOfKindsSince` returns oldest
first, and a descending read would pair every opening with a merge that preceded it. A pull request
opened before the window contributes its merge and no span, so `paired` is shipped — a median over
two pairs and a median over two hundred are not the same claim, and the panel states which it drew.

### One row is the fleet's, and the rest are the world's

`reply-sent` is read from `pr_replies_sent`: one row per reply that actually left through the sink,
which is the only measure here the harness can vouch for as its own. **Every other row counts what
the world did, whoever did it** — a person's pull request, a person's review comment and a person's
closed issue are all in these totals, because `world_events` records the repository rather than the
fleet. The tab says so under the figures, and the totals table marks the one row that is different.
Splitting the rest by author would need an attribution the feed does not carry, and inventing one
here — guessing from a branch name, from `config.userId` — is the identity-versus-record mistake
[07](07-pull-requests.md#attribution-is-a-record-never-an-identity) exists to prevent.

**`replyRate` is replies over comments, and is not a handled rate.** The fleet answers a great deal of
review by pushing a commit rather than by replying, so a rate below one is not a backlog: what has
been _dealt with_ is `PrComment.handled`, which rule `pr-review-comment` reads and this reading does
not touch.

### An opening is an appearance

`pr_opened` and `issue_opened` fire when an object first appears in the world model, which is not
always when it was created: one that enters the watched set later — relabelled, or the watch widened —
reads as opened on the cycle that first saw it. The baseline rule spares the common case (a fresh
store records the baseline and no diff, so a first cycle is not a flood), and the panel states the
rest.

**Derived, never stored,** and **fetched, never polled**, for the spend breakdown's reasons exactly.
The window is applied **once**, at the door of the fold, and everything under it reads the list that
produces. Its per-day rates divide by the window's own span — and by `now` minus the oldest row it
holds when the window is `all`, which has no span of its own.

**The pool carries the same measures per UTC day**, folded by the digest arm rather than re-measured.
What it may _sum_ is narrower than what it carries: a slice the provider filtered to this operator is
this fleet's alone, and an unfiltered one — GitHub's issue sweep, or any fleet with `ownWorkOnly` off —
is the repository's, which every fleet watching it also reports.
→ [28](28-cross-fleet-pool.md#the-throughput-section), [15](15-integrations.md#what-a-snapshot-is-scoped-to)

## Causes: why the fleet came back

The reliability breakdown counts reds and prices them. It cannot say **why** any of them happened,
and a flaky runner, a stale assertion, a missing `.js` extension and a real defect are the same red,
the same dollars and the same row everywhere else the harness draws one. `remedies` is the record
that closes that, and `buildRemedyInsights` (`src/insights/remedyInsights.ts`) is its reading — the Insights
page's Causes tab, on the same payload and over the same window ([17](17-cockpit.md#causes)).

**The agent that fixed it writes it.** `report_remedy` ([11](11-mcp-tools.md)) is called at the end
of a `pr:<n>:ci` or `pr:<n>:comments` dispatch, and the knowledge is at its cheapest exactly then:
that agent read the failing assertion the harness put in its prompt
([07](07-pull-requests.md)) and then made the fix. A post-hoc classifier over CI logs would be a
_second_ opinion about a call the first one already made — the arrangement the phase and CI-status
classifiers above are both refused, and for the same reason.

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
when it is written ([41](41-repo-lessons.md#retrospective-misses)). So a change to `CAUSES_BY_KIND.review`
or `GUARD_ORDER` changes what `retro_submit` accepts too. Those misses are not remedies: they are not
an account of a return, carry no cost and are never summed into `accounts`; the Causes tab draws them
in a section of their own, **From retrospectives** (`RemedyInsights.retros`).

**The kind, the pull request and the checks are never claimed.** `remedyOrigin` resolves the first
two from the caller's own task origin and refuses every other caller by name; the checks come from
`Task.ciChecks`, which is what the harness dispatched that agent about. A `kind` an agent could
assert is a column reporting whatever each agent took it to mean, and the counts would be worth
nothing.

**`undocumented` names something written down nowhere**, and the guard is where the agent says so —
plainly, for the operator who reads the reliability page to decide what to write down. The remedy used
to carry a `claim` field of its own, and later pointed the agent at a separate intake beside it; both
are gone. The remedy is the **event record** of one return to a pull request and nothing else.

**The remedy row is the account of an event, and only that.** It keeps its counts and its dollars, and
nothing on this page is derived from anything an agent filed beside it.

**An account is not a red, and not a run.** One agent that settled four reds in one dispatch files
one row; a pull request that went red four times over four days collects four. So `accounts` is never
comparable to `CiHealth.reds`, and the panel never subtracts one from the other —
`RemedyInsights.unaccounted` is the honest form of that question and counts **dispatches** with no
account at all, which is the thing an operator can chase. It is drawn with the total rather than in a
footnote, because every share in the section is a share of what was _reported_.

It is counted **by membership, never by subtracting two counts.** The two populations are windowed on
different dates — a dispatch is in the window on its `createdAt`, an account on the date it was filed —
so a dispatch made just before the boundary that filed its account just after appears on one side
only, and subtracting let it cancel a dispatch that genuinely reported nothing. The route therefore
passes the in-window return dispatches' **task ids**, and the fold subtracts the ones an account
names. Same class as the run/call straddle the MCP tab's silence reading has to avoid.

**Money is divided, and the payload says so.** Cost is the filing agent's spend inside the window,
split evenly across the accounts it filed. One agent answering three unrelated reds genuinely spent
its money on all three and no reading says which third went where — dividing is the only claim the
data supports.

**Nothing gates on a remedy.** No gate reads the table and no work waits on a row; a pull request
goes green whether or not one was ever filed, and an agent that files none costs the account and
nothing else. There are three readers: this panel, the prior-remedy note below, and — **only where an
operator has set `lessons.minGoals`** — the repo-lesson desk ([41](41-repo-lessons.md)), whose
grouping is what puts an agent on drafting a fix to the repository. That last reader acts on `cause`
and `guard`, which are an agent's word rather than the harness's reading, and it is kept safe by three
things rather than by the word being right: a group must span at least two distinct goals before
anything is drafted, the feature is off until an operator turns it on, and the only thing it can
produce is a pull request (or a ticket) a person reviews.

**Derived, never stored,** like every other fold here. A pre-summed table of causes would go stale the
moment one more account landed.

### The note a later dispatch carries

`src/remedies/priorRemedies.ts` renders the record back into the prompt of the **next** agent
dispatched for a red or a review ([05](05-dispatcher.md#the-rule-book)), which is the half that
reduces the work rather than merely measuring it. The saving is the one `ciEvidence` already argues
for — **turns, not bytes**: an agent handed "the last three reds on `format:check` were line endings"
goes to the formatter, where an agent handed the check name alone reproduces the whole gate to find
out what a person already found out three times.

It is **evidence, never instruction**, framed as `renderKnowledgeBlock`'s block is and for its reason: a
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
([05](05-dispatcher.md#prompt-templates)). The ask — "call `report_remedy` before you finish" —
renders unconditionally, because the account is the thing being asked for and a fleet with nothing
recorded yet is the fleet that most needs it. One sentence of it is conditional: where `lessons.minGoals`
is on, it says the same miss on several goals is what a later agent drafts a fix to the repository
from ([41](41-repo-lessons.md#the-record-and-the-desk)); with lessons off it says nothing of a feature
that is not running. The `report_remedy` description itself names no feature — it says other features
may act on these accounts. The note renders only when the record says something,
so a deployment with an empty table produces byte-identical prompts to a build without the feature.

### Did a repo lesson work

`buildLessonInsights` (`src/insights/lessonInsights.ts`) reads the `lesson_drafts` rows
([41](41-repo-lessons.md#the-record-and-the-desk)) beside the remedies, for the Causes tab's lessons
section ([17](17-cockpit.md#causes)). For every draft it gives the group, status, fix and the lesson's
pull request or ticket; for an **adopted** one it also counts the group's misses — distinct goals, by
the same `lessonGroups` fold that drafted it, never a second grouping — over the 30 days before the
merge and the 30 days after, each divided by the **return dispatches of the same kind** in that period
(`pr:<n>:ci` for a CI lesson, `pr:<n>:comments` for a review one), so a busier month does not read as
a worse lesson. Bot-authored and lesson pull requests are left out of both numbers, as they are out of
the grouping. Each period is the two counts, `{ misses, returns }`; the rate is `missRate`'s, null
with neither and read as zero by the verdict, and unbounded for a miss with no return dispatch.

**It is not windowed by the page's window bar.** The periods are fixed to the merge, and a window
that cut one in half would compare a fortnight with a month. The full rules are
[41](41-repo-lessons.md#did-it-work).

## Which part of the code a review thread was about

Causes say why the fleet came back. They cannot say **what the reviewer was talking about**, and they
cannot say it at the right grain: a `pr:<n>:comments` dispatch answers every unhandled thread on a
pull request at once and files **one** remedy, so `clarity` on that row means "something in this
round was about naming, comments or structure" and nothing more. The question "how much review time
goes on code comments, and where in the tree" is a count of **threads**, so it is recorded where
threads are answered one at a time — on `reply_to_review` ([11](11-mcp-tools.md#reply_to_review)).

`pr_thread_labels` is the record and `buildReviewLabelInsights`
(`src/insights/reviewLabelInsights.ts`) is its reading, shown under Causes on the same payload and
over the same window ([17](17-cockpit.md#causes)).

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
reading is built, against the `reviewAreas` rules from config ([02](02-configuration.md)). Stored
labels would freeze a mapping that is certain to be revised — the first time a directory is decided to
belong somewhere other than where the rules put it, every row written before the fix keeps the old
answer and the back-catalogue is unusable. Derived, a corrected rule corrects the whole history.

This is the opposite of the two booleans, which **must** be stored: nothing can recompute a judgement.

**Areas overlap, and null is not an area.** A path may match several rules and is counted under each,
so the rows do not sum to the total — a test for UI code is both, and a single `area` enum would force
a false choice. A thread anchored to **no file** — a comment on the pull request rather than on a line
— is `unanchored` and belongs to nothing; a thread on a file no rule claims is `unplaced`. Folding
either into whichever area is listed first inflates that one with nothing red. Same three-valued
habit as a reach verdict ([24](24-environments.md#the-three-verdicts)) and `fleetCanStart`
([20](20-validation.md#who-carries-a-step)).

### The denominator is threads the fleet answered

Not review comments left, and the cockpit says so on the panel rather than leaving it to be assumed.
Rule `pr-review-comment` dispatches only for threads that are not `handled`
([07](07-pull-requests.md#attribution-is-a-record-never-an-identity)), so a thread the reviewer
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
   ([07](07-pull-requests.md#a-thread-the-harness-stamped)). It is the same question asked twice, so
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
clears, and a frequency that a clear resets is not a frequency. `GET /api/api-errors`
([16](16-http-api.md#get-apiapi-errors)) folds the table with `buildApiErrorInsights`: totals, counts
by kind, code and model, a per-UTC-day series beside the agents started that day, and **the share of
agents started in the window that hit at least one** — the denominator a raw count needs, since a busy
day has more refusals for no other reason. Nothing gates on a row; the harness's handling of the turn
(it stalls like any other turn with no sentinel) is unchanged. Only the stream transport is read: a
`raw`/pty agent's refusals are not counted.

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
  ([14](14-persistence.md#reads-are-timed)), drained per window: count and longest time per statement,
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

**What it shows.** `GET /api/health` ([16](16-http-api.md#get-apihealth)) carries
`RuntimeHealthReading`: the last closed window and the slow statements seen since boot (the 20 most
recent), so a probe that answers can say how close to the line the loop is, and a probe that times out
is the reading itself.

**Why a signal, not a cure.** Moving SQLite off the main thread was considered and rejected: writes
are synchronous by design, which is what keeps the harness race-free
([14](14-persistence.md#reads-are-timed)). The reads are being made smaller and the tables retained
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
  [local cycle](04-harness-cycle.md#the-local-cycle), which reads nothing), each pulse pass under its
  phase, then `dispatch:decide` and `dispatch:execute`. The read is a step like any other, so it is
  ranked among `slowestSteps` when it is what the cycle spent its time on. How the steps are marked is [04](04-harness-cycle.md#where-a-cycles-time-goes).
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
— the open drawer — and to nobody else ([16](16-http-api.md#server-events)). It is **ephemeral**: it
lives in the cockpit's live feed only, so a reload or a drawer opened mid-run starts from the next
chunk. Nothing derives a fleet-wide "last line" from it: a frame per chunk to every socket is the
largest traffic the socket could carry, for a line no surface draws. `note_progress` (see
[11](11-mcp-tools.md#note_progress)) is the durable, attributed account of what an agent is doing, and
the harness's progress reading the measured one.

## Debug logging

`src/debug.ts` provides `debugEnabled()` and `debugLog(scope, message)`, gated on `LUBBDUBB_DEBUG`.
Scopes in use: `agent` (spawn/resume, including the events dir), `fileEvents` (drains, per-write
classification, plan ingestion, and the hook's own breadcrumbs at teardown), and `mcp` (the socket).

With debug on, `LUBBDUBB_EVENTS_DEBUG` is also exported to agents, so the file-events hook records a
breadcrumb per fire. Empty breadcrumbs when a write clearly happened localise the fault to `--settings`
not taking effect, rather than to draining or classification.
