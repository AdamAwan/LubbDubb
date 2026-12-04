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

v2 made the supervisor the **owner**: it decides what to look at and reads the source itself. That
is right, and stays. What it lacks is a way to hand a definitive check to the harness, so every
reading is still a model turn.

v1 had the opposite. Its watch runs with no model in the loop — **monitoring is a standing cost and a
model is a per-call one** ([v1 29](../v1/29-post-deploy-watch.md#cost)) — but its checks were declared
by a chain of planner, assessor and operator, for a fixed window per environment, and nobody owned
them afterwards. Insights proposes the same rule for findings: count first, think only when
something trips ([insights](insights.md#who-finds-them-count-first-think-only-when-something-trips)).

This proposal keeps v2's owner and gives it v1's discipline: **the owner sets up the check, the
harness runs it and guards it, and a model is spent only when the check has something to say.**
Pull — reading a source to make a decision — stays the owner's, in its wake. Push — being told when
something changes — becomes a check the owner registers.

## Direction

Three things, all set up by the owner and run by the harness:

| What              | When                              | Who runs it                    | Wakes a supervisor                         |
| ----------------- | --------------------------------- | ------------------------------ | ------------------------------------------ |
| **Standing read** | On a cadence the owner registered | The harness, on the pulse      | Only when its condition matches, or at end |
| **Read now**      | Inside a wake, when deciding      | The harness, during the turn   | No: the answer is the tool's result        |
| **Question**      | Inside a wake, over text          | A cheap reading turn, detached | Yes, once, when the answer is ready        |

_Standing read_, not _watch_: "watch" already names v1's window, the proof plan's `watch` item and the
maximum watch. The name is a placeholder.

### The owner sets it up

A supervisor declares a standing read with its own tools, in the wake where it decides it needs one.
Nobody else declares it, and the harness never decides what to read. A read is built from up to
three things ([three ways to read](#three-ways-to-read)): a **query**, a **script**, and optionally a
**prompt** over what either found.

| Tool            | Does                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `read_try`      | Runs a read once, now, and returns the reading and any refusal. The dry run, and the way to see real output first. |
| `read_register` | Registers it: `{ read, every, until, condition, deliver, reason }`. Refused unless a dry run of it passes now.     |
| `read_change`   | Changes its cadence, end, condition or delivery, with a reason.                                                    |
| `read_stop`     | Stops it, with a reason.                                                                                           |

Its standing reads, with the last reading of each, are in every wake message, so the owner never has
to remember what it set up. The operator sees every read in the cockpit, with its owner and reason,
and can stop any of them. A read a proof plan names is covered by the plan's acceptance; any other
needs no approval, as a timer needs none.

### The guards, applied to an owner

v1's guards exist because a check that is quietly wrong reads as good news. Each is kept, enforced
at `read_try` and `read_register`, and its refusal says what to fix, so the owner fixes it in the same
turn:

- **Bounded in time.** A query carries `{since}`, filled in by the harness; an unbounded one is
  refused ([v1 29](../v1/29-post-deploy-watch.md#every-query-carries-since)).
- **Silence is never a pass.** A read says what proves it looked: a `seen` count, or a presence query
  beside a query that should find nothing. A reading with nothing seen is `unknown`, and an `unknown`
  never satisfies a condition that means _all well_ ([v1 29](../v1/29-post-deploy-watch.md#presence-and-why-a-signal-is-not-trusted-without-one), [07](../spec/07-project-knowledge.md#the-script-contract)).
- **The answer proves it ran the question.** The query reaches the command as a variable and the
  harness's id comes back in every row; without it the reading is `unknown`
  ([v1 29](../v1/29-post-deploy-watch.md#the-query-is-passed-by-environment-variable-and-its-return-is-verified)).
- **A failure is `unknown`, never `clean`**: a non-zero exit, a wrong shape, 30 seconds without an
  answer.
- **The condition is arithmetic**, never a model's judgement of a number.

### What is kept from v1, and what is not

| v1                                                                     | Here                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| No model per reading                                                   | Kept                                                                                 |
| The guards above, and the dry run                                      | Kept, enforced on the owner's tools                                                  |
| Sources: a name, a language, a command per environment                 | Kept, and shared: the same config serves v1's windows and standing reads             |
| Declared by planner hint, operator tick, assessor, operator acceptance | **Dropped.** The owner declares; a proof plan's acceptance covers the reads it names |
| One fixed window per environment, opened by an arrival                 | **Dropped.** The owner sets `every` and `until`                                      |
| A verdict per window and a bench row                                   | **Dropped.** A matched condition is an event to the owner, who decides what it means |
| A source only a person can run, asked twice                            | Not a standing read: the harness cannot run it on a schedule                         |
| Only after a deploy                                                    | Any time: before a feature is planned as much as after a goal ships                  |

v1's windows keep running where configured ([04](../spec/04-post-merge.md#beside-the-v1-machinery));
this is built beside them, not over them.

### Three ways to read

| Way        | What it is                                                          | Reproducible         | Written by             |
| ---------- | ------------------------------------------------------------------- | -------------------- | ---------------------- |
| **Query**  | Text in one source's language, handed to that source's command      | Yes                  | The owner, in its wake |
| **Script** | Code, for what one query cannot say                                 | Yes                  | The owner, in its wake |
| **Prompt** | A fixed question a cheap model asks of text a query or script found | No, and never judged | The owner, in its wake |

- **A query** is the first choice. The source is v1's: a name, a language, and a command per
  environment that runs a query ([v1 29](../v1/29-post-deploy-watch.md#sources)). The query reaches the
  command as a value, never as command text.
- **A script** is a query that needs code: joining two systems (errors in App Insights against
  customer tier in the database), calling an API with no query language, paging, or working out a
  baseline or a week-on-week change. Both are reproducible; a script reaches further.
- **A prompt** is for what no code can answer: _"did a customer ask for scheduled exports?"_ of a
  transcript or a document. A query or script finds the new text; the prompt reads it. It extracts
  and quotes; it never judges a number. That keeps v1's settled rule — nothing asks a model whether a
  reading is a real regression ([v1 29](../v1/29-post-deploy-watch.md#what-is-deliberately-not-added-later)).
  A condition on a query or a script is arithmetic, always.

### Scripts: local first, promoted when useful

A script does not need a pull request. It starts **local**, to this harness, and may be **promoted**
to the project, where every developer's harness has it.

- **Local.** `script_write { name, description, args, code, reason }` saves the script under
  `scriptsDir`, a new key defaulting to `.lubbdubb/scripts` and resolved against `repoRoot` as the
  other `.lubbdubb/` roots are ([v1 02](../v1/02-configuration.md)), so it is the project's setting and
  ignored by git like the rest of `.lubbdubb/`. It records who wrote it and why. From then on every
  supervisor of this harness sees it.
- **No review to run it.** An agent could run the same code by hand; a review would slow it down and
  stop nothing. What matters is that it is **tracked**: scripts are written with `script_write` and run
  with `read_try` or a standing read, never by hand, so every run is recorded — who ran it, with what
  arguments, what it answered and how long it took. This changes 02's _a supervisor never edits files
  or runs commands_ ([02](../spec/02-supervisor.md#invariants)) to _only through its tools_.
- **Project.** In the product's repository beside its skills ([07](../spec/07-project-knowledge.md)),
  listed in `lubbdubb-sources/sources.json`. Reviewed, versioned, runnable by hand
  ([07, without LubbDubb](../spec/07-project-knowledge.md#without-lubbdubb)), and loaded by every
  developer's harness. That answers the bosses' _one skill or two_ with two: `lubbdubb-signals` keeps
  the headlines; `lubbdubb-sources` says how to read each source and lists its scripts.
- **Promotion** is the operator's press, for now. A worker copies it into `lubbdubb-sources` with its manifest entry and
  opens a pull request; once merged, the project's copy replaces the local one by name. A local script
  may not take a project script's name.
- The cockpit lists every script, local or project, with its author, its reason, how often it ran and
  how often it answered `unknown` — which is what tells the operator what to promote, and what to
  delete.

Each script, wherever it lives, declares:

| Field          | Meaning                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `name`         | Kebab-case; the tool name a supervisor sees.                                                         |
| `description`  | What it answers, for the supervisor choosing it.                                                     |
| `kind`         | `check` (the [07 contract](../spec/07-project-knowledge.md#the-script-contract)) or `lookup` (rows). |
| `args`         | Name, type and description of each argument.                                                         |
| `personal`     | It may return a person's details ([privacy](#privacy)).                                              |
| `freshMinutes` | How long an answer may be reused.                                                                    |

- **Arguments are values, never command text.** Each reaches the script as an environment variable
  (`LUBBDUBB_ARG_<NAME>`), as v1 passes a query ([v1 29](../v1/29-post-deploy-watch.md#the-query-is-passed-by-environment-variable-and-its-return-is-verified)),
  and the script echoes a call id back, so one that ignores its arguments is `unknown`, not an answer.
- **Shapes.** `check` is the 07 contract unchanged, so a proof plan's `how` can name a script.
  `lookup` prints `{ summary, rows }`, and a lookup feeding a prompt puts each item's text and link in
  its rows. Any other output, a non-zero exit or 30 seconds without an answer is `unknown`.
- **Credentials are the harness's own**, as v1's sources' are ([v1 29](../v1/29-post-deploy-watch.md#sources)):
  a script reaches what the machine it runs on can reach, and nothing more.
- **Read-only cannot be enforced on code.** An MCP allowlist can ([22](../spec/22-feature-supervisor.md#sources));
  a script cannot be held to it by config. It is trusted as far as its machine's credentials allow,
  which is the operator's choice, as it is for every worker. The record of every run is what makes a
  bad one findable.

### Standing reads (push)

Once registered ([the owner sets it up](#the-owner-sets-it-up)):

- **Condition** is data, tested against the script's output: `verdict = fail`, `seen > 0`,
  `rows.length > 5`, a field above a number, or `changed` (the summary differs from the last reading).
  For a read with a prompt, the condition is the prompt's `yes`.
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

### Pull: reading while deciding

- **A query or a script** is `read_try`: it runs during the turn and its output is the tool's result.
  An answer younger than `freshMinutes` for the same read is returned from the store, so the second
  boss to ask pays nothing.
- **A prompt** is `question_ask { read, question, reason }`: the read runs, then one reading turn over
  what it found — the turn `src/agents/readingTurn.ts` already launches for priorities and signals, on
  the signals model. The answer — yes or no, the quotes, a link to each item — arrives as a
  `question_answered` event, and is stored with its sources so the same question over the same items is
  answered from the store.

### Where the watch lives

A goal's proof plan stays the goal's: _did my change work_ has an end and a verdict
([04](../spec/04-post-merge.md)). What changes:

- **A `watch` item naming a `check` script** is run by `StandingReadDesk`, not by a worker. Its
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
- A read over transcripts reaches **shared** inbox entries only. A transcript is pasted into the inbox
  ([16](../spec/16-inbox.md#not-built-yet)), and an entry is private until the operator shares it
  ([16](../spec/16-inbox.md#private-until-shared)).

## Examples

**Goal — #412, fix checkout timeouts**

- Standing read, a query on `logs`: checkout requests over ten seconds since `{since}`, with checkout
  requests as its presence; hourly until the verdict; `wake` when the count is above zero. It tried it
  with `read_try` first, saw last week's timeouts, and registered it.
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
- No script answers _which customers are on the old API_: it writes one with `script_write`, tries it,
  and uses it. A month later the module supervisor has used it too, and the operator promotes it.

**Module — billing**

- Standing read, a query on `logs`: failed requests on billing endpoints; hourly; `wake` when above
  the seven-day baseline.
- Standing read: `docs-changed --path policy/pricing.md` daily, question _"Does this change a rule in
  the module's conventions?"_; `wake` on yes, else `next`.

**Fleet**

- Standing-read health is the fleet's: any read failing three times with no live owner.
- Over transcripts or notes the fleet asks nothing: whether the fleet reads sources at all is still
  open ([bosses](bosses.md#open-questions)).

## Alignment with what is built and proposed

| Document                                                                      | How this fits                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [v1 29](../v1/29-post-deploy-watch.md)                                        | Keeps its guards and sources, enforced on the owner's tools; drops its declaration chain and fixed windows ([what is kept](#what-is-kept-from-v1-and-what-is-not)). Its windows keep running beside this.                                                           |
| [04](../spec/04-post-merge.md)                                                | Proof plan and verdict unchanged. **Changes** who may record evidence (adds the harness) and how a `watch` item is read (a desk, not a worker).                                                                                                                     |
| [02](../spec/02-supervisor.md)                                                | **Changes** _never runs commands_ to _runs scripts only through its tools, every run recorded_. **Adds** event kinds (`read_matched`, `read_failing`, `question_answered`) and events held for the next wake without causing one, which the wake does not do today. |
| [07](../spec/07-project-knowledge.md)                                         | The `check` kind is its contract. Adds `lookup` beside it, local scripts beside the project's, and a ninth project skill.                                                                                                                                           |
| [20](../spec/20-signals.md)                                                   | Signals stay the headlines for ranking and standup, and `source_changed` stays the cue. A signal that is a fixed query could later be a script with no turn; not proposed here.                                                                                     |
| [22](../spec/22-feature-supervisor.md), [24](../spec/24-module-supervisor.md) | The MCP allowlist stays for one-off queries. Library tools sit beside it, shared the same way.                                                                                                                                                                      |
| [bosses](bosses.md)                                                           | Keeps _goals do not query sources_. Answers _one skill or two_: two.                                                                                                                                                                                                |
| [insights](insights.md)                                                       | Same rule, count first. Its _before and after check_, watched for two weeks, is a standing read registered by whoever filed the finding.                                                                                                                            |
| [watch-length](watch-length.md)                                               | Its bounded reads and running totals apply to a long standing read too; settle them once, for both.                                                                                                                                                                 |
| [owed-telemetry](owed-telemetry.md)                                           | A standing read over telemetry the work adds finds nothing until it ships; the same _not seen yet, owed_ state applies.                                                                                                                                             |
| [roadmap stage 5](../roadmap.md#5--close-the-gaps)                            | A supervisor writing a script is a gap being closed: what it did not know and where it comes from now.                                                                                                                                                              |

## Options weighed

- **Every script through a pull request.** Rejected: it makes the supervisor wait on a review to learn
  something once, and most scripts are for this harness's questions. Review is for what is shared.
- **A review before a script first runs.** Rejected: an agent can do the same by hand, so it would
  slow the owner and stop nothing. Tracking every run is what is kept.
- **Supervisors run scripts with a shell.** Rejected: the guards and the record live in the tools,
  and a run outside them is invisible.
- **v1's declaration chain, ported.** Rejected: it puts what to watch in the hands of agents that are
  gone by the time the reading comes back, and an owner exists now.
- **A model judges each reading.** Rejected in v1 for good reasons, and again here.
- **Queries and scripts by the owner, local first and promoted when useful, prompts only for text
  (chosen).**

## Open questions

- **Suggesting promotion.** Manual for now. Later, the harness could suggest a local script used by
  several owners and never `unknown`.
- **Several machines.** `scriptsDir` is per checkout, so an operator running harnesses on several
  machines has a set on each until one is promoted.
- **Approval.** Whether a standing read outside a proof plan should be shown to the operator before it
  runs, or only be stoppable after.
- **Budget.** A standing read costs no tokens but does cost the source: calls per hour per source, or
  per owner.
- **Reads per owner.** A cap, as timers have five per goal ([04](../spec/04-post-merge.md#timers)).
- **The fleet's sources**, still open from bosses.
- **Who owns a handed-up read** when the feature retires: its module, or nobody.
- **Script-backed signals.** Whether a signal whose source is a fixed query should skip the signals turn.
