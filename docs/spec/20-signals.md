# 20 — Signals

The priorities turn ([14](14-priorities.md)) and the standup turn ([17](17-standup.md)) weigh the
same slow-moving facts about the project: what the company is aiming for, how much each feature is
used, which customers a live bug is hitting. Fetching those through the project's MCP servers on
every turn costs time and money for answers that change quarterly, daily, at most hourly.
**Signals** splits the work: one fleet-wide model turn fetches each signal when it goes stale and
LubbDubb stores the summary it writes, for the other turns to read.

What the signals are is the **project's**: its `lubbdubb-signals` skill ([07](07-project-knowledge.md))
names each one, where it is, the query that reads it, how long it stays fresh and what to keep of
it. **When to refresh, where the summaries are kept and who is handed them is LubbDubb's.** LubbDubb
never knows a signal's name or source.

The ranking turn is handed every stored summary with its queue, stale ones marked, and is woken
again when a refresh writes a signal after its current order started ([14](14-priorities.md#what-it-is-shown)).
It never waits for a refresh: stale beats none. The standup turn is handed the same section at the
end of its record ([17](17-standup.md#what-it-is-shown)), as context for why a goal matters, and
never waits for a refresh either.

The operator sees the summaries on the Orchestrator tab's **Signals** view and can ask for every
signal to be refreshed at once ([in the cockpit](#in-the-cockpit)).

Signals are a headline per source, for turns that need one fast and cheap. They are not how an owner
learns a source in depth: the feature and module supervisors are to query the project's sources
themselves, and signals are to become the watcher that wakes them when a source changes. That is
agreed and not built ([not built yet](#not-built-yet)).

## Invariants

- **The signals turn reads and writes nothing else**: no tool that edits, runs or dispatches, and its answer changes no state but the stored summaries and its own record. → [§](#the-turn) · _no test_
- **A turn runs only when a summary is missing or stale and a turn that reads them will run soon**: work waiting for a slot, or the standup due within the hour. → [§](#when-it-wakes) · `test/signals.test.ts`
- **A refresh that fails, or hits a usage limit, keeps every old summary**; only an answer that parses writes one. → [§](#the-record) · `test/signals.test.ts`
- **A stale signal a successful refresh leaves out is not asked for again for `signals.minFreshMinutes`.** → [§](#the-record) · `test/signals.test.ts`
- **Only well-formed signals are kept**: a kebab-case name, a non-empty summary, each name once, at most thirty, each summary cut to 2,000 characters, each freshness clamped to the configured range. → [§](#the-answer) · `test/signals.test.ts`
- **Every refresh, including a failed one, is stored**, and a refresh a restart left `running` is marked `failed` on boot. → [§](#the-record) · `test/signals.test.ts`
- **An operator's ask refreshes every signal, fresh or stale, whoever needs them**, and is refused while a turn runs, while refreshes are paused on a usage limit, or where no turn can launch. → [§](#asking-for-a-refresh) · `test/signals.test.ts`
- **Nothing on a cycle's path waits for a signals turn.** → [§](#when-it-wakes) · _no test_
- **The project's MCP servers are reachable only when the operator names their file in config.** → [§](#the-turn) · _no test_

## When it wakes

`SignalsDesk` (`src/signals/signalsDesk.ts`) runs at the end of every cycle. It starts a turn when
all of these hold:

- `signals.enabled` is on and no signals turn is running.
- Refreshes are not paused on a usage limit.
- **A summary is out of date**: some stored signal is past its fresh-until time, or none is stored
  and no refresh has succeeded in the last day. The day stops a project whose skill names no signal
  (or that has no skill) from waking a turn every cycle to learn that again.
- **A consumer needs them soon** (`src/signals/needsSoon.ts`): `priorities.enabled` is on and an Up
  next item is `waiting` — the ranking turn has work to order — or `standup.enabled` is on, today's
  `standup.time` is less than an hour away or past, and today's scheduled update has not started.
  Fresh summaries for nobody are not worth a turn.
- Fewer than `signals.wakesPerHour` turns started in the last hour. When the budget holds a turn,
  one `refused` feed row says so, until a turn starts again.

They are tested cheapest first: the consumers before the store, and the freshness by a count and
the soonest fresh-until time before any summary is read; the summaries are loaded only for a turn
that starts.

The turn runs beside the cycle and is never awaited by it.

### Asking for a refresh

`POST /api/signals/refresh` (`SignalsDesk.refreshNow`) starts a turn at once and answers
`202 { id }`, whatever the summaries' freshness, whether a consumer needs them soon, the hourly
budget or `signals.enabled` — the operator asked. Its wake message says the operator asked for
every signal, and asks for the fresh ones too. It is refused with `409` and why while a signals turn
runs, while refreshes are paused on a usage limit, or where there is no brain. The turn it starts
counts against `signals.wakesPerHour` for the turns the desk starts itself.

## What it is shown

The wake message (`src/signals/message.ts`) is the turn's user message, sent after the `signals`
prompt and never interpolated into it. It carries why it woke, the time, and every stored signal by
name with its summary, when it was fetched and how long ago, and either **stale** since its
fresh-until time or fresh until it. It asks for the stale ones and any the skill names that are not
listed, and says a signal left out keeps its summary; when the operator asked, it asks for every
signal the skill names, the fresh ones too, and the prompt says that is the one time to fetch a
fresh one. The **Project signals** section the ranking and
standup turns are handed is rendered by the same module, so both read the signals alike.

## The turn

One headless Claude Code turn (`src/signals/runner.ts`), a reading turn launched exactly as the
priorities turn's is ([14](14-priorities.md#the-turn)), with these differences:

- The system prompt is the `PromptId` `signals` (`src/signals/prompt.ts`, sample in
  `docs/prompt-templates/signals.md`), operator-overridable. Its one placeholder is `{skill}`,
  `signals.skill`. The prompt tells it never to keep a secret or a person's details in a summary,
  since summaries are stored and shown.
- Tools: reading (`Read`, `Grep`, `Glob`, `Skill`) and, where `signals.mcpConfig` names a file, that
  file's MCP servers, with `--strict-mcp-config`. This is the turn the project's MCP servers are
  for.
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

`parseSignals` (`src/signals/answer.ts`) reads the last JSON object in the text. A signal is dropped
when its name is not kebab-case (lowercase letters and digits joined by single hyphens, at most 64
characters), repeats one already kept, or its summary is empty; past thirty, the rest are dropped.
A summary is cut to 2,000 characters. `freshForMinutes` is clamped to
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
allows. After a successful refresh,
a signal no refresh has returned for `signals.dropAfterDays` days is removed, so a signal renamed or
taken out of the skill does not linger.

Table `signal_refreshes`: an id, when it started and ended, its status (`running`, `ok`, `failed`,
`limited`), the summary or why it failed, and its cost. Rows older than
`supervisor.feedRetentionDays` are removed on the feed's window, except one still `running`. On
boot, a refresh a restart left `running` is marked `failed`.

Each refresh writes feed rows with no goal ([06](06-feed.md#rows)), its id as their wake: `woke`
(why it woke), then `decided` with how many signals it kept, how many it dropped or removed, and
its summary, or `error` with why it failed.

## In the cockpit

`GET /api/signals?limit=<1..50>` answers `{ signals, refreshes, available }` (`SignalsPage`,
`src/wire/signals.ts`): every stored signal by name with its summary, fetched and fresh-until times
and `stale`, worked out by the server when it answers; the newest refreshes, newest first (ten by
default); and whether a signals turn can launch here at all.

The Orchestrator tab's **Signals** view (`web/src/components/SignalsView.tsx`,
[06](06-feed.md#the-orchestrator-tab)) reads it every 30 seconds. It draws each signal's name, its
summary, how long ago it was fetched, and a **stale** badge or when it goes stale; above them, the
newest refresh — running, or when it ran, its cost and its summary, or why it failed or was limited.
A **Refresh now** button asks for every signal ([above](#asking-for-a-refresh)); it reads
_Refreshing…_ while a turn runs, and a refusal is shown beside it with the server's reason.

## Configuration

| Key                       | Default              | Meaning                                                                                     |
| ------------------------- | -------------------- | ------------------------------------------------------------------------------------------- |
| `signals.enabled`         | `true`               | Whether a turn keeps the signals' summaries.                                                |
| `signals.model`           | `"sonnet"`           | The model the signals turn runs on.                                                         |
| `signals.effort`          | `"low"`              | Its effort. The turn fetches and summarises; it judges little.                              |
| `signals.skill`           | `"lubbdubb-signals"` | The project's skill that names its signals ([07](07-project-knowledge.md)).                 |
| `signals.mcpConfig`       | `""`                 | Path, relative to `repoRoot`, of an MCP config whose servers the turn may use. Empty: none. |
| `signals.wakesPerHour`    | `4`                  | Signals turns in any hour.                                                                  |
| `signals.minFreshMinutes` | `15`                 | The least time a summary is kept before it is stale, whatever the answer says.              |
| `signals.maxFreshMinutes` | `10080`              | The most time a summary is kept before it is stale (a week), whatever the answer says.      |
| `signals.dropAfterDays`   | `14`                 | Days a signal no refresh returned is kept before it is removed.                             |

`signals` is deep-merged across layers. The whole numbers must be at least 1, `maxFreshMinutes` at
least `minFreshMinutes`, and `model` and `skill` may not be empty. An empty `effort` passes no
`--effort` ([09](09-configuration.md#effort)). None is a credential:
the MCP config file holds whatever its servers need, and is the project's.

## Not built yet

Agreed in [proposals/bosses.md](../proposals/bosses.md#sources-each-boss-queries-them-itself):

- **The bosses query sources themselves.** The feature supervisor ([22](22-feature-supervisor.md))
  and the ModuleBoss get the project's MCP servers on their own turns, so they read a source in full
  and name it on a card. Goal supervisors do not: they work from their feature's notes and ask up.
  The ranking and standup turns keep reading the summaries.
- **`signals.mcpConfig` becomes `sources.mcpConfig`**, read by the signals turn and the bosses alike,
  with `sources.tools` listing the MCP tool names a boss may call. A tool not listed is disallowed,
  and listing one is the operator sharing that source with the bosses.
- **A signal splits into entries, each naming the feature or module it concerns**, or none for what
  concerns everyone, such as company goals. The 2,000-character cut applies per entry, so one busy
  module's entries no longer crowd out another's.
- **A refresh that changes an entry wakes its owner** with a `source_changed` event carrying the
  signal's name and the entry's headline: a module's entry its ModuleBoss, a feature's its feature
  supervisor, an unscoped one every ModuleBoss (or, with no modules, every feature supervisor). The
  headline is the cue; the boss queries the source for the rest.
- **A boss needing fresh news becomes a consumer** for [when it wakes](#when-it-wakes), beside the
  ranking and standup turns, so a watched source is refreshed while no ranking or standup is due.
