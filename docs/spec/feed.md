---
summary: 'Every wake and decision streamed; the Orchestrator tab, transcripts'
area: cockpit
owns:
  - src/supervisor/{feed,transcript}.ts
  - src/server/{trace,stateSupervisor}.ts
  - src/server/routes/supervisor.ts
  - src/wire/{supervisor,trace}.ts
  - web/src/cockpit/{supervisorFeed,orchPlace}.ts
  - web/src/components/{FeedPage,FeedRows,OrchestratorPage,SupervisorPane,SupervisorTranscript,TraceView,supervisorTreeNav}.tsx
  - web/src/view/orchestrator.ts
---

# The feed

Every wake writes a few plain lines: why it woke, what it read, what it chose and when it will look
again. They stream to the cockpit as they are written. The feed is how an operator comes to trust a
supervisor, and how a bad decision is traced.

## Invariants

- **A feed row is written by the harness as a side effect of the tool call or wake step it describes**, never by the supervisor reporting on itself. → [§](#rows) · `test/feedRows.test.ts`
- **The feed is append-only**; a row is never edited and is removed only by retention. → [§](#rows) · `test/feedRows.test.ts`
- **A feed row's text is the reason the supervisor gave**, not its reasoning; the transcript of a turn is not shipped. → [§](#rows) · `test/feedRows.test.ts`
- **Rows older than `supervisor.feedRetentionDays` are removed by the retention desk**, at most once a day. → [§](#retention) · `test/supervisorFeed.test.ts`
- **A new row reaches an open cockpit without a refetch of anything else.** → [§](#streaming) · `test/supervisorFeed.test.ts`
- **Streamed rows live in their own store, read only by the components that draw rows**, so a row arriving never redraws the cockpit. → [§](#in-the-cockpit) · `test/feedCockpit.test.ts`
- **The cockpit's top bar offers seven tabs** — Home, Needs you, PRs, Watch, Sources, Local, Insights — whatever the deployment has switched on; Orchestrator is a row of the bar's menu and Tickets opens from its address ([inbox](inbox.md#the-sources-tab)). → [§](#navigation) · `test/console.test.ts`
- **A transcript is read from Claude Code's own saved session, never stored or shipped by the harness on its own**; only a request for one goal's session reads it, and a session that is not the goal's is refused. → [§](#the-transcript) · `test/supervisorTranscript.test.ts`
- **A trace is built from links written when each step happened** — the task on its executed decision, the wake and the settling decision on a pick — never guessed from times or text afterwards. → [§](#the-trace) · `test/supervisorMoves.test.ts`
- **No page draws the queue rail**; Needs you is the queue. → [§](#navigation) · `test/needsYouPage.test.ts`
- **The goal page's Supervisor tab is not an obligation**: no environment carries it, and it is drawn only where supervisors decide. → [§](#in-the-cockpit) · `test/feedCockpit.test.ts`

## Rows

Table `supervisor_feed`: an increasing id, when, the goal, the wake it belongs to, a kind and the
text.

| Kind      | Written when                                        | Text                                  |
| --------- | --------------------------------------------------- | ------------------------------------- |
| `woke`    | A wake starts                                       | The events, each in a few words       |
| `read`    | `goal_read` is called                               | What was read                         |
| `action`  | A move is picked or a free dispatch is made         | The move, then the reason             |
| `asked`   | A card is raised or a conversation is opened        | Which, then the reason                |
| `decided` | `hold`, a timer, a proof plan, a verdict, the notes | The decision, then the reason         |
| `refused` | The harness refused a call, or a budget held a wake | What was refused, and why             |
| `error`   | A wake failed or wakes are paused on a limit        | What failed                           |
| `slept`   | A wake ends                                         | The next timer, or that there is none |

A row has no goal only when it is a reserved supervisor's — the fleet supervisor's
([fleet-supervisor](fleet-supervisor.md#one-more-supervisor)) or the environment supervisor's
([local-queue](local-queue.md#the-environment-supervisor)), which `SupervisorFeed.append` writes with
`goal` null — when the fleet's wake budget held every goal ([supervisor](supervisor.md#budget)), or
when it is the priorities turn's ([priorities](priorities.md#the-record)): its `woke`, `decided`, `error`
and `refused` rows carry the ranking's id as their wake. The standup turn's rows have no goal either
([standup](standup.md#the-record)), and carry the standup's id; nor do the signals turn's
([signals](signals.md#the-record)), which carry the refresh's id.
The `slept` row names the next timer's time and the first line of its note.

`SupervisorFeed` (`src/supervisor/feed.ts`) is the one writer. It emits `appended` with the row.

## Retention

Rows older than `supervisor.feedRetentionDays` (default 30) are removed by the retention desk,
`HistoryRetentionDesk` (`src/retention/historyRetention.ts`), on its own window and at most once a
day, whatever `historyRetentionDays` says. A value of 0 or less keeps every row.

## Streaming

- The hub (`src/server/hub.ts`) broadcasts each appended row as a typed event, `supervisor:feed`,
  carrying the row. Nothing else is refetched for it.
- The snapshot has a section, `supervisor` (`src/server/stateSupervisor.ts`, wire shapes in
  `src/wire/supervisor.ts`): the newest 200 rows, newest first; one line per
  supervisor that is not retired — its goal, status, last wake, turns overall and in its session,
  failed wakes in a row, next timer, pending picks, wakes in the last hour, undelivered events and
  its last word (the newest `action`, `asked`, `decided`, `refused` or `error` row), and whether a
  module has its goal (`noModule`, [module-supervisor](module-supervisor.md)); the fleet's line, the
  feature and module supervisors' lines and the placed goals beside them; the wake budget — the
  per-goal, fleet, feature and module wakes an hour, the turns a session, the fleet's wakes in
  the last hour, when each of those comes back and the operator's last reset
  ([supervisor](supervisor.md#budget)); and the 20 soonest pending timers.
  A reserved supervisor's rows have no goal, so its last word is found through its wake: the newest
  last-word row with no goal whose wake is one of that supervisor's (`supervisor_wakes.goal`;
  `listFeed`'s and `lastWord`'s `reserved`, which the caller sets from `isReserved`). A goalless row
  with no wake — a budget that held every goal — is nobody's last word. An issue goal's rows carry
  their goal, so its reads never take that path. A client that
  connects late reads the section and then follows the events.
- A line changes when a wake starts or ends, a move or a decision is made, or an event is enqueued.
  The hub dirties the `supervisor` section on a `woke`, `action`, `decided`, `error` or `slept` row
  and on every `enqueued` event; that is coarse on purpose, and a `read`, `asked` or `refused` row
  moves no line.
- `GET /api/supervisor/feed?goal=<n>&before=<id>&limit=<1..200>` pages back through older rows,
  newest first, answering `{ rows, more }`. Each parameter refuses by name.
- `GET /api/supervisor/goal/:goal` answers the goal's line (null where no supervisor was born), its
  pending picks and timers, its newest proof plan, its evidence, its newest 100 rows, its notes and
  its newest 50 wakes (`SupervisorWake`: when, in which session, how it ended, its cost and tokens,
  cache reads and writes apart) and every session it has run (`SupervisorSession`, newest first, the
  one in use first), and the previews of its open pull requests ([previews](previews.md#in-the-cockpit)).
  The goal page's pane reads it.
- `GET /api/supervisor/goal/:goal/transcript?session=<id>` answers [the transcript](#the-transcript).
  The routes are in `src/server/routes/supervisor.ts`.

## In the cockpit

- **Feed**, a view of [the Orchestrator tab](#the-orchestrator-tab) (`web/src/components/FeedPage.tsx`) with all supervisors open: every goal's rows, newest first,
  each a time, a goal reference, a kind mark and the text. A kind mark is a tag whose label names
  the kind and whose tone, fill and dash differ, so it reads without colour. A strip above the rows
  holds one line per supervisor — the goal, idle or waking, the next look, the picks waiting, and a
  red mark when its wakes are failing — each with a control that opens that goal's supervisor on the
  tab. With one supervisor open, its rows stand under its card without the strip. "Load older" pages
  with the feed route, for a goal's or a feature's rows and for every goal's; the fleet's and a
  module's rows are the ones the snapshot carries.
- New rows arrive at the top. Once the operator has scrolled into the list, rows newer than the
  newest one then in view are held back and a "N new" control shows how many; pressing it draws
  them and returns to the top, so the page never jumps under a reader.
- With no rows, the tab says supervisors write here as they wake.
- **On the goal page**, a Supervisor tab (`web/src/components/SupervisorPane.tsx`), never an obligation: the supervisor's line, the questions waiting on it ([module-supervisor](module-supervisor.md#waiting-questions)) and four views, held on
  `Place.supervisorView` (`?sv=`):
  - **Wakes**, the default: the goal's rows grouped by wake, newest first, each wake headed with how
    long it ran, its input, the share of it read from the cache, its output and its cost; beside
    them what it has picked and its timers, the newest proof plan (its items, its status and the
    operator's note) and the evidence with each reading's raw output folded and its capture, a
    video played in place or an image ([post-merge](post-merge.md#evidence)).
  - **Transcript**: [the transcript](#the-transcript), turn by turn, beside its context and cache.
  - **Notes**: the supervisor's notes as it last wrote them, and its sessions.
  - **History**: the Sources tab's History narrowed to this supervisor — what it asked up or was
    asked and how each was settled, its questions of a source, and its reads
    ([source-reads](source-reads.md#the-history)).
    It polls the goal route and reads it again as soon as a row for the goal streams in.
- Streamed rows are held in `SupervisorFeedStore` (`web/src/cockpit/supervisorFeed.ts`), outside the
  root state, as agent output is: the snapshot's rows, the streamed ones and older pages are merged
  there by id, and only the components that draw rows subscribe.

## The Orchestrator tab

The top bar's fourth tab (`web/src/components/OrchestratorPage.tsx`, `?tab=feed`) shows what the harness decided and what each supervisor is doing. It holds only
what the harness _does_: what it reads is on [Sources](inbox.md#the-sources-tab), and the daily
update on [Home](needs-you.md#home). Over everything stand five readings: worker slots
busy, supervisor turns running against `supervisor.maxWakes`, the fleet's wakes left of
`supervisor.fleetWakesPerHour` and how soon the next comes back, the picks waiting to run, and the
moves offered and not picked with the oldest one's age.

Under the readings stands **the wake budget card** (`web/src/components/WakeBudgetCard.tsx`, read
by `wakeRefill` in `web/src/view/wakeRefill.ts`). It answers "when do I get wakes back, and how
many": the next hour drawn as a timeline with one square per spent wake, stacked in the minute it
comes back (green within ten minutes), then the returns grouped — a run of returns with no gap over
five minutes is one group, at most three, and the green ones never share a group with later ones — as "in 4–9 min +40", and when the last comes back. Its
**Reset** button, shown while any wake is spent, after a confirm gives every spent wake back at once
([supervisor](supervisor.md#budget)).

Beside the page stands **the supervisor tree** (`supervisorTree`, `web/src/view/orchestrator.ts`),
the supervisors as the team is: _All supervisors_, then _The fleet_, then each module with its
features under it and their goals under them, then the features and goals placed in no module. Each
row is the supervisor's name — a goal's issue title — with its reference beside it and a word for its
state; a parent's word is the most pressing state of it and everything under it (`WAKE_ORDER`), so
a failing goal shows on its feature and its module. Siblings stand most pressing first. Which row is
open is `Place.feedGoal` (`?fgoal=`): a supervisor's key — an issue's number, `0` for the fleet, a
module's negative key ([module-supervisor](module-supervisor.md#one-more-supervisor)) — or nothing for all.

- **One supervisor open** draws its card — the fleet's, a module's, a feature's or a goal's — and its
  feed rows under it ([above](#in-the-cockpit)). A goal's card is its status, its last word with its
  age, its menu and picks, its wakes this hour against its budget, its session's turn against
  `supervisor.turnsPerSession`, its next look, and buttons to its wakes, transcript and notes on the
  goal page.
- **All supervisors** draws one of two views, `Place.orchView` (`?ov=`): **Cycles**, the default, and
  **Feed**, every goal's rows.
- **Cycles** reads the decision log already in the snapshot (`decisions`), grouped by cycle
  (`cycleSummaries`). A row of bars, one per recent cycle, is as
  tall as the cycle's decisions, outlined where one waited; pressing one opens that cycle
  (`Place.orchCycle`, `?oc=`), the newest otherwise. The open cycle is a table of what the executor
  did with each action — a tag that reads _Ran_, _Waited_, _Refused_ or _Skipped_ whole — why, with the
  move under it, its subject as a reference, its rule and the executor's detail. A move and a rule are
  drawn as words (`moveWords`: `dispatch_code_agent` reads _Dispatch code agent_), with the id on hover.
  Each row has a way into [its trace](#the-trace). Beside it stand Up next (the arbiter's ranked list, each item the priorities turn placed showing
  its reason, [priorities](priorities.md#applying-the-order)), the moves offered and
  not picked, longest waiting first, the wake queue (supervisors waking, failing, over their hourly
  budget or with events waiting) and the supervisors' refused rows of the last hour.
- **Trace** (`?ov=trace`) follows one thing back ([the trace](#the-trace)) in place of whatever was
  open; it is reached from a Trace control, not a view of its own. With nothing chosen it says how to
  start one, beside the newest decisions that ran, each a way in.
- A link to a view the tab does not have lands on the one that holds it: `ov=signals` and `ov=reads` on Sources,
  `ov=standup` on Home, and `ov=supervisors` on Cycles (`retiredOrchView`,
  `web/src/cockpit/orchPlace.ts`).

An offered move carries `since` (`OfferedMove`), the time the menu board first offered it in this run
of the harness ([moves](moves.md#the-menu)); it is null where it is not known, and the board forgets
it at a restart.

## The transcript

A supervisor's conversation is Claude Code's own saved session: the harness stores no copy of it.
`ClaudeSessionTranscripts` (`src/supervisor/transcript.ts`) reads the session's file from Claude
Code's config folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`), under `projects/` in the folder named
for `repoRoot`, its symlinks resolved, with every character that is not a letter or a digit made a `-`, as
`<session id>.jsonl`. A test injects its own reader as the `supervisorTranscripts` build option.

- Each wake records its session id on `supervisor_wakes`, so a goal's sessions are the distinct ids
  of its wakes, newest first; the goal route ships them. Where no wake names one (wakes from before
  the column), the supervisor's own session stands as the only one. The transcript route answers the session
  asked for (the newest where none is named) and its entries; a session that is not one of the
  goal's is refused by name, and a session with no file on this machine answers `entries: null`.
- The reader keeps the last file it parsed while the file's size and modified time are unchanged,
  since the cockpit re-reads the session in use. The cockpit reads the session in use again whenever
  the goal's newest wake starts or ends, and otherwise every five minutes.
- `parseTranscript` reads the file into entries: a wake message, the supervisor's text, its
  thinking, a tool call (its name and arguments), a tool's result, and a compaction where Claude
  Code compacted the conversation. A line that does not parse is skipped, so a file being written
  reads. A line that does not parse anywhere but last is recorded through `errors.record`, once
  per session. An entry's text is cut at 8,000 characters and says so. A model call's usage — its
  input, cache reads, cache writes and output — is kept on its first entry only, as the message's
  last line gives it, because Claude Code saves a streamed message one block per line, each
  repeating its usage as it then stood.
- The cockpit cuts the entries into turns at each wake message (`transcriptTurns`) and draws them
  newest first, each turn headed with its input, its share read from the cache and its output, wake
  messages and tool results folded. Beside them: the context at the last call, the session's turn
  against `supervisor.turnsPerSession`, the cache hit rate and cost over the session's wakes, about
  how many tokens the wake messages sent, the compactions, and a bar per turn of the context at its
  end. The session read is `Place.supervisorSession` (`?ss=`), the one in use where it is null.
- Switching a view of the tab, of a supervisor or of the transcript's session counts as
  `orchestrator.filter`; a way into them from another page or tab counts as `orchestrator.open`.
  `feed.filter` stays narrowing the feed to a goal.

## The trace

The Trace view answers "why did this happen?" for a worker, a decision or a pick. What it follows is
`Place.orchTrace` (`?ot=`): `task:<id>`, `decision:<id>` or `pick:<id>`. The ways in are Trace on a
cycle's row, on a pending pick in the Supervisor tab's Wakes view, and on a worker's drawer
(`web/src/components/TraceView.tsx`).

- The links are written when each step happens. A pick records the wake that made it
  (`supervisor_picks.wake_id`; [moves](moves.md#picks)). A decision's links live in v2's own table
  `decision_links`, so no v1 table is altered: the task an executed dispatch started, and the pick
  the decision was the outcome for — every outcome, a deferral included, so a pick deferred three
  times before it ran has four. Pruning a decision prunes its links. Rows from before the links carry
  none, and their trace stops there.
- `GET /api/trace?of=<subject>` (`buildTrace`, `src/server/trace.ts`) resolves the subject to its task,
  decision and pick, and answers the goal and the steps, oldest first, each an actor (rules,
  supervisor, executor, worker), a time where one is recorded, a title, a detail, the supervisor's
  own words where the step is its decision, and a tone (done, waiting, refused, context):
  - the rule that offered the move, its reason and its key, or that the supervisor proposed a worker
    of its own;
  - the wake that picked it, with the summaries of the events it was handed;
  - the pick, its reason and its note for the worker;
  - the cycles that deferred it, as one step: how many times, and the last one's detail;
  - the decision that settled it — ran, refused or skipped, with the executor's detail — or, with
    none on record, the pick's own status: waiting for a cycle, ran (its decision aged out), or
    dropped;
  - the worker: its title, status, agent and branch, or that no decision is on record for it —
    started outside a cycle, or its decision aged out;
  - the `move_outcome` event: told, or to be told when it next wakes.
- A subject it cannot read is refused by name; one that names nothing answers 404.

## Navigation

- The top bar offers Home ([needs-you](needs-you.md#home)), Needs you, PRs ([pull-requests](pull-requests.md#the-prs-tab)),
  Watch ([post-merge](post-merge.md#the-watch-tab)), Errors (only where some environment declares an
  `errors` block, [app-errors](app-errors.md#in-the-cockpit)), Sources ([inbox](inbox.md#the-sources-tab)), Local
  ([local-queue](local-queue.md#in-the-cockpit)), Insights and Outcomes (only while `outcomesPage` is on, [outcomes](outcomes.md#in-the-cockpit)), in that order. **Orchestrator**
  is the first row of the bar's menu and **Pets** is the paw beside it ([cockpit](cockpit.md#the-top-bar-and-the-panels)):
  read when something needs explaining, not worked from. Tickets, Features and Bot PRs are not
  on the bar, whatever `featureBoard` and `botPrs` say. `work` is not a tab: `?tab=work` is an
  alias (`TAB_ALIASES`) that opens Tickets ([needs-you](needs-you.md#the-line)).
- **No page draws a queue rail** (a left-hand list of asks). Needs you is the queue, so every
  other page uses the full width. An ask with no goal page opens in the ask panel.
- The Needs you page draws no "Handled for you" line.
- **The pages off the bar open from their address, and some from a card.** `features` opens from a
  Feature's press (`openFeature`): on the Needs you line, and in the story-order and unwatched-children asks; `errors`
  from the bar, from an error card's _Open errors_ on Needs you and from its own filters (`openErrors`); `bots`,
  `handled` and `tickets` only from their address (`?tab=bots`, `?tab=handled`, `?tab=tickets` or the
  `?tab=work` alias).
- **There is no overview page, Reviewers page, or `signals` or `upnext` panel.** Home and Needs you
  cover the overview, Needs you lists the review asks, and this feed covers the world signals and the
  queue. `/api/state` ships no `worldEvents`. A saved `?tab=overview` lands on Home, `?tab=reviewers`
  on Needs you, and `?panel=signals` or `?panel=upnext` on the Orchestrator tab.
  → `test/cockpitPlace.test.ts`

Rows are drawn through the cockpit's own tokens and its reference component, like every other
surface (`web/CLAUDE.md`). The demo world (`npm run demo`) carries three supervisors, their rows,
wakes, notes and transcripts, a goal with a proof plan and evidence, a few more cycles' decisions
and each goal's unpicked menu (`test/support/supervisorFixtures.ts`).
