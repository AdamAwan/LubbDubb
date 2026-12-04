# Proposal — source scripts: reading without a wake

**Status: under discussion.** Nothing here is built. It builds on the bosses' sources
([22](../spec/22-feature-supervisor.md#sources), [24](../spec/24-module-supervisor.md#sources)), the
script contract ([07](../spec/07-project-knowledge.md#the-script-contract)) and v1's scripted watch
([v1 29](../v1/29-post-deploy-watch.md)), and answers the bosses proposal's open question _one skill
or two_ ([bosses](bosses.md#open-questions)).

## The problem

A supervisor learns what a source says in two ways today, and both cost a model turn:

- **To react**, it wakes. A proof plan's `watch` item is read by a timer waking the supervisor, which
  dispatches a worker with `run_agent` to run the reading, then wakes again on the `evidence` event
  ([04](../spec/04-post-merge.md#timers)). That is two wakes and a worker per reading, to learn on most
  readings that nothing changed.
- **To decide**, it queries the project's MCP servers inside its wake ([22](../spec/22-feature-supervisor.md#sources)).
  Each supervisor works out the query again: the second boss to want a customer's details pays what
  the first paid to learn how to get them.

The signals turn ([20](../spec/20-signals.md)) cuts the cost for ranking and standup, but it is a
headline per source, and it too is a model turn per refresh, even for a source that is a fixed query.

v1 already settled the principle for telemetry: **monitoring is a standing cost and a model is a
per-call one**, so nothing in a reading loop is a model ([v1 29](../v1/29-post-deploy-watch.md#cost)).
v2's proof-plan watch went back to a model per reading. Insights proposes the same rule for findings:
count first, think only when something trips ([insights](insights.md#who-finds-them-count-first-think-only-when-something-trips)).
This proposal applies it to every source a supervisor reads.

## Direction

Three things, all built on one **library** of the project's scripts:

| What              | When                              | Who runs it                    | Wakes a supervisor                         |
| ----------------- | --------------------------------- | ------------------------------ | ------------------------------------------ |
| **Standing read** | On a cadence the owner registered | The harness, on the pulse      | Only when its condition matches, or at end |
| **Lookup**        | Inside a wake, when deciding      | The harness, during the turn   | No: the answer is the tool's result        |
| **Question**      | Inside a wake, over unstructured  | A cheap reading turn, detached | Yes, once, when the answer is ready        |

_Standing read_, not _watch_: "watch" already names v1's window, the proof plan's `watch` item and the
maximum watch. The name is a placeholder.

### Two kinds of source

- **Queryable**: App Insights, a database, an API. A script answers it exactly, with no model.
- **Unstructured**: meeting transcripts, documents, call notes. No script can answer _"did a customer
  ask for scheduled exports?"_. A script can only find **what is new** (documents changed since,
  transcripts tagged with a word), and a cheap reading turn reads that against a fixed question.

The reading turn extracts from text; it never judges a number. That keeps v1's settled rule — nothing
asks a model whether a reading is a real regression ([v1 29](../v1/29-post-deploy-watch.md#what-is-deliberately-not-added-later)).
A queryable read's condition is arithmetic, always.

### The library

The project's scripts, in its repository beside its skills ([07](../spec/07-project-knowledge.md)),
listed in a manifest the harness reads: `.claude/skills/lubbdubb-sources/sources.json`. That answers
the bosses' _one skill or two_ with two: `lubbdubb-signals` keeps saying what the headlines are;
`lubbdubb-sources` says how to read each source and lists its scripts.

Each entry:

| Field          | Meaning                                                                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`         | Kebab-case; the tool name a supervisor sees.                                                                                                                                |
| `description`  | What it answers, for the supervisor choosing it.                                                                                                                            |
| `kind`         | `check` (answers the [07 contract](../spec/07-project-knowledge.md#the-script-contract)), `lookup` (rows), or `finder` (new items of an unstructured source, for a reader). |
| `args`         | Name, type and description of each argument.                                                                                                                                |
| `run`          | The command, relative to the repository root.                                                                                                                               |
| `personal`     | It may return a person's details ([privacy](#privacy)).                                                                                                                     |
| `freshMinutes` | How long an answer may be reused.                                                                                                                                           |

- **Workers write scripts, never supervisors.** A supervisor that finds no script for what it needs
  asks for one: a worker writes it with its manifest entry and opens a pull request, so it is
  reviewed, versioned and runnable by hand ([07, without LubbDubb](../spec/07-project-knowledge.md#without-lubbdubb)).
  Once merged, every boss sees it. A supervisor still never edits files or runs commands
  ([02](../spec/02-supervisor.md#invariants)).
- **Arguments are values, never command text.** Each reaches the script as an environment variable
  (`LUBBDUBB_ARG_<NAME>`), as v1 passes a query ([v1 29](../v1/29-post-deploy-watch.md#the-query-is-passed-by-environment-variable-and-its-return-is-verified)),
  and the script echoes a call id back, so a stale script that ignores its arguments is `unknown`, not
  an answer.
- **Shapes.** `check` is the 07 contract unchanged, so a proof plan's `how` can name a library script.
  `lookup` prints `{ summary, rows }`. `finder` prints `{ items: [{ id, title, text, link }] }`. Any
  other output, a non-zero exit or 30 seconds without an answer is `unknown`, never a pass.
- **Credentials stay the script's**, as v1's sources' do ([v1 29](../v1/29-post-deploy-watch.md#sources)):
  the harness holds no opinion about auth. A source only a person can run is not in the library.
- **Read-only is the script's promise and the review's job.** An MCP allowlist can enforce read-only
  ([22](../spec/22-feature-supervisor.md#sources)); a script cannot be held to it by config. That is
  why the pull request is the gate, not a supervisor's say-so.

### Standing reads (push)

`read_register { script, args, every, until, condition, deliver, reason }`:

- **Condition** is data, tested against the script's output: `verdict = fail`, `seen > 0`,
  `rows.length > 5`, a field above a number, or `changed` (the summary differs from the last reading).
  For a `finder` with a question, the condition is the reader's `yes`.
- **Deliver** `wake` enqueues an event when the condition matches; `next` holds the reading for the
  owner's next wake without causing one. A scheduled report is a standing read whose condition always
  matches, delivered `next`.
- **Episodes.** A condition that keeps matching enqueues once per episode, keyed as app errors are
  ([04](../spec/04-post-merge.md#an-error-on-the-goal)), and again only after it has cleared.
- **Every reading is stored**, matched or not, so the owner sees the trend when it does wake.
- **`StandingReadDesk`**, a pulse desk beside `TimerDesk`, runs what is due. It never waits on a script:
  a read runs beside the cycle, as `SupervisorAppErrors` reads ([04](../spec/04-post-merge.md#an-error-on-the-goal)).
  A cap per pulse, oldest first, deferring rather than dropping, as v1's twenty windows
  ([v1 29](../v1/29-post-deploy-watch.md#cost)).
- **Health.** A read that answers `unknown` three times in a row is an event for its owner, and for the
  fleet supervisor where the owner is gone.

### Lookups (pull, queryable)

Each `lookup` and `check` script in the library is a tool on a feature's and a module's supervisor,
named for it. The harness runs it during the turn and returns its output as the tool's result.

- An answer younger than `freshMinutes` for the same script and arguments is returned from the store,
  so the second boss to ask pays nothing.
- The same tools a supervisor sees are the ones `sources.tools` would list: sharing a script is listing
  it, as sharing an MCP tool is.

### Questions (pull, unstructured)

`question_ask { finder, args, question, reason }` runs a `finder`, then one reading turn over what it
found — the turn `src/agents/readingTurn.ts` already launches for priorities and signals, on the
signals model. The answer — a yes or no, the quotes, a link to each item — arrives as a
`question_answered` event. It is stored with its sources, and the same question over the same items is
answered from the store.

### Where the watch lives

A goal's proof plan stays the goal's: _did my change work_ has an end and a verdict
([04](../spec/04-post-merge.md)). What changes:

- **A `watch` item naming a library `check`** is run by `StandingReadDesk`, not by a worker. Its
  readings are evidence like any other, raw output kept. This changes 04's _a supervisor cannot record
  evidence; a worker does_ to _a supervisor cannot record evidence; a worker or the harness does_ —
  still never the supervisor.
- **Ongoing health moves to the feature**: _are export errors creeping up_ has no end. When a goal's
  verdict is signed off, its supervisor may hand a standing read up to its feature, which takes it over
  past the goal's maximum watch.
- **A goal with nothing to watch** may say its proof is the feature's standing read, rather than invent
  an item. The proof plan's rule that something looks for `effect` or `usage` still holds.
- **Goals get no lookups and ask no questions**: a goal works from its feature's notes and asks up
  ([bosses](bosses.md#sources-each-boss-queries-them-itself)). A goal can register a standing read,
  because its proof plan already runs scripts.

### Privacy

- A script marked `personal` is a lookup only: its rows are never stored past the turn, never held
  for a later wake and never the subject of a standing read.
- The rule in the bosses' wake message holds: no person's details in notes or a card
  ([22](../spec/22-feature-supervisor.md#sources)).
- A `finder` over transcripts reads **shared** inbox entries only. A transcript is pasted into the inbox
  ([16](../spec/16-inbox.md#not-built-yet)), and an entry is private until the operator shares it
  ([16](../spec/16-inbox.md#private-until-shared)).

## Examples

**Goal — #412, fix checkout timeouts**

- Standing read: `checkout-timeouts` hourly until the verdict; `wake` when `verdict = fail`.
- Standing read: `support-transcripts --tag checkout` daily for seven days, question _"Does the
  customer describe a timeout at checkout? Quote it."_; `wake` on yes.

**Feature — #88, bulk export**

- Standing read: `feature-usage --feature bulk-export` daily; `wake` when use falls by a third week on
  week.
- Standing read: `export-failures-by-customer` weekly; `next`.
- Question: sales call transcripts, _"Did a customer ask for a new export format?"_; `wake` on yes.
- Planning its replacement of legacy export: lookup `feature-usage --feature legacy-export --days 90`
  (40 customers, three of them 80%); lookup `customer-details` for those three (tier only kept in
  notes); question over transcripts and docs for _scheduled exports_ (six mentions, two from those
  three). It writes the requirements citing each source, and registers a standing read on legacy
  export's use, to know when it can be retired.
- No script answers _which customers are on the old API_: it asks for one, and a worker opens the pull
  request.

**Module — billing**

- Standing read: `endpoint-errors --area billing` hourly; `wake` when above the seven-day baseline.
- Standing read: `docs-changed --path policy/pricing.md` daily, question _"Does this change a rule in
  the module's conventions?"_; `wake` on yes, else `next`.

**Fleet**

- Standing-read health is the fleet's: any read failing three times with no live owner.
- Over transcripts or notes the fleet asks nothing: whether the fleet reads sources at all is still
  open ([bosses](bosses.md#open-questions)).

## Alignment with what is built and proposed

| Document                                                                      | How this fits                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [v1 29](../v1/29-post-deploy-watch.md)                                        | Reuses its rules: no model per reading, argument by variable with an echo, `unknown` never `clean`, a 30-second kill, a cap per pulse. Its windows stay as they are ([04](../spec/04-post-merge.md#beside-the-v1-machinery)). |
| [04](../spec/04-post-merge.md)                                                | Proof plan and verdict unchanged. **Changes** who may record evidence (adds the harness) and how a `watch` item is read (a desk, not a worker).                                                                               |
| [02](../spec/02-supervisor.md)                                                | A supervisor still never runs a command. **Adds** event kinds (`read_matched`, `read_failing`, `question_answered`) and events held for the next wake without causing one, which the wake does not do today.                  |
| [07](../spec/07-project-knowledge.md)                                         | The `check` kind is its contract. Adds `lookup` and `finder` beside it, and a ninth project skill.                                                                                                                            |
| [20](../spec/20-signals.md)                                                   | Signals stay the headlines for ranking and standup, and `source_changed` stays the cue. A signal that is a fixed query could later be a script with no turn; not proposed here.                                               |
| [22](../spec/22-feature-supervisor.md), [24](../spec/24-module-supervisor.md) | The MCP allowlist stays for one-off queries. Library tools sit beside it, shared the same way.                                                                                                                                |
| [bosses](bosses.md)                                                           | Keeps _goals do not query sources_. Answers _one skill or two_: two.                                                                                                                                                          |
| [insights](insights.md)                                                       | Same rule, count first. Its _before and after check_, watched for two weeks, is a standing read registered by whoever filed the finding.                                                                                      |
| [watch-length](watch-length.md)                                               | Its bounded reads and running totals apply to a long standing read too; settle them once, for both.                                                                                                                           |
| [owed-telemetry](owed-telemetry.md)                                           | A standing read over telemetry the work adds finds nothing until it ships; the same _not seen yet, owed_ state applies.                                                                                                       |
| [roadmap stage 5](../roadmap.md#5--close-the-gaps)                            | A supervisor asking for a script is a gap being closed: what it did not know and where it should come from.                                                                                                                   |

## Options weighed

- **Supervisors write and run their own scripts.** Fastest, and rejected: unreviewed code with a
  production credential, run on an agent's word, breaks _a supervisor never runs commands_.
- **Scripts kept in LubbDubb's store, not the repository.** No pull request to wait for, but unreviewed,
  invisible to an engineer working without LubbDubb, and lost with the database.
- **A model judges each reading.** Rejected in v1 for good reasons, and again here.
- **Library in the repository, conditions as data, readers only for text (chosen).**

## Open questions

- **A fast path for scripts.** A pull request is slow for a supervisor mid-decision. Whether a change
  touching only `lubbdubb-sources/` may merge on review by the module's supervisor, or must wait for a
  person.
- **Budget.** A standing read costs no tokens but does cost the source: calls per hour per source, or
  per owner.
- **Reads per owner.** A cap, as timers have five per goal ([04](../spec/04-post-merge.md#timers)).
- **The fleet's sources**, still open from bosses.
- **Who owns a handed-up read** when the feature retires: its module, or nobody.
- **Script-backed signals.** Whether a signal whose source is a fixed query should skip the signals turn.
