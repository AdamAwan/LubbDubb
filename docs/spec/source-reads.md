---
summary: 'Queries, scripts and questions the harness runs for supervisors'
area: fleet turns
owns:
  - src/sources/**
  - src/supervisor/{standingReads,readQuestions,proofReads}.ts
  - src/supervisor/tools/{readHandUp,readTry,readSpec,scriptWrite,standingReadTools}.ts
  - src/store/{sourceReads,readQuestions}.ts
  - src/store/schema/sourceReads.ts
  - src/types/sourceReads.ts
  - src/wire/sourceReads.ts
  - src/server/routes/sourceReads.ts
  - web/src/components/{HistoryView,ReadsView}.tsx
---

# Source reads

A supervisor learns what a source says in two ways that cost a model turn each: it wakes to react,
and it queries the project's MCP servers inside its wake to decide ([feature-supervisor](feature-supervisor.md#sources)).
Most readings learn that nothing changed, and each supervisor works out the same query again.

**Source reads** keep v2's owner and give it v1's discipline: **the owner sets up the read, the
harness runs it and guards it, and a model is spent only when the read has something to say.** Pull
— reading a source to decide — is `read_try`, run during the turn. Push — being told when something
changes — is a standing read the owner registers and the harness runs on the pulse. Monitoring is a
standing cost and a model a per-call one ([post-merge](post-merge.md#cost)).

It was proposed as _source scripts_. The post-deploy watch keeps running where configured
([post-merge](post-merge.md#beside-the-proof-plan)); this is built beside it and shares its sources.

> **Not yet built:** what is [left for later](#later).

## Invariants

- **A supervisor runs a script or a query only through its tools, and every run is recorded**: who ran it, the read, its answer and how long it took. → [§](#the-record) · `test/sourceReads.test.ts`
- **A query carries `{since}` and a presence query beside it**; one without either is refused, and a reading whose presence saw nothing is `unknown`. → [§](#a-query) · `test/sourceReads.test.ts`
- **The answer proves it ran the question**: a query's rows echo the call id, a script echoes `LUBBDUBB_CALL_ID`; without it the reading is `unknown`. → [§](#running-a-script) · `test/sourceReads.test.ts`
- **A failure is `unknown`, never answered**: a refusal, a non-zero exit, a wrong shape, `seen` at zero, or 30 seconds without an answer. A check never passes having seen nothing. → [§](#running-a-script) · `test/sourceReads.test.ts`
- **Arguments are values, never command text**: each reaches a script as `LUBBDUBB_ARG_<NAME>`, a query as a variable. → [§](#running-a-script) · `test/sourceReads.test.ts`
- **A `personal` script's rows are never stored** and its answer is never reused. → [§](#the-record) · `test/sourceReads.test.ts`
- **A project script replaces a local one of its name, and a local one may not take a project script's name.** → [§](#scripts) · `test/sourceReads.test.ts`
- **A standing read is registered only when its dry run answers now**, and never over a `personal` script; an owner holds at most `sources.readsPerOwner`, read at most every `sources.minEveryMinutes`. → [§](#registering) · `test/standingReads.test.ts`
- **A condition is arithmetic, and an `unknown` reading matches none**, neither opening nor clearing an episode. → [§](#conditions) · `test/standingReads.test.ts`
- **A condition that keeps matching tells its owner once per episode**, and again only after an answered reading clears it. → [§](#episodes) · `test/standingReads.test.ts`
- **A read delivered `next` causes no wake**; its event waits for the owner's next one. → [§](#deliver) · `test/standingReads.test.ts`
- **Nothing on a cycle's path waits for a reading**, and at most `sources.readsPerPulse` run in one pulse, the longest overdue first; the rest are deferred, never dropped. → [§](#the-desk) · `test/standingReads.test.ts`
- **Three `unknown` readings in a row are news once**: for the owner, or for the fleet supervisor where the owner is not live. → [§](#health) · `test/standingReads.test.ts`
- **A read ends with its owner**: at its end it wakes its owner once; with its owner retired it ends unheard. → [§](#the-desk) · `test/standingReads.test.ts`
- **Only a feature's or a module's supervisor runs a read now or writes a script**; a goal's and the fleet's do not. → [§](#who-reads-what) · `test/sourceReads.test.ts`
- **A read of a discussion hands over shared entries only**: a private inbox entry never reaches a reading or a question. → [§](#a-discussion) · `test/sourceQuestions.test.ts`
- **A question quotes; it never judges a number**, and only a feature's or a module's supervisor asks one, never of a `personal` script. → [§](#questions) · `test/sourceQuestions.test.ts`
- **A question answers later, by event, and the same question over the same items is answered from the record**, with no turn. → [§](#questions) · `test/sourceQuestions.test.ts`
- **A proof plan's `watch` item that names a check script is read by the harness, and every reading is evidence** recorded with no worker; its event waits for the goal's next wake unless the verdict changed. → [§](#proof-plans) · `test/proofReads.test.ts`
- **A goal's `watch` item may stand on its feature's standing read** of a check script, named `read:#<id>`, rather than inventing its own; the harness reads a copy for the goal and the feature keeps its read. → [§](#proof-plans) · `test/proofReads.test.ts`
- **A read is handed up only once the goal's verdict is signed off, and only to its live feature**, which keeps it past the goal's maximum watch until it stops it or retires. → [§](#handing-a-read-up) · `test/proofReads.test.ts`
- **The operator can stop any standing read, and only the operator promotes a script**; a stopped read's owner hears of it at its next wake. → [§](#in-the-cockpit) · `test/sourceReadsCockpit.test.ts`
- **The History view shows each question asked up as one thread, from the goal to whoever settled it, the operator's answer included, every question of a source and every read, settled or not**; a read's rows never leave the store through it. Narrowed to one supervisor, it shows only what that supervisor asked, passed up or was asked, and its own reads. → [§](#the-history) · `test/sourceReadsCockpit.test.ts`
- **A question that cannot be answered is `unknown`**: the read could not tell, no reading turn can run, or the turn failed or gave no answer. An `unknown` answer neither opens nor clears an episode. → [§](#questions) · `test/sourceQuestions.test.ts`

## A read

A read is one of three things, written by the owner in its wake:

| Way            | What it is                                                     | Reproducible |
| -------------- | -------------------------------------------------------------- | ------------ |
| **Query**      | Text in one environment source's language, with a presence one | Yes          |
| **Script**     | Code, for what one query cannot say, from the library          | Yes          |
| **Discussion** | The entries of one issue's discussion file shared with agents  | Yes          |

The tools take it as `read`: `{ script, args }`, `{ source, environment, query, presence }` or
`{ discussion }`, each with an optional `sinceMinutes`, how far back `{since}` reaches (a day for
`read_try` and `question_ask`). A read naming more than one, or none, is refused.

A **prompt** is not a fourth way: it is a fixed question asked of what one of these found
([questions](#questions)). It is for what no code can answer, and never for a number.

### A query

The source is v1's ([post-merge](post-merge.md#sources)): a name, a language and a
command per environment, declared under an environment's `watch`. The same configuration serves v1's
windows and these reads. A query names its source and, optionally, the environment; left out, it is
put to the first environment whose source the harness can run (`SourceReads`, `src/sources/reads.ts`,
through `resolveWatchSource`). A source only a person can run is not read.

It is asked through the same `EnvironmentObserver` as a window's reading, so v1's guards hold as they
are: `{since}` and `{until}` are substituted before the query reaches a shell, the query reaches it
as a variable's value, a `kql` query carries the id projection, every row must echo the id, and a
reading is killed after 30 seconds ([post-merge](post-merge.md#asking-the-environment)).
The id is a fresh call id, `read-<hex>`.

- A query or presence query without `{since}` is refused, and so is an aggregating query: a count is
  one row on every reading for ever ([post-merge](post-merge.md#a-signal-query-returns-rows-never-a-count)).
- The presence query proves the path ran. Its row count is the reading's `seen`; zero is `unknown`,
  because zero rows from the query is indistinguishable from all well
  ([post-merge](post-merge.md#presence-and-why-a-signal-is-not-trusted-without-one)).

### A discussion

`{ discussion: <issue> }` reads that issue's discussion file ([discussions](discussions.md)) through
`DiscussionFiles`: its entries **shared with agents**, dated on or after `{since}`'s day or undated,
each a row with its id, kind, heading, date, `text` (cut at 4,000 characters) and `link` (the file and
the entry's block id). `seen` is the count of shared entries in the file. A private inbox entry is
never a row, so a transcript pasted into the inbox reaches no read until the operator shares it
([inbox](inbox.md#private-until-shared)). A file that is absent, or holds no shared entry, is
`unknown`; with no `discussionsDir` the read is refused.

## Scripts

`ScriptLibrary` (`src/sources/library.ts`) is every script this harness may run:

- **Local.** `script_write { name, description, kind, args, personal, freshMinutes, code, reason }`
  saves `<name>.mjs` and its manifest `<name>.json` under `scriptsDir` ([configuration](configuration.md)),
  default `.lubbdubb/scripts`, resolved against `repoRoot` like the other `.lubbdubb/` roots, so it
  is ignored by git and local to this checkout. The manifest records the supervisor that wrote it
  and why. A later write of the same name replaces it. From then on every supervisor of this harness
  sees it.
- **Project.** Listed in `sources.json` in `sources.folder` (default `.claude/skills/lubbdubb-sources`, a
  folder of the product's repository, relative to its root, that need not be a skill's), in the product's repository
  (`{ "scripts": [ … ] }`, each entry's `path` relative to that folder, `scripts/<name>.mjs` when left
  out). Reviewed, versioned and runnable by hand ([project-knowledge](project-knowledge.md#without-lubbdubb)),
  and loaded by every developer's harness. A project script replaces a local one of its name, and
  `script_write` refuses a project script's name.
- A manifest that does not parse, or names no file, is left out and recorded in the error log.

No review is needed to run a script: an agent could run the same code by hand, so a review would slow
the owner and stop nothing. What matters is that it is tracked: written with `script_write`, run with
`read_try` or a standing read, never by hand, so every run is in [the record](#the-record).

Each script declares:

| Field          | Meaning                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `name`         | Kebab-case; how a supervisor names it.                                                                           |
| `description`  | What it answers, for the supervisor choosing it.                                                                 |
| `kind`         | `check` (the [07 contract](project-knowledge.md#the-script-contract)) or `lookup`.                               |
| `args`         | Name, type (`string`, `number`, `boolean`) and description of each argument.                                     |
| `personal`     | It may return a person's details. A lookup only.                                                                 |
| `freshMinutes` | How long an answer may be reused; `0` never. 15 by default.                                                      |
| `signal`       | A project script only: the project signal it keeps with no turn ([signals](signals.md#a-signal-a-script-keeps)). |

### Running a script

`NodeScriptRunner` (`src/sources/scriptRunner.ts`) runs it with `node`, in `repoRoot`, with the
harness's own credentials: a script reaches what its machine can reach and nothing more. Read-only
cannot be enforced on code, as it can on an MCP allowlist ([feature-supervisor](feature-supervisor.md#sources));
the record of every run is what makes a bad one findable.

- **Arguments are values.** Each reaches it as `LUBBDUBB_ARG_<NAME>`, upper-cased; the period as
  `LUBBDUBB_SINCE` and `LUBBDUBB_UNTIL`; a call id as `LUBBDUBB_CALL_ID`. An argument the script does
  not declare, of the wrong type, or missing, is refused before it runs.
- **The answer** is one JSON object on stdout and exit 0. It echoes the call id as `callId`, so a
  script that ignores what it was given is `unknown`, not an answer. It carries a whole `seen` and a
  `summary`; a `check` adds `verdict` (`pass`, `fail`, `unknown`) and a `lookup` its `rows`, each an
  item with its `text` and `link` where a question will read it. Its other top-level numbers are the
  reading's `values`, which a condition may test.
- **`unknown`, never answered**: a non-zero exit (with the first line of stderr), no output, output
  that is not one object, a missing echo, `seen`, or `summary`, a check's verdict that is not one of
  the three or is `unknown`, `seen` at zero — and so never a `pass` with nothing seen — or 30 seconds
  without an answer, when it is killed.

## Read now

`read_try { read, reason }` runs a read during the turn; its reading is the tool's answer: `status`
(`answered` or `unknown`), the check's `verdict`, `seen`, `summary`, `detail` (why it is `unknown`),
`values`, the row count and up to 50 rows. A read that is refused is run as nothing and answered
`unknown` with the refusal, so the owner fixes it in the same turn.

An answered reading of the same read — the same script and arguments, or the same query, source,
environment and period — younger than its `freshMinutes` (15 for a query) is returned from the
record with `fromRecord`, so the second supervisor to ask pays nothing. An `unknown` is never reused,
nor is a `personal` script's answer. Each call writes a `read` feed row.

## The record

Table `read_runs`, one row per run (`SourceReadStore`, `src/store/sourceReads.ts`): the supervisor
key that ran it, the standing read it belongs to where it is one, the read and its key, the script,
the status, verdict, `seen`, summary, rows, row count, values and detail, when it started and how
long it took. A `personal` script's rows are never stored: they reach the turn that ran it and
nothing else. Rows past 64 KB are cut to what fits.

## Who reads what

| Supervisor | `read_try`, `script_write`, `question_ask` | `read_register`, `read_change`, `read_stop` |
| ---------- | ------------------------------------------ | ------------------------------------------- |
| Goal       | No                                         | Yes, without a prompt; and `read_hand_up`   |
| Feature    | Yes                                        | Yes                                         |
| Module     | Yes                                        | Yes                                         |
| Fleet      | No                                         | No; it hears of [failing reads](#health)    |

A goal works from its feature's notes and asks up ([feature-supervisor](feature-supervisor.md#sources)); it may
register a standing read, because its proof plan already runs scripts, but asks no question. The
fleet supervisor reads no source.

## In the wake message

A goal's, a feature's and a module's wake message ends with **Reading sources through the harness**
(`readsWakeLines`, `src/sources/wake.ts`): its own active standing reads, each with its cadence,
end, condition, delivery and last reading, so it never has to remember what it set up; every script in the library, with its arguments, kind,
origin and whether it is personal, and every source a query may read, by environment and language.
It is appended to the message, never a placeholder in a prompt.

## Standing reads

A standing read runs on a cadence its owner registered, with no model turn per reading, and tells its
owner only when its condition matches, when it keeps failing, or when it ends. Monitoring is a
standing cost and a model a per-call one; a timer that woke the supervisor to dispatch a worker to
read was two wakes and a worker per reading, to learn on most that nothing changed.

_Standing read_, not _watch_: "watch" already names v1's window, the proof plan's `watch` item and the
maximum watch.

### Registering

`read_register { read, everyMinutes, forHours, prompt, condition, deliver, reason }`, from a goal's, a
feature's or a module's supervisor. Nobody else registers one, and the harness never decides what to
read. It is refused — writing nothing, with why — when:

- the read itself is refused ([a read](#a-read)), or names a `personal` script;
- `everyMinutes` is under `sources.minEveryMinutes` (15) or over a week, or `forHours` over 90 days;
- the owner already holds `sources.readsPerOwner` (10) active reads of its own — its [proof reads](#proof-plans) aside;
- a `verdict` condition is set on anything but a `check` script;
- it has a `prompt` and a condition other than `yes`, the condition `yes` without a prompt, neither,
  or a prompt from a goal's supervisor;
- **its dry run does not answer**: the read is run once, now, and an `unknown` reading refuses it.
  The dry run is its first reading, and the baseline `changed` compares against. A prompt is not
  asked in the dry run: a turn is spent only on a reading.

No operator approval is asked: every standing read is in the cockpit with its owner and reason, and
the operator can stop any ([in the cockpit](#in-the-cockpit)). `read_change { id, everyMinutes,
forHours, condition, deliver, reason }` changes its own; a new condition closes an open episode.
`read_stop { id, reason }` stops its own. Another owner's read is refused. Each writes a `decided`
feed row. A read's `{since}` reaches back `sinceMinutes`, by default its cadence.

Table `standing_reads` (`SourceReadStore`): the owner, the read, the cadence, the end, the condition,
the delivery, the reason, the status (`active`, `stopped`, `ended`) and why, when it is next due, its
last run, its `unknown` streak, whether an episode is open and how many there were, and the last
answered summary, and the prompt.

### Conditions

Data, tested against the reading by `conditionMatches` (`src/sources/condition.ts`, pure):

| Condition                              | Matches                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `{ kind: 'always' }`                   | Every answered reading: a scheduled report, usually delivered `next`.             |
| `{ kind: 'changed' }`                  | The summary differs from the last answered one.                                   |
| `{ kind: 'verdict', is }`              | A check's `pass` or `fail`.                                                       |
| `{ kind: 'number', field, op, value }` | `rows` (the row count), `seen`, or a number the script printed, against a number. |
| `{ kind: 'yes' }`                      | The read's prompt answered `yes` ([questions](#questions)); the default with one. |

An `unknown` reading matches none of them, so no condition that means _all well_ is ever met by a
read that could not tell. Nothing asks a model whether a number is a problem
([post-merge](post-merge.md#what-is-deliberately-not-added-later)); a baseline or a
week-on-week change is the script's to work out and print.

### Episodes

A `verdict`, `number` or `yes` condition that keeps matching enqueues once per episode, keyed
`read:<id>:episode:<n>`, as app errors are ([post-merge](post-merge.md#an-error-on-the-goal)); an
answered reading that does not match clears it — for `yes`, only a `no` — and the next match is a new
episode. `always` and
`changed` tell every match, keyed by the run. The event is `read_matched`: _read #<id> <read>
(<condition>): <summary>_, carrying the run, the verdict, `seen`, the row count and the values; with a
prompt, the question's answer, why and quotes in place of the summary. Every
reading is stored, matched or not, so the owner sees the trend when it does wake.

### Deliver

`wake` enqueues the event as any other. `next` holds it ([supervisor](supervisor.md#events)): it causes no
wake, and is claimed by the owner's next one, whatever woke it.

### The desk

`StandingReadDesk` (`src/supervisor/standingReads.ts`) is a pulse desk (`standingReads`, in the
reconcile phase, after `supervisorAppErrors`). Each pass it takes the active reads due, the longest
overdue first, at most `sources.readsPerPulse` (20), as v1 caps its windows
([post-merge](post-merge.md#cost)); the rest stay due for the next pass. It starts them and
never waits: a pass while readings are out starts none.

For each read, before it runs: a read whose owner retired is ended, unheard; a read past its end is
ended with one `read_ended` event, _read #<id> <read> ended; last reading: …_. Otherwise it is run —
never from the record — and its next reading is due `everyMinutes` after this one. A read with a
prompt that answered is then asked its question, and the desk waits for that answer before the next
read; it is still beside the cycle, never on its path.

### Health

A read that answers `unknown` three times in a row (`FAILING_STREAK`) is a `read_failing` event, once
per streak: to its owner where the owner is live, or to the fleet supervisor where it is not (its row
is gone, or its kind is turned off) and `supervisor.fleet` is on. The fleet reads no source; this is
all it hears of reads.

## Questions

A question is for what no code can answer — _did a customer ask for scheduled exports?_ of a
transcript or a document. A read finds the text; a cheap reading turn reads it. It extracts and
quotes; it never judges a number, which keeps v1's settled rule that nothing asks a model whether a
reading is a real regression ([post-merge](post-merge.md#what-is-deliberately-not-added-later)).
A condition on a query or a script stays arithmetic.

- **`question_ask { read, question, reason }`**, from a feature's or a module's supervisor, opens the
  question and answers `{ question, status: 'asking' }` at once. The read runs (from the record where
  fresh), then the question is asked beside the wake. The answer arrives as a `question_answered`
  event, _question #<id> on <read> "<question>": <answer> — <why>_, carrying the quotes, the run and
  whether it came from the record. Refused — writing nothing — when the read is refused or names a
  `personal` script. Writes a `read` feed row.
- **A standing read with a `prompt`** asks it of each answered reading, and its condition is the
  prompt's `yes` ([conditions](#conditions)). Its answer rides on `read_matched`; no
  `question_answered` is sent for it.
- **The turn.** `ReadQuestions` (`src/supervisor/readQuestions.ts`) asks one question at a time, in
  the reading turn priorities and signals use (`ClaudeQuestionBrain`, `src/sources/questionBrain.ts`,
  over `src/agents/readingTurn.ts`), on the signals model and effort, with no MCP server: it reads the
  items it is handed and nothing else. Its system prompt is `read-question`
  ([configuration](configuration.md)); the question and the items are the turn's user message, never
  interpolated. Each item is its `link`, its other fields and its `text`, up to 60,000 characters in
  all; what is cut is named. The answer is the last JSON object: `answer` (`yes`, `no`, `unknown`),
  `why`, and up to ten `quotes`, each its `text` (cut at 500) and `link`. Tests inject `questionBrain`;
  where no turn can launch it is null.
- **What costs no turn.** A read that answered no items is `no`. The same question over the same
  items — a hash of the question and the rows — is answered from the newest stored `yes` or `no`, with
  `fromRecord`. An `unknown` is never reused.
- **`unknown`**: the read answered `unknown`, no reading turn can run here, the turn failed, hit a
  usage limit, or gave no answer that parses. A question a restart left open is answered `unknown`
  at boot, so none waits for good.
- **Privacy.** A `personal` script is never asked a question: its rows are never held past the turn
  that ran it. A [discussion](#a-discussion) read hands over shared entries only. The prompt forbids a
  person's details in a quote or in `why`.

Table `read_questions` (`ReadQuestionStore`, `src/store/readQuestions.ts`): the owner, the standing
read it was asked for, the question, reason and read, the run it read, the items' hash, the status
(`asking`, `answered`), the answer, quotes and why, whether it came from the record, and when it was
asked and answered.

## Proof plans

A goal's proof plan stays the goal's: _did my change work_ has an end and a verdict
([post-merge](post-merge.md)). A check script keeps the 07 contract, so a plan's `how` can name one; read
by a worker on a timer, that was two wakes and a worker per reading.

- **A `watch` item whose `how` is the name of a `check` script** that takes no argument, or only a
  string `environment` (given the item's own), is read by the harness. `setUpProofReads`
  (`src/supervisor/proofReads.ts`), at the start of each pass of the standing-read desk, sets up one
  standing read per such item of a goal's **accepted** plan once the goal's watch has started: owned
  by the goal, every 60 minutes, its `{since}` the hour, ending at the watch's limit, delivered
  `next`, with `proof_item` naming the item. It is set up once per goal, item and wording — one the goal
  stopped is not set up again while the plan words the item the same way; a newer wording is a new
  question and is read — and does not count against `sources.readsPerOwner`. Each pass reads
  the newest accepted plan: an item it words differently, by a supervisor's new version or an
  operator's [edit](post-merge.md#the-operator-edits-or-reads-an-item), has its read ended
  (_superseded by proof plan v<n>_) and a new one set up from the new wording; one it no longer carries
  has its read ended (_dropped from proof plan v<n>_). A read the harness ended that way is not a read
  the goal stopped: a later plan that words the item as that read did, or carries it again, sets one
  up afresh. A `watch` item
  a skill shows is still a worker's to read ([post-merge](post-merge.md#timers)).
- **Each reading is evidence** (`recordProofReading`): the item, the environment, the verdict
  (`unknown` where the reading was), `seen`, the summary, and under it the run's status, detail,
  values and rows; no worker. Its `evidence` event is held unless the verdict differs from the item's
  last, so a goal hears of a change, and sees the rest when it wakes. A proof read tells nothing
  through its condition, and ends at the limit without a `read_ended`: `watch_limit` says it.
- This changes 04's _a supervisor cannot record evidence; a worker does_ to _a worker or the harness
  does_ — still never the supervisor.
- A goal's wake lists its proof reads with their item ([in the wake message](#in-the-wake-message)).

- **A `watch` item may stand on its feature's standing read** instead of inventing one: its `how` is
  `read:#<id>`. `proof_plan_write` refuses it unless the item is a `watch`, the goal has a live
  feature, and the read is that feature's, `active`, and a script read of a `check` script, so each
  reading carries a verdict (`featureReadRefusal`). Once the plan is accepted and the watch started,
  `setUpProofReads` sets up a proof read like any other, its spec a copy of the feature's read with
  `{since}` the hour; the feature's own read is untouched. A copy, not a share: the goal's readings
  keep its own cadence and end, and the feature stopping its read later does not stop the goal's.
  The plan's rule that something looks for `effect` or `usage` still holds. The Supervisor pane
  shows the item's `how` as _its feature's standing read #<id>_.

### Handing a read up

Ongoing health — _are export errors creeping up_ — has no end, and a goal does.
`read_hand_up { id, condition, deliver, reason }`, from a goal's supervisor only, hands one of its
active standing reads to the live supervisor of its feature (`liveFeatureOf`). It is refused until
the goal's verdict is signed off (its `outcome` task is done), and where the goal has no live
feature. The read keeps its id and history; its owner becomes the feature, `handed_from` the goal,
and it runs with no end, past the goal's maximum watch, until the feature stops it or retires
([the desk](#the-desk)). A proof read stops recording evidence; unless a condition is given it
becomes `verdict = fail`, delivered `wake`. Writes a `decided` feed row. The feature's wake lists it
as handed up from the goal.

## In the cockpit

The Sources tab's **Reads** view ([inbox](inbox.md#the-sources-tab)), from
`GET /api/source-reads` (`src/server/routes/sourceReads.ts`, wire `SourceReadsPage`):

- **Standing reads**, active first: the id, the read, its owner (and the goal it was handed up
  from), its cadence, proof item or prompt, its `unknown` streak, its reason and its last reading,
  with **Stop**. `POST /api/source-reads/:id/stop` stops it, _stopped by the operator_, and enqueues
  a held `read_ended` for its owner's next wake; a read no longer active is refused (409).
- **Scripts**, local and project: the description, kind, origin and whether it is personal; how
  often it ran and the share that answered `unknown` (`scriptRunCounts`); for a local one, the
  supervisor that wrote it, when and why, and **Promote**. Runs and `unknown` rate are what tell the
  operator what to promote and what to delete.

No operator approval is asked before a standing read runs: every one is here with its owner and
reason, and any can be stopped. A read a proof plan names is covered by the plan's acceptance.

### The history

The Sources tab's **History** view (`web/src/components/HistoryView.tsx`) is how the operator sees
whether the supervisors are finding out what they need: asking up the chain rather than guessing, and
reading the sources rather than not. It is a log, not a gate, from `GET /api/source-history?limit=<1..500>`
(default 100, wire `SourceHistoryPage`), each list newest first. With `owner=<key>` it is narrowed to
one supervisor — a goal's, a feature's (by its issue number) or a module's (its negative key): the
questions it asked, passed up or was asked, and its own questions of a source and reads. That is the
History view of the goal page's Supervisor tab ([feed](feed.md#in-the-cockpit)).

- **Asked up**: a goal's question to its feature's supervisor, or its agent's to the goal's own where it has no feature (`feature_questions`, [feature-supervisor](feature-supervisor.md#questions))
  and a question passed up to a module's (`module_questions`, [module-supervisor](module-supervisor.md#questions)),
  with how it was settled — waiting, answered by its owner, passed to the module, passed to the
  operator, or withdrawn because its agent ended or was answered another way — and the answer, the feature's note and the gap where there is one. A settled question
  stays, which a supervisor's card, listing only the open ones, does not show.
- **Cards**: the operator's card (`Escalation`) for each question above that was passed to them, so
  the operator's answer, or dismissal, is drawn where the question ends.
- **Asked a source**: each `question_ask` and standing read's question ([questions](#questions)),
  its answer, why and quotes.
- **Reads**: each run from [the record](#the-record), now or standing, with its status, summary, row
  count and `seen`. Its rows are left out: they are up to 64 KB a run.
- Every module, so a module supervisor's negative key is drawn by name.

**A question asked up is one thread.** A goal's question, the module question it was passed up as
(joined by `ModuleQuestion.fromQuestion`), the card it reached and the operator's answer are drawn as
one entry, each hop a step under it, tagged with where it ended: answered by the feature, the module
or the operator, dismissed, or waiting on one of them. A module question whose goal question is not
on the page — a feature's own, or one whose start fell past the limit — starts its own thread.

The view merges them into one list by time, with a filter by kind and one line of counts: how many
questions were answered by their owner, passed on, or are waiting. It reads every 30 seconds.

A source a supervisor queries straight through its MCP servers ([feature-supervisor](feature-supervisor.md#sources))
is not in it: those calls go from Claude Code to the server and are seen only in the supervisor's
transcript.

### Promoting a script

Promotion is the operator's press only. `POST /api/source-scripts/:name/promote` queues a `code` job
whose prompt is `source-script-promote` ([configuration](configuration.md)) with the script's manifest entry
— its author and reason beside it — and its code appended, never interpolated, after the project's
`sources.folder` and `sources.skill`, appended the same way so an override written before them still
gets them. The worker copies the script into `scripts/` in that folder, adds its entry to its
`sources.json` (creating the skill where there is none, [project-knowledge](project-knowledge.md)), and opens a
pull request. Once merged,
the project's copy replaces the local one by name ([scripts](#scripts)). A project script is refused
(409), an unknown name is 404.

## What is kept from v1, and what is not

| v1                                                                        | Here                                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| No model per reading                                                      | Kept                                                                                 |
| The guards — `{since}`, presence, the id echo, the kill — and the dry run | Kept, enforced on the owner's tools, each refusal saying what to fix                 |
| Sources: a name, a language, a command per environment                    | Kept, and shared: the same config serves v1's windows and these reads                |
| Declared by planner hint, operator tick, assessor, operator acceptance    | **Dropped.** The owner declares; a proof plan's acceptance covers the reads it names |
| One fixed window per environment, opened by an arrival                    | **Dropped.** The owner sets the cadence and the end                                  |
| A verdict per window and a bench row                                      | **Dropped.** A matched condition is an event to the owner, who decides what it means |
| A source only a person can run, asked twice                               | Not read: the harness cannot run it on a schedule                                    |
| Only after a deploy                                                       | Any time: before a feature is planned as much as after a goal ships                  |

v1's guards exist because a check that is quietly wrong reads as good news. Its declaration chain put
what to watch in the hands of agents gone by the time the reading came back; an owner exists now.

Rejected along the way: every script through a pull request (the owner would wait on a review to
learn something once, and most scripts are for this harness's questions — review is for what is
shared); a review before a script first runs (an agent could run the same code by hand, so it would
stop nothing); supervisors running scripts with a shell (the guards and the record live in the tools,
and a run outside them is invisible); and a model judging each reading.

## Later

- **Suggesting promotion**: the harness could suggest a local script used by several owners and never
  `unknown`. Promotion stays a manual press until then.
- **Several machines**: `scriptsDir` is per checkout, so an operator running harnesses on several
  machines has a set on each until one is promoted.
- **Budget per source**: a standing read costs no tokens but does cost the source; a cap per source
  per hour, beside the per-owner and per-pulse caps.
- **The fleet's sources**: it hears only of [failing reads](#health) and reads none itself.
