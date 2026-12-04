# 26 — Source reads

A supervisor learns what a source says in two ways that cost a model turn each: it wakes to react,
and it queries the project's MCP servers inside its wake to decide ([22](22-feature-supervisor.md#sources)).
Most readings learn that nothing changed, and each supervisor works out the same query again.

**Source reads** keep v2's owner and give it v1's discipline: **the owner sets up the read, the
harness runs it and guards it, and a model is spent only when the read has something to say.** Pull
— reading a source to decide — is `read_try`, run during the turn. Push — being told when something
changes — is a standing read the owner registers and the harness runs on the pulse. Monitoring is a
standing cost and a model a per-call one ([v1 29](../v1/29-post-deploy-watch.md#cost)).

It was proposed as _source scripts_. v1's post-deploy watch keeps running where configured
([04](04-post-merge.md#beside-the-v1-machinery)); this is built beside it and shares its sources.

> **Not yet built:** [questions](#questions), [proof plans](#proof-plans) and
> [in the cockpit](#in-the-cockpit).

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

## A read

A read is one of two things, written by the owner in its wake:

| Way        | What it is                                                     | Reproducible |
| ---------- | -------------------------------------------------------------- | ------------ |
| **Query**  | Text in one environment source's language, with a presence one | Yes          |
| **Script** | Code, for what one query cannot say, from the library          | Yes          |

The tools take it as `read`: `{ script, args }` or `{ source, environment, query, presence }`, each
with an optional `sinceMinutes`, how far back `{since}` reaches (a day for `read_try`). A read naming
both, or neither, is refused.

### A query

The source is v1's ([v1 29](../v1/29-post-deploy-watch.md#sources)): a name, a language and a
command per environment, declared under an environment's `watch`. The same configuration serves v1's
windows and these reads. A query names its source and, optionally, the environment; left out, it is
put to the first environment whose source the harness can run (`SourceReads`, `src/sources/reads.ts`,
through `resolveWatchSource`). A source only a person can run is not read.

It is asked through the same `EnvironmentObserver` as a window's reading, so v1's guards hold as they
are: `{since}` and `{until}` are substituted before the query reaches a shell, the query reaches it
as a variable's value, a `kql` query carries the id projection, every row must echo the id, and a
reading is killed after 30 seconds ([v1 29](../v1/29-post-deploy-watch.md#asking-the-environment)).
The id is a fresh call id, `read-<hex>`.

- A query or presence query without `{since}` is refused, and so is an aggregating query: a count is
  one row on every reading for ever ([v1 29](../v1/29-post-deploy-watch.md#a-signal-query-returns-rows-never-a-count)).
- The presence query proves the path ran. Its row count is the reading's `seen`; zero is `unknown`,
  because zero rows from the query is indistinguishable from all well
  ([v1 29](../v1/29-post-deploy-watch.md#presence-and-why-a-signal-is-not-trusted-without-one)).

## Scripts

`ScriptLibrary` (`src/sources/library.ts`) is every script this harness may run:

- **Local.** `script_write { name, description, kind, args, personal, freshMinutes, code, reason }`
  saves `<name>.mjs` and its manifest `<name>.json` under `scriptsDir` ([09](09-configuration.md)),
  default `.lubbdubb/scripts`, resolved against `repoRoot` like the other `.lubbdubb/` roots, so it
  is ignored by git and local to this checkout. The manifest records the supervisor that wrote it
  and why. A later write of the same name replaces it. From then on every supervisor of this harness
  sees it.
- **Project.** Listed in `.claude/skills/lubbdubb-sources/sources.json` in the product's repository
  (`{ "scripts": [ … ] }`, each entry's `path` relative to that folder, `scripts/<name>.mjs` when left
  out). Reviewed, versioned and runnable by hand ([07](07-project-knowledge.md#without-lubbdubb)),
  and loaded by every developer's harness. A project script replaces a local one of its name, and
  `script_write` refuses a project script's name.
- A manifest that does not parse, or names no file, is left out and recorded in the error log.

No review is needed to run a script: an agent could run the same code by hand, so a review would slow
the owner and stop nothing. What matters is that it is tracked: written with `script_write`, run with
`read_try` or a standing read, never by hand, so every run is in [the record](#the-record).

Each script declares:

| Field          | Meaning                                                                               |
| -------------- | ------------------------------------------------------------------------------------- |
| `name`         | Kebab-case; how a supervisor names it.                                                |
| `description`  | What it answers, for the supervisor choosing it.                                      |
| `kind`         | `check` (the [07 contract](07-project-knowledge.md#the-script-contract)) or `lookup`. |
| `args`         | Name, type (`string`, `number`, `boolean`) and description of each argument.          |
| `personal`     | It may return a person's details. A lookup only.                                      |
| `freshMinutes` | How long an answer may be reused; `0` never. 15 by default.                           |

### Running a script

`NodeScriptRunner` (`src/sources/scriptRunner.ts`) runs it with `node`, in `repoRoot`, with the
harness's own credentials: a script reaches what its machine can reach and nothing more. Read-only
cannot be enforced on code, as it can on an MCP allowlist ([22](22-feature-supervisor.md#sources));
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

| Supervisor | `read_try`, `script_write` | `read_register`, `read_change`, `read_stop` |
| ---------- | -------------------------- | ------------------------------------------- |
| Goal       | No                         | Yes                                         |
| Feature    | Yes                        | Yes                                         |
| Module     | Yes                        | Yes                                         |
| Fleet      | No                         | No; it hears of [failing reads](#health)    |

A goal works from its feature's notes and asks up ([22](22-feature-supervisor.md#sources)); it may
register a standing read, because its proof plan already runs scripts. The fleet supervisor reads no
source.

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

`read_register { read, everyMinutes, forHours, condition, deliver, reason }`, from a goal's, a
feature's or a module's supervisor. Nobody else registers one, and the harness never decides what to
read. It is refused — writing nothing, with why — when:

- the read itself is refused ([a read](#a-read)), or names a `personal` script;
- `everyMinutes` is under `sources.minEveryMinutes` (15) or over a week, or `forHours` over 90 days;
- the owner already holds `sources.readsPerOwner` (10) active reads;
- a `verdict` condition is set on anything but a `check` script;
- **its dry run does not answer**: the read is run once, now, and an `unknown` reading refuses it.
  The dry run is its first reading, and the baseline `changed` compares against.

No operator approval is asked: every standing read is in the cockpit with its owner and reason, and
the operator can stop any ([in the cockpit](#in-the-cockpit)). `read_change { id, everyMinutes,
forHours, condition, deliver, reason }` changes its own; a new condition closes an open episode.
`read_stop { id, reason }` stops its own. Another owner's read is refused. Each writes a `decided`
feed row. A read's `{since}` reaches back `sinceMinutes`, by default its cadence.

Table `standing_reads` (`SourceReadStore`): the owner, the read, the cadence, the end, the condition,
the delivery, the reason, the status (`active`, `stopped`, `ended`) and why, when it is next due, its
last run, its `unknown` streak, whether an episode is open and how many there were, and the last
answered summary.

### Conditions

Data, tested against the reading by `conditionMatches` (`src/sources/condition.ts`, pure):

| Condition                              | Matches                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `{ kind: 'always' }`                   | Every answered reading: a scheduled report, usually delivered `next`.             |
| `{ kind: 'changed' }`                  | The summary differs from the last answered one.                                   |
| `{ kind: 'verdict', is }`              | A check's `pass` or `fail`.                                                       |
| `{ kind: 'number', field, op, value }` | `rows` (the row count), `seen`, or a number the script printed, against a number. |

An `unknown` reading matches none of them, so no condition that means _all well_ is ever met by a
read that could not tell. Nothing asks a model whether a number is a problem
([v1 29](../v1/29-post-deploy-watch.md#what-is-deliberately-not-added-later)); a baseline or a
week-on-week change is the script's to work out and print.

### Episodes

A `verdict` or `number` condition that keeps matching enqueues once per episode, keyed
`read:<id>:episode:<n>`, as app errors are ([04](04-post-merge.md#an-error-on-the-goal)); an
answered reading that does not match clears it, and the next match is a new episode. `always` and
`changed` tell every match, keyed by the run. The event is `read_matched`: _read #<id> <read>
(<condition>): <summary>_, carrying the run, the verdict, `seen`, the row count and the values. Every
reading is stored, matched or not, so the owner sees the trend when it does wake.

### Deliver

`wake` enqueues the event as any other. `next` holds it ([02](02-supervisor.md#events)): it causes no
wake, and is claimed by the owner's next one, whatever woke it.

### The desk

`StandingReadDesk` (`src/supervisor/standingReads.ts`) is a pulse desk (`standingReads`, in the
reconcile phase, after `supervisorAppErrors`). Each pass it takes the active reads due, the longest
overdue first, at most `sources.readsPerPulse` (20), as v1 caps its windows
([v1 29](../v1/29-post-deploy-watch.md#cost)); the rest stay due for the next pass. It starts them and
never waits: a pass while readings are out starts none.

For each read, before it runs: a read whose owner retired is ended, unheard; a read past its end is
ended with one `read_ended` event, _read #<id> <read> ended; last reading: …_. Otherwise it is run —
never from the record — and its next reading is due `everyMinutes` after this one.

### Health

A read that answers `unknown` three times in a row (`FAILING_STREAK`) is a `read_failing` event, once
per streak: to its owner where the owner is live, or to the fleet supervisor where it is not (its row
is gone, or its kind is turned off) and `supervisor.fleet` is on. The fleet reads no source; this is
all it hears of reads.

## Questions

> **Not yet built.**

A question is a fixed prompt a cheap reading turn asks of the text a read found.

## Proof plans

> **Not yet built.**

A proof plan's `watch` item naming a check script is run by the harness, and its readings are
evidence.

## In the cockpit

> **Not yet built.**

Every script and standing read, with its author, reason, runs and `unknown` rate, and a Promote
press.
