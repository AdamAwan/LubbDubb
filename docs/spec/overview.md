---
summary: 'What v2 changes, the three parts, the fence, the loop and its components, the standing invariants, boot'
area: core
owns:
  - src/system/system.ts
  - src/system/systemFoundation.ts
  - src/system/systemDesks.ts
  - src/server/main.ts
---

# Overview

LubbDubb v2 changes who decides. In v1 a pipeline of rules decided every step of a goal. In v2 **one
supervisor per goal decides**, the harness keeps every guard it had, and the knowledge of how to test
and watch a product lives in that product's own repository.

## Invariants

- **Nothing is dispatched, proposed or raised for a goal unless that goal's supervisor chose it**, except the pass-through acts the configuration names and a goal's plan, which always goes straight to the operator's card ([moves](moves.md#a-plan-goes-straight-to-the-operator)). → [§](#who-decides) · `test/supervisorMoves.test.ts`
- **The supervisor only ever chooses; the harness validates, ranks, authorizes and records** so a wrong choice costs one refused or wasted attempt and never an unguarded act. → [§](#the-fence) · `test/supervisorMoves.test.ts`
- **A table v2 removed is dropped on boot**, `ejections` among them. → [§](#removed) · `test/retiredTableDrop.test.ts`
- **Only `src/store/` touches SQLite; every other module goes through `Store`.** A second importer of the driver is a second place the schema and its migrations can disagree. → [§](#standing-invariants) · `test/storeModules.test.ts`
- **At most one agent works a given origin.** The origin de-dup gates every dispatch, so a concern still in flight is never staffed twice. → [§](#standing-invariants) · `test/ruleDispatcher.test.ts`
- **At most one code agent works a given branch, enforced by an explicit branch gate where origin does not determine branch.** A manual job names a free-string branch, so the origin gate alone would let two agents share one checkout. → [§](#standing-invariants) · `test/jobQueue.test.ts`
- **The concurrency cap and the pause flag are read by reference every cycle.** A snapshot taken at boot would ignore a runtime change until restart. → [§](#standing-invariants) · `test/runtimeControl.test.ts`
- **Nothing side-effectful leaves the machine on the harness's own authority; the only standing authorities are a clicked stack landing, `sendPrRepliesWithoutApproval` and a kind's merge switch the operator let go.** Every other outbound act is a proposal put to the operator. → [§](#standing-invariants) · `test/outboundAuthority.test.ts`
- **The dispatcher's output is validated against `ActionSchema` at the boundary, and anything that does not match is rejected and audited, never executed.** → [§](#standing-invariants) · _no test_
- **At boot, orphaned agents are parked for an operator's verdict and every pulse is held until each is decided.** Nothing new is queued in front of work that was already in flight, and nothing is resumed or discarded on the harness's own say-so, except the agents a self-update interrupted, which come back by themselves. → [§](#boot-sequence) · `test/crashRecovery.test.ts`

## The problem v2 answers

Three things the rule pipeline could not do:

- **Post-merge work cannot be written as rules.** What to test and what to watch after a release
  depends on the product and on the goal itself. A fixed watch window learns nothing on a path that
  runs once a week.
- **A rule only handles the case it was written for.** Everything else did nothing or became an ask,
  and throughput is bounded by how fast one person answers asks.
- **Not everyone on a team runs LubbDubb.** Engineers who prefer to work hands-on still need the
  automated testing and release monitoring.

## The three parts

1. **The project knows.** Skills and scripts in the project repository say how to test and watch
   that product. Each goal's proof plan names what proves it. → [project-knowledge](project-knowledge.md)
2. **The supervisor decides.** One saved conversation per goal. It wakes on news, picks from the
   moves the harness offers or makes one of its own, and sleeps. → [supervisor](supervisor.md),
   [moves](moves.md), [post-merge](post-merge.md)
3. **The harness delivers and guards.** It wakes supervisors, validates and ranks what they choose,
   reaches the operator as a card or a conversation, and streams every decision to the cockpit.
   → [reaching-the-operator](reaching-the-operator.md), [feed](feed.md)

LubbDubb is the orchestrator and the poker. It holds no product knowledge: how to test and watch a
product is read from the project's own skills and scripts, never written into the harness. No test
can decide that the harness's code knows nothing about a product, so this is a rule for review rather
than an invariant ([project-knowledge](project-knowledge.md#what-the-project-supplies)).

## Who decides

The supervisor always decides ([configuration](configuration.md#decider)). The rule
pipeline still runs every cycle, but what it produces is a **menu** of legal moves per goal and not a
plan to execute. A move is executed only once the goal's supervisor has picked it
([moves](moves.md#the-menu)). The supervisor can also make moves no rule offers
([moves](moves.md#free-moves)), which is how post-merge work is done.

The v1 `rules` mode, where the pipeline decided with no supervisors, is removed.

## The fence

What a supervisor cannot do, whatever it decides:

| Guard                      | Where                                                                                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A bounded set of moves     | [moves](moves.md#validation)                                                                                                                                                                             |
| The operator's approval    | Outbound acts are authorized as [execution](execution.md#authorizing-an-outbound-act) says                                                                                                               |
| Attempt caps and cooldown  | The menu is built by the rules, cooldown included                                                                                                                                                        |
| A wake budget              | [supervisor](supervisor.md#budget)                                                                                                                                                                       |
| Silence is never a pass    | [post-merge](post-merge.md#the-verdict)                                                                                                                                                                  |
| A maximum watch            | [post-merge](post-merge.md#the-maximum-watch)                                                                                                                                                            |
| A record of every choice   | [feed](feed.md)                                                                                                                                                                                          |
| No owner above a goal acts | The fleet's, features' and modules' supervisors never dispatch or pick ([fleet-supervisor](fleet-supervisor.md), [feature-supervisor](feature-supervisor.md), [module-supervisor](module-supervisor.md)) |
| Sources are read only      | A feature's or module's supervisor may call only the project tools `sources.tools` lists ([feature-supervisor](feature-supervisor.md#sources))                                                           |

## The system

LubbDubb is a self-hosted orchestration harness. It watches a set of work inputs (pull requests,
issues/work items), works out what could happen, has each goal's supervisor choose, and dispatches
Claude Code agents to do it — each in its own git worktree — while a browser cockpit shows the fleet
and collects the decisions a human has to make.

It runs as a single Node process: an HTTP/WebSocket server, a timer-driven decision loop, a SQLite
database, and a set of child processes (one per live agent).

### The loop

The system is one repeating cycle, driven by a heartbeat (`heartbeatIntervalMs`, default 30s while
the fleet is busy and `idleHeartbeatIntervalMs`, 5 minutes, while it is not —
[pulse](pulse.md#the-adaptive-cadence)) and also triggerable on demand:

```
snapshot the world  →  diff against the last snapshot  →  reconcile plans
      →  decide (rules offer, supervisors pick)  →  execute (executor)  →  audit
```

Every step is recorded. The dispatcher's rationale, every action it emitted, and the outcome of each
action are written to the `decisions` table, so an idle cycle is as explainable as a busy one.

### Components

| Component           | Module                           | Responsibility                                                          |
| ------------------- | -------------------------------- | ----------------------------------------------------------------------- |
| Composition root    | `src/system/system*.ts`          | Wires every module through its interface; the only place they meet      |
| Entry point         | `src/server/main.ts`             | Loads config, boots, parks orphaned agents, serves, shuts down cleanly  |
| Config              | `src/config/config.ts`           | Defaults, file overrides, env overrides, path resolution                |
| Store               | `src/store/store.ts`             | The only module that touches SQLite                                     |
| Connector (read)    | `src/integrations/connector.ts`  | The seam the world is read through                                      |
| Action sink (write) | `src/sink/actionSink.ts`         | The seam side-effectful actions are written through                     |
| Integrations        | `src/integrations/`              | Per-capability providers (`fake`, `github`, `azure`) behind both seams  |
| Harness             | `src/harness.ts`                 | The pulse: snapshot → diff → reconcile → decide → execute               |
| Dispatcher          | `src/dispatcher/`                | Works out the legal moves, by walking an ordered pipeline of rules      |
| Supervisors         | `src/supervisor/`                | One saved conversation per goal, which picks from those moves           |
| Executor            | `src/executor/actionExecutor.ts` | Turns a validated action plan into effects, applying the guard rails    |
| Agent manager       | `src/agents/agentManager.ts`     | Owns the live agent fleet: spawn, stream, park, answer, kill, reap      |
| Agent runtime       | `src/agents/`                    | One stream-JSON runtime ([runtime](runtime.md))                         |
| MCP tool channel    | `src/mcp/`                       | The typed channel agents call back on ([tool-channel](tool-channel.md)) |
| Plans               | `src/plans/`                     | The multi-PR planning funnel and its reconciliation                     |
| Worktrees / git     | `src/worktree/`, `src/git/`      | Per-branch checkouts, and the read-only git observer                    |
| Escalations         | `src/escalation/`                | The human-in-the-loop inbox                                             |
| Crash recovery      | `src/agents/recoveryDesk.ts`     | Parks agents orphaned by a restart, and holds the pulse until decided   |
| Error log           | `src/errorLog.ts`                | The one path every caught failure funnels through                       |
| Server              | `src/server/`                    | Fastify REST + `/ws`, and the state snapshot the cockpit reads          |
| Cockpit             | `web/`                           | The React SPA                                                           |

### Vocabulary

| Term            | Meaning                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------- |
| **World**       | The outside state at one instant: open PRs, recently-closed PRs, issues                         |
| **Cycle/pulse** | One pass of the loop, identified by a `cyc_*` id                                                |
| **Origin ref**  | A stable string naming the world signal a piece of work exists for, e.g. `pr:42:ci`, `issue:12` |
| **Task**        | A unit of work materialised at dispatch time; owns a branch (code) or a scratch dir (desk)      |
| **Agent**       | A live Claude Code process working a task                                                       |
| **Job**         | An operator-queued prompt that persists _before_ dispatch and waits for a slot                  |
| **Action**      | One item of the dispatcher's bounded output vocabulary                                          |
| **Move**        | An action offered to a goal's supervisor, or one it makes of its own ([moves](moves.md))        |
| **Decision**    | One executed/deferred/rejected/skipped action, persisted with its reason                        |
| **Escalation**  | A question parked for a human                                                                   |
| **Plan**        | How one issue is being delivered: an ordered list of parts, one or many                         |

### Task kinds

- **`code`** — runs in a git worktree of `repoRoot`, on a named branch. Worktrees are a bounded pool
  of directories leased to branches and switched rather than recreated, so a branch that comes back
  starts warm; a branch holding a lease gets the same directory back, so two tasks on one branch
  share one checkout. A slot handed to a _different_ branch is wiped first — reuse is scoped to the
  branch. → [worktrees](worktrees.md)
- **`desk`** — runs in a scratch directory under `deskRoot`, keyed by task id. No branch, no worktree.

### The dispatcher seam

The pulse is written against the `Dispatcher` interface — one method, full state in, a validated
action plan out ([dispatch](dispatch.md)). `SupervisedDispatcher` is the implementation the system
wires: it runs `RuleDispatcher`, the deterministic, dependency-free walk of the rule pipeline, and
sorts what the rules propose onto each goal's menu ([moves](moves.md#the-menu)). Its output is run
through the same zod schemas whatever produced it, so an action that cannot be validated is never
executed.

### Standing invariants

These hold across the whole system. Each is stated again, with its mechanism, in the document that
owns it.

1. **The store is the only thing that touches SQLite.** Every other module goes through `Store`.
2. **The harness reads the world through one interface (`Connector`) and writes through one
   (`ActionSink`).** Providers are swapped by config, never by code changes elsewhere.
3. **The dispatcher's output is validated at the boundary.** Anything that does not match
   `ActionSchema` is rejected and audited, never executed.
4. **At most one code agent works a given branch.** Enforced by the origin gate, and — where origin
   does not determine branch — by an explicit branch gate.
5. **At most one agent works a given origin.** `store.tasks.findActiveTaskByOrigin` (and, for a
   standing job, `store.jobs.findStandingJobByOrigin`) gates every dispatch.
6. **The concurrency cap and the pause flag are read by reference every cycle.** Runtime changes take
   effect on the next cycle without a restart.
7. **Nothing side-effectful leaves the machine on the harness's own authority.** Every outbound act
   is written as a proposal, and unless the operator authorized it in advance it is put to them. There
   are three standing authorities, all theirs: a **stack landing** they clicked over the pull request
   numbers it covers, **`sendPrRepliesWithoutApproval`**, a config key (on by default, so a review
   reply goes out unasked), and a **kind's merge switch** they let go, which merges only what the
   project's release gate holds from customers ([autonomy](autonomy.md)). None can reject, and none is
   a judgement the harness makes.
   → [execution](execution.md#2-the-standing-authorities)
8. **Every caught failure is recorded through `ErrorLog.record`.** It is persisted, mirrored to
   stderr, and streamed to the cockpit.
9. **Every decision is auditable.** Executed, deferred, rejected and skipped alike, each with a
   human-readable reason and (for an action a rule offered) the rule id that produced it.
10. **The store holds intent; the outside world is the source of truth.** Plan reconciliation folds
    observed reality back onto the store's rows every pulse, and every fold is idempotent.
11. **Every key decision records whose answer stood — a person's or an agent's — and it reaches the
    pool.** A new decision a person can take over from an agent is a new `DecisionChoice` in the same
    change. → [usage-metrics](usage-metrics.md#who-decided)

### Boot sequence

`src/server/main.ts` performs this order:

1. `loadDeploymentConfig()` — the entry point's loader, the one that reads `lubbdubb.config.json` and
   the env overrides ([configuration](configuration.md#two-loaders)).
   On the default `dbPath` with no v2 database yet, `adoptV1Database` then copies v1's file over and
   the config is started paused ([configuration](configuration.md#carried-over-on-first-boot)).
2. Load the project's extensions and resolve its project skills, then `buildSystem(config, …)` —
   wires everything; opens the database and applies the schema + migrations.
3. `system.mcp.listen()`, then the desktop channel and the supervisor channel. A false return from
   the MCP server is a supported outcome: agents then run on the sentinels alone.
4. `system.recovery.detect()` — parks every agent orphaned by the previous run for an operator's
   restore / requeue / remove verdict. It resumes nothing and discards nothing, and while any verdict
   is outstanding the harness holds every pulse, so nothing new is queued in front of work that was
   already in flight. See [runtime](runtime.md#crash-recovery).
5. `buildApp(system)` and `app.listen({ port: config.port, host: config.host })` — loopback
   (`127.0.0.1`) unless the operator overrode it ([http-api](http-api.md#authentication)). The watchers
   on both config files start, and the shutdown handlers are registered.
6. On a carry-over boot, the upgrade intent copied from v1 is cleared; then `restorePause`.
7. `settleRecovery`: after a self-update handoff, `settleUpgrade` restores the agents the upgrade
   interrupted, the one resume the harness makes without a verdict, because the operator's upgrade
   is what stopped them ([runtime](runtime.md#auto-restore-after-an-upgrade)); any other orphan stays
   parked. The local run is resumed if it was told to come back, and the local queue's watchers start.
8. `harness.start()` (the heartbeat) and one immediate `harness.runCycle('boot')`.
9. On a carry-over boot, `finishV1Carry` renames v1's file to a dated backup, which the pulse's
   `v1BackupRetention` desk deletes a week later.

Shutdown on `SIGINT`, `SIGTERM`, `SIGHUP` or `SIGBREAK`: stop the desks and the config watchers,
`agents.interruptAll()` (interrupt, not kill, so the next boot can offer those agents for restore),
stop the local run and the local queue's watchers, close the MCP server, the desktop and supervisor
channels and the HTTP server, wait up to 10 s for the cycle in flight, close the store, and exit — 0,
or `UPGRADE_EXIT_CODE` when an upgrade handoff is what shut it down
([self-update](self-update.md#where-the-shutdown-handlers-are-registered)).

## The specification

`docs/spec/` is the whole specification: a behaviour of the product is described in the document
that owns it, or it is not specified ([development](development.md#where-a-change-is-specified)).

- A file under a numbered name (`docs/spec/NN-…`) is a stub pointing at the spec that replaced it;
  specs are named by slug ([development](development.md#slugs)).
- The directory notes (`CLAUDE.md` beside the code) stay authoritative for sharp edges.

## Removed

What v1 had and v2 does not, one line each.

- **Ejection**, all of it: the agent drawer's **Eject…** button and
  dialog; the `/api/agents/:id/eject` and `/api/ejections/:id/settle` routes; the `ejection_read`,
  `ejection_note` and `ejection_settle` desktop tools and the plugin's `eject` skill; its holds on the
  dispatcher, executor, job briefs, worktree pool and retention sweep; the pulse's `ejectionExpiries`
  pass; `ejections` and `config.ejectionEnabled` on `/api/state`; the `ejection.*` config keys, which
  boot and are read by nothing ([configuration](configuration.md#old-keys)); the `ejection.*` usage events;
  and the `ejections` table, dropped on boot ([store](store.md#retiring-a-table)). Kill,
  interrupt and the plan and pull-request reviews are what remain for an agent going the wrong way.
- **The terminal agent runtime**: the PTY session, its escape-aware sentinel scanner and the
  `node-pty` dependency, the `raw` agent mode and the shell script that stood in for an agent, and the
  keys only it read (`agentMode`, `agentPromptDelayMs`, `agentSubmitDelayMs`, `agentWaitingPatterns`);
  every worker runs on the one stream-JSON runtime ([runtime](runtime.md)).
- **The knowledge passes of the pulse**: `notices` (knowledge notices raised and settled off the
  world diff), `graduations` (claims taken out of prompts once a documentation pull request landed)
  and `clusters` (proposals grouped as one claim), with the `graph` → `graduations` → `pool` ordering
  constraint.
- **`POST /api/findings/:id/promote`**, and with it a finding's promotion kicking a cycle.
- **Retired prompt ids kept loadable**: `discuss-plan`, `finding-ticket`, `obstacle-ticket-body`,
  `docs-change`, `work-item-ticket`, `blueprint-ticket`, `blueprint-ticket-body`, `issue-assay`,
  `issue-pickup`, `issue-pickup-escalation`, `review-pack-author`, `review-pack-check` and `local-run`,
  and the `retired: true` flag on a template; an override for one refuses to start
  ([configuration](configuration.md#old-keys)).
- **Filing a finding as a ticket**: `link_ticket`'s finding arm and the `filing` status on a finding;
  the tool files only a bug an operator raised ([tool-channel](tool-channel.md#link_ticket)).
- **The retro dossier's facts list**, and the `listFacts` / `listFactsForGoal` reads behind it.
- **The config file's retired-key lists**: `REMOVED_KEYS` (`dispatcher`, `steeringPriorities`,
  `autoSend`, each refused by name), `RETIRED_KEYS` (warned about and dropped) and the refusal of
  `agentMode: "pty"`; a key nothing reads boots silently ([configuration](configuration.md#old-keys)).
- **The pty test seam**: `FakePtyBackend` and `buildSystem`'s `backend` option; a test scripts a
  worker through `streamSpawner` ([runtime](runtime.md#fakes)).
- **The Insights tabs and their routes** (window, spend breakdown and trend, allowance, reliability,
  throughput, causes, `/api/api-errors`): one reading answers `/api/insights`
  ([insights](insights.md#what-it-replaces)).
- **The plan-verdict bench row** (_Say whether the plan for #N turned out right_, kind `outcome`):
  an open one is declined at boot ([environments](environments.md#the-order-in-the-pulse)).
- **`watch_declare`** and the plan sheet's ruling on its pending changes
  (`POST /api/issues/:number/watch-proposals/:checkId`): the tool answers with a refusal naming
  `watch_plan`, and its pending rows are deleted on boot
  ([post-merge](post-merge.md#while-the-work-happens-nothing-is-asked)).
- **Watch rows on a remote validation sheet**: the `signal` and `measure` row kinds, their
  per-environment digest approvals and `POST /api/issues/:number/remote-validation/:environment/watch-queries/:queryId`;
  `signal` and `measure` in `permits` are dropped with a warning
  ([remote-validation](remote-validation.md#the-watch-is-not-on-the-sheet)).
- **Remote validation's assembly pre-flight and selector-offering cache**: `RemoteRunner` and its
  fake, the offering refresh, the `remote_selector_offerings` table (dropped on boot) and the
  `validation_checks.area` and `.expects` columns (rebuilt away); an area is a `suite` step's
  ([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)).
- **The runway band on the Fleet card** and the `runway` field of `/api/state`: the bench still gets
  the `supply` row ([supply](supply.md#in-the-cockpit)).
- **The pool's pages**: the pool scope on Insights with its
  Trend tab, release cards and project picker, and the pool status panel. The digest is still
  published and mirrored, and `GET /api/pool` still answers, with no cockpit reader
  ([pool](pool.md#in-the-cockpit)).
- **The repo lessons' drafts list on the Causes tab**: the lessons
  reading is published to the pool and drawn nowhere ([repo-lessons](repo-lessons.md#did-it-work)).
- **Setup's `agentMode` write and the `agent` check's `raw` arm**: the
  confirm sheet writes `maxConcurrentAgents` alone, and the check reads only whether `claudeCommand`
  runs ([setup](setup.md#the-agent-runtime-check)).
- **The vivarium strip**: the enclosure on the rail's floor
  and on Focus mode's, with its "counting since" date. Where pets are
  on they are still put out and kept, and the Pets page opens from `?tab=pets`; nothing draws the
  put-out four ([pets](pets.md#the-vivarium)).
- **The Work tab**: its goal rows, Later fold and the `row`
  and `later` place keys; `?tab=inflight` opens Needs you ([needs-you](needs-you.md#the-line)).
- **The queue card's action bar and the Settings modal**:
  an ask row's acts sit on its card and page ([needs-you](needs-you.md#the-ask-card)), and settings is
  the Config page, which `?settings` still opens ([cockpit](cockpit.md#settings)). The `spend` and
  `reliability` place keys went with the modals they opened.
- **The `agent:finding` socket frame**: nothing
  sends it ([http-api](http-api.md#the-websocket)).

## What is built

Each document marks, at its top, anything it describes that is not yet built. An unmarked statement
is a claim about running code.
