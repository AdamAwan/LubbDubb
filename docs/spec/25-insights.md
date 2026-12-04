# 25 — Insights

**Not built yet.** The whole document. Its build plan is [`plans/insights.md`](../plans/insights.md);
each stage removes the markers on what it builds. Until stage 1 lands, Insights is the page
[v1 17](../v1/17-cockpit.md#insights) describes.

v1's Insights was eight tabs, six windows and two scopes. Each tab answered a question, but the
overseer had to go and read it, judge whether a number was bad and work out what to do, and most of
what it drew had nothing they could do about it. The overseer is the constraint
([mission](../mission.md#what-the-overseer-does)); a page that adds reading without adding a decision
works against that.

**Insights** is one page headed **What should you change?** over a fixed seven days. It draws four
vitals, where the fleet's effort went, the **findings** the overseer can act on ranked by what they
cost, what was checked and is fine, and the raw records one click down. It replaces every tab, window
and scope of [v1 17](../v1/17-cockpit.md#insights) and the routes behind them.

## Invariants

- **A finding is drawn only with at least one action**; anything with none is on the checked-and-fine list or in the records. → [§](#findings) · _no test_
- **Every number on the page is counted by LubbDubb from the store**; a supervisor never supplies one, and a finding whose numbers no longer hold when the page is read is not drawn. → [§](#who-counts-and-who-judges) · _no test_
- **Effort is agent time**: a worker's time running on the work, not counting time parked on a person. Cost is drawn beside it, never in its place. → [§](#agent-time) · _no test_
- **The window is the last seven days**, compared with the seven before, and the trends are the twelve weeks to now, a week a point; the page has no window control and no pool scope. → [§](#the-page) · _no test_
- **A trend draws no point for a week with too little to count**, and calls nothing better or worse on fewer than four weeks a side; a missing week is a gap in the line, never a zero. → [§](#trends) · _no test_
- **Findings are ranked by the agent time they cost**, then by money. → [§](#ranking) · _no test_
- **Without the module extension there is no split by module**, and nothing else on the page changes. → [§](#where-the-effort-went) · _no test_
- **A finding raises no card on Needs you.** → [§](#findings) · _no test_
- **A label is always one of its question's list**, `other` included, and always comes with its line; a rejected label's uses are relabelled to where the overseer folds it, never dropped. → [§](#labels) · _no test_
- **A question holds at most three provisional labels and fifteen labels in all.** → [§](#labels) · _no test_

## The page

`?tab=insights`, the top bar's Insights tab: `web/src/components/InsightsPage.tsx`, its trend charts
in `web/src/components/insightsTrends.tsx`. Its read is one route, _`GET /api/insights`_ (`getInsights`
in `web/src/api.ts`, polled every five minutes), built by _src/insights/insightsPage.ts_ and shipped as
`InsightsPagePayload { page: InsightsPage }` (`src/wire/insights.ts`, the page's shape in
`src/types/insights.ts`). The cockpit draws what the payload counted and counts nothing itself. Top
to bottom:

1. **What should you change?** — the heading, with the window's dates and when it was counted.
2. **Vitals** — four tiles ([vitals](#vitals)).
3. **Findings** — ranked by cost ([findings](#findings)), or one line saying there is nothing to
   change this week.
4. **Labels to decide** — each provisional label, to approve or fold ([labels](#labels)); not drawn
   when there is none.
5. **Where the effort went** — three bars ([§](#where-the-effort-went)).
6. **Trends** — twelve weeks of the numbers that say whether the fleet is getting better ([trends](#trends)).
7. **Checked and fine** — one line per check that ran and did not trip.
8. **Records** — folded shut ([records](#records)).

The window is the seven days to now, compared with the seven before it. There is no window control:
a finding needs a week to mean anything, and two people reading two windows are not reading one
page. There is no pool scope; the pool's digest is still published ([v1 28](../v1/28-cross-fleet-pool.md))
and drawn nowhere until every fleet is on v2.

`Place` keeps `tab: 'insights'` and drops `insightsView`, `insightsScope`, `insightsWindow`,
`poolProject` and `poolStep`. An old `?view=`, `?scope=`, `?win=`, `?step=` or `?project=` on an
Insights address is ignored, so a saved link lands on the page. The top bar's usage chip opens it.
The page logs one usage subject, `insights`: `view` on arrival, `expand` and `close` on the records'
fold, `send` on a CSV download; the per-tab `insights.filter` and the `pool` subject are gone
(`src/usage/events.ts`).

What the page draws, as built (stage 1; findings and labels come with stages 2 and 3, and until then
neither section is drawn):

- **The heading** carries the window's first and last day and how long ago it was counted.
- **Each vital** is its number in large type, a line under it with the week before and the context
  (how many it is the median of, the oldest open ask, the reset, the cost per goal), and the word
  _worse_ beside its name, with the number in the attention tone, when the payload marks it worse. A
  vital with nothing to count reads _nothing merged_, _none answered_ or _no reading_.
- **Where the effort went** is a card per bar, by goal (each goal drawn with `<Ref>`, its title, its
  rank as an ordinal and ★ where the operator put it first, then _N more_ for the rest), by module
  only when the payload carries one, and by kind. Each row is agent time with its cost under it in
  smaller type. Time counted from start and end rather than from spans is said in the section's head.
- **Each trend** is a small chart with its verdict as a pill: a line (with the middle half as a band
  for agent time per goal) whose missing weeks break it, or stacked bars (review time by thread kind;
  effort by kind as shares of each week). `too_early` reads _too early to say_; the per-goal pill adds
  the spread verdict. The note under it gives the current week's figure and, where the trend has a
  `since`, the date it is counted from.

## Agent time

**Agent time** is the time a worker agent was running on the work. It is what the fleet has least
of: a slot held is a slot no other goal has.

- It is counted from _`agent_spans`_ (_src/store/agentSpans.ts_): one row per stretch an agent ran,
  opened when it starts or resumes and closed when it parks on a person, ends, or the harness stops.
  A span still open is counted to now. Time parked on a person is not agent time; it is counted as
  an ask's wait ([vitals](#vitals)).
- A span is cut at the window's edges, so a run that crosses one counts only its part inside.
- Supervisor turns, the priorities, signals and standup turns are not agent time: they hold no slot
  ([02](02-supervisor.md#the-turn)). Their cost is in the records.
- An agent before _`agent_spans`_ existed counts its `started_at` to `ended_at` from `agents`, and
  the page says how much of the window was counted that way.

An agent's time belongs to the goal its task's origin roots in: `issue:<n>…` is goal `n`, and a
`pr:<n>…` origin is the goal its work-graph node roots in, as `rollUpIssueSpend`
(`src/insights/issueSpend.ts`) already does for cost. Work on no goal is counted as _no goal_.

**Cost** is the money the same agents reported over the same spans (`usage_events`), drawn in a
smaller figure beside every agent time.

## Vitals

Each tile is one number, the same number for the seven days before, and a word when it moved the
wrong way by more than a quarter.

| Vital                           | Counted as                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Asks wait on you**            | The median time from raised to answered of the asks answered in the window, and the oldest still open. An ask is an escalation, a human task, a plan approval, a proposal or a question passed up to the operator. |
| **Allowance runs out**          | When the weekly allowance is spent at the window's pace, against its reset (`src/insights/allowanceInsights.ts`): _after the reset_ or the day and hour.                                                           |
| **Merged without a send-back**  | Of the goals whose work merged in the window, the share with no [send-back](#send-backs) ever.                                                                                                                     |
| **Agent time per shipped goal** | Of the same goals, the median of all the agent time each holds, from its first span.                                                                                                                               |

A tile with nothing to count says so — _nothing merged this week_ — rather than draw a zero.

### Send-backs

A **send-back** is delivered work returned for more: a person's review requesting changes, a verdict
or proof plan sent back, a validation reading failed, a goal reopened after its work merged. Each is a
row in _`send_backs`_ (_src/store/sendBacks.ts_) — goal, when, which of those it was, and, once
[labels](#labels) are built, its reason. Before this table a send-back was only the latest state of
several tables, so "merged without one" could not be counted.

Agent time on a goal after its first send-back is **rework**.

## Where the effort went

Three bars of the window's agent time, each part with its cost beside it. Context only: anything in
them to act on is also a finding.

- **By goal** — each goal's agent time beside its priority: its place in the current ranking
  ([14](14-priorities.md)), and a flag where the operator put it first. The ten largest, then the
  rest as one.
- **By module** — goal → feature (`feature_goals`, [22](22-feature-supervisor.md#which-feature)) →
  module (`module_features`, [24](24-module-supervisor.md#which-module)), as each stands now. A goal
  with no feature, or a feature with no module, is _no module_. Without `supervisor.moduleExtension`
  the bar is not drawn. A module renamed in the extension is a new module; its features' time follows
  them to the new name, since the roll-up reads where each feature is placed now.
- **By kind of work** — **new features**, **bug fixes** and **rework**. Rework is the time after a
  goal's first send-back. Otherwise a goal is a bug fix where its tracker type is `Bug` or it carries
  a label in _`insights.bugLabels`_ (default `["bug"]`), and a new feature otherwise.

## Trends

Whether things are getting better or worse, over the twelve weeks to now, one point a week. Each week
is counted exactly as the vitals count the current one, so the last point of every trend is the
number on its tile. Context, like the effort bars: a trend that has an action is also a finding.

| Trend                           | Drawn as                                                                                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agent time per shipped goal** | The median, with the middle half of goals (25th to 75th percentile) as a band, and the median cost per goal beside it. A narrowing band is goals converging; a wide one is goals all over the place. |
| **Merged without a send-back**  | The share, with the number of goals merged that week.                                                                                                                                                |
| **Asks wait on you**            | The median wait, with the number of asks answered.                                                                                                                                                   |
| **Review comments**             | Agent time answering review threads (tasks on `pr:<n>:comments`), stacked by the threads' kind, with threads per merged pull request.                                                                |
| **Effort by kind of work**      | The week's agent time split new features, bug fixes, rework, as shares.                                                                                                                              |

**The verdict.** Beside each trend is one word, counted by LubbDubb: _better_, _worse_ or _steady_,
comparing the median of the last four weeks with the four before, where a change under 15% is
_steady_; for the per-goal trend, also _converging_ or _spreading_ where the band's width against
its median moved by 15% or more. Fewer than four counted weeks on a side reads _too early to say_.

**A week with too little to count** — fewer than three goals merged, or three asks answered — draws
no point, and the line breaks there. **Before a record existed** — _`agent_spans`_, _`send_backs`_, a
label — a trend starts at the first week it covers and says from when; agent time before
_`agent_spans`_ falls back to start and end as [above](#agent-time).

**A review thread's kind** is its [label](#labels) once those are recorded. Before then, and for a
thread with none, it is the thread's area from its path and whether a person or a bot left it, as
`pr_thread_labels` already holds (`src/insights/reviewLabelInsights.ts`).

## Findings

A **finding** is one sentence with its number, what it costs, and one to three actions that do
something. Each names who filed it: _LubbDubb_ for a scripted one, or a supervisor. Findings live on
this page only: none raises a card on Needs you, since the asks there are the overseer's constraint
and a finding is a suggestion, not an ask.

| Finding                                        | Trips when                                                                                | Actions                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Asks wait on you longer than they used to      | The median wait is up by more than a quarter and an hour.                                 | Answer them (Needs you); let small asks be handled           |
| A goal holds far more agent time than its rank | A goal's share of agent time is over twice that of a goal ranked above it.                | Put the higher one first; pause it; split it                 |
| Bug fixes in one module are rising             | A module's bug-fix time is up by half on the week before, and over two hours.             | Open a goal to clean up that code                            |
| Goals keep asking about the same missing thing | Three gaps with the same label in the window.                                             | Add it to the ticket template; connect the source            |
| One test keeps failing then passing            | A check went red then green with no new commit on two pull requests.                      | Have the fleet fix it                                        |
| The allowance runs out before the reset        | The allowance vital reads a time before the reset.                                        | A cheaper model for a phase; hold low ranks                  |
| The fleet cannot reach a tool                  | A tool's calls were refused more than half the time, or a resource was missing on a goal. | Fix in setup                                                 |
| One kind of review comment keeps rising        | A kind's agent time rose three weeks running and is over an hour a week.                  | Add it to the module's document; open a goal for a lint rule |
| Shipped work is not holding                    | A goal merged in the last fortnight was sent back or reopened.                            | Tighten the proof plan                                       |
| The `other` label is used too much             | Over a third of a question's labels in the window are `other`.                            | Approve a proposed label                                     |

The thresholds are LubbDubb's, in _src/insights/findings.ts_, not config.

An **action** is a control the cockpit already has, never a free instruction: open Needs you; put a
goal first or pause it ([14](14-priorities.md)); open a goal, filed through `ticketFiler`
(`src/tickets/filing.ts`) with the watch label so it is dispatched for; open setup's check; hand a
check to the fleet as a job. Acting records which action and when on the finding.

### Ranking

Findings are ranked by the agent time they cost in the window — held beyond what a goal's rank
deserves, spent on rework, held by workers parked on the asks, spent on reruns of a flaky check — then
by money. A finding whose cost is a date (the allowance) or weaker proof is ranked by the agent time
it puts at risk: the slots the fleet would lose until the reset. Findings about the same thing (one
goal, one module, one check) are merged into one, keeping every filer's line.

## Who counts and who judges

LubbDubb counts. Every vital, every bar and every finding's number comes from the store, and a
finding's numbers are counted again when the page is read; one that no longer holds is dropped.

A supervisor judges, and only when a count trips. A tripped count that has an owner wakes it with a
_`count_tripped`_ event carrying the finding — a module's supervisor for its module, a feature's for
its feature, the fleet supervisor ([19](19-fleet-supervisor.md)) for what nobody owns. Its tool
_`finding_write`_ adds the why, in one paragraph, and picks the finding's actions from the list
above; it may not change a number. A module supervisor's weekly look
([24](24-module-supervisor.md#what-wakes-it)) carries its module's counts so it can file what no count
tripped, under its own name, with LubbDubb's numbers.

A module supervisor with no live feature is retired, so a renamed module's old supervisor files
nothing.

## Labels

A **label** is a short reason recorded with a decision, from a list, so the reasons can be counted.
It is recorded at the moment the decision is made, by whoever makes it, when it already knows why.

| Question                               | Recorded when                                      | By                                                     |
| -------------------------------------- | -------------------------------------------------- | ------------------------------------------------------ |
| **Gap** — what was missing             | A question reaches the operator from a supervisor. | The supervisor that passed it on.                      |
| **Send-back** — why                    | A send-back is recorded.                           | The supervisor of the goal.                            |
| **Review comment** — what it asked for | A worker answers a review thread.                  | The worker, in the reply tool that records the thread. |

A gap is the record [roadmap stage 5](../roadmap.md#5--close-the-gaps) starts with: a question that
nobody above knew, kept with what was missing.

- **The core list**, plus `other`. Gaps: `requirement`, `decision`, `customer`, `constraint`,
  `access`, `test-data`, `design`. Send-backs: `misread`, `incomplete`, `broken`, `convention`,
  `proof`, `quality`. Review comments: `bug`, `naming`, `style`, `tests`, `design`, `docs`,
  `scope`. A project may add its own in _`insights.labels`_; they count toward the cap.
- **Every label comes with one line** saying what happened, so the detail is never lost.
- **A repeated `other` becomes a proposal.** A supervisor that picks `other` may propose a new label
  with the existing one it would fold into. A proposed label is **provisional** and is used at once:
  counts and findings read it.
- **The overseer approves or rejects it**, on this page. Approved, it joins the project's list.
  Rejected, the overseer picks where it folds — the suggested label, another, or `other` — and every
  row that used it is relabelled. Unanswered, it stays provisional.
- **Bounded.** At most three provisional labels per question at once, and fifteen labels per question
  in all; a proposal past either is refused with the reason. A label unused for thirty days is
  proposed for removal.

Labels are kept in _`labels`_ and _`label_uses`_ (_src/store/labels.ts_).

## After you act

Acting on a finding turns it into a **before and after** check for fourteen days, owned by whoever
filed it: the count that tripped, before the action and since, with the goals counted since. Its
filer is woken once when it ends and writes one line; the check is then drawn under checked and fine,
or the finding comes back if the count did not move. With [trends](#trends) this replaces v1's
Trend tab: a trend says whether things are moving, and a before and after check says whether what
you changed moved them.

## Records

Folded shut. Each is a table over the window with a CSV download: agent runs (goal, kind, agent time,
cost), asks (raised, answered, wait), send-backs (goal, kind, label, line), merges, labels, and every
supervisor turn's cost, and every trend's weekly points.

The payload ships them as `records`, each a key, a title, its columns and its rows; the page draws
whichever it is sent, in that order, so a new record needs no cockpit change. Unfolded, each draws
its first fifty rows with how many there are, and its `.csv` button writes every row, headed by the
columns, through `web/src/components/csv.ts`. The old tabs' `.json` and `.pdf` exports are gone.

## What it replaces

Removed with stage 1: the Economics, Allowance, Reliability, Throughput, Causes, Trend, MCP and
Usage tabs and the pool scope; the routes `/api/spend`, `/api/spend/trend`, `/api/reliability`,
`/api/throughput`, `/api/allowance`, `GET /api/usage`, `/api/mcp/usage` and `/api/api-errors`; and
the builders only they used. `POST /api/usage/events` stays, as do the builders the pool digest,
the burn watch, the state snapshot, the features and tickets routes read.

**In the cockpit, done.** The eight tabs, the pool scope, the window bar and everything only they
drew are deleted: the tab components, their charts and format helpers, the per-tab data hook, the
pool's own status panel, and the getters for the old routes in `web/src/api.ts`. `Place` has no
Insights fields. The Config page's MCP tab and the cockpit's usage logging stay. The hosted demo
answers `/api/insights` alone (`test/support/demoInsights.ts`).

**On the server, not yet.** The old routes, their builders and the wire types that ship them still
exist; the cleanup pass removes them, with the re-exports in `src/wire.ts` that nothing in the cockpit
names any more.

## Configuration

| Key                    | Default   | Meaning                                                                  |
| ---------------------- | --------- | ------------------------------------------------------------------------ |
| _`insights.bugLabels`_ | `["bug"]` | A goal carrying one of these is a bug fix ([§](#where-the-effort-went)). |
| _`insights.labels`_    | `{}`      | A project's labels per question, beyond the core list.                   |
