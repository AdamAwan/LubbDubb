---
summary: "One turn that keeps summaries of the project's slow-moving signals"
area: fleet turns
owns:
  - src/signals/**
  - src/system/systemSignals.ts
  - src/store/signals.ts
  - src/store/schema/signals.ts
  - src/supervisor/sourceChanged.ts
  - src/types/signals.ts
  - src/wire/signals.ts
  - src/server/routes/signals.ts
  - web/src/components/{SignalsView,SignalRow,SignalsSection}.tsx
---

# Signals

The priorities turn ([priorities](priorities.md)) and the standup turn ([standup](standup.md)) weigh the
same slow-moving facts about the project: what the company is aiming for, how much each feature is
used, which customers a live bug is hitting. Fetching those through the project's MCP servers on
every turn costs time and money for answers that change quarterly, daily, at most hourly.
**Signals** splits the work: one fleet-wide model turn fetches each signal when it goes stale and
LubbDubb stores the summary it writes, for the other turns to read.

What the signals are is the **project's**: its `lubbdubb-signals` skill ([project-knowledge](project-knowledge.md))
names each one, where it is, the query that reads it, how long it stays fresh and what to keep of
it. **When to refresh, where the summaries are kept and who is handed them is LubbDubb's.** LubbDubb
never knows a signal's name or source.

The ranking turn is handed every stored summary with its queue, stale ones marked, and is woken
again when a refresh writes a signal after its current order started ([priorities](priorities.md#what-it-is-shown)).
A summary is generic by design: the ranking is meant to rank from each owner's own case for its work,
and to keep the summaries as a check on those cases ([priorities](priorities.md#the-owners-case)).
It never waits for a refresh: stale beats none. The standup turn is handed the same section at the
end of its record ([standup](standup.md#what-it-is-shown)), as context for why a goal matters, and
never waits for a refresh either. A pull request's reviewers — the fleet review and the description
check — are handed the entries on its goal's feature and module, and the unscoped ones
([who reads them at review](#who-reads-them-at-review)), as evidence for how far the change reaches
and what it leaves out.

The operator sees the summaries on the Sources tab's **Signals** view and can ask for every
signal to be refreshed at once ([in the cockpit](#in-the-cockpit)).

Signals are a headline per source, for turns that need one fast and cheap. They are not how an owner
learns a source in depth: a feature supervisor queries the project's sources itself, through the
same MCP config ([feature-supervisor](feature-supervisor.md#sources)), and so does a module supervisor
([module-supervisor](module-supervisor.md#sources)). Signals are what tells an owner **when** to look: a signal
may split into **entries**, each naming the feature or module it concerns, and a refresh that changes
an entry wakes its owner with the entry as a cue ([who it wakes](#who-it-wakes)).

## Invariants

- **The signals turn reads and writes nothing else**: no tool that edits, runs or dispatches, and its answer changes no state but the stored summaries and its own record. → [§](#the-turn) · `test/fleetReadingTurns.test.ts`
- **A turn runs only when a summary is missing or stale and a turn that reads them will run soon**: work waiting for a slot, or the standup due within the hour. → [§](#when-it-wakes) · `test/signals.test.ts`
- **A refresh that fails, or hits a usage limit, keeps every old summary**; only an answer that parses writes one. → [§](#the-record) · `test/signals.test.ts`
- **A stale signal a successful refresh leaves out is not asked for again for `signals.minFreshMinutes`.** → [§](#the-record) · `test/signals.test.ts`
- **Only well-formed signals are kept**: a kebab-case name, a non-empty summary or at least one entry, each name once, at most thirty, each summary cut to 2,000 characters, each freshness clamped to the configured range. → [§](#the-answer) · `test/signals.test.ts`
- **Only well-formed entries are kept**: a non-empty summary, at most one of a feature number or a module name, each scope once per signal, at most fifty, each cut to 2,000 characters; a signal with entries and no summary is headed by its unscoped entry, else by the scopes it covers. → [§](#the-answer) · `test/signalEntries.test.ts`
- **A refresh that changes an entry wakes its owner once; one that leaves it unchanged, or removes it, wakes no one.** → [§](#who-it-wakes) · `test/signalEntries.test.ts`
- **An unscoped entry wakes every live module supervisor, or every live feature supervisor where none lives**; a scoped entry whose owner is not live wakes no one. → [§](#who-it-wakes) · `test/signalEntries.test.ts`
- **The signals turn is handed every live feature and module supervisor's scope.** → [§](#what-it-is-shown) · `test/signalEntries.test.ts`
- **The ranking and standup turns are handed headlines, never a scoped entry.** → [§](#what-it-is-shown) · `test/signalEntries.test.ts`
- **A pull request's reviewers are handed only entries scoped to its goal's feature or module, and unscoped ones**; never another owner's. A goal under no feature or module is handed unscoped entries only. → [§](#who-reads-them-at-review) · `test/signalEntries.test.ts`
- **Review never waits on, or starts, a signals refresh**; a stale entry is handed marked stale. → [§](#who-reads-them-at-review) · `test/signalEntries.test.ts`
- **With `signals.enabled` off, or no entry that applies, the review and description-check prompts are unchanged.** → [§](#who-reads-them-at-review) · `test/signalEntries.test.ts`
- **Every refresh, including a failed one, is stored**, and a refresh a restart left `running` is marked `failed` on boot. → [§](#the-record) · `test/signals.test.ts`
- **An operator's ask refreshes every signal, fresh or stale, whoever needs them**, and is refused while a turn runs, while refreshes are paused on a usage limit, or where no turn can launch. → [§](#asking-for-a-refresh) · `test/signals.test.ts`
- **Nothing on a cycle's path waits for a signals turn.** → [§](#when-it-wakes) · `test/fleetReadingTurns.test.ts`
- **The project's MCP servers are reachable only when the operator names their file in `sources.mcpConfig`.** → [§](#the-turn) · `test/fleetReadingTurns.test.ts`
- **A signal a project script declares is kept by running that script, never by the turn**: the turn is told to leave it out, what it answers for it anyway is dropped, and a script's staleness never wakes a turn. → [§](#a-signal-a-script-keeps) · `test/scriptSignals.test.ts`
- **A script refresh costs no turn**: it is not counted against `signals.wakesPerHour`, and runs only while a consumer needs the signals soon, or on the operator's ask. → [§](#a-signal-a-script-keeps) · `test/scriptSignals.test.ts`
- **A script that fails keeps the old summary, is said once until it answers again, and is retried after `signals.minFreshMinutes`.** → [§](#a-signal-a-script-keeps) · `test/scriptSignals.test.ts`
- **Only a project script that is not `personal` keeps a signal**, and a bad declaration keeps the script as a read and is reported once. → [§](#a-signal-a-script-keeps) · `test/scriptSignals.test.ts`
- **A script run that gives its signal back unchanged does not wake the ranking turn.** → [§](#a-signal-a-script-keeps) · `test/scriptSignals.test.ts`

## When it wakes

`SignalsDesk` (`src/signals/signalsDesk.ts`) runs at the end of every cycle. It starts a turn when
all of these hold:

- `signals.enabled` is on and no signals turn is running.
- Refreshes are not paused on a usage limit, and not held on a refused Claude login ([supervisor](supervisor.md#a-login-that-has-expired)).
- **A summary is out of date**: some stored signal is past its fresh-until time, or none is stored
  and no refresh has succeeded in the last day. The day stops a project whose skill names no signal
  (or that has no skill) from waking a turn every cycle to learn that again.
- **A consumer needs them soon** (`src/signals/needsSoon.ts`): `priorities.enabled` is on and an Up
  next item is `waiting` — the ranking turn has work to order — or `standup.enabled` is on, today's
  `standup.time` is less than an hour away or past, and today's scheduled update has not started —
  or a feature or module supervisor is live (`anyBossLive`, `src/supervisor/sourceChanged.ts`), so a
  changed entry would wake someone. Fresh summaries for nobody are not worth a turn.
- Fewer than `signals.wakesPerHour` turns started in the last hour. When the budget holds a turn,
  one `refused` feed row says so, until a turn starts again.

They are tested cheapest first: the consumers before the store (the ranking and standup before the
live supervisors, which are read from it), and the freshness by a count and
the soonest fresh-until time before any summary is read; the summaries are loaded only for a turn
that starts.

The turn runs beside the cycle and is never awaited by it.

### Asking for a refresh

`POST /api/signals/refresh` (`SignalsDesk.refreshNow`) starts a turn at once, runs every
[script signal](#a-signal-a-script-keeps), and answers `202 { id }`, whatever the summaries' freshness, whether a consumer needs them soon, the hourly
budget or `signals.enabled` — the operator asked. Its wake message says the operator asked for
every signal, and asks for the fresh ones too. It is refused with `409` and why while a signals turn
runs, while refreshes are paused on a usage limit, while the Claude login is refused ([supervisor](supervisor.md#a-login-that-has-expired)), or where there is no brain. The turn it starts
counts against `signals.wakesPerHour` for the turns the desk starts itself.

## A signal a script keeps

Most signals need a model: they are read through an MCP server and summarised. Some are one script's
answer — a count of errors, a usage table — and a turn spent on those buys nothing a script does
not. So a **project** script ([source-reads](source-reads.md#scripts)) may declare a `signal` in
`sources.json`, and that signal is kept by running the script on the pulse, with no model turn:

```json
{
  "name": "recent-errors",
  "kind": "lookup",
  "signal": {
    "name": "live-bugs",
    "freshForMinutes": 60,
    "sinceMinutes": 10080,
    "args": { "match": "" },
    "entriesBy": "module"
  }
}
```

| Field             | Meaning                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `name`            | The signal's name; the script's when left out.                                                   |
| `freshForMinutes` | How long its summary stays fresh, clamped as a turn's answer is.                                 |
| `sinceMinutes`    | How far back `LUBBDUBB_SINCE` reaches; a day when left out.                                      |
| `args`            | The script's arguments, held to its declared ones as any read's are.                             |
| `entriesBy`       | `feature` or `module`: the row field its rows are split into entries by; none, a headline alone. |

A local script (`script_write`) keeps none: a signal is the project's, reviewed in its repository. A
`personal` one keeps none either, since summaries are stored and shown. A `personal` script's
declaration, or one that does not parse, is recorded in the error log once per message — the library
is listed every pulse — and the script stays a read like any other, keeping no signal. Where two scripts name one signal, the first by script name keeps it.

`SignalsDesk` runs the due ones at the end of every cycle, one at a time, beside the cycle and never
awaited by it (`src/signals/scriptSignals.ts`). One is due when it is missing or stale and a consumer
needs the signals soon ([when it wakes](#when-it-wakes)); the operator's ask
([below](#asking-for-a-refresh)) runs every one, fresh or not. The run is `SourceReads.runSignalScript`
— the same refusals, runner and output contract as any read, recorded here and not in the reads'
record.

- **Answered**: the script's `summary` is the headline. With `entriesBy`, its rows are grouped by
  that field — a feature as a whole number, a module as a name — each entry the group's `text`s
  joined by `; `, in the order its scope first appears; a row without the field, or without `text`,
  is in no entry. The limits are a turn's ([the answer](#the-answer)). The entries that changed wake
  their owners as a turn's do ([who it wakes](#who-it-wakes)). A run that gives back the same summary
  and entries leaves the time the signal last changed alone, so it does not wake the ranking turn
  ([priorities](priorities.md#what-it-is-shown)); a script that keeps a signal answers a summary that
  changes only when what it says does — no clock, no count that grows every run.
- **`unknown`** — a refusal, a non-zero exit, a wrong shape, nothing seen: the old summary stands, the
  signal is retried after `signals.minFreshMinutes`, and one `error` feed row says why, until it
  answers again.

Each run is a `signal_refreshes` row naming its script, with no cost. It is not counted against
`signals.wakesPerHour` and is not the last turn the day's rule reads ([when it wakes](#when-it-wakes)).
A feed row is written only when an entry changed, when it fails, or when it answers again after
failing, so a quiet signal writes nothing.

The turn's freshness test leaves the script signals out: a stale one wakes no turn. Its wake message
lists them under **Kept by a script, not by you** and leaves them out of the signals it shows, and a
signal of theirs in its answer is dropped, so the two never write over each other.

## What it is shown

The wake message (`src/signals/message.ts`) is the turn's user message, sent after the `signals`
prompt and never interpolated into it. It carries why it woke, the time, and every stored signal by
name with its summary, when it was fetched and how long ago, and either **stale** since its
fresh-until time or fresh until it. It asks for the stale ones and any the skill names that are not
listed, and says a signal left out keeps its summary; when the operator asked, it asks for every
signal the skill names, the fresh ones too, and the prompt says that is the one time to fetch a
fresh one. A signal with entries lists them in full where it is to be refreshed (stale, or every
signal on the operator's ask), so an entry nothing changed can be given back word for word; a fresh
one names only the scopes it is split into. Before that, under **Who an entry can name**, it lists every live feature supervisor's feature by
number, with its title where the tracker's last reading has it, and every live module supervisor's
module by name (`liveOwners`, `src/supervisor/sourceChanged.ts`), so the turn can scope an entry
without the project's skill naming them; with none live, it says an entry scoped to one wakes no one.
The message ends with how to answer `entries`, so an
operator's override of the prompt that never learned them still hears it.

The **Project signals** section the ranking and standup turns are handed is rendered by the same
module, so both read the signals alike. It carries each signal's headline and, where it says more, its
unscoped entry — never a scoped one, which is its owner's business and would crowd the section.

## The turn

One headless Claude Code turn (`src/signals/runner.ts`), a reading turn launched exactly as the
priorities turn's is ([priorities](priorities.md#the-turn)), with these differences:

- The system prompt is the `PromptId` `signals` (`src/signals/prompt.ts`, sample in
  `docs/prompt-templates/signals.md`), operator-overridable. Its one placeholder is `{skill}`,
  `signals.skill`. The prompt tells it never to keep a secret or a person's details in a summary,
  since summaries are stored and shown.
- Tools: reading (`Read`, `Grep`, `Glob`, `Skill`) and, where `sources.mcpConfig` names a file,
  every tool of that file's MCP servers, with `--strict-mcp-config`. `sources.tools` does not narrow
  it: that list is what a feature supervisor may call ([feature-supervisor](feature-supervisor.md#sources)). A file
  that cannot be read fails the refresh, naming `sources.mcpConfig`.
- Model `signals.model`, effort `signals.effort`, ten-minute limit, and a rejected `rate_limit_event`
  pauses refreshes until the reset it names (an hour when it names none).

`SignalsBrain` (`src/signals/brain.ts`) is the seam: `refresh({ refreshId, message }) →
Promise<TurnOutcome>`. A test injects one as the `signalsBrain` build option. Where none is injected
and a real `claude` may not be launched (a test runner, or a faked transport), there is no brain and
the desk never wakes.

## The answer

The turn ends with a JSON object as the last thing it writes, in a ```json fence or bare:

```json
{
  "summary": "One line on what was refreshed",
  "signals": [{ "name": "live-bugs", "summary": "Export timeout: 12 customers, 3 days", "freshForMinutes": 60 }]
}
```

A signal may carry `entries` beside its summary, where the skill splits it by feature or module:

```json
{
  "name": "live-bugs",
  "summary": "Two areas hurting",
  "entries": [
    { "feature": 50, "summary": "Export timeout: 12 customers" },
    { "module": "billing", "summary": "Charges failing since Tuesday" },
    { "summary": "Login slow for everyone" }
  ],
  "freshForMinutes": 60
}
```

`feature` is the Feature's issue number ([feature-supervisor](feature-supervisor.md)); `module` is the module's
name as `moduleOf` gives it ([module-supervisor](module-supervisor.md)); an entry with neither concerns everyone,
such as company goals.

`parseSignals` (`src/signals/answer.ts`) reads the last JSON object in the text. A signal is dropped
when its name is not kebab-case (lowercase letters and digits joined by single hyphens, at most 64
characters), repeats one already kept, or it has neither a summary nor a kept entry; past thirty, the
rest are dropped. A summary is cut to 2,000 characters. An entry is dropped when its summary is empty,
it names both a feature and a module, its feature is not a whole number of at least 1, its module is
not a non-empty string of at most 200 characters, or its scope (the feature, the module, or everyone)
repeats one already kept in the signal; past fifty, the rest are dropped. Each entry's summary is cut
to 2,000 characters on its own, so one busy module's entry never crowds out another's. A signal with
entries and no summary is headed by its unscoped entry's summary, else by `Split by feature #50,
module billing.`; the headline is what the ranking and standup turns read. `entries` that is not a
list keeps none. `freshForMinutes` is clamped to
[`signals.minFreshMinutes`, `signals.maxFreshMinutes`]; one that is missing or not a number is the
minimum. An answer with no JSON object, or no `signals` list, fails the refresh. An empty list is an
answer: the project names no signal.

## The record

Table `project_signals` (`src/store/signals.ts`, reached as `store.signals`): one row per signal
name, with its summary, when it was fetched, when it stops being fresh (fetched plus its
`freshForMinutes`) and the refresh that wrote it. A successful refresh upserts every signal it kept
and leaves the others as they were; a failed or limited one writes none. A signal a successful
refresh leaves out while it is already stale — its source could not be reached — keeps its summary
and fetched time, but its fresh-until time moves to `signals.minFreshMinutes` from then, in the same
transaction: a dead source is retried on the freshness schedule, not every time the hourly budget
allows. A signal a script keeps is left alone by this: its retry is its own
([a signal a script keeps](#a-signal-a-script-keeps)).

`changed_at` is when a refresh last changed the signal: a turn's always does; a script's run only
when its summary or entries differ (null on a row from before the column, read as `fetched_at`). The
ranking turn's "refreshed since your order" test reads the newest of them (`lastFetchedAt`).

Table `signal_entries`: one row per signal and scope (`feature:<n>`, `module:<name>` or `everyone`),
with its feature or module, its summary and its place in the answer. A signal a successful refresh
returns has its entries replaced by exactly those it returned — none where it returned none — and
`endRefresh` answers the entries that are new or whose summary differs from the one they replaced,
for [who it wakes](#who-it-wakes). A signal it leaves out keeps its entries. Removing a signal no
refresh returned removes its entries. After a successful refresh,
a signal no refresh has returned for `signals.dropAfterDays` days is removed, so a signal renamed or
taken out of the skill does not linger.

Table `signal_refreshes`: an id, when it started and ended, its status (`running`, `ok`, `failed`,
`unauthenticated`, `limited`; an `unauthenticated` one is left out of the hourly budget, [supervisor](supervisor.md#a-login-that-has-expired)), the summary or why it failed, its cost, and the `script` that ran it — null for a turn, a column
added in place on an older database. Rows older than
`supervisor.feedRetentionDays` are removed on the feed's window, except one still `running`. On
boot, a refresh a restart left `running` is marked `failed`.

Each refresh writes feed rows with no goal ([feed](feed.md#rows)), its id as their wake: `woke`
(why it woke), then `decided` with how many signals it kept, how many entries changed and how many
supervisor wakes that enqueued, how many it dropped or removed, and its summary, or `error` with why
it failed.

## Who it wakes

After a successful refresh, `SignalsDesk` hands the changed entries to `tellSourceChanged`
(`src/supervisor/sourceChanged.ts`), which enqueues a **`source_changed`** event to each entry's owner:

- a feature's entry → that feature's supervisor, where it is live ([feature-supervisor](feature-supervisor.md#what-wakes-it));
- a module's entry → the supervisor of the module of that name, where it is live ([module-supervisor](module-supervisor.md#what-wakes-it));
- an unscoped entry → every live module supervisor, which hands down what matters in its notes; with
  no live module supervisor, every live feature supervisor.

No owner alive, nothing is enqueued. The event's summary is `<signal> (<scope>): <entry>` and its
payload the signal and the scope. Its dedupe key holds the refresh, the signal, the scope and the
owner, so one refresh enqueues at most one event per entry per owner, and a later refresh that changes
the entry again wakes it again. The entry is only the cue: the owner's wake message says so and tells
it to query the source for the rest ([feature-supervisor](feature-supervisor.md#sources)). `source_changed` is in
`FEATURE_EVENT_KINDS` and `MODULE_EVENT_KINDS`; a goal or the fleet supervisor never hears it.

## Who reads them at review

The two questions a reviewer must answer that the diff cannot — how far it reaches if it is wrong,
and what it leaves out ([pull-request-descriptions](pull-request-descriptions.md#the-operator-writes-the-description)) —
turn on who uses the feature, where it runs, and which live bugs and customer asks sit on it. Those
are signals. So the `pr-review` prompt of a pull request whose issue is known, and the
`pr-description-check` and `pr-answers` prompts, get a **What the project's signals say about this work** section
(`reviewSignalsNoteFor`, `src/signals/review.ts`), appended after the template — after the alignment
note on a review — never interpolated, so an operator's override of either prompt still receives it.

Which entries: the goal's feature is the one it is placed under (`feature_goals`), or the issue itself
where it is a Feature; its module is that feature's module by name, or, for a goal with no feature, the
module it was placed in (`module_goals`). An entry scoped to that feature or module, or to no one, is
handed; any other is not — it is another owner's business. Placement is read whether or not the
owner's supervisor is live: the entry is a fact about the work either way. Each signal with an entry
handed is listed by name, how long ago it was fetched and **stale** or fresh, with its entries under
their scopes. A signal with none is left out; with none at all, nothing is appended.

Nothing is fetched for a review: the section reads what is stored, and a stale entry is marked stale,
as it is for the ranking turn. A signal entry that changes while a pull request is open re-checks
nothing; the next check of a new description reads the new one.

What each agent is told to do with them:

- **The fleet review** uses them as evidence, raises one only where the diff bears on it, and names
  the signal and its scope a finding rests on — never a customer's or a person's name from the entry,
  because the review is posted on the pull request ([pull-requests](pull-requests.md#the-fleet-review)).
- **The description check** raises a finding from one as an ordinary `gap` tagged `reach` or
  `missing`, at most one per question — the check's "not picky" rule — with a note naming the signal
  and scope, and never a person's name. It still never drafts
  ([pull-request-descriptions](pull-request-descriptions.md#it-contradicts-it-never-drafts)).
- **The answers agent** ([pull-request-answers](pull-request-answers.md#what-the-agent-reads)) uses them as
  evidence for how far the change reaches and what is missing, and names the signal and its scope in
  what an answer rests on — never a person's name, because the answers are posted on the pull request.

The project's skill decides what the entries are; its guidance says that entries now reach review, so
it splits by feature or module what a reviewer would want ([project-knowledge](project-knowledge.md)).

## In the cockpit

`GET /api/signals?limit=<1..50>` answers `{ signals, refreshes, available }` (`SignalsPage`,
`src/wire/signals.ts`): every stored signal by name with its summary, its entries, fetched and
fresh-until times, `stale`, worked out by the server when it answers, and the `script` that keeps
it, or null; the newest turns' refreshes, newest first (ten by default) — a script's runs are
left out, so a busy script never pushes the last turn off the list, and are seen in the feed; and whether a signals turn can launch here at all.

The Sources tab's **Signals** view (`web/src/components/SignalsView.tsx`,
[inbox](inbox.md#the-sources-tab)) reads it every 30 seconds. It draws each signal's name, its
summary, its entries each under its scope (the feature as a reference, the module by name, or
_Everyone_), the script that keeps it where one does, how long ago it was fetched, and a **stale**
badge or when it goes stale; above them, the newest refresh — running, or when it ran, its cost and its summary, or why it failed or was limited.
A **Refresh now** button asks for every signal ([above](#asking-for-a-refresh)); it reads
_Refreshing…_ while a turn runs, and a refusal is shown beside it with the server's reason.

## Configuration

| Key                       | Default              | Meaning                                                                                 |
| ------------------------- | -------------------- | --------------------------------------------------------------------------------------- |
| `signals.enabled`         | `true`               | Whether a turn keeps the signals' summaries.                                            |
| `signals.model`           | `"sonnet"`           | The model the signals turn runs on.                                                     |
| `signals.effort`          | `"low"`              | Its effort. The turn fetches and summarises; it judges little.                          |
| `signals.skill`           | `"lubbdubb-signals"` | The project's skill that names its signals ([project-knowledge](project-knowledge.md)). |
| `signals.wakesPerHour`    | `4`                  | Signals turns in any hour.                                                              |
| `signals.minFreshMinutes` | `15`                 | The least time a summary is kept before it is stale, whatever the answer says.          |
| `signals.maxFreshMinutes` | `10080`              | The most time a summary is kept before it is stale (a week), whatever the answer says.  |
| `signals.dropAfterDays`   | `14`                 | Days a signal no refresh returned is kept before it is removed.                         |

`signals` is deep-merged across layers. The whole numbers must be at least 1, `maxFreshMinutes` at
least `minFreshMinutes`, and `model` and `skill` may not be empty. An empty `effort` passes no
`--effort` ([configuration](configuration.md#effort)). None is a credential.

The MCP config the turn uses is `sources.mcpConfig` ([feature-supervisor](feature-supervisor.md#configuration)),
shared with the feature supervisors. It was `signals.mcpConfig`; that key is no longer read, and
nothing warns that it is set ([configuration](configuration.md#old-keys)). Move its value to
`sources.mcpConfig`.
