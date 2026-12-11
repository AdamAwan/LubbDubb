---
summary: 'The `supervisor.*` keys, the v2 database'
owns:
  - src/config/**
  - src/supervisor/policy.ts
  - scripts/migrateFromV1.ts
---

# 09 — Configuration

What v2 adds to the configuration. Every key v1 had still means what `docs/v1/02-configuration.md`
says, except where this document says otherwise.

Every key here is read and validated at boot (`src/supervisor/policy.ts`, declared for the settings
form in `src/config/configFieldsSupervisor.ts`).

## Invariants

- **v2 never opens v1's database by default**, so trying v2 cannot migrate a schema that main still has to read. → [§](#the-database) · `test/config.test.ts`
- **A goal's supervisor always decides; there is no rules mode.** → [§](#decider) · `test/config.test.ts`
- **An empty `effort` on a fleet-wide turn launches with no `--effort` flag**, and a set one must be a known level; `model` and `skill` may not be empty. → [§](#effort) · `test/turnEffort.test.ts`
- **`planning.fileBudget` defaults to 8**, not v1's 20. → [§](#planningfilebudget) · `test/config.test.ts`
- **`decisionRetentionDays` defaults to 30**, apart from `historyRetentionDays`. → [§](#decisionretentiondays) · `test/historyRetention.test.ts`
- **No secret is a configuration key**, as in v1. → [§](#supervisor) · `test/configFields.test.ts`
- **A v1 database migrates by copy, and v2 rewrites none of its rows on boot**, dropping only the tables it retired and moving transcripts and briefs to files; the original file is only read, so v1 can go back to it. → [§](#migrating-from-v1) · `test/migrateFromV1.test.ts`
- **Work v1 left in flight holds the pulse until the operator settles each orphaned run**, so a migrated goal moves only after that. → [§](#migrating-from-v1) · `test/migrateFromV1.test.ts`

## decider

There is no `decider` key any more. A goal's supervisor chooses every move ([03](03-moves.md)); the
v1 `rules` mode, where the rule pipeline decided with no supervisors, is removed. A file that still
sets `decider`, or a `LUBBDUBB_DECIDER` in the environment, is ignored ([old keys](#old-keys)). Tests build configs through `test/support/config.ts`: its `loadConfig` puts every action type in
`supervisor.passThrough`, so a rule test dispatches without a pick, and `loadSupervisedConfig` keeps
the product default for a test of the supervisor.

## supervisor

| Key                              | Default                                              | Meaning                                                                                                                            |
| -------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `supervisor.model`               | `"haiku"`                                            | The model a supervisor's turn runs on.                                                                                             |
| `supervisor.effort`              | `"medium"`                                           | Its effort; empty passes no `--effort` ([§](#effort)).                                                                             |
| `supervisor.maxWakes`            | `2`                                                  | Turns that may run at once across the fleet.                                                                                       |
| `supervisor.wakesPerHour`        | `12`                                                 | Wakes one goal may have in any hour.                                                                                               |
| `supervisor.fleetWakesPerHour`   | `60`                                                 | Wakes every supervisor together may have in any hour ([02](02-supervisor.md#budget)).                                              |
| `supervisor.turnsPerSession`     | `40`                                                 | Turns before a session is renewed from its notes.                                                                                  |
| `supervisor.skill`               | `"lubbdubb-supervisor"`                              | The project's judgement skill ([07](07-project-knowledge.md)).                                                                     |
| `supervisor.proofPlanSkill`      | `"proof-plan"`                                       | The project's proof plan skill ([07](07-project-knowledge.md#where-a-skill-lives)).                                                |
| `supervisor.previewSkill`        | `"preview"`                                          | The project's preview skill ([42](42-previews.md)).                                                                                |
| `supervisor.conversationSkill`   | `""`                                                 | The skill line a conversation runs ([05](05-reaching-the-operator.md)).                                                            |
| `supervisor.passThrough`         | `["set_work_item_state","respond_to_agent","no_op"]` | Action types executed without a supervisor ([03](03-moves.md#pass-through)).                                                       |
| `supervisor.maxWatchMs`          | 21 days                                              | The longest a goal may be watched ([04](04-post-merge.md)).                                                                        |
| `supervisor.feedRetentionDays`   | `30`                                                 | How long feed rows are kept ([06](06-feed.md)).                                                                                    |
| `supervisor.shelveAfterMinutes`  | `30`                                                 | How long a worker waits on the operator before its supervisor hears ([15](15-shelving.md)); `0` never.                             |
| `supervisor.fleet`               | `true`                                               | Whether the fleet supervisor is woken for news no goal owns, and for its daily look ([19](19-fleet-supervisor.md)).                |
| `supervisor.feature`             | `true`                                               | Whether each feature with supervised goals gets a supervisor ([22](22-feature-supervisor.md)).                                     |
| `supervisor.featureWakesPerHour` | `6`                                                  | Wakes one feature supervisor may have in any hour.                                                                                 |
| `supervisor.featureExtension`    | `false`                                              | Ask the `featureOf` extension slot which feature an item belongs to ([22](22-feature-supervisor.md#which-feature)).                |
| `supervisor.module`              | `true`                                               | Whether each module the project's extension names gets a supervisor ([24](24-module-supervisor.md)).                               |
| `supervisor.moduleWakesPerHour`  | `4`                                                  | Wakes one module supervisor may have in any hour.                                                                                  |
| `supervisor.moduleExtension`     | `false`                                              | Ask the `moduleOf` extension slot which module a feature belongs to; off, no modules ([24](24-module-supervisor.md#which-module)). |

The default model is the small one because a supervisor's turn is short and frequent, its usage
comes out of the same subscription windows the workers need, and a wrong choice is contained by the
fence ([01](01-overview.md#the-fence)). A larger model judges better and costs roughly an order of
magnitude more per wake.

All are read at boot. None carries a credential: a supervisor's turn uses the same Claude login the
workers do. `supervisor` is deep-merged across layers, so a file may set one key of it alone. The
whole numbers must be at least 1, except `shelveAfterMinutes`, which may be 0, and `model` and `skill`
may not be empty; `proofPlanSkill` and `previewSkill` must be a skill name or `plugin:skill`. `effort` may be; set, it must be a known level (`low`, `medium`, `high`, `xhigh`,
`max`), refused at boot like an `agentModels` profile's.

### Effort

Every fleet-wide turn — the supervisor, priorities, standup, signals, a source question
([26](26-source-reads.md#questions)) and the inbox's sort and Teams scan — launches with `--model` and, where its `effort` is set, `--effort` (`modelArgs`,
`src/agents/agentProtocol.ts`). An **empty** `effort` passes no `--effort` at all, so the CLI's own
default applies. It exists for a model that does not take the flag: such a launch fails at spawn, the
same as a worker profile with an effort its model refuses (`agentModels` leaves a profile's effort
optional for that reason, [v1 02](../v1/02-configuration.md)).

The supervisor's default effort stays `"medium"` although its model is the small one: the `haiku`
alias the CLI resolves today accepts `--effort`, and an omitted flag is not cheaper — the CLI's
default is the top of the effort ladder. An operator who pins a model that refuses the flag sets
`effort` to `""`.

## priorities

The `priorities.*` keys are specified with the turn they configure, in
[14](14-priorities.md#configuration).

## standup

The `standup.*` keys are specified with the turn they configure, in
[17](17-standup.md#configuration).

## prAnswers

The `prAnswers.*` keys are specified with the rule they configure, in
[41](41-answers-on-a-pull-request.md#configuration).

## signals

The `signals.*` keys are specified with the turn they configure, in
[20](20-signals.md#configuration). `signals.mcpConfig` moved to `sources.mcpConfig`. A source
question's reading turn runs on `signals.model` and `signals.effort` too, with its own prompt id,
`read-question` ([26](26-source-reads.md#questions)).

## skillPlugin

| Key                       | Default | Meaning                                                                                                |
| ------------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `skillPlugin.name`        | `""`    | The Claude Code plugin the project's skills come from. Empty: none, and nothing is checked.            |
| `skillPlugin.marketplace` | `""`    | The marketplace it is installed from. Required when `name` is set.                                     |
| `skillPlugin.source`      | `""`    | What `claude plugin marketplace add` takes for that marketplace, so a refusal names the whole install. |

Deep-merged across layers, and belongs in the team's `lubbdubb.project.json`. Set, LubbDubb refuses
to start until the plugin is installed for the user it runs as
([07](07-project-knowledge.md#a-skill-plugin)). Read at start-up only.

## scriptsDir

`scriptsDir`, default `.lubbdubb/scripts`, resolved against `repoRoot` as the other `.lubbdubb/`
roots are ([v1 02](../v1/02-configuration.md)): where supervisors keep the scripts they write, local
to this checkout ([26](26-source-reads.md#scripts)).

## sources

The `sources.*` keys — the MCP config naming the project's sources, and the tools on it a feature
or module supervisor may call — are specified in [22](22-feature-supervisor.md#configuration).
`sources.skill` (default `"lubbdubb-sources"`) names the project's sources skill and
`sources.folder` (default `".claude/skills/lubbdubb-sources"`) the repository folder holding
`sources.json` and the scripts it lists ([07](07-project-knowledge.md#where-a-skill-lives)). The signals
turn uses the same file ([20](20-signals.md#the-turn)).

## inbox

The `inbox.*` keys — the sorting turn's model and effort — are specified with the turn they
configure, in [16](16-inbox.md#sorting-a-drop).

## inboxTeams

The `inboxTeams.*` keys — the Teams MCP config file, its reading tools, the chats, how often, the
scan's model and effort — are specified with the scan they configure, in [16](16-inbox.md#teams).

## insights

The `insights.*` keys are specified with the page they configure, in
[25](25-insights.md#configuration). `insights.bugLabels` (default `["bug"]`) and
`insights.techDebtLabels` (default `["tech-debt"]`) name the labels that make a goal a bug fix or tech
debt where its appraiser gave it no kind. `insights.labels` (default `{}`) adds a project's own reasons to a question's
list — `{"gap": [...], "send_back": [...], "review_comment": [...]}` — beyond the core list
([25](25-insights.md#labels)).

## planning.fileBudget

The default is **8** changed files, down from v1's 20. A pull request has to be read and understood by
a person, and twenty files spread over different subjects is more than one sitting holds. The planner
and every part agent are told the smaller number, so work arrives as more, smaller pull requests.
Everything else about the key is as v1 says ([v1 02](../v1/02-configuration.md)).

## decisionRetentionDays

How long the decision log keeps its rows, in days: 30 by default, 0 keeps every decision. v1 pruned
decisions on `historyRetentionDays`, which now covers only transcripts and briefs
([39](39-text-out-of-the-store.md#retention)).

## The database

`dbPath` defaults to `.lubbdubb/lubbdubb-v2.sqlite`. v1's default was `.lubbdubb/lubbdubb.sqlite`.

v2 adds tables and migrates on boot. Run against v1's file, it would leave a schema that a checkout
of main might not read. A new file means a first boot of v2 starts with no history and reads the
tracker afresh.

An operator who sets `dbPath` or `LUBBDUBB_DB` explicitly gets what they set.

**v1 and v2 must not run at the same time against one tracker.** Both would act on the same watched
tickets. Nothing detects this.

## Migrating from v1

An operator who wants v2 to carry on with what v1 has in flight copies v1's database to v2's path
and starts v2 on the copy. `npm run migrate:v1` (`scripts/migrateFromV1.ts`, `--from` and `--to`
default to the two default paths) does the copy. It refuses when the source's `-wal` or `-shm` file
exists, which means v1 is still running or did not shut down cleanly and the copy could miss its
newest writes; when the target or its sidecars exist, since that is a v2 database with history of
its own; and when the two paths are one file.

v2 opens the copy as it opens any older database: the schema pass adds the supervisor, priorities, shelving, standup, signals, feature-supervisor, deploy-history and Insights (`agent_spans`, `send_backs`) and source-read tables, and no
boot pass rewrites a v1 row. The one exception is a table v2 retired, such as `ejections`
([35](35-ejection-removed.md)), which is dropped as on any database ([29](29-retired-table-names.md)).
Transcripts and task briefs are written to files beside the copy and their rows dropped
([39](39-text-out-of-the-store.md#moving-an-older-database)): the text is unchanged, only where it is kept. The original is never opened, so checking out main and starting v1 goes
back to it as it was. v1 also opens the copy after v2 has run (it ignores the tables it does not know, and creates a retired one again, empty),
and sees the runs v2 started as orphans, with no transcripts or briefs, since those are in v2's files.

What happens to the work, in the order an operator meets it:

- **Orphaned runs hold the pulse.** A worker v1's shutdown left `interrupted`, or a crash left
  `running`, is an orphan as in v1 (`docs/v1/10-agent-runtimes.md`): every cycle is held until the
  operator restores, requeues or removes each one. A held cycle builds no menus, so no supervisor is
  born or woken before then. A worker that ran under v1's stream runtime is restored with `--resume`
  of its own session in its own worktree. One that ran under the removed `raw` runtime has no session
  id and can only be requeued or removed. A requeued run is a manual job, which passes through
  ([03](03-moves.md#pass-through)).
- **Supervisors are born as for any goal**, from the goal's first menu ([02](02-supervisor.md#life)).
  A goal whose next step belongs to a running worker or the operator — a part in review, a close-out —
  gets one only when a move is offered. A goal merged under v1 gets no proof plan, since history does
  not open supervisors ([04](04-post-merge.md#arrival)); v1's assessment of it stands.
- **The first wake carries the goal as it stands** — the plan and its parts' statuses, the pull
  requests, the live workers and what waits on the operator ([02](02-supervisor.md#the-wake)) — and
  the menu holds the next step, not a restart, because the rules read the same rows v1 left.
- **Open asks carry over.** A plan approval v1 proposed stays pending, and its answer reaches the
  supervisor as `operator_answered` ([05](05-reaching-the-operator.md#the-answer)). A worker's
  question reaches the worker: typed in once it is restored, or, answered while it is still an orphan,
  `queued_for_dispatch` and sent to it when it is restored ([08](08-runtime.md#sessions)). Requeuing or
  removing the worker dismisses its question, and the fresh run may ask it again.
- **The pause is not inherited.** `startPaused` seeds it and nothing stores it, so v2 boots unpaused
  unless the file says otherwise. Paused, supervisors still wake and pick, the picks wait, and
  resuming dispatches them. Without `startPaused` the boot cycle runs before anyone can press Pause;
  it dispatches only what passes through, and nothing a supervisor picks, since its first wake comes
  after that cycle.

## Old keys

v2 keeps no list of retired or removed keys. A key that no longer exists, v1's included, is not
warned about or refused: the file boots and nothing reads it. So a key that moved, such as
`signals.mcpConfig` to `sources.mcpConfig`, is said where its new home is specified, and a file that
still sets the old one silently loses it.

The same goes for prompt ids: v2 keeps none that nothing renders. An override file in
`promptTemplatesDir` named after a removed id refuses to start, naming the file; delete it.
