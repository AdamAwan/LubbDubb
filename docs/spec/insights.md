---
summary: 'What should you change: four questions, kinds of work and their sign-offs, vitals, findings, effort, trends, labels, who judges, before and after'
area: cockpit
owns:
  - src/insights/**
  - src/supervisor/findings/**
  - src/supervisor/tools/labelGap.ts
  - src/store/{findings,labels,sendBacks}.ts
  - src/store/schema/{findings,labels,sendBacks}.ts
  - src/types/insights.ts
  - src/types/insightQuestions.ts
  - src/wire/insights.ts
  - src/server/routes/insights.ts
  - web/src/components/InsightsPage.tsx
  - web/src/components/insights*.{ts,tsx}
  - web/src/apiInsights.ts
---

# Insights

v1's Insights was eight tabs, six windows and two scopes. Each tab answered a question, but the
overseer had to go and read it, judge whether a number was bad and work out what to do, and most of
what it drew had nothing they could do about it. The overseer is the constraint
([mission](../mission.md#what-the-overseer-does)); a page that adds reading without adding a decision
works against that.

**Insights** is one page headed **What should you change?** over a fixed seven days, built around
four questions the overseer would ask of the fleet: **Right work?** — is agent time going on goals
that matter; **Done right?** — does what merges hold; **Your time well spent?** — is what reaches the
overseer worth it; **Capacity going far?** — what does a shipped goal cost. Its landing answers each
in one number with a Fine or Worse tag, sets the kinds of work side by side with the sign-offs each
still asks for, and draws the three **findings** that cost most; each question opens a drill-down with
everything behind its number, and each kind of work opens a page where the operator can let a
sign-off go ([autonomy](autonomy.md)). Every number is counted by LubbDubb, every finding carries an
action, and the raw records are one click down. It replaces every earlier tab, window and scope and
the routes behind them ([what it replaces](#what-it-replaces)).

## Invariants

- **A finding is drawn only with at least one action**; anything with none is on the checked-and-fine list or in the records. → [§](#findings) · `test/insightsFindings.test.ts`
- **Every number on the page is counted by LubbDubb from the store**; a supervisor never supplies one, and a finding whose numbers no longer hold when the page is read is not drawn. → [§](#who-counts-and-who-judges) · `test/insightsRoute.test.ts`
- **Checked and fine lists only a check that was counted and did not trip**; a check nothing counts is not on it. → [§](#checked-and-fine) · `test/insightsFindings.test.ts`
- **A send-back is recorded once**, however often the review, verdict or reading behind it is read again. → [§](#send-backs) · `test/sendBackSightings.test.ts`
- **A shipped goal's clock runs from its first task to its first arrival in an environment, or to its merge where it has none, and every moment of it is given to exactly one stage.** → [§](#where-the-time-goes) · `test/insightsStageTime.test.ts`
- **Where the time goes is averaged, not a median**, so the stages add up to the goal's whole clock; it is not drawn as a finding, and it offers no action. → [§](#where-the-time-goes) · `test/insightsPage.test.ts`
- **Effort is agent time**: a worker's time running on the work, not counting time parked on a person. Cost is drawn beside it, never in its place. → [§](#agent-time) · `test/agentSpans.test.ts`
- **The window is the last seven days**, compared with the seven before, and the trends are the twelve weeks to now, a week a point; the page has no window control; its one scope is fleet or pool, and where it stands is the place: `?q=` one of the four questions, `?kind=` one of the three kinds, each from a closed list, anything else the landing. → [§](#the-page) · `test/cockpitPlace.test.ts`
- **Every finding, and every checked-and-fine line, is tagged with exactly one question, by its first line's check**; the map from check to question is total, so a new check does not compile until it is placed. → [§](#the-four-questions) · `test/insightsRoute.test.ts`
- **The share of agent time that traces to an opportunity is counted only from the Outcomes page's kept reading, and never triggers a read**: with Outcomes off it reads _off_, with no reading kept _no reading_, never 0%, and the landing falls back to the top five ranked goals. → [§](#right-work) · `test/outcomes.test.ts`
- **A kind of work's row counts only goals of that kind**, kind as [where the effort went](#where-the-effort-went) decides it; a week with nothing shipped is null, never a zero. → [§](#kinds-of-work) · `test/insightsKinds.test.ts`
- **Only the operator lets a sign-off go**: _earned_ is drawn beside **Let it go**, never acted on, and merge's is disabled, saying why, without a release gate. → [§](#a-kind-of-work) · `test/insightsPage.test.ts`
- **The pool view counts this fleet from its own document and every other fleet from the mirror, only those not stale, ahead or behind, and says how many fleets each figure is read from.** → [§](#across-the-pool) · `test/poolInsights.test.ts`
- **A fault is counted by its code, never its message.** → [§](#what-keeps-going-wrong) · `test/faultCodes.test.ts`
- **A trend draws no point for a week with too little to count**, and calls nothing better or worse on fewer than four weeks a side; a missing week is a gap in the line, never a zero. → [§](#trends) · `test/insightsCounting.test.ts`
- **A check's verdict is recorded against the head commit it ran on, only when it changes**; a flip is red then green on one commit, never across a new one; a check whose failures the CI policy ignores is no finding, read at each count and never at recording. → [§](#flaky-checks) · `test/insightsFlakyCheck.test.ts`
- **Findings are ranked by the agent time they cost**, then by money; findings on one subject are one finding. → [§](#ranking) · `test/insightsFindings.test.ts`
- **Spend by layer counts every dollar of the window once, by who spent it, and overhead is everything but the workers over the workers**: null, never infinite, where no worker spent. A goal's row sets only its own supervisor against its own workers. → [§](#spend-by-layer) · `test/insightsLayerSpend.test.ts`
- **What the feature layer adds counts only what the store recorded a feature settling for its goals**, each in the week it happened, never both weeks; a goal is counted once however often it woke. → [§](#what-the-feature-layer-adds) · `test/insightsOwnerLayer.test.ts`
- **Every group on the page says what question it answers, and every section how to read it.** → [§](#the-page) · `test/insightsPage.test.ts`
- **Supervisor cost is split by level** — goal, feature, module, fleet — as each key stands now, and a level that woke in neither week is not drawn. → [§](#what-the-supervisors-cost) · `test/insightsSupervisorSpend.test.ts`
- **A goal's kind of work is its appraiser's reading where it has one**; the tracker type and labels decide only for a goal with none, and a goal with neither is a new feature. → [§](#where-the-effort-went) · `test/insightsRoute.test.ts`
- **Without the module extension there is no split by module**, and nothing else on the page changes. → [§](#where-the-effort-went) · `test/insightsRoute.test.ts`
- **A tripped count is told to its owner once per trip**: a goal's feature supervisor, else its module's; a module's own; else the fleet's. → [§](#who-counts-and-who-judges) · `test/insightsJudging.test.ts`
- **A supervisor files only on a finding that holds now and is its own**, or a module on itself, with actions the finding offers; who it is comes from its wake, never an argument. → [§](#who-counts-and-who-judges) · `test/insightsJudging.test.ts`
- **A resource is missing only once its ask is open and its file is not there**: never before delivery, never an `access` resource, and no longer once the file is. → [§](#findings) · `test/insightsRoute.test.ts`
- **A fleet suggestion is drawn with LubbDubb's numbers and the one action its target offers**: change a setting, open a goal on a skill, or raise it on LubbDubb. → [§](#the-fleet-look) · `test/fleetLook.test.ts`
- **Nothing of the project leaves for LubbDubb's tracker**: a harness suggestion's text is fixed words, LubbDubb's counts and a reason cut to words of LubbDubb's source and docs and the numbers of those counts; a reason that still names the install is left out, and text that still does is withheld whole. The server composes what it sends; the cockpit never sends text. → [§](#raising-it-on-lubbdubb) · `test/fleetLook.test.ts`
- **A suggestion for LubbDubb can always be opened on GitHub or copied**, and is filed or commented only when the operator presses. → [§](#raising-it-on-lubbdubb) · `test/fleetLook.test.ts`
- **A finding raises no card on Needs you.** → [§](#findings) · `test/insightsFindingsRoute.test.ts`
- **A goal opened from a finding is filed through `ticketFiler` with the watch label**, so the fleet dispatches for it; acting on a finding is recorded on it. → [§](#acting-on-a-finding) · `test/insightsFindingsRoute.test.ts`
- **_Split it_ is a goal instruction to the goal's supervisor**, the one the goal page writes; LubbDubb files nothing itself. → [§](#acting-on-a-finding) · `test/insightsFindingsRoute.test.ts`
- **_Add it to the module's document_ is offered only while the module's supervisor is live, and writes nothing**: it wakes that supervisor, whose suggestion is a card. → [§](#acting-on-a-finding) · `test/insightsJudging.test.ts`
- **A label is always one of its question's list**, `other` included, and always comes with its line; a rejected label's uses are relabelled to where the overseer folds it, never dropped. → [§](#labels) · `test/insightsLabels.test.ts`
- **A question holds at most three provisional labels and fifteen labels in all.** → [§](#labels) · `test/insightsLabels.test.ts`
- **Every reply to a review thread says its kind** (`bug`, `security`, `naming`, `tests`, …), counted apart for a person and a bot; `reply_to_review` refuses one without it and sends nothing. → [§](#review-comment-kind) · `test/insightsLabels.test.ts`
- **A question that reaches the operator from a supervisor records a gap**, the passer's or, with no judgement, `other`. → [§](#gaps) · `test/insightsLabels.test.ts`
- **A source is only ever recorded beside a gap or a review-comment kind**, on the same subject; one with no judged source has none, never `other`. → [§](#where-it-should-have-come-from) · `test/insightsLabels.test.ts`
- **Review comments are counted for people and bots apart, over the fortnight**: a person's share is picky (`naming`, `style`, `docs`) or not; a bot's is the threads whose source is anything but `nowhere`. Only labelled threads count. → [§](#people-and-bots) · `test/insightsReviewSplit.test.ts`
- **A declined plan is labelled once, by its goal's supervisor**: a gap, or `nothing-missing`; a decline already labelled is never listed again. → [§](#from-a-declined-plan) · `test/insightsGapDecline.test.ts`
- **What a let-go switch settled is never an ask**: a proposal decided by `autonomy`, or a human task an autonomy pass names. → [§](#vitals) · `test/askRecords.test.ts`
- **An ask is settled as suggested only where it suggested something** — a card's recommended answer, a story or document change, a proof plan, a proposal — and a kind reads _maybe stop asking_ or _worth asking_ only on at least five such; the longest waits' clues come from the ask as it was raised, never from what the operator looked at. → [§](#are-your-asks-worth-your-time) · `test/insightsAskKinds.test.ts`
- **A suggestion counts in the window it is accepted or declined in, or the window it goes a week unanswered in**, never twice; a card is advice only when it recommends an answer. → [§](#is-the-advice-any-good) · `test/insightsAdvice.test.ts`
- **A shipped goal is checked only by a reading that answered — `pass` or `fail` — recorded after its first merge**, and is counted only once the grace after its arrival, or its merge where it has none, has run; with no proof plan ever written nothing is counted. → [§](#shipped-and-checked) · `test/insightsShippedChecked.test.ts`
- **Whether a review thread was pointed at is recorded when the thread is answered**, against the pull request's answers as they stand then; a thread on no file, or on a pull request whose answers named nowhere, is neither inside nor outside. → [§](#did-review-triage-point-the-right-way) · `test/insightsTriageAim.test.ts`
- **Only `bug` and `security` threads count towards the triage aim.** → [§](#did-review-triage-point-the-right-way) · `test/insightsTriageAim.test.ts`
- **Acting on a finding opens one fourteen-day check**, owned by the supervisor that filed the finding, else LubbDubb, with the tripped count over the seven days before. → [§](#after-you-act) · `test/insightsBeforeAfter.test.ts`
- **A check closes held only where its detector no longer trips over the fortnight**; otherwise it returns and the finding, where it holds, is drawn again saying so. → [§](#after-you-act) · `test/insightsBeforeAfter.test.ts`
- **A check's filer is woken once when it ends, and only a live supervisor**; a check LubbDubb owns wakes nobody. → [§](#after-you-act) · `test/insightsBeforeAfter.test.ts`

## The page

`?tab=insights`, the top bar's Insights tab: `web/src/components/InsightsPage.tsx`, which draws the
landing (`insightsLanding.tsx`), a question's drill-down (`insightsDrill.tsx`) or a kind of work's page
(`insightsKindPage.tsx`) from one read. That read is one route, `GET /api/insights` (`getInsights` in
`web/src/apiInsights.ts`, polled every five minutes), built by `src/insights/insightsPage.ts` and
shipped as `InsightsPagePayload { page: InsightsPage; pool: PoolInsights | null }`
(`src/wire/insights.ts`, the page's shape in `src/types/insights.ts` and
`src/types/insightQuestions.ts`). The sign-offs are a second read, `GET /api/autonomy`
([autonomy](autonomy.md)), polled at the same pace. The cockpit draws what the payloads counted and
counts nothing itself.

Each group (`InsightsGroup`, `web/src/components/insightsGroup.tsx`) has a heading and one line saying
what question it answers; each section in it has a **how to read** line under its
heading, saying what its numbers show and what a high or low one means. A number dropped on the page
with no account of what it is for is a number nobody acts on.

A section is one card (`InsightsSection`) in [the cockpit's look](look.md#the-component-library): its
name, a quiet note, the how-to-read line, then its rows, table or charts, all starting on the card's
inset. What a section sets side by side is columns inside that card, never cards in a card. A number
with a name over it and a line under it is a `Figure`, the same on a tile and inside a section; the
Fine and Worse marks are outlined tags at the right of its name. Charts are drawn by hand in the
tokens' colours on the card's own ground.

The window is the seven days to now, compared with the seven before it. There is no window control:
a finding needs a week to mean anything, and two people reading two windows are not reading one
page. Every section also has a pool-wide reading: the same question, answered from every fleet in the
pool ([across the pool](#across-the-pool)).

`Place` keeps `tab: 'insights'`, `insightsScope` (`fleet` or `pool`, `?scope=pool`; the head's
**This fleet / Pool · N fleets** toggle), `insightsQuestion` (`?q=right_work`, `done_right`, `time` or
`capacity`) and `insightsKind` (`?kind=feature`, `bug` or `tech_debt`); a value off those lists is
ignored, so the address lands on the landing. A kind outranks a question. **Insights** in the top bar,
the usage chip and Home's **All insights** open the landing, clearing both; the drill-downs and kind
pages are reached from the landing's tiles and table and the shared tab bar. `insightsView`,
`insightsWindow`, `poolProject` and `poolStep` are gone: an old `?view=`, `?win=`, `?step=` or
`?project=`, or a `?scope=` other than `pool`, on an Insights address is ignored, so a saved link lands
on the page. The pool view is unchanged by the questions: it draws the pool's reading whatever
`?q=` says.

The page logs two usage subjects. `insights`: `view` on arrival; `open` on a question's tile, a tab of
the shared bar, or a kind of work; `expand` on opening the records' fold (closing it is not a reading,
so it logs nothing); `accept` on a finding's action, `reject` on its _Dismiss_; `send` on a CSV
download; `create` on **Run the fleet's look now**; `filter` on the fleet/pool toggle. `autonomy` — the
sign-off switches, a thing of their own wherever they are drawn ([autonomy](autonomy.md)): `edit` on
**Let it go** or **Ask me again**; `accept` on **Mark checked**; `reject` on a spot-check row's **Send
back**. There is no `pool` subject (`src/usage/events.ts`).

### The four questions

Each question owns some of the vitals, some findings and some sections. The cockpit's
`QUESTION_VITALS` (`web/src/components/insightsQuestion.ts`) holds which vitals; a finding's question
is the server's, `PageFinding.question`, set by `tagFinding` (`src/insights/questions.ts`) from its
first line's check, and a checked-and-fine line's by `tagFine` from its key. The map is total over
`FindingCheck`:

| Question                  | Headline                                                                                                                                               | Vitals                                         | Checks                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Right work?**           | The share of goal agent time on goals that trace to an opportunity ([right work](#right-work)); off or unread, the share on the top five ranked goals. | none                                           | `goal_over_rank`                                                                                                        |
| **Done right?**           | Merged without a send-back, with shipped with proof under it.                                                                                          | merged without a send-back, shipped with proof | `module_bugs`, `review_kind`, `shipped_not_holding`, `flaky_check`, `shipped_unchecked`, `triage_missed`, `module_look` |
| **Your time well spent?** | The asks' median wait, the oldest open under it.                                                                                                       | asks wait on you                               | `ask_wait`, `gap_repeats`, `other_overused`, `advice_declined`                                                          |
| **Capacity going far?**   | Cost per shipped goal (the median), agent time under it; agent time alone where nothing reported money.                                                | agent time per shipped goal, allowance         | `allowance`, `unreachable_tool`, `fleet_look`                                                                           |

A question is **Worse** when any of its vitals is marked worse, else **Fine**: right work has no vital,
so it reads Fine and leaves the judgement to its drill-down.

### The landing

Top to bottom, in four groups:

1. **Four questions** — a tile per question: the question, with a Fine or Worse tag at its right, its headline
   number (in the attention tone when worse), what the number is, a second line, and how many
   findings it holds. A tile opens its drill-down.
2. **Kinds of work** — a table, a row per kind ([kinds of work](#kinds-of-work)): shipped goals, cost
   per shipped goal, held first time (merged without a send-back), asks settled and the share taken as
   suggested, and the sign-offs — **Asks** for those still asked, **Let go** for those let go, and
   **Earned** for those earned and still asked. Its name opens the kind's page. With no autonomy
   reading, the sign-offs read _not read_.
3. **What to change** — the three findings that cost the most agent time, each drawn as on its
   drill-down with the question it answers in quiet text beside _The issue_; _Nothing to change this
   week._ with none.
4. **Nothing to do here** — [checked and fine](#checked-and-fine) and the [records](#records), folded
   shut.

### The drill-downs

A drill-down is one group headed by its question, with the line saying what it answers, under a tab
bar every drill-down and kind page shares: **← Insights · Right work? · Done right? · Your time well
spent? · Capacity going far?**, the open one marked. Under the heading: its vitals as tiles (none for
right work), then **Findings** — only its own, ranked, with **Run the fleet's look now** — then:

- **Right work?** — **Is the time on the right work?** ([right work](#right-work)): the traced share
  and the top-five share side by side, and, read, the goals with no why; **Where the effort went**; the
  effort-by-kind trend.
- **Done right?** — the merged-without-a-send-back trend; **Held the first time, by kind**, this week
  and the week before; **Review comments** ([people and bots](#people-and-bots)); **Did review triage
  point the right way?**; **Does the prototype pay?**.
- **Your time well spent?** — **By kind of ask** and **Longest waits** ([§](#are-your-asks-worth-your-time));
  **Labels to decide** ([labels](#labels)), where a finding's _Decide the labels_ goes; **What the
  feature layer adds**; **Is the advice any good?**; **What are you using?**; the asks-wait trend.
- **Capacity going far?** — **Where the time goes**; **Where the effort went**; **Spend by layer**;
  **What the supervisors cost**; **What keeps going wrong?**; the agent-time-per-goal trend.

A section not drawn when it has nothing (labels, advice, triage, prototype, spend by layer, the
supervisors) is not drawn here either, on the terms its own section gives.

### Right work

`RightWork` (`buildRightWork`, `src/insights/rightWork.ts`, shipped as `InsightsPage.rightWork`): of
the window's agent time on goals (work on no goal is not in the whole), the share on goals an
opportunity reaches, and the share on goals the current ranking places in its top five. A goal is
**reached** when a node of kind `opportunity`, or any node under it through any of its parents, links
it, or links a tracker item it is under — the tracker's parent links, downward only (`tracedTickets`,
`src/outcomes/outline.ts`). An outcome is the why of an opportunity, not of work; a ticket linked only
from an outcome, or from a node with no opportunity above it, does not trace. The goals with the most
agent time that are not reached, up to five, are listed as **no why**, each with its rank.

The tree is the Outcomes page's ([outcomes](outcomes.md#in-insights)). Insights reads the reading the
Outcomes desk last **kept**, through `OutcomesDesk.traced()`, and never runs the `research-tree`
script itself: a page polled every five minutes must not read a vault on its own clock. So the
traced share has three states (`trace`): `off` when `outcomesPage` is off — the desk is not asked at
all — `no_reading` when nothing is kept (the Outcomes page was never opened since the server started,
the read failed, or the script is `personal`), and `read`, with when. Off or unread, the traced share
and the no-why list are null and empty, drawn as _off_ or _no reading_, never 0%; the landing's tile
falls back to the top-five share and says why.

### Kinds of work

`KindStats` per kind (`buildKindStats`, `src/insights/kindStats.ts`, shipped as `InsightsPage.kinds`),
always the three kinds `feature`, `bug`, `tech_debt` in that order, this week and the week before. A
goal's kind is the one [where the effort went](#where-the-effort-went) gives it. Counted from the
vitals' own window count (`countWindow`, `src/insights/insightsVitals.ts`), split by kind: goals
shipped, of them **held first time** (merged without a send-back), and the median agent time and cost
each holds; and the asks settled in the week whose origin roots in a goal of the kind
(`issueSubtreeNumber`), with how many suggested an answer and how many were settled as suggested, as
[are your asks worth your time](#are-your-asks-worth-your-time) counts them. An ask on no goal is in
no kind.

### A kind of work

`?kind=`: the kind's page, under the shared tab bar with no tab marked.

- **This week** — shipped, held first time, cost per shipped goal and asks settled, this week against
  the week before.
- **Sign-offs** — a row per sign-off the [autonomy](autonomy.md) reading carries for the kind: its
  state (_Asks you_ or _Let go_), since when and by whom (_by you_, or _taken back by LubbDubb_ with
  its reason), and what the record says of it — _Earned: N of M as suggested over six weeks_, or _Not
  earned:_ and the reading's `short` line. An asking switch offers **Let it go** (filled on the
  first one earned), a let-go one **Ask me again**; each posts the switch and reads the autonomy again. Merge's
  **Let it go** is disabled when the project declares no `release-gate` script, and says so. With no
  autonomy reading, the section says the sign-offs could not be read.
- **Spot-check now** — every pass of this kind since the last spot-check, newest first: the goal as a
  reference, the sign-off, when, and the note naming the authority; each with a note box and **Send
  back**, which sends that pass back. **Mark checked** marks the spot-check done for every kind, as the
  daily card does.

The findings of a kind are not drawn on its page: a finding's subject is often no single goal.

### What the page draws, as built

- **The heading** carries the window's first and last day and how long ago it was counted.
- **Each vital** is its name, its number, a line under it with the week before and the context
  (how many it is the median of, the oldest open ask, the reset, the cost per goal), and a
  _Worse_ tag beside its name, with the number in the attention tone, when the payload marks it worse. A
  vital with nothing to count reads _Nothing merged_, _None answered_ or _No reading_. A drill-down
  draws its question's vitals alone.
- **Findings** are one card, a row each in ranked order (`FindingsSection`), each in two parts so it
  reads as a problem and its remedy. **The issue**: LubbDubb's lines, each sentence in bold with the
  finding's goal as a `<Ref>` before the first, its detail under it with any goals it names as refs
  beside, and the cost on the right (agent time with `agent time`, `parked` or `at risk`, and the
  money, or the note where there is no money, in smaller type under it). **What we can do**: each
  supervisor's line (its why, signed with the filer's name and reference), then the actions as
  buttons, each with the goal it acts on as a ref beside it. Several actions where one has a goal take
  a line each, so a ref never stands between two buttons. Only the first finding's first action is
  filled, so one act leads the page. At the right end stand _filed by LubbDubb_, after _acted …_ where
  it was acted on, and _Dismiss_ ([acting on a finding](#acting-on-a-finding)). A finding with no line of
  LubbDubb's (a supervisor's own look) has its lines as the issue. With no finding it reads
  _Nothing to change this week._ On the landing each names its question.
- **Labels to decide** is one card (`LabelsSection`, `web/src/components/insightsLabels.tsx`), a row each: the question, the label as code,
  _proposed, used N times. Would fold into …_ or _not used for N days;
  proposed for removal_, and the proposer's line and name under it. A provisional label offers
  **Approve** and **Reject, fold into** its suggestion; an unused one **Remove, fold into other**; both
  a _Fold elsewhere…_ list of the question's other settled labels. Each posts to
  `POST /api/insights/labels/decide` and reads the page again. With nothing to decide but an
  [`other` finding](#findings) pointing here, it reads that no label is proposed yet.
- **Where the effort went** is a column per split (`web/src/components/insightsEffort.tsx`), by goal (each
  goal drawn with `<Ref>`, its title, its rank as an ordinal and ★ where the operator put it first,
  then _N more_ for the rest), by module only when the payload carries one, and by kind. Each row is
  agent time with its cost under it in smaller type. Time counted from start and end rather than from
  spans is said in the section's head.
- **Each trend** is a small chart with its verdict as an outlined tag, drawn on its question's drill-down: a
  line (with the middle half as a band for agent time per goal) whose missing weeks break it, or
  stacked bars (effort by kind as shares of each week). `too_early` reads _Too early to say_; the
  per-goal tag adds the spread verdict. The note under it gives the current week's figure and,
  where the trend has a `since`, the date it is counted from.

## Home

The cockpit's Home ([needs-you](needs-you.md#home)) draws a short cut of this page from the same read,
under **What should you change?**: the vitals, the top two findings with their actions (acting there
is acting here: the same call, the same record), and the newest before/after check, as "Checking a
change you made" or "A change you made held". **All insights** opens this page. The findings sit
apart from Home's attention list, so a finding still raises no ask.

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
  ([supervisor](supervisor.md#the-turn)). Their cost is in the records, and the supervisors' is split by
  level in [what the supervisors cost](#what-the-supervisors-cost).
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
  kind, or a proposal not sent by itself (`askRecords`, `src/insights/askRecords.ts`). A proposal
  asked through an escalation is that one ask, never two. What a let-go switch settled
  ([autonomy](autonomy.md#the-record)) is no ask, since nobody was asked: a proposal decided by
  `autonomy`, and a human task a pass names (`human_task:<id>`, a verdict the verdict switch signed
  off). A
  declined ask counts as settled. Time its goal spent snoozed is not a wait
  ([snooze](snooze.md#the-asks-vital)).
- **Allowance runs out** — when the weekly allowance is spent at its fitted pace, against its reset
  (`allowanceRunway`, `src/insights/allowanceRunway.ts`); `beforeReset` says whether it runs out
  first. The week before is the same fit on the readings up to then. Worse when it now runs out
  before the reset and either did not a week ago or its runway is more than a quarter shorter.
  The fit is over the last two days of `rate_limit_readings`, and **from the most recent reset
  onwards** where there is one: a quiet Monday folded into the average is how a fleet flat out since
  Thursday reports headroom it does not have, and a fit taken across a refill averages a spent
  allowance against a fresh one. A flat or falling fit names no exhaustion at all — a date four
  hundred hours away renders, and is read — and the reading says how many readings it stands on.
- **Merged without a send-back** — of the goals with a `pr_merged` in the window, the share with no
  [send-back](#send-backs) up to the window's end. A merged pull request's goal is its work-graph
  root, else the tracker issue linked to it.
- **Agent time per shipped goal** — of the same goals, the median of all the agent time each holds
  up to the window's end, with the median cost beside it.

- **Shipped with proof** — of the goals first merged in the window whose grace has run, how many have
  a reading since the merge ([shipped and checked](#shipped-and-checked)). Worse when the share fell
  by more than a quarter.

A vital with nothing to count is `null` — _nothing merged this week_ — never a zero.

### Shipped and checked

Merged is not done ([mission](../mission.md): silence never reads as success). A goal is **checked**
when a reading that answered — `pass` or `fail` in `goal_evidence` ([post-merge](post-merge.md#evidence)),
never `unknown` — was recorded after its first merge. `local` items run before the merge, so only a
`test` or `watch` reading can check it. A goal is **due** once 48 hours (`GRACE_MS`) have passed since
its first arrival in an environment after that merge, or since the merge where it has none: a release
takes time to reach anyone and a watch to see the path run. A goal not yet due counts neither way.

Nothing is counted on a deployment that has never written a proof plan (`proof.inUse`): without
supervisors there is nothing to read, and every goal would read unchecked
(`shippedCheckedVital`, `shippedUnchecked`, `src/insights/shippedChecked.ts`).

### Send-backs

A **send-back** is delivered work returned for more. Each is a row in `send_backs`
(`src/store/sendBacks.ts`) — goal, when, which kind, a `ref` naming what was returned and a line of
detail; its reason is a [label](#labels) the goal's supervisor gives it. `ref` is unique per kind, so a re-read of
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
- `spot_check` — the operator sends a merge a switch let through back from the spot-check
  (`src/autonomy/autonomy.ts`, ref `autonomy_pass:<id>`); a verdict or proof plan sent back that way
  records its own kind ([autonomy](autonomy.md#sending-a-pass-back)).

Agent time on a goal after its first send-back is **rework**.

## Where the time goes

Agent time says what the fleet spent; it does not say why a goal took a week. **Where the time goes**
answers that: of a shipped goal's whole clock, how much was an agent working, how much the machines
(checks, the deploy), how much waiting on you, and how much nobody had it. It is counted by
`buildStageTimes` (`src/insights/stageTime.ts`), shipped as `InsightsPage.time`, and drawn by
`TimeSection` (`web/src/components/insightsTime.tsx`).

**The goals** are those whose last merge in a span falls in it, the vitals' shipped goals. **A goal's
clock** starts at the first of its tasks' creation, its agents' first stretch and its first pull
request, and ends at its first [arrival](environments.md) in an environment after that
merge, or at the merge where there is none. A deployment without environments therefore has no
deploy stage, and nothing else changes.

**Each moment of the clock is given to one stage**, the first of these that holds:

| Stage         | Holder   | Holds while                                                                   |
| ------------- | -------- | ----------------------------------------------------------------------------- |
| `building`    | agent    | an agent on the goal is running, before its first pull request is seen        |
| `fixing`      | agent    | an agent is running, between the first pull request and the merge             |
| `after_merge` | agent    | an agent is running after the merge                                           |
| `asks`        | you      | an ask about the goal is open: by the parked agent's goal, else the ask's ref |
| `deploy`      | machines | the merge has happened and the goal has not arrived                           |
| `checks`      | machines | from a pull request opening, or an agent stopping, to the next check verdict  |
| `description` | you      | a part's pull request is open and its first description is not yet written    |
| `review`      | you      | a pull request is open and nothing above holds                                |
| `queued`      | queued   | before the first pull request, with nothing above                             |

An agent running wins because a slot held is the costliest thing a goal holds. Checks come before the
description because both block the merge and the checks report their own end; the description wait
is what is left after them. A pull request is opened when the work graph first saw it
(`work_nodes.first_seen_at`); a part's description is its first version (`firstDescribed`). Check
verdicts are recorded only when they change ([§](#flaky-checks)), so a check that reports the same
verdict as before leaves its time in `review`: the checks stage is a floor, not a measure.

**Averages, not medians.** The section draws the mean per goal so the stages add up to the whole
clock, which is what the single bar needs; the slowest tenth of each stage is drawn beside it so an
outlier shows rather than hides. Each stage and holder carries the week before, and is `worse` when it
rose by more than a quarter, the vitals' rule.

What it draws, top to bottom: the average clock and the week before, the longest stage named with its
change; **one bar** of the clock with a block per stage in the order a goal meets them, coloured by
holder, the longest outlined; **four figures**, one per holder, with its share; **the slowest stages**,
largest first, the average solid and the slowest tenth faint; and **twelve weeks** of the per-goal
average stacked by holder, a week with fewer than three goals shipped drawing no bar. With nothing
shipped it says so in one line.

It is not a finding and carries no action: a stage being long is not yet something to do. Turning
the longest stage into a finding, with a before-and-after, is a later change.

## Where the effort went

Three bars of the window's agent time, each part with its cost beside it (`buildEffortSplit`,
`src/insights/insightsEffort.ts`). Context only: anything in them to act on is also a finding.

- **By goal** — each goal's agent time beside its priority: its place in the current ranking
  ([priorities](priorities.md)), and a flag where the operator put it first. The ten largest, then the
  rest as one. Work on no goal is a row with `goal: null`.
- **By module** — goal → feature (`feature_goals`, [feature-supervisor](feature-supervisor.md#which-feature); a
  goal that is itself a feature is its own) → module (`module_features`,
  [module-supervisor](module-supervisor.md#which-module)), as each stands now. A goal with no feature, or a
  feature with no module, is _no module_. Without `supervisor.moduleExtension`, `byModule` is null
  and the bar is not drawn. A module renamed in the extension is a new module; its features' time
  follows them to the new name, since the roll-up reads where each feature is placed now.
- **By kind of work** — **new features**, **bug fixes**, **tech debt** and **rework**. Rework is the
  time after a goal's first send-back, whatever the goal's kind. Before that, a goal's time goes to
  its kind (`kind` in `readInsights`, `src/insights/readInsights.ts`):
  1. **The appraiser's reading.** `appraise_issue` takes an optional `kind` — `feature`, `bug` or
     `tech_debt` — judged from what the ticket says, on either verdict, and stored on the appraisal
     (`issue_appraisals.kind`). The rule `issue-appraisal` appends a line asking for it, so an
     overridden template still gets it. A verdict that gives no kind, an operator's included, keeps the kind already stored; a cleared
     appraisal loses it, and the goal falls to the next arm.
  2. **The tracker.** A bug fix where its tracker type is `issueBugType` (default `Bug`) or it carries
     a label in `insights.bugLabels` (default `["bug"]`); tech debt where it carries a label in
     `insights.techDebtLabels` (default `["tech-debt"]`); all compared without case.
  3. A new feature otherwise.

  The appraiser comes first because the tracker is often silent: a GitHub repository owned by a user
  has no issue types, and a filed bug sets the type, not a label, so without a reading every bug on
  such a repository counts as a feature. Work on no goal is in none of them. The module bug-fix
  finding counts a goal's time as a bug fix by the same kind.

## Spend by layer

Most of the money goes to the workers; the rest is the supervisors and the other turns that decide
what the workers do. When that rest grows faster than the work, layers of owners are passing news to
each other instead of getting work done. This section makes that share a number
(`buildLayerSpend`, `src/insights/layerSpend.ts`).

- **The layers.** _Workers_ is every worker agent's cost in the window (`usage_events`, the same
  deltas the effort split counts). _Goal_, _feature_, _module_ and _fleet_ are the supervisor wakes of
  that [level](#what-the-supervisors-cost). _Other_ is the ranking, standup and signals turns. Each
  layer carries the week before; a layer that spent in neither week is left out.
- **Overhead** is every layer but the workers over the workers, now and the week before. With no
  worker spend it is null, never infinite.
- **Each goal's row** sets its own goal supervisor's wakes in the window against the workers'
  cost on that goal (attributed as [agent time](#agent-time) is). A feature's, module's or the
  fleet's cost is not shared out over goals: a split would be a guess. Rows are the goals whose
  supervisor spent, a goal whose workers spent nothing first, then the highest ratio; ten at most.
- **Drawn** (`LayersSection`, `web/src/components/insightsLayers.tsx`) above what the supervisors
  cost: the total, the coordination share and the overhead with the week before in the heading; one
  bar split by layer; a legend with each layer's cost and the week before; then the goal rows. An
  overhead, or a goal's ratio, above 1 — supervision costing more than the work — is in the
  attention tone, as is a goal with no worker spend.
- Like the section below, it raises no finding and offers no action: it says where to look.

## What the feature layer adds

A goal's supervisor runs one piece of work: it picks moves, starts agents, follows the pull request
and the release. A feature's supervisor owns what the feature is for and never starts work
([feature-supervisor](feature-supervisor.md)). Cost alone cannot say whether that second layer earns
its keep, and neither can a goal's own account: what it adds is each time it knew something its goal
did not, or caught the goal going wrong. This section counts those times (`buildOwnerLayer`,
`src/insights/ownerLayer.ts`, from the page's own wakes and label uses, and `ownerFacts` in
`src/insights/readInsights.ts` for the rest), this week against the week before, each fact in the
week it happened. Each is counted from a record that is never overwritten, so a plan reviewed twice
keeps both rulings and a pull request reviewed twice keeps both departures:

- **Goals** — goals whose supervisor woke, and of them those placed under a feature that has a
  supervisor (`feature_goals` against `feature_supervisors`, as each stands now).
- **Questions asked up** — each `feature_questions` row put to a feature, not one a goal's own supervisor took from its agents, by when it was asked: `answered` by the
  feature, `passed_up` to its module, `forwarded` to the operator, still `open`
  ([questions](feature-supervisor.md#questions)).
- **Plans reviewed** — each `feature_rulings` row of `which = 'review'`: `endorsed`, `sent_back`,
  `concerns`, or `passed` unreviewed. `rule` (`src/supervisor/feature/featureReviews.ts`) writes a row for every
  ruling a feature settles or passes on, beside the `plans.feature_review` a replan overwrites
  ([the plan](feature-supervisor.md#the-plan)).
  The **hidden doubts** are `send_back` label uses on a `plan:<id>` subject, which only `review_plan`'s
  `undeclared` writes.
- **Goals checked once built** — each `feature_rulings` row of `which = 'check'`: `aligned`,
  `misaligned`, or `passed` unchecked ([the whole](feature-supervisor.md#the-whole)).
- **Drift** — each `review_departure` event, one per fleet review that found departures and was told
  to a live feature ([building to the ruling](feature-supervisor.md#building-to-the-ruling)). Not
  `pr_reviews`, which keeps only each pull request's latest review.

**Drawn** (`OwnersSection`, `web/src/components/insightsOwners.tsx`) first in its group: the goals
under a feature in the heading, a line on what each layer does, then four figures — each its headline
number, the rest of its counts, the week before and how to read it — and, under them, **Is the feature
layer worth it?**, with three fixed readings: high counts mean goals are guessing and the feature is
catching it; all near zero means it added little beyond its cost (its row in [what the supervisors
cost](#what-the-supervisors-cost)); most questions passed on to the operator means a missing source,
not a missing layer. With no goal under a feature in either week it says so in one line instead.
Like the cost, it draws numbers and fixed guidance, never a computed verdict, and raises no finding.

## What the supervisors cost

Supervisor turns hold no slot, so they are not agent time; they are money. This section answers
whether each level of owner is worth what it costs (`buildSupervisorSpend`,
`src/insights/supervisorSpend.ts`, fed by `supervisorWakes`, `src/insights/supervisorWakes.ts`).

- **A wake's level** is read from its key as it stands now (`levelOf`): `0` the fleet, a negative
  key a module, a key marked in `feature_supervisors` a feature, else a goal. The same level is the
  `kind` column of the records' _Supervisor turns_ table.
- **Per level, over the window:** how many supervisors woke, their wakes (and how many failed), the
  cost of those wakes (`supervisor_wakes.cost_usd`) against the week before, and the share of wakes
  that **acted**: wrote an `action`, `asked` or `decided` feed row ([feed](feed.md)).
- **Cost per wake that acted** is the level's cost over its acting wakes, or _none acted_. **Spent
  idle** is the share of its cost on wakes that acted on nothing. **Findings filed** counts the
  level's [filings](#who-counts-and-who-judges) in the window; a goal's supervisor files none, so its
  cell is blank.
- **Drawn** (`SupervisorsSection`, `web/src/components/insightsSupervisors.tsx`) as one bar per level,
  its length the level's cost, split into the cost of wakes that acted and of wakes that did nothing,
  with the cost and the idle share on the right and the rest of the counts in a line under it.
- It draws numbers and no verdict: whether a level is worth it is the overseer's call. It raises no
  finding.

## Is the advice any good?

v2's supervisors suggest: a feature's change to a story ([feature-supervisor](feature-supervisor.md#suggesting-a-change)),
a module's change to its document ([module-supervisor](module-supervisor.md)), a goal's proof plan
([post-merge](post-merge.md#the-proof-plan)), and any card that recommends one of its options
([reaching-the-operator](reaching-the-operator.md#a-card)). What became of them says whether that half of the
[mission](../mission.md) earns its keep: cost alone ([above](#what-the-supervisors-cost)) cannot.

Each is read from its card (`adviceRecords`, `src/insights/advice.ts`), the escalation's supervisor
mark naming its kind and its supervisor, whose level is `levelOf` as above:

| Kind             | Card mark                       | Accepted when                                      |
| ---------------- | ------------------------------- | -------------------------------------------------- |
| `story_change`   | `story_change`                  | the answer starts _accept_                         |
| `doc_change`     | `doc_change`                    | the answer starts _accept_                         |
| `proof_plan`     | `proof_plan` (with its version) | the plan of that version is `accepted`             |
| `recommendation` | `card` with a `recommend`       | the answer is the recommended option, case ignored |

Any other answer, and a dismissal, is **declined**. A card its own supervisor took down
([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)) is not counted: nobody turned it down. A card still open a week after it was raised
(`STALE_MS`) is **stale**: a suggestion nobody answered was not worth their time either. A card with
no recommendation asks rather than suggests, and is not advice.

A suggestion is counted in the window it was settled in, or, still open, the window it went stale
in (`buildAdviceSplit`). The section draws, per kind, a bar split accepted, declined and stale, with
the share accepted and the week before; and the same bar per level that had any. It raises the
[advice finding](#findings).

## Are your asks worth your time?

The vital says how long asks wait on the whole ([vitals](#vitals)); this says **which** — the
[mission](../mission.md#principles)'s _fewer, better asks_ needs to know which kinds the overseer
settles as suggested every time, and which sit longest. `buildAskKinds`
(`src/insights/askKinds.ts`) reads the same ask records as the vital, so the snooze rule and the
definition of settled are the same.

**The kind** is the one Needs you files the ask under (`AskRecord.sort`,
`src/insights/askRecords.ts`): the inbox's own `kindOf`, `TASK_KIND` and `PROPOSAL_KIND`
(`src/asks/inboxAsks.ts`), named by that card's label, so the table and Needs you never disagree on
what an ask is. One split is finer: a supervisor's escalation, which Needs you draws as a question,
is split by its mark — _Supervisor card_, _Story change_, _Document change_, _Proof plan_, else
_Other supervisor ask_ — because whether its suggestion is taken is the point of the reading. The
records table's asks name the kind the same way.

**By kind of ask** is a table, a row per kind settled in the window or open now, slowest first:

- **Settled** — settled in the window, a declined proposal or task included. An escalation
  dismissed rather than answered is counted nowhere here, as in the vital: `dismissEscalation` stamps
  no time, so the window it was settled in is unknown.
- **As suggested** — of those that suggested an answer, the share settled as it suggested. A card
  is read by `adviceTaken` (`src/insights/advice.ts`), the same test [the advice](#is-the-advice-any-good)
  uses: the recommended answer, _accept_ for a story or document change, the plan of that version for
  a proof plan. A proposal suggested itself, so accepted is as suggested and rejected is not. A human
  task, and a card with no recommendation, suggests nothing and reads _suggests nothing_.
- **Reading** — on at least five that suggested: _Maybe stop asking_ at nine in ten or more,
  _Worth asking_ under six in ten, else _Mostly as suggested_; fewer reads _too few to say_.
- **Typical wait**, **Slowest 10%** — the median and ninetieth percentile of the settled ones'
  waits; **Open now** and **Oldest open**.

**Longest waits** are the five longest of the asks settled in the window or open now, each with its
title, its goal as a ref, its kind, its wait (_still open_ where it is) and its **clues**: what it
looked like when raised, which may be why it waited. The cockpit draws when it was raised, in the
operator's own day and time; the payload adds `others_open` (three or more other asks were open
then), `no_recommendation` (a supervisor card that recommended nothing) and `long` (150 words or
more to read, its prompt and situation or its title and detail; a proposal's note is the operator's
reply, so a proposal is never `long`). A clue is a hint to look, not a
cause, so it raises no finding.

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
  threads' [kind](#labels), with threads answered per pull request merged that week. Counted for the
  [findings](#findings) that read it; **not drawn**: nine kinds by two authors over twelve weeks was
  too many slices to read, and a week's volume swings with what was being built. The page draws
  [people and bots](#people-and-bots) instead.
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

**A review thread's kind** is its review-comment [label](#labels) (`thread:<pr>:<thread>` in
`label_uses`), which every reply to a thread [must give](#review-comment-kind), and whether a person
or a bot left it, as `pr_thread_labels` holds it (`authorKind`): `naming · person`, `bug · bot`. The
author is kept on a labelled kind too: a review bot's naming nits and a person's are different
problems with different fixes, and one count that merges them answers a question nobody asked
([observability](observability.md#telling-a-person-from-a-machine), and a marker or thread
property the project declared, [review-thread-authors](review-thread-authors.md#a-machines-comment-under-a-persons-account)). A thread with no label —
answered before the kind was required — falls back to its first area from its path under
`reviewAreas` (`no file` for a thread on the pull request, `other` for a path no rule matches)
(`areasForPath`): `area: web · person`. The `area: ` prefix is what tells the two apart, since an area
and a label may share a name; a label never holds a colon. A run's time is split evenly across the
threads it answered; a run that recorded none is `unlabelled`.

### People and bots

What review comments say, counted apart for the two who leave them, because they answer different
questions (`buildReviewSplit`, `src/insights/reviewSplit.ts`, shipped as `InsightsPage.reviewSplit`;
drawn by `web/src/components/insightsReview.tsx`):

- **People: picky, or real value?** The share of a person's comments whose kind is picky —
  `naming`, `style`, `docs` (`PICKY_KINDS`, shipped as `pickyKinds`) — against the fortnight before.
  Its top three kinds are listed; where the top one is picky, it says it is worth a lint rule
  or a line in a project skill.
- **Bots: should the agent have known?** The number of a bot's comments whose
  [source](#where-it-should-have-come-from) is anything but `nowhere` — what the comment pointed out
  was already written in a spec, a test, the plan — against the fortnight before, with its top three
  sources. That is a [gap to close](../mission.md#what-the-overseer-does): the agent had the answer
  and did not read it.
- **Below both, mirrored bars**: each kind, people's count to the left and bots' to the right, the
  picky kinds in amber.

The window is the fourteen days to now against the fourteen before, longer than the page's week:
two weeks of review threads is the least that says anything. A share, not a time series — a day's
volume and goal differ too much to compare day by day. Only threads with a
[kind](#review-comment-kind) count; who left one is `authorKind`, as for the trend. A thread with no
source counts as not known.

## Did review triage point the right way?

Review is triaged ([mission](../mission.md#principles)): the harness's job is to say where to look. The
pull request's answers name it, as `lookAt` — the files or folders to read closely
([pull-request-answers](pull-request-answers.md#the-tool)). This section checks that against where review found
real faults.

**Recorded when answered.** When a worker answers a review thread, `reply_to_review` records whether
the thread's path is inside a `lookAt` entry of the pull request's answers as they stand then —
`pr_thread_labels.pointed`, true or false (`threadPointed`, `src/agents/agentToolDesk.ts`;
`lookAtCovers`, `src/pr/prAnswers.ts`). A pull request's answers are dropped when it closes, so it is
recorded at that moment or not at all. It is null where the answers named no path, the pull request
has none, or the thread is on no file: none of those was a place triage could have pointed.

**Counted** (`buildTriageAim`, `src/insights/triageAim.ts`, shipped as `InsightsPage.triage`; drawn by
`web/src/components/insightsTriage.tsx`): of the threads answered in the fourteen days to now whose
[review-comment kind](#review-comment-kind) is `bug` or `security`, how many were **inside** and how
many **outside**, against the fourteen days before; how many were **unaimed** (null); and the outside
ones by area — the first [review area](observability.md) whose rule matches the path, else
its folder two levels down. A taste comment is not a fault triage should have found, so no other kind
counts. Bugs found after the merge carry no path, and are not counted here.

Drawn as the share inside with a bar split inside and outside, the fortnight before and the unaimed
count under it, and beside it a bar per area for the ones outside. It raises the
[triage finding](#findings).

## Does the prototype pay?

Plans of more than one part, with a planner's prototype and without one, side by side on plan time,
part build time, review rounds, failed CI checks and interface changes (`buildPrototypePays`,
`src/insights/prototypePays.ts`, shipped as `InsightsPage.prototype`; drawn by
`web/src/components/insightsPrototype.tsx` as a three-column table, and not at all until either side has
a plan). What each reading counts, and why one-part plans are on neither side, is
[planning](planning.md#whether-it-pays)'s. It raises no finding: it is a reading for the person
deciding whether the prototype is worth its plan time.

### Checked and fine

`fine` lists each scripted [finding](#findings)'s check that was counted over the window and did not
trip, with what it looks at (`countFindings`, `src/insights/findings.ts`). A check that trips is a
finding instead; a check nothing counts is never on it, since a line reading fine for something
nobody looked at is silence passed off as success ([mission](../mission.md)). A check is counted
when there was something for it to look at:

- **Asks** — asks were settled in both the window and the week before.
- **A goal over its rank** — a current ranking places at least two goals with agent time in the window.
- **Bug fixes in a module** — `supervisor.moduleExtension` is set.
- **The allowance** — the allowance vital has a reading that says whether it runs out before the
  reset.
- **A tool being refused** — the fleet made at least one MCP call in the window, or a resource is missing.
- **A kind of review comment** — the review-comments trend has review time in its last four weeks.
- **Shipped work** — a goal merged in the last fortnight.
- **The same gap** — a gap was recorded in the window.
- **`other` used too much** — a label of any question was recorded in the window.
- **A flaky check** — a verdict of a check the CI policy does not ignore was recorded in the window.
- **Advice turned down** — a suggestion was settled or went stale in the window.
- **Shipped and unchecked** — proof plans are written and a goal merged in the fortnight is due.
- **Triage missed** — a bug or security thread in the fortnight was inside or outside the answers' paths.

Under them, each [before and after](#after-you-act) still open, and each that held, for a week after
it closed (`FineSection`, `web/src/components/insightsFine.tsx`): its line, the one line its filer
wrote, and _before and after · until <date>_ or _· held_ with its owner.

## Findings

A **finding** is one sentence with its number, what it costs, and one to three actions that do
something. Each names who filed it: _LubbDubb_ for a scripted one, or a supervisor. Findings live on
this page only: none raises a card on Needs you, since the asks there are the overseer's constraint
and a finding is a suggestion, not an ask.

| Finding                                        | Trips when                                                                                                    | Actions                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Asks wait on you longer than they used to      | The median wait is up by more than a quarter and an hour.                                                     | Answer them (Needs you)                                                               |
| A goal holds far more agent time than its rank | A goal's share of agent time is over twice that of a goal ranked above it.                                    | Put the higher one first; pause it; split it                                          |
| Bug fixes in one module are rising             | A module's bug-fix time is up by half on the week before, and over two hours.                                 | Open a goal to clean up that code; add it to the module's document                    |
| Goals keep asking about the same missing thing | Three gaps with the same label in the window, most from a source other than the ticket.                       | Open a goal to connect the source                                                     |
| The allowance runs out before the reset        | The allowance vital reads a time before the reset.                                                            | Hold the lowest rank; a cheaper model (setup)                                         |
| The fleet cannot reach a tool                  | A tool's calls were refused more than half the time, or a resource was missing on a goal.                     | Fix in setup; for a resource, provide it (Needs you) or open the goal's Validate pane |
| One kind of review comment keeps rising        | A kind's agent time rose three weeks running and is over an hour a week.                                      | Open a goal for a lint rule                                                           |
| Shipped work is not holding                    | A goal merged in the last fortnight was sent back or reopened.                                                | Tighten the proof plan (the goal's Validate pane)                                     |
| The `other` label is used too much             | Over a third of a question's labels in the window are `other`.                                                | Decide the labels                                                                     |
| A check is flaky                               | A check not ignored by `ci.checks` went red then green with no new commit on two pull requests in the window. | Hand it to the fleet                                                                  |
| One kind of advice keeps being turned down     | One level's suggestions of one kind: five or more settled, two in three declined or stale.                    | Open a goal to find what they lack                                                    |
| Shipped goals have nothing to show they work   | A goal merged in the last fortnight is due and has no reading since its merge.                                | Open its Validate pane (up to three goals)                                            |
| Bugs keep turning up where triage did not look | Three bug or security threads in one area in the fortnight fell outside the answers' paths.                   | Open a goal to point the answers at it                                                |

The thresholds are LubbDubb's, not config: in `src/insights/findings.ts`, and in the module of a
detector that has its own (`labelFindings.ts`, `flakyChecks.ts`, `advice.ts`, `shippedChecked.ts`,
`triageAim.ts`). As built, one detector each
(`askWait`, `goalOverRank`, `moduleBugs`, `allowance`, `unreachableTool`, `reviewKind`,
`shippedNotHolding`, `gapRepeats`, `otherOverused`, `flakyCheck`, `adviceDeclined`, `shippedUnchecked`,
`triageMissed`), run by `countFindings` on every read of the page:

- **Asks** compare the asks vital's median with the week before's. Its cost is the time workers sat
  parked on the asks in the window — an escalation or human task raised by an agent, from raised to
  settled (or now) — and its note the asks still open.
- **A goal over its rank** reads the current ranking ([priorities](priorities.md)): a ranked goal with at
  least an hour of agent time in the window, over twice that of a goal ranked above it that has some.
  A goal the operator put first is never one; it holds what it holds. The goal above named is the
  highest-ranked that trips it, and _put first_ is offered only when it is not first already. _Split
  it_ is always offered. Its cost is its agent time beyond that goal's.
- **Bug fixes in a module** need `supervisor.moduleExtension`; a goal is placed as
  [where the effort went](#where-the-effort-went) places it, and its bug-fix time is the time before
  its first send-back (after it, the time is rework). A module from nothing the week before trips on
  two hours alone. _Add it to the module's document_ is offered only while the module has a live
  supervisor ([module-supervisor](module-supervisor.md#one-more-supervisor)); without one there is nobody to
  suggest the text.
- **The allowance** puts at risk the gap from when it runs out to the reset, times the agents the
  fleet ran on average over the window. _Hold the lowest rank_ pauses the lowest-ranked goal with
  agent time in the window that the operator did not put first.
- **A tool** is refused per channel and name, over the window's `mcp_calls`. Its cost is no agent
  time, and its note the refused calls, so it ranks below anything that cost time.
- **A resource is missing** on a goal when the validation plan declared it, its ask
  ([validation](validation.md#resources)) is still open, and its file is not under the goal's
  validation directory. The ask is filed only once the goal is delivered, so a plan still being
  built is never one, and an `access` resource files no ask, so it never is either. Its state is
  read as it is now, not over the window. One finding per goal, `resource:<origin ref>`, naming every
  missing resource and how long since the first was asked for; its cost is no agent time and its note
  the resources missing. Its actions: _Provide it_ opens Needs you, where the ask is, and _Open its
  Validate pane_ the goal's. Its before and after counts the goal's missing resources.
- **A kind of review comment** reads the review-comments trend's stacks: the last four weeks each
  above the one before, the last over an hour. `unlabelled` is never a kind. A labelled kind reads
  _comments asking for naming from a bot_; the fallback _comments on billing from people_.
- **Shipped work** is a goal merged in the last fortnight with a send-back after its first merge; its
  cost is the goal's agent time since that send-back, in the window.
- **The same gap** is three or more gap uses of one label in the window, `harness`, `nothing-missing` and `other` never counted as
  one thing; subject `gap:<label>`. It trips only where the [source](#where-it-should-have-come-from)
  most used beside those gaps is one the fleet could be given — a meeting, a customer call, a chat —
  and not `ticket`, `nowhere` or none. Labels are broad (`requirement`, `decision`), so three answers
  under one label are usually three different things nobody could have known until a goal asked: no
  ticket template would have carried them. Those are kept where they were answered, in the
  supervisor's notes and suggested onto the ticket ([supervisor](supervisor.md#keeping-what-the-operator-said)),
  not filed as a finding. It costs no agent time and notes the questions, so it ranks with the tool
  finding. Its action, _Open a goal to connect the <source>_, files a goal to make that source
  readable by the fleet, naming each question's goal and line.
- **`other` used too much** is, per question, at least three uses in the window with `other` over a
  third of them; subject `labels:<question>`. Its one action, _Decide the labels_, records, opens
  _Your time well spent?_ and scrolls to [labels to decide](#the-drill-downs).
- **A flaky check** is a check name with a [flip](#flaky-checks) on two or more pull requests in the
  window; subject `check:<name>`. It costs no agent time and notes the flips, so it ranks with the
  tool finding. Its action, _Hand it to the fleet_, opens a goal to make the check pass or fail for a
  reason, naming each pull request and commit it flipped on. A code job from the cockpit is a brief
  that becomes a ticket ([jobs-and-tickets](jobs-and-tickets.md#briefs-become-tickets--post-apijobs-the-code-arm)),
  so filing the goal is how a check is handed to the fleet as a job.
- **Advice turned down** is, per level of supervisor and [kind of suggestion](#is-the-advice-any-good),
  at least five counted in the window with declined and stale together two thirds of them or more;
  subject `advice:<level>:<kind>`. It costs no agent time and notes how many were turned down. Its
  action opens a goal to find what those suggestions lacked — a decision, a customer, a constraint —
  and connect it, naming the last five turned down. That is the overseer's work of
  [closing gaps](../mission.md#what-the-overseer-does), handed to the fleet.
- **Shipped and unchecked** is every goal merged in the last fortnight that is
  [due](#shipped-and-checked) and unchecked, as one finding; subject `shipped:unchecked`, its line
  naming each goal. Its cost is those goals' agent time in the window, and its actions open the
  Validate pane of the first three, where the proof plan and its readings are.
- **Triage missed** is a review area with three or more `bug` or `security` threads in the fortnight
  outside every path the pull request's answers named ([§](#did-review-triage-point-the-right-way));
  subject `triage:<area>`. It costs no agent time and notes the threads. Its action opens a goal to
  say in the project's `lubbdubb-pr-answers` skill what makes that area risky
  ([pull-request-answers](pull-request-answers.md)): where to look is the project's to define.

An **action** is a control the cockpit already has, never a free instruction: open Needs you; put a
goal first ([priorities](priorities.md), the goal page's _Prioritise_) or pause it (the goal pause pickup
honours, [issue-pickup](issue-pickup.md)); tell a goal's supervisor to split it (the goal page's
instruction); ask a module's supervisor to suggest a change to its document; open a goal, filed through `ticketFiler`
(`src/tickets/filing.ts`) with the watch label so it is dispatched for; open setup — the Config
page's MCP tab for a tool, its values for a model; open the goal's Validate pane, where its proof
plan is; go to the labels to decide. Acting records which action and when on the finding, and opens its
[before and after](#after-you-act).

### Flaky checks

Each world read records every open pull request's checks, red or green, against its head commit
(`recordCheckVerdicts`, `src/insights/checkSightings.ts`, into `check_verdicts`,
`src/store/world.ts`). A row is written only when a check's verdict on that commit differs
from the last one recorded, so a re-read records nothing. Pending and expired checks are no verdict;
a pull request with no head commit, or whose checks the provider withheld, records none. A `pr_ci`
world event could not say this: it holds the pull request's rolled-up status, not which check moved
or the commit it ran on.

A **flip** is a `passing` verdict after a `failing` one on the same pull request, check and commit,
timed when it went green (`checkFlips`, `src/insights/flakyChecks.ts`). Red on one commit and green
on the next is a fix, not a flip. The check is counted when any verdict of a check the policy does
not ignore was recorded in the window; a window holding only ignored checks' verdicts is not counted.

**A check the CI policy ignores is no finding.** Some checks read something other than the pull
request — a shared environment's health, an external service, a deployment gate — and go red and green
on one commit because that thing changed; nothing in the repository can make them reliable. The
operator says so once, with a [`ci.checks`](configuration.md#per-check-ci-policy-cichecks) rule whose
`onFailure` is `ignore`, and `flakyCheck` reads the same resolution dispatch does (`failuresIgnored`,
`src/ci/ciPolicy.ts`): the first rule claiming the check's `failing` state decides, and only `ignore`
mutes it. `dispatch`, `escalate` and an unclaimed check are unchanged, and a rule claiming only
`pending` says nothing about failures, so it mutes nothing.

- **Filtered at reading, not at recording.** `check_verdicts` keeps every check's history, and the
  policy is read from the running config at each count, so a live change to `ci.checks` takes effect
  on the next read of the page in either direction, with nothing lost.
- **By name alone.** `check_verdicts` stores a check's name, not the aliases a provider reports, so a
  rule that matches a check only through an alias does not mute its finding. Match the name.
- **Before and after counts every flip.** A check opened on the finding keeps measuring the check's
  flips through `checkFlips` unfiltered: once the check is ignored the finding no longer trips, so the
  check ends held, and its count still says how often the check flipped, rather than a zero no fix
  earned.
- **The checks stage still ends at an ignored check's verdict.** [Where the time goes](#where-the-time-goes)
  times the wait for a check run to report; `ignore` says what to do about a red, not whether the run
  is waited on, so its verdicts still end a `checks` span.

### Acting on a finding

A finding's action is pressed on the page and goes to `POST /api/insights/findings/act` with the
finding's subject and the action's id (`actOnFinding`, `src/insights/findingActs.ts`). The page is
counted again first: a finding that no longer holds is refused (409), and an action the finding does
not offer is refused (400), so nothing is filed or steered from a stale page.

- _Put first_ sets the operator's priority flag on the goal, as `POST /api/issues/:number/priority` does.
- _Pause_ sets the goal pause, as the feature board's pause does.
- _Open a goal_ files the action's ticket — its title and body come from the finding — through
  `ticketFiler` with the watch label (none where the deployment has no label prefix, so every item
  is watched), and answers the tracker's ref. A tracker refusal is recorded and answers 502.
- _Split it_ writes a goal instruction on the goal, as `POST /api/issues/:number/instruction` does
  (`writeGoalInstruction`): to split the goal, put first what must ship now, file the rest as goals of
  their own, or say why it cannot be split. The text is LubbDubb's, naming the finding; the goal's
  supervisor and its next worker read it ([issue-pickup](issue-pickup.md)).
- _Add it to the module's document_ enqueues `doc_change_asked` for the module's supervisor, carrying
  the finding's sentence and detail. It reads the document and, where it should change, suggests the
  new text with `suggest_doc_change` ([module-supervisor](module-supervisor.md#suggesting-a-document-change)): a
  card, and nothing is written to the repository. A module whose supervisor is not live is refused
  (409). The cockpit says the suggestion will come as a card.
- _Open Needs you_, _open setup_, _tighten the proof plan_ and _decide the labels_ only record; the
  cockpit then opens the page, or scrolls to the section, itself.
- _Raise on LubbDubb_ only records; the cockpit then opens what would be sent
  ([raising it on LubbDubb](#raising-it-on-lubbdubb)).
- _Dismiss_, offered on every finding beside its own actions, records the act as `dismiss` and
  nothing else: no goal steered or filed, and no [before and after](#after-you-act). A finding whose
  latest act is a dismissal less than four weeks old is left off the page and every read of its
  findings — the trip desk, `finding_write` — so it wakes no supervisor and cannot be acted on (409).
  Four weeks on, a finding that still holds is drawn again. It is how the overseer clears a finding
  that is not worth acting on, so the list holds only what is.

Every act, a dismissal included, is a row in `findings` (`src/store/findings.ts`): the subject, the checks and sentences the
finding carried then, the action's id and when. A finding drawn again carries its latest act as
`acted`, which the page shows. Every act but a dismissal also opens a [before and after](#after-you-act).

### Ranking

Findings are ranked by the agent time they cost in the window — held beyond what a goal's rank
deserves, spent on rework, held by workers parked on the asks — then
by money. A finding whose cost is a date (the allowance) or weaker proof is ranked by the agent time
it puts at risk: the slots the fleet would lose until the reset. Findings about the same thing (one
goal, one module, one check) are merged into one, keeping every filer's line (`mergeFindings`,
`rankFindings`).

A finding's **subject** says what it is about: `goal:<n>`, `module:<name>`, `asks`, `allowance`,
`tool:<channel>:<tool>`, `resource:<origin ref>`, `review:<kind>`, `gap:<label>`, `labels:<question>`, `check:<name>`,
`advice:<level>:<kind>`, `shipped:unchecked`, `triage:<area>`, `fleet:<target>:<area>`. Merged, the finding keeps every line, the larger of the
costs, and the actions pooled in order to three. A finding left with no action is not drawn. Ties in
agent time and money fall back to the subject, so a page reads the same twice.

## Who counts and who judges

LubbDubb counts. Every vital, every bar and every finding's number comes from the store, and a
finding's numbers are counted again when the page is read; one that no longer holds is dropped.
The page and everything that reads its findings count through one function, `readInsightsPage`
(`src/insights/readInsights.ts`).

A supervisor judges, and only when a count trips.

- **Who owns a finding** (`findingOwner`, `src/supervisor/findings/owner.ts`): a `goal:<n>` finding is
  its feature's supervisor's where that is live, else its feature's module's where that is live; a
  `module:<name>` finding is that module's supervisor's; anything else — asks, the allowance, a
  tool, a gap, a label, a goal with neither — is the fleet supervisor's ([fleet-supervisor](fleet-supervisor.md)).
  Each level counts only while its switch is on: `supervisor.feature`, `supervisor.module`,
  `supervisor.fleet`. With none on, nobody owns it and nobody is told.
- **When a count trips** (`CountTripDesk`, `src/supervisor/findings/tripDesk.ts`). At the end of a
  cycle, after the feature and module desks and at most every thirty minutes, the findings are counted
  without the filings. A subject and check that newly holds opens a row in `finding_trips` and
  enqueues `count_tripped` to its owner, keyed `count_tripped:<trip id>`, so it is told once per
  trip. Its payload carries the subject, the check that tripped, every check and sentence on the
  finding, its cost and its actions (`id`, `kind`, `label`). A trip that no longer holds is cleared; if
  it trips again later, that is a new trip and is told again. `count_tripped` is in
  `FEATURE_EVENT_KINDS` and `MODULE_EVENT_KINDS`; the fleet hears every kind.
- **`finding_write {subject, why, [actions]}`** is a tool of the fleet, feature and module
  supervisors (`src/supervisor/findings/findingWrite.ts`). `why` is one paragraph of at most 600
  characters; `actions` is up to three of the finding's action ids, best first. It is refused for a
  subject on which nothing trips now, for a subject whose owner is not the caller — the caller is the
  wake's key, never an argument — and for an action the finding does not offer. A row in
  `finding_filings` keeps the filer's key, the subject, the why, the actions chosen and when. It
  never changes a number.
- **The weekly look** ([module-supervisor](module-supervisor.md#what-wakes-it)) carries the module's counts:
  agent time by goal and kind this week against last, send-backs and gaps by label. On its own
  subject, `module:<its name>`, a module supervisor may file what no count tripped. It is drawn as a
  finding with LubbDubb's line — the module's agent time this week and the week before, its
  send-backs and gaps, check `module_look` — and the one action _open a goal_, whose ticket is the why
  (`moduleLook`, `src/insights/moduleCounts.ts`); its cost is the module's agent time.

**On the page** each filer's latest filing in the window on a subject is a line under LubbDubb's
(`applyFilings`, `src/insights/findingFilings.ts`): `filedBy` is `fleet`, `feature` or `module`, and
`filer` names it — _the fleet supervisor_, _feature #N title_ (with its reference), or _module name_
— with the why as its sentence. LubbDubb's line stays, with the numbers. The actions it chose that
the finding still offers become the finding's; where none does, LubbDubb's stand. A filing on a
subject that no longer holds is not drawn, but for a module's own look.

A module supervisor with no live feature is retired ([module-supervisor](module-supervisor.md#one-more-supervisor)),
so a renamed module's old supervisor files nothing.

## The fleet look

The fleet supervisor's [daily look](fleet-supervisor.md#the-daily-look) files suggestions no count
tripped, with `fleet_suggest`. Each is drawn as a finding (`fleetLook`, `src/insights/fleetLook.ts`,
laid over the rest by `applyFilings` as a module's look is):

- LubbDubb's line, check `fleet_look`: what the supervisors cost this week against the week before,
  and how much of it went on wakes that did nothing; its cost is that idle money.
- The fleet supervisor's line: the suggestion's why.
- One action, by target: a **setting** offers _Change it in setup_ (`setup`, the Values tab); a
  **skill** offers _Open a goal to change it_ (`open_goal`, a ticket in the project's tracker whose
  body is the why and LubbDubb's line); **LubbDubb itself** offers _Raise on LubbDubb_ (`upstream`).

A suggestion is drawn for the week after it was filed, the latest per subject.

### Raising it on LubbDubb

A harness suggestion belongs on LubbDubb's own tracker, which other people read, so nothing of the
project may go with it. It is composed on the server, on every read, by `composeSuggestion`
(`src/faultReports/suggestion.ts`, read through `readUpstreamSuggestion`,
`src/faultReports/upstreamSuggestions.ts`), on the same principle as a fault report
([observability](observability.md#reporting-a-fault-to-lubbdubb)):

- **The text is fixed words and LubbDubb's counts**: the area's name and spec, the build, one line per
  supervisor level (wakes, acted, failed, cost, idle cost, cache share, input a wake), and the reason.
  The title is _Fleet look: <area>_.
- **The reason is cut to an allow-list**: a word survives only if it appears in LubbDubb's source or in
  its own docs (every `.md` under the install's `docs/`). The docs are what let plain English through —
  _wakes that did nothing should be drawn apart_ — where the source alone would cut a reason to
  fragments; they are LubbDubb's own published text, so a word from them identifies nothing. Quoted
  values, URLs, emails and paths go by kind, as in a fault report. A number survives only if it is one
  of the counts printed above it (`$` and `%` kept beside it): those are already in the text, so
  quoting them reveals nothing. Any other number — an issue, a port, a figure the supervisor worked
  out — goes as `‹n›`.
- **Then the leak check fails closed.** The instance terms are the fault report's (config, host, home,
  user) plus the tracker's issue titles and labels, the module names and the project's skill names,
  each word counted against LubbDubb's **source** alone — so a project word that only LubbDubb's docs
  also use still counts. A reason that carries one is **left out** and the issue says so; text that
  carries one even then is **withheld** whole.
- **A suggestion that names an open LubbDubb issue is a comment on it**, not a new issue.

`GET /api/insights/upstream?subject=` answers the composed suggestion (`UpstreamSuggestion`): its title
and body, the issue it comments on, a URL — the prefilled new-issue form, or the issue — whether the
reason was left out, and why it was withheld where it was. It answers 404 for a subject that is not a
harness suggestion of the fleet this week, and 409 off a git checkout, where there is no source to
check against. `POST /api/insights/upstream {subject}` composes it again and files it
(`UpstreamIssues.create`) or comments it (`UpstreamIssues.comment`) through the operator's `gh` login,
answering the URL; withheld it answers 409, and a refusal by GitHub 502 with its words. The cockpit
sends the subject only, never text.

**In the cockpit**, pressing _Raise on LubbDubb_ opens what would be sent
(`web/src/components/UpstreamSuggestionModal.tsx`), with three ways to send it, always offered while
it is not withheld: _Open as a GitHub issue_ (or _Open #n on GitHub_), _Copy the issue_ (or _the
comment_), and _File it now_ (or _Post the comment now_).

## Labels

A **label** is a short reason recorded with a decision, from a list, so the reasons can be counted.
It is recorded at the moment the decision is made, by whoever makes it, when it already knows why —
always as a **tool argument**, never a sentence in a prompt, so an operator's override of a prompt
cannot drop it ([CLAUDE.md](../../CLAUDE.md#prompts-and-templates)).

| Question                                    | Recorded when                                                                      | By                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Gap** — what was missing                  | A question reaches the operator from a supervisor, or they [step in](step-ins.md). | The supervisor that passed it on, or that it landed on. |
| **Send-back** — why                         | The goal's supervisor next wakes after one.                                        | The supervisor of the goal.                             |
| **Review comment** — what it asked for      | A worker answers a review thread.                                                  | The worker, in the reply tool that records the thread.  |
| **Source** — where it should have come from | With a gap, by whoever records the gap.                                            | The same caller, in the same argument.                  |

A gap is the record [roadmap stage 5](../roadmap.md#5--close-the-gaps) starts with: a question that
nobody above knew, kept with what was missing.

- **The core list**, plus `other` (`CORE_LABELS`, `src/insights/labels.ts`). Gaps: `requirement`,
  `decision`, `customer`, `constraint`, `access`, `test-data`, `design`, `harness` (it was written
  down and still went wrong), and `nothing-missing` (a declined plan or a [step-in](step-ins.md#the-cause); see
  [below](#from-a-declined-plan)). Sources: `ticket`, `module-doc`,
  `plan`, `test`, `project-skill`, `meeting`, `customer-call`, `chat`, `code`, `nowhere`. Send-backs: `misread`,
  `incomplete`, `broken`, `convention`, `proof`, `quality`. Review comments: `bug`, `security`,
  `performance`, `naming`, `style`, `tests`, `design`, `docs`, `scope`. A project may add its own in `insights.labels`
  (`{"gap": [...], ...}`; a name that is not lowercase words joined by hyphens is ignored); they
  count toward the cap. A question's list (`labelList`) is the core list, the project's, the
  approved, the provisional, then `other`; a rejected label is never on it, a core or project one
  included.
- **Every label comes with one line** saying what happened, so the detail is never lost. A label off
  the list, a label with no line, or a line of more than one line is refused with the list.
- **Every labelling argument has one shape**: `{label, line}`, or `{propose: {name, foldsInto, line}}`
  (`labelChoiceFields`, checked by `checkChoice`). Each tool's description carries its question's list
  as it stands.
- **A repeated `other` becomes a proposal.** A caller that would pick `other` may propose a new
  label with the settled label it would fold into (never another provisional one). A proposed label is
  **provisional** and is used at once: counts and findings read it.
- **The overseer approves or rejects it**, on this page. Approved, it joins the list (stored as
  `approved`; the config file is never written). Rejected, the overseer picks where it folds — the
  suggested label, another settled one, or `other` — and every row that used it is relabelled in one
  transaction; a use recorded later under the rejected name lands on its fold. Unanswered, it stays
  provisional.
- **Bounded.** At most three provisional labels per question at once, and fifteen labels per question
  in all, `other` counted; a proposal past either is refused with the reason. An approved label with
  no use for thirty days (since its last use, else its approval) is listed for removal; removing it
  folds it into `other` (or elsewhere) exactly as a rejection does. A core or project label is never
  listed: the code or the config file holds it.

### Gaps

A question reaches the operator from a supervisor when a feature or module supervisor turns it into a
card (`forwardQuestion`, `forwardModuleQuestion`). Each records one gap use against the card
(`recordGap`; subject `escalation:<id>`, goal the asking goal, or the feature for a feature's own):

- **`forward_question`** — the feature's and the module's — takes a required `gap`, with an optional
  [`source`](#where-it-should-have-come-from) inside it; `nothing-missing` is refused. A feature whose
  question goes up to its module keeps its gap and source on the module question
  (`module_questions.gap_label`, `gap_line`, `gap_source`); the module's own `gap` replaces both when
  the module passes it on.
- **A forward with no judgement** — the end of a turn that left the question open, the 30-minute
  wait, no live supervisor ([feature-supervisor](feature-supervisor.md#questions),
  [module-supervisor](module-supervisor.md#questions)) — records the gap the feature passed it up with where
  there is one, else `other` with the question's first line, by `lubbdubb`.
- **A supervisor's own card has no gap when it is raised**: nobody above it passed it on. Once the
  operator answers it, it is a [step-in](step-ins.md), and its supervisor says what was missing.

### From a conversation

A [conversation](reaching-the-operator.md#a-conversation) ends with the operator's session leaving
a note on the goal with `goal_instruct`. When the note corrects something the supervisor did not know,
that is a gap made in a conversation rather than on a card.

- `goal_instruct` (`goalInstruct`, `src/mcp/desktopGoal.ts`) takes an optional **`gap`**
  (`{label, line, source?}` or `{propose, source?}`, the shape of every labelling argument;
  `nothing-missing` is not on its list). Given, it records one gap use and its source beside it
  (`settleGap`): subject `instruct:<instruction id>`, goal the note's goal, by `conversation`. Absent,
  the note is a [step-in](step-ins.md) for the goal's supervisor to explain, `nothing-missing` where it
  only decided something.
- The gap is checked before the note is written: a refused gap (a label or source off the list, a
  proposal past the caps) refuses the whole call and writes no note. A `gap` beside `withdraw` is
  refused.
- `ask_wait`'s `next` for a goal item (`src/mcp/desktopListen.ts`), and the listen skill, say to pass
  `gap` when the operator corrected something the supervisor should have known. The argument, not
  that sentence, is what records it, so an operator whose listen skill is older still gets a note; it
  just has no gap.
- A note from the cockpit or the HTTP route (`POST /api/issues/:number/instruction`) takes no `gap`:
  the overseer typing a note is not asked to label it. The goal's supervisor is ([step-ins](step-ins.md#the-cause)).

### From a declined plan

A plan the operator turns down is a plan that missed something the operator knew. Two count: a work
plan refused — its `plan` proposal `rejected` by the operator, by `ProposalDesk.reject` (which
settles it with `refusePlan`, [planning](planning.md#the-approval-gate)) or `backOut` — and a
proof plan `sent_back` ([post-merge](post-merge.md#the-proof-plan)), dated by when it was written. A dismissal by a newer version leaves the older
proof plan `proposed`, and a plan proposal withdrawn by its own goal is `withdrawn`: neither is a
decline.

- The goal's wake message carries a **_Declines to label_** section (`declineSection`,
  `src/supervisor/wakeMessage.ts`): the goal's declined plans of the last fourteen days with no gap
  use on their subject since the decline (up to ten, newest), each with the operator's note.
  Appended to the message, never a template placeholder, as _Send-backs to label_ is. Derived from
  the plan proposal and proof-plan rows each wake (`declinesToLabel`, `src/supervisor/declines.ts`,
  over `rejectedPlanProposals` and `sentBackProofPlans`); nothing new is stored until it is
  labelled. A work plan's goal is the issue its `originRef` names; a plan refused again after it was
  labelled is listed again, since its gap use predates the new decline.
- The supervisor labels each with **`label_gap {subject, label, line, source? | propose, reason}`**
  (`src/supervisor/tools/labelGap.ts`, [supervisor](supervisor.md#tools)). Subjects: `plan:<plan id>` and
  `proof_plan:<goal>:<version>`. A subject not a decline on its own goal, at any age, is refused
  (`declineOn`). The use's goal is the wake's, by `supervisor of #<goal>`. Labelling again replaces
  it.
- **`nothing-missing`** says the decline was a judgement call, not missing knowledge. It is a gap
  use, so the decline leaves the list, but it is never counted as a gap: not by
  [the same gap](#findings), not in the records' gap counts. It takes no source.
- A sent-back proof plan is also a [send-back](#send-backs) with its own reason. The two are separate
  questions on separate subjects: why it came back, and what was missing.

### Where it should have come from

A gap says what was missing; its **source** says where the agent should have been
able to read it. A review comment's kind carries one too: where the agent that wrote the change could
already have read what the comment points out ([§](#review-comment-kind)). It is the overseer's to-do list for [closing gaps](../mission.md#what-the-overseer-does):
a gap repeated from `meeting` asks for meeting notes to be connected, one from `ticket` asks for a
better ticket.

- A **`source`** is a label of its own question (`source`), from its own list, recorded as its own
  label use on the **same subject** as the gap, with the same goal and by. It shares the gap's line.
  It is given by name only, never proposed: a source off the list is refused with the list, and
  `other` holds one the list lacks. An `other` used too much is a finding, and the overseer folds
  and approves sources as for any question. Recording a gap again with no source drops the old one
  (`recordGapUse`, `src/insights/labels.ts`). `nothing-missing` takes no source.
- Every place that takes a gap takes an optional `source` inside it: `forward_question`,
  `goal_instruct`, `label_gap`, `explain_step_in`. A forward with no judgement records no source.
- `reply_to_review`'s `kind` takes the same optional `source` inside it (`checkSource`); recording a
  kind again with no source drops the old one.
- [The same gap](#findings)'s line names the most used source among its gap uses, and trips only
  where that source is one the fleet could be given.
- The records' _Labels_ table shows the source as its own row, on the gap's subject.

### Send-back reasons

The goal's wake message carries a _Send-backs to label_ section listing its send-backs with no label
(up to ten, newest), with the send-back list — appended to the message, never a template placeholder.
The goal's supervisor labels each with **`label_send_back {sendBack, label, line | propose, reason}`**
([supervisor](supervisor.md#tools)); one not on its own goal is refused. Labelling again replaces it. A
send-back is not itself a wake: it is labelled on the goal's next wake.

### Review-comment kind

The worker's `reply_to_review` takes a **`kind`** (`{label, line, source?}` or a proposal, with an
optional [source](#where-it-should-have-come-from)), stored as a use with
subject `thread:<pr>:<thread>`, by `agent <id>`. The core list is `bug`, `security`, `performance`,
`naming`, `style`, `tests`, `design`, `docs` and `scope`, then the project's own (`labels.review_comment`,
[configuration](configuration.md)), approved and provisional ones, and `other`.

- **Required on every reply to a thread.** A reply with `thread` and no `kind` is refused, naming the
  list, and nothing is sent (`checkKind`, `src/mcp/tools/replyToReview.ts`). Optional, it was skipped,
  and an unlabelled thread falls back to area and author, which cannot say whether review time went on
  naming or on bugs — the question the kind exists to answer.
- **Not allowed without a thread.** A reply to the pull request itself labels nothing and is refused
  if it carries a kind.
- Checked before the reply is handed over, so a refused kind sends nothing.
- Said in the tool's description and in the note appended to the review prompt (`replyToolNote`,
  `src/dispatcher/reviewThreads.ts`), never a template placeholder.

Labels are kept in `labels` (a proposal and the overseer's decision: question, name, status,
`folds_into`, the proposer's line, who, when) and `label_uses` (question, label, line, goal, subject,
when, by; one per question and subject) in `src/store/labels.ts`. A decision is
`POST /api/insights/labels/decide {question, name, decision: 'approve' | 'reject', into}`
(`decideLabel`): approve only a provisional label (409 otherwise); reject a provisional or approved
one into a settled label of its question (400 otherwise).

## After you act

Acting on a finding turns it into a **before and after**: a check for fourteen days of whether the
count that tripped moved. With [trends](#trends) it replaces v1's Trend tab: a trend says whether
things are moving, and a before and after says whether what you changed moved them.

- **Opened by the act** (`openCheck`, `src/insights/findingActs.ts`), one row in `finding_checks`
  (`src/store/findings.ts`): the subject, the checks the finding carried, the action's id and label,
  its owner, the count before, when it started and when it ends, fourteen days on. A later act on the
  same subject opens a new check; the page reads only the latest per subject.
- **Its owner** is the supervisor whose filing on the subject is the latest in the window — the one
  that judged it ([§](#who-counts-and-who-judges)) — else LubbDubb (`owner` null).
- **The count** is one number for the check whose line came first (`countCheck`,
  `src/insights/beforeAfter.ts`), counted from the store like every other: a goal's agent time for a
  goal over its rank, its send-backs for shipped work not holding, a module's bug-fix time, the
  module's agent time for a look, the supervisor wakes that did nothing for a fleet suggestion, the median ask wait, the gap from running out to the reset, a review
  kind's agent time in its latest week, a tool's refused calls, a goal's missing resources, a gap label's uses, a question's
  `other` uses. **Before** is that count over the seven days before acting, kept on the row.
- **While open** it is drawn under [checked and fine](#checked-and-fine), counted again on every read
  over acting to now: _Since pause on 20 Nov: 2h vs 9h the week before, 5 goals counted since_ —
  the goals with agent time since acting.
- **When it ends** (`BeforeAfterDesk`, `src/supervisor/findings/checkDesk.ts`, at the end of every
  cycle, after the trip desk), the detectors that found it are run over the fortnight from acting
  to its end, against the fortnight before acting. If its subject no longer trips on any of its
  checks it is **held**: drawn under checked and fine as _Held after … over the fortnight vs … the
  week before_ for seven more days, then dropped. If it still trips it is **returned**: not fine, and
  while the finding holds on the page it carries one more line, _Came back after … on …_, with the
  fortnight's count and the week before's. A returned finding the page no longer counts is not
  drawn: a finding's numbers must hold now.
- **Its filer hears it once.** A check owned by a supervisor still live (the fleet's while
  `supervisor.fleet` is on; a feature's or module's not retired) enqueues `check_ended` to it, keyed
  `check_ended:<check id>`, with the subject, the action, the count before and over the fortnight,
  the goals counted and the result (`held` or `returned`). `check_ended` is in `FEATURE_EVENT_KINDS`
  and `MODULE_EVENT_KINDS`. A check LubbDubb owns wakes nobody.
- **The filer may write one line** with `finding_write` on the subject: where nothing trips on it now
  and its latest check is the caller's, ended and unnoted, the `why` (one line) is kept as the check's
  note and drawn beside it. A subject that came back is judged as any trip is, with a filing.

## Why count first

Three kinds of question: those **countable now** from what is stored (agent time, ask waits, the
allowance), those **countable once recorded** (why work was sent back, what a question lacked), and
those that **need judgement** (_fixing these one at a time is not working_). The design moves
questions down that list: a supervisor records why at the moment it decides, as a [label](#labels),
when it already knows and it costs nothing, rather than a turn working it out from transcripts later.
LubbDubb counts, a supervisor judges only when a count trips, and LubbDubb merges and ranks.

Weighed and set aside: keeping the tabs and tidying them (the problem was that the page reported
rather than advised, not its layout); fixed detectors only (cheap, but cannot say why); a supervisor
sweep every week (catches most, but spends agent time on modules where nothing changed).

## Records

Folded shut. Each is a table over the window with a CSV download: agent runs (goal, kind, agent time,
cost), asks (kind, raised, answered, wait), send-backs (goal, kind, detail, label, line), labels (question,
label, line, goal, what it labels, by, when), merges, and every supervisor turn's cost, and every
trend's weekly points.

The payload ships them as `records`, each a key, a title, its columns and its rows; the page draws
whichever it is sent, in that order, so a new record needs no cockpit change. Unfolded, each draws
its first fifty rows with how many there are, and its `.csv` button writes every row, headed by the
columns, through `web/src/components/csv.ts`. The old tabs' `.json` and `.pdf` exports are gone.

## Across the pool

**Everything the page shows is available pool-wide too, and a section that is not is a named
exception.** One fleet is one person; a reading of whether something works, or is used, or is worth
asking, is only worth acting on once it is many people's. So the page answers its questions twice:
for this fleet, and for every fleet in the pool over the same seven days. The head's toggle picks
which (`?scope=pool`); with no pool configured, the pool view says so and nothing else.

- **Each number needs a digest section that carries it** ([pool](pool.md#the-digest-arm)), held to
  the pool's rules: counts and closed vocabularies, never free text, never an identity. What the day
  rows cannot rebuild is carried in [the week](pool.md#the-week), a snapshot of this page.
- **A pool-wide reading says how many fleets it is read from**, beside the number, so one busy fleet
  is never read as the company. A fleet on an older or newer build is named in the heading as not
  counted.
- **A reading taken per fleet is the middle fleet's, with the spread**; a share is summed counts over
  summed wholes. This fleet's own figure is drawn beside each as **you**.
- **The fleet view compares too.** Each vital says **pool X** under it — the pool's figure for the same
  number — so one fleet's week is never read with nothing to read it against.

The pool view (`PoolReading`, `web/src/components/insightsPool.tsx`; built by `buildPoolInsights`,
`src/pool/poolInsights.ts`) draws, in order:

1. **This week at a glance** — asks' wait, how many fleets ran out of allowance before the reset,
   merged without a send-back, agent time and cost per shipped goal, shipped with proof.
2. **What keeps going wrong?** — each fault code, times, fleets hit and yours; sorted by fleets hit.
3. **What are people using?** — each feature's uses and fleets using it, the top twelve, then the
   ones nobody used this week.
4. **Are the asks worth anyone's time?** — each kind of ask, taken as suggested, the wait's middle and
   spread.
5. **Are the supervisors worth it?** — each level's wakes, share that acted, cost and idle cost.
6. **Where the money went** — spend by phase.
7. **Not shown across the pool** — the exceptions, below.

**The exceptions:** **Findings**, **Labels to decide** and a finding's actions, because they act on
this fleet's own record rather than read it; **Records**, because they are this fleet's raw rows; and
**Where the time goes**, **What the feature layer adds**, **review comments and triage**, **Does the
prototype pay?** and **Trends**, which no digest section carries yet.

### What keeps going wrong?

The fleet's error log over the week, counted by **fault code** ([observability](observability.md#fault-codes)),
not by message: `buildFaultCounts` (`src/insights/featureUse.ts`), each code with its count, when it
last happened and one example message. The example is this fleet's only — a message never crosses the
pool. Across the pool, a code many fleets hit is the product's problem; one fleet's is probably its
setup.

### What are people using?

Each [usage subject](usage-metrics.md)'s count of feature events over the week (`buildFeatureUse`),
from the same surface reach the usage records hold. Across the pool it is read from `byUsage`, with
the number of fleets that used each. A feature nobody used is ceremony, or hard to find.

## What it replaces

Removed: the Economics, Allowance, Reliability, Throughput, Causes, Trend, MCP and
Usage tabs, v1's pool scope (the fleet/pool toggle is its replacement, [across the pool](#across-the-pool)) and the window bar; the routes `/api/spend`, `/api/spend/trend`,
`/api/reliability`, `/api/throughput`, `/api/allowance`, `GET /api/usage`, `/api/mcp/usage`,
`/api/api-errors` and `/api/pool/insights`; their payload types and the builders only they used,
with the insights window those builders shared. In the cockpit that is the tab components, their
charts and format helpers, the per-tab data hook, the pool's own status panel and the getters in
`web/src/api.ts`; `Place` keeps only `insightsScope`, beside the question and kind it has since gained. The hosted demo answers `/api/insights` alone
(`test/support/demoInsights.ts`), and `/api/autonomy` for the sign-offs (`test/support/demoAutonomy.ts`).

What stays: `POST /api/usage/events` and the cockpit's usage logging; the Config page's MCP tab;
the records the old routes read (`mcp_calls`, `api_errors`, `surface_reach`, `remedies`), which are
still written; and the folds other readers use — the spend roll-up the features and tickets routes
read (`buildSpendGoals`, `src/insights/spendInsights.ts`), the run tally in the state snapshot
(`src/insights/runOutcomes.ts`), and what the pool digest publishes (phases, throughput measures in
`src/insights/throughputMeasures.ts`, rule names, the lessons reading). The burn watch is
unchanged.

## Configuration

| Key                       | Default         | Meaning                                                                                         |
| ------------------------- | --------------- | ----------------------------------------------------------------------------------------------- |
| `insights.bugLabels`      | `["bug"]`       | A goal with no appraised kind carrying one of these is a bug fix ([§](#where-the-effort-went)). |
| `insights.techDebtLabels` | `["tech-debt"]` | A goal with no appraised kind carrying one of these is tech debt ([§](#where-the-effort-went)). |
| `insights.labels`         | `{}`            | A project's labels per question, beyond the core list ([§](#labels)).                           |
