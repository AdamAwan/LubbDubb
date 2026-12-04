# 25 — Insights

**Partly built.** Stage 1 of [`plans/insights.md`](../plans/insights.md) is built: the page, its
counting, agent time, send-backs, trends, checked and fine, records, and the removal of the old tabs
and routes. Stages 2–5 are not: [findings](#findings), [ranking](#ranking),
[who judges](#who-counts-and-who-judges), [labels](#labels) and [after you act](#after-you-act) each
say so at their head, and each stage removes the marker on what it builds.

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

- **A finding is drawn only with at least one action**; anything with none is on the checked-and-fine list or in the records. Not built yet. → [§](#findings) · _no test_
- **Every number on the page is counted by LubbDubb from the store**; a supervisor never supplies one, and a finding whose numbers no longer hold when the page is read is not drawn. → [§](#who-counts-and-who-judges) · `test/insightsRoute.test.ts`
- **Checked and fine lists only a check that was counted and did not trip**; a check nothing counts is not on it. → [§](#checked-and-fine-until-findings) · `test/insightsRoute.test.ts`
- **A send-back is recorded once**, however often the review, verdict or reading behind it is read again. → [§](#send-backs) · `test/sendBackSightings.test.ts`
- **Effort is agent time**: a worker's time running on the work, not counting time parked on a person. Cost is drawn beside it, never in its place. → [§](#agent-time) · `test/agentSpans.test.ts`
- **The window is the last seven days**, compared with the seven before, and the trends are the twelve weeks to now, a week a point; the page has no window control and no pool scope. → [§](#the-page) · `test/cockpitPlace.test.ts`
- **A trend draws no point for a week with too little to count**, and calls nothing better or worse on fewer than four weeks a side; a missing week is a gap in the line, never a zero. → [§](#trends) · `test/insightsCounting.test.ts`
- **Findings are ranked by the agent time they cost**, then by money. Not built yet. → [§](#ranking) · _no test_
- **Without the module extension there is no split by module**, and nothing else on the page changes. → [§](#where-the-effort-went) · `test/insightsRoute.test.ts`
- **A finding raises no card on Needs you.** Not built yet. → [§](#findings) · _no test_
- **A label is always one of its question's list**, `other` included, and always comes with its line; a rejected label's uses are relabelled to where the overseer folds it, never dropped. Not built yet. → [§](#labels) · _no test_
- **A question holds at most three provisional labels and fifteen labels in all.** Not built yet. → [§](#labels) · _no test_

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
   change this week. _Not built yet_ (stage 2).
4. **Labels to decide** — each provisional label, to approve or fold ([labels](#labels)); not drawn
   when there is none. _Not built yet_ (stage 3).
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

- It is counted from `agent_spans` (`src/store/agentSpans.ts`): one row per stretch an agent ran.
  Every status write in `src/agents/` goes through `updateAgent` and `createAgent`
  (`src/agents/agentStatus.ts`), which open a span when the status becomes `starting` or `running`
  and close the open one on any other status: `waiting` (parked on a person, or on a usage limit),
  `done`, `failed`, `killed`, `interrupted`, `crashed`. A span closes at the row's `ended_at` where
  the write sets one, else at the moment of the write. A span still open is counted to now. Time
  parked is not agent time; a park on a person is counted as an ask's wait ([vitals](#vitals)).
- **Boot closes what a crash left open**, before anything can start an agent (`buildFoundation`,
  `src/system/systemFoundation.ts`): each open span ends at the agent's last known time — the
  latest of its `ended_at`, its last note and its last usage event, never before the span's own
  start. A run the recovery desk restores opens a new span.
- A span is cut at the window's edges, so a run that crosses one counts only its part inside.
  Windows are `(from, to]`: what happened at the instant the page is counted is in the window.
- Supervisor turns, the priorities, signals and standup turns are not agent time: they hold no slot
  ([02](02-supervisor.md#the-turn)). Their cost is in the records.
- An agent with no span at all counts its `started_at` to `ended_at` (or now) from `agents`, and
  the page says how much of the window was counted that way (`effort.fallbackMs`).
- An agent that carries on working while its row still says `waiting` (a park only _asks_ it to
  wait) opens no span: that time is not counted.

An agent's time belongs to the goal its task's origin roots in: `issue:<n>…` is goal `n`, and a
`pr:<n>…` origin is the goal its work-graph node roots in, through `issueBehind`
(`src/insights/issueSpend.ts`), the walk `rollUpIssueSpend` uses for cost (`attributeAgents`,
`agentStretches`, `src/insights/agentTime.ts`). Work on no goal is counted as _no goal_.

**Cost** is the money the same agents reported over the same window (`usage_events`), drawn in a
smaller figure beside every agent time.

## Vitals

Each tile is one number, the same number for the seven days before, and `worse` when it moved the
wrong way by more than a quarter (`buildVitals`, `src/insights/insightsVitals.ts`).

- **Asks wait on you** — the median time from raised to settled of the asks settled in the window,
  and how long the oldest still open has waited. An ask is an escalation (a plan approval, a
  question passed up to the operator and a proof plan are all escalations), a human task of any
  kind, or a proposal not sent by itself (`askRecords`, `src/insights/askRecords.ts`). A
  declined ask counts as settled.
- **Allowance runs out** — when the weekly allowance is spent at its fitted pace, against its reset
  (`allowanceRunway`, `src/insights/allowanceRunway.ts`); `beforeReset` says whether it runs out
  first. The week before is the same fit on the readings up to then. Worse when it now runs out
  before the reset and either did not a week ago or its runway is more than a quarter shorter.
- **Merged without a send-back** — of the goals with a `pr_merged` in the window, the share with no
  [send-back](#send-backs) up to the window's end. A merged pull request's goal is its work-graph
  root, else the tracker issue linked to it.
- **Agent time per shipped goal** — of the same goals, the median of all the agent time each holds
  up to the window's end, with the median cost beside it.

A vital with nothing to count is `null` — _nothing merged this week_ — never a zero.

### Send-backs

A **send-back** is delivered work returned for more. Each is a row in `send_backs`
(`src/store/sendBacks.ts`) — goal, when, which kind, a `ref` naming what was returned and a line of
detail; a label is added once [labels](#labels) are built. `ref` is unique per kind, so a re-read of
the same review, verdict or reading records once. Before this table a send-back was only the latest
state of several tables, so "merged without one" could not be counted. Written at:

- `review_changes` — a world read finds a reviewer whose latest verdict on an open pull request is a
  change request (`PullRequest.changesRequested`, read by the GitHub provider;
  `recordWorldSendBacks`, `src/insights/sendBackSightings.ts`): one row per reviewer and review
  time. Azure DevOps reports no change requests yet, so a rejecting vote there is not a send-back.
- `verdict` — the operator declines a supervisor's verdict (a human task of kind `outcome` settled
  through `settleHumanTask`; `src/supervisor/answers.ts`). A verdict declined because a newer one
  replaced it is not a send-back.
- `proof_plan` — a proof plan is sent back, by answer or dismissal (`src/supervisor/proofPlans.ts`).
- `validation` — a check's reading is recorded `failed` by an agent, the desktop channel, a sheet
  run or the operator (`noteFailedReading`, `src/validation/sendBack.ts`).
- `reopened` — a world read sees the goal's issue go from closed to open (the `issue_reopened`
  world event, `src/world/worldDiff.ts`) after a pull request of the goal merged.

Agent time on a goal after its first send-back is **rework**.

## Where the effort went

Three bars of the window's agent time, each part with its cost beside it (`buildEffortSplit`,
`src/insights/insightsEffort.ts`). Context only: anything in them to act on is also a finding.

- **By goal** — each goal's agent time beside its priority: its place in the current ranking
  ([14](14-priorities.md)), and a flag where the operator put it first. The ten largest, then the
  rest as one. Work on no goal is a row with `goal: null`.
- **By module** — goal → feature (`feature_goals`, [22](22-feature-supervisor.md#which-feature); a
  goal that is itself a feature is its own) → module (`module_features`,
  [24](24-module-supervisor.md#which-module)), as each stands now. A goal with no feature, or a
  feature with no module, is _no module_. Without `supervisor.moduleExtension`, `byModule` is null
  and the bar is not drawn. A module renamed in the extension is a new module; its features' time
  follows them to the new name, since the roll-up reads where each feature is placed now.
- **By kind of work** — **new features**, **bug fixes** and **rework**. Rework is the time after a
  goal's first send-back. Otherwise a goal is a bug fix where its tracker type is `issueBugType`
  (default `Bug`) or it carries a label in `insights.bugLabels` (default `["bug"]`), both compared
  without case, and a new feature otherwise. Work on no goal is in none of the three.

## Trends

Whether things are getting better or worse, over the twelve weeks to now, one point a week
(`buildTrends`, `src/insights/insightsTrends.ts`). Each week is counted exactly as the vitals count
the current one, so the last point of every trend is the number on its tile. Context, like the
effort bars: a trend that has an action is also a finding.

- **Agent time per shipped goal** — the median, with the middle half of goals (25th to 75th
  percentile) as a band, and the median cost per goal beside it. A narrowing band is goals
  converging; a wide one is goals all over the place.
- **Merged without a send-back** — the share, with the number of goals merged that week.
- **Asks wait on you** — the median wait, with the number of asks settled.
- **Review comments** — agent time on tasks whose origin is `pr:<n>:comments`, stacked by the
  threads' kind, with threads answered per pull request merged that week. Lower is better.
- **Effort by kind of work** — the week's agent time split new features, bug fixes, rework, as
  shares. Its verdict reads the rework share; lower is better.

**The verdict.** Beside each trend is one word, counted by LubbDubb: _better_, _worse_ or _steady_,
comparing the median of the last four weeks with the four before, where a change under 15% is
_steady_; for the per-goal trend, also _converging_ or _spreading_ where the band's width against
its median moved by 15% or more. Fewer than four counted weeks on a side reads _too early to say_
(`too_early`).

**A week with too little to count** — fewer than three goals merged, or three asks settled — has
value `null`, and the line breaks there. **Before a record existed** — `agent_spans` and
`send_backs` arrived together, so the first span stands for both — `since` names when, and the
send-back share draws no point for a week before it; agent time before `agent_spans` falls back to
start and end as [above](#agent-time).

**A review thread's kind**, until [labels](#labels) are recorded, is the thread's first area from
its path under `reviewAreas` (`no file` for a thread on the pull request, `other` for a path no rule
matches) and whether a person or a bot left it, as `pr_thread_labels` holds it (`areasForPath`,
`authorKind`): `area · person` or `area · bot`. A run's time is split evenly across the threads it
answered; a run that recorded none is `unlabelled`.

### Checked and fine, until findings

Until [findings](#findings) are built, `fine` lists each check that was counted over the window and
did not trip, with what it looks at (`fineChecks`, `src/insights/insightsPage.ts`). A check that
trips is left off; a check nothing counts is never on it, since a line reading fine for something
nobody looked at is silence passed off as success ([mission](../mission.md)). Three are counted:

- **A tool being refused** — of the window's `mcp_calls`, a tool (per channel) refused on more than
  half its calls (`mostlyRefusedTools`, `src/insights/mcpInsights.ts`). A resource missing on a goal
  is not counted yet.
- **Shipped work not holding** — a goal merged in the last fortnight with a send-back after it.
- **The allowance** — the allowance vital reading a time before the reset.

**A flaky check is not counted, so it is not listed.** The finding wants a check that went red then
green on a pull request with no new commit, and nothing stored can say that: a `pr_ci` world event
holds the pull request's rolled-up status, not which check moved or the commit it ran on. It is
counted once the world records each check's verdict with its head commit.

## Findings

**Not built yet** (stage 2 of the plan; supervisors filing them is stage 4).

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
| One test keeps failing then passing            | A check went red then green with no new commit on two pull requests (not countable yet).  | Have the fleet fix it                                        |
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

**Not built yet** (stage 2).

Findings are ranked by the agent time they cost in the window — held beyond what a goal's rank
deserves, spent on rework, held by workers parked on the asks, spent on reruns of a flaky check — then
by money. A finding whose cost is a date (the allowance) or weaker proof is ranked by the agent time
it puts at risk: the slots the fleet would lose until the reset. Findings about the same thing (one
goal, one module, one check) are merged into one, keeping every filer's line.

## Who counts and who judges

**Built:** LubbDubb counts. **Not built yet** (stage 4): the supervisors' judging below.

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

**Not built yet** (stage 3). Until then a review thread's kind is its area and author kind
([trends](#trends)), and a send-back carries no label.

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

**Not built yet** (stage 5).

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
Usage tabs, the pool scope and the window bar; the routes `/api/spend`, `/api/spend/trend`,
`/api/reliability`, `/api/throughput`, `/api/allowance`, `GET /api/usage`, `/api/mcp/usage`,
`/api/api-errors` and `/api/pool/insights`; their payload types and the builders only they used,
with the insights window those builders shared. In the cockpit that is the tab components, their
charts and format helpers, the per-tab data hook, the pool's own status panel and the getters in
`web/src/api.ts`; `Place` has no Insights fields. The hosted demo answers `/api/insights` alone
(`test/support/demoInsights.ts`).

What stays: `POST /api/usage/events` and the cockpit's usage logging; the Config page's MCP tab;
the records the old routes read (`mcp_calls`, `api_errors`, `surface_reach`, `remedies`), which are
still written; and the folds other readers use — the spend roll-up the features and tickets routes
read (`buildSpendGoals`, `src/insights/spendInsights.ts`), the run tally in the state snapshot
(`src/insights/runOutcomes.ts`), and what the pool digest publishes (phases, throughput measures in
`src/insights/throughputMeasures.ts`, rule names, the lessons reading). The burn watch is
unchanged.

## Configuration

| Key                  | Default   | Meaning                                                                  |
| -------------------- | --------- | ------------------------------------------------------------------------ |
| `insights.bugLabels` | `["bug"]` | A goal carrying one of these is a bug fix ([§](#where-the-effort-went)). |
| _`insights.labels`_  | `{}`      | A project's labels per question, beyond the core list.                   |
