---
summary: 'The home page: the line of goals, their signals, and the ask in front'
area: cockpit
owns:
  - src/asks/**
  - src/mcp/humanTasks.ts
  - src/types/asks.ts
  - web/src/console/{NeedsYouPage,NeedsBand,GoalLine,ConsoleRoot,orchestratorStrip,taskAnswers,listenControls,PullRequestsPage}.tsx
  - web/src/console/goalLine*.tsx
  - web/src/console/needsKeys.ts
  - web/src/view/{home,goalLine,askContext,needsYou,needsYouPage,workPage}.ts
  - web/src/components/{HomePage,listenRoute,DesktopLink}.tsx
---

# Needs you

The cockpit's queue: every goal in flight drawn as a train on a line, a signal wherever one is
stopped on the operator, and the one ask in front opened in a callout under its train. It replaces the page
`docs/v1/44-needs-you.md` describes. The cockpit opens on [Home](#home), which leads here. The pull
requests that page drew beside the asks have [a tab of their own](#pull-requests).

## Invariants

- **The cockpit opens on Home; the overview is gone, and its address lands on Home.** → [§](#home) · `test/cockpitPlace.test.ts`
- **Home's attention list is five lines at most, most pressing first**: urgent asks, supervisors whose wakes fail, owner questions by when they pass on, then one line for the rest of the queue. → [§](#home) · `test/orchestratorView.test.ts`
- **Home splits the quick asks from the rest**: an ask answered on its row is answered there, under _Rattle through_, and is in neither the attention list nor its count; every other ask is counted there and opens on Needs you. → [§](#rattle-through) · `test/orchestratorView.test.ts`
- **Every standing ask is reachable from the page**: on its goal's train, on its part's, or among the asks not on the line. → [§](#the-line) · `test/goalLine.test.ts`
- **Every agent out on a goal on the line is drawn on one train**: its part's where its origin or pull request is the part's, else the goal's. → [§](#the-line) · `test/goalLine.test.ts`
- **A goal the harness only watches never reads as the fleet's work**: with no agent out and every open pull request on a person's branch, it is _watching_, not _moving_. → [§](#the-line) · `test/goalLine.test.ts`
- **A goal is never drawn past Intake while its appraisal or investigation holds it, nor past Plan while its planner is out**: only an agent doing build work or later moves a goal with no plan to Build. → [§](#the-line) · `test/goalLine.test.ts`
- **Every open story under a feature is on the line**, whether or not anything is moving it; one that nothing is moving is drawn _idle_, with its pickup reason as what holds it. → [§](#idle-stories) · `test/goalLine.test.ts`
- **A goal's parts are drawn as branches where the goal is stopped on an ask**, unless the operator has folded or opened it themselves. → [§](#parts) · `test/goalLine.test.ts`
- **The line is grouped by owner**: each goal hangs from its feature and each feature from its module, upstream of Intake, and no module or feature is drawn in two places. A goal with no feature hangs from the module the extension placed its own item in, under _No feature_; with no answer, or `{ module: null }`, it is _In no module_. → [§](#owners-on-the-line) · `test/goalLine.test.ts`
- **An urgent ask comes first, and says why**: a goal holding an ask with a priority reason leads its feature, its feature leads its module, and its module leads the line; that ask is in front before any other but a recovery. → [§](#urgent-asks) · `test/goalLine.test.ts`
- **A goal the operator flagged a priority is drawn as an express on the line**, in gold, never in a colour that says a state; an urgent ask's red still wins on the signal it is on. → [§](#priority-goals) · `test/goalLine.test.ts`
- **One ask is in front at a time, opened with its own controls**; the line adds no way to answer that the ask card lacks. → [§](#the-ask-in-front) · `test/needsYouPage.test.ts`
- **The line is never capped in height, and opening an ask never moves it**: the ask in front floats over the rows under its train rather than pushing them down. → [§](#the-callout) · `test/needsYouPage.test.ts`
- **Which ask is in front, its fold and the operator's folds on the line live in the address**, so reload and the back button keep them. → [§](#where-the-page-is) · `test/needsYouPage.test.ts`
- **Beside the ask, the page says only what the harness already knows**: the supervisor's own last reason on the goal, what the line says a yes moves, and who is out on the goal — never a guess. → [§](#beside-the-ask) · `test/askContext.test.ts`
- **Every card says why it is yours and what waits on it**, in the same two lines in the same place, whatever its kind; a kind cannot exist without saying how. → [§](#one-card) · `test/askCards.test.ts`
- **An agent cannot raise a card without saying why a person is needed**: `escalate` and `request_human_task` refuse one with no `why_you`, and the author's words win over the kind's default. → [§](#what-an-author-must-say) · `test/mcpChannel.test.ts`
- **An agent cannot raise a card without saying what the issue is and what it wants from you**: `escalate` and `ask_operator` refuse one with no `situation` or no `expected`, and `request_human_task` one with no `situation` (its title already says what to do). The card draws them as **The issue** and **From you**. → [§](#what-an-author-must-say) · `test/mcpChannel.test.ts`
- **No key answers an ask**: keys only move between asks, fold the one in front and close its callout, and none fires while the operator is typing. → [§](#keys) · `test/needsKeys.test.ts`
- **A goal or pull request on the page that holds an ask opens that ask in front**, and its own page stays a press away on its reference. → [§](#opening-in-place) · `test/needsYouPage.test.ts`
- **A goal or pull request page opened from Needs you is drawn over it, never in its place.** → [§](#opening-in-place) · `test/needsYouPage.test.ts`
- **The page is the line and the asks; the pull requests waiting on the operator are on their own tab**, PRs. → [§](#pull-requests) · `test/needsYouPage.test.ts`
- **Every reading on the orchestrator strip is a way into the Orchestrator tab**, and the supervisor's word beside the ask is a way into that supervisor. → [§](#the-orchestrator-strip) · `test/orchestratorView.test.ts`
- **Every Claude button talks it through the listen loop**: with no chat listening it sends the item and opens a new chat on `/lubbdubb:listen`, never a one-off chat on the item's own skill. → [§](#the-claude-button) · `test/needsYouPage.test.ts`
- **Every other Claude button in the cockpit goes through the listen loop too**: with a chat listening it sends its prompt there, and with none it sends it and opens a new chat on `/lubbdubb:listen`. Only the loop's own links and setup open a chat on their prompt. → [§](#every-claude-button) · `test/desktopLinkListen.test.ts`
- **Whether a chat is listening is on the top bar of every page**, and while none is and something waits, a band under the bar says so until it is snoozed for the day. → [§](#the-listen-pill) · `test/needsYouPage.test.ts`
- **A restart loses nothing sent to the listen loop**: the queue, the sent list and which pull requests auto-send has sent all outlive it. → [§](#the-listen-loop-across-a-restart) · `test/listener.test.ts`

## Home

Home (`web/src/components/HomePage.tsx`) answers "what deserves my attention today?" across every
tab, each line one press from where it is dealt with.

- **Look at these first** (`homeAttention`, `web/src/view/home.ts`): urgent asks (each opens in
  front on Needs you), supervisors whose wakes fail (each opens that supervisor on the Orchestrator
  tab), feature and module questions still waiting on their owner, soonest to pass on first, then
  one line for the rest of the queue, which opens Needs you. Five lines at most. The quick asks
  [below](#rattle-through) are left out of it, urgent or not.
- **Rattle through**: the quick asks, answered where they are ([below](#rattle-through)). Drawn
  only while there is one.
- **Today's standup**: the newest update only ([standup](standup.md#in-the-cockpit)). A link to the
  Orchestrator's old Standup view (`?tab=feed&ov=standup`) lands on Home.
- **At a glance**: one tile per tab — asks and how many are urgent, PRs waiting, agents out,
  supervisors waking and failing, untriaged tickets, Sources — each opening its tab.
- **What should you change?**: the Insights vitals, the top two findings with their actions, and the
  newest before/after check ([insights](insights.md#home)). A finding here is still a suggestion, not an
  ask: it sits apart from the attention list.

### Rattle through

The operator's queue mixes asks answered in one press with asks that need reading and a real call,
and Needs you draws both the same way: one at a time, in a callout that moves from train to train.
Clearing the small ones that way is slow, and seeing them mixed in with the big ones makes the queue
feel heavier than it is. So Home splits them (`quickAsks`, `web/src/view/home.ts`).

- **An ask is quick when its answer fits on its row**: the same test the goal page uses to draw an
  ask as a row answered in place ([v1 17](../v1/17-cockpit.md#an-ask-with-a-proposal-is-answered-on-its-row)):
  a profile or area-path ask with a proposal, or an assign ask with its shortlist. Quickness is read
  off the ask, never declared by its author, so an ask cannot be called quick and then need a form.
- Each is drawn as that row (`NeedsBand` with `line`): its text opens the ask panel, its buttons
  answer it. Answered, it leaves the queue and the list. There is no new way to answer: the row's
  buttons are the ones the goal page already draws.
- Every other ask stays in the attention list's last line and on Needs you, where the train line
  gives it room.
- No key answers a quick ask, on Home as anywhere ([keys](#keys)).

Not yet built: more kinds answered on a row (a merge, a close-out), which would make them quick
here too; moving an ask the operator finds needs thought out of the list.

- A cockpit address that names no tab opens Home, and so does one naming a tab that does not
  exist. A goal or pull request opened from a tab that lists neither returns to Needs you.
- The top bar's tabs are listed in [feed](feed.md#navigation), which owns them. There is no
  overview page; `?tab=overview` opens Home ([feed](feed.md#navigation)).

## The line

`goalLine` (`web/src/view/goalLine.ts`) reads each goal's work (`goalsOfWork`,
`web/src/view/workPage.ts`) and draws one row per goal that is in flight or holds an ask
(`web/src/console/GoalLine.tsx`), and one row for each [idle story](#idle-stories) under a feature.

The line replaced v1's **Work tab** (`?tab=inflight`, [`docs/v1/17-cockpit.md#the-work-tab`](../v1/17-cockpit.md#the-work-tab)):
it drew the same goals at the same stages, so the cockpit said one thing twice. What the line did not
already say, the Held reasons and the spend, moved onto the line's rows. The tab's Feature headings,
and its fold of goals not in flight went with it; its list of every open pull request is on
[the PRs tab](#pull-requests). A goal's Feature is on its own page, and Tickets lists every goal. A
saved `?tab=inflight` link opens Needs you.

- **Stations**, left to right: Intake, Plan, Build, Review, Validate, Close, Watch, after the two owner
  stations, Module and Feature ([owners on the line](#owners-on-the-line)). They are the goal's
  stages (Intake → Plan → Build → Validate → Close → Watch), with Build split in two: a goal whose build is not finished stands at Review once it has an
  open pull request, and at Build before.
- **Intake** is everything before a plan: the goal appraisal and the investigation. It is unfinished
  while the issue's pickup status is `appraisal` or `investigation`, and reads that status's reason.
  It is also unfinished while an `issue:<n>:appraisal` or `issue:<n>:investigate` agent is out on
  the goal, whatever the pickup status says.
- **Plan**, with no plan record, reads _being drawn_ while an `issue:<n>:plan` agent is out or the
  pickup status is `planning`, and _no plan needed_ once a pull request, a delivery or an agent doing
  other work is on the goal. Agents are told apart by their origin's family because, with no plan
  yet, any agent on the goal used to read as _no plan needed_: a goal being appraised, and then one
  being planned, stood at Build. Parts still fork after Plan.
- **A goal's train** stands at its first stage that is not finished. Its track is drawn to there.
- **State**, said by the dot's colour and, for a part, in words beside its name: _stopped_ where an
  ask is on it, _watching_ where its open pull requests were all written by a person and no agent is
  out on it, _moving_ where an agent or an open pull request is on it, _waiting_ otherwise, and for a
  part _merged_. A goal the operator snoozed is _snoozed_ whatever else holds, drawn dimmed and last
  in its group with a 💤 in place of its signal ([snooze](snooze.md#on-the-line)).
- **Watching** is drawn apart from the fleet's work: a dashed blue run to an eye in place of the dot,
  and the word beside the goal's name. A pull request is a person's when its branch is none of the
  shapes only the fleet cuts (`issue/<n>`, `issue/<n>/<slug>`, `job/<id>`, `lesson/<tag>/<id>`,
  [`docs/v1/07-pull-requests.md#whose-pull-request-is-it`](../v1/07-pull-requests.md#whose-pull-request-is-it)).
  The harness reads its CI and reviews but is not building it; an agent sent out on it turns it
  back to moving.
- **A signal** is the dot of a stopped train with the kind of its ask beside it, and a count where
  it holds more than one. It is a button: pressing it puts that ask in front, and pressing it again
  steps through the train's other asks.
- **A worker** is the LubbDubb logo in a ringed badge that takes the place of a train's dot, drawn
  wherever an agent is out on that train, with a count where more than one is. The badge pings and
  the train's run glows, with a light running along it toward the badge, so the fleet's live work is
  the one thing on the line that moves. Motion stops where the operator's system asks for reduced
  motion. An agent is on a part's train when its
  origin, read through `standsFor`, is the part's (`issue:<n>:part:<slug>`) or the part's pull
  request's (`pr:<n>`), and on the goal's own train otherwise. Pressing the logo opens the agent.
- **Beside the goal's name**: its spend so far, where any is recorded, and **held:** with the first
  thing holding it that is not an ask, and a count of the rest, all of them on hover. Those are a
  stack that cannot land, a blocked part, and the queue's own reason for holding the goal's work,
  each quoted as the place that knows it says it and said once. An ask is never said here: it is
  the train's signal.
- **Asks not on the line** — those with no goal, or whose goal the tracker no longer returns — are
  listed as chips in a card below the line, in the queue's order, each putting its ask in front.
- The strip is as tall as its rows. It once scrolled within itself at about half the window so the
  ask drawn below it stayed on screen; [the callout](#the-callout) made that cap unnecessary.

## Idle stories

The line once drew only goals in flight, so a feature whose stories were not moving looked like it
had one or two stories and no reason for the rest. Every open story under a feature is now drawn
under it, so the operator can see why the feature is not moving.

- **Which.** An issue with a parent, open, whose pickup status is neither in flight nor one that says
  there is nothing to do (`done`, `retained`, `abandoned`, `delivered`, `container`). A story under no
  feature is drawn only while it is in flight, as before.
- **How.** A grey _waiting_ dot at its first unfinished stage, its title dimmed, after the feature's
  goals in flight. **held:** beside its name quotes its pickup reasons (the dispatcher's own words, for
  example _no agent capacity_ or _awaiting a goal appraisal_), then the queue's; an `eligible` story
  with no other reason reads _ready; not picked up yet_.

## Owners on the line

Every goal has owners above it: the feature its story sits under ([feature-supervisor](feature-supervisor.md)) and
the module that feature is in ([module-supervisor](module-supervisor.md)). The line draws them as two stations
upstream of Intake, **Module** and **Feature**, so the operator sees whose work a stopped train is
before reading the ask, and sees where an owner is waiting on them.

- **Rows.** A module's row, then under it each of its features' rows, then under each feature its
  goals. A goal's feature is its issue's parent; for a closed goal, gone from the world and drawn from its
  retained run, that parent is read from the tracker mirror (`tracker_items.parent_number`), so
  closing a story does not move it out of its feature. A feature's module is the module supervisor that
  lists it (`ModuleSupervisorLine.features`). A goal with no feature is drawn under _No feature_, in
  the module the extension placed its own item in (`SupervisorSection.placedGoals`, whether or not the goal has a supervisor,
  [module-supervisor](module-supervisor.md#a-goal-with-no-feature)). Goals whose feature is in no module, a goal
  with no feature placed in none or not yet asked, and every goal with modules off, are grouped under
  _In no module_. Unknown never moves a goal. The placement is drawn here and acts nowhere else.
- **Order.** Modules, features and goals each keep the order the queue first reached them in, except
  that one holding an urgent goal comes first at its level ([urgent asks](#urgent-asks)), and _In no
  module_ comes after every module unless it holds an urgent goal and they do not.
- **Stops.** A module or feature row is a square stop on its station; features hang from their
  module's column and goals from their feature's, joined to Intake by a curve, so the map reads as a
  metro line. A stop is violet, red where it holds an urgent goal, and filled amber with a "N
  questions waiting" chip where questions are waiting on that owner before they pass on
  ([module-supervisor](module-supervisor.md#waiting-questions)).
- **Indent.** The labels step in one level per owner, module then feature then goal, with a
  goal's parts a level under it, so which stories sit under which feature reads at a glance.
- **A feature's name opens it.** Pressing a feature row's name opens that Feature on the Features
  tab; its reference beside the name still opens the issue. A module has no page, so its name is
  plain text, as is _No feature_.
- **What it does not add.** An owner's stop answers nothing and opens nothing; an owner's cards are
  asks like any other, on the goal they name or among the asks not on the line.

## Parts

- A goal whose plan has at least two live parts can be drawn as a tree: its track forks after Plan
  into one branch per part, in plan order, and the branches rejoin before Validate.
- A part stands at Build, at Review once it has an open pull request, and at the end of its branch
  once merged. Before the plan is approved every branch is drawn unstarted.
- A part's name, in the labels beside its branch, is a reference to its pull request once it has
  one, so a click opens that pull request; before then it is plain text.
- An ask belongs to a part when it names that part's pull request; every other ask of the goal is on
  the goal's own train.
- The tree is open where any train of the goal is stopped, and folded otherwise. The control beside
  the goal's name folds or opens it, and the operator's choice then stands for that goal. Folded, the row says how many parts it has, and the goal's own train carries its
  parts' asks and agents, so a stop on a branch still shows as a signal and a worker on one as the logo.

## Urgent asks

An ask can carry a **priority**: one line saying why it should be handled before the rest — customers
hit now, or unverified work about to reach them behind a flag. Urgency is about exposure, never the
calendar: a release date alone makes nothing urgent, because flagged work ships dark. The page adds
no alert of its own; it reorders and marks what is already there.

- **The queue.** `buildAskQueue` (`src/asks/queue.ts`) takes the reasons as a map from ask id and
  sets `AskRow.priority`. An urgent ask is answer-now (`urgency: 'now'`) and stands first in the
  one-at-a-time order, and in the rail's order after only the recovery asks, so the cockpit and Claude Code read the same
  order. The reasons are the project's judgement: the [Priorities](priorities.md#urgent-asks) turn
  reads the asks on goals and marks the urgent ones, and the current ranking's marks are what the
  server passes in.
- **The line.** `goalLine` lifts every goal holding an urgent ask (`isUrgent`) to the front of its
  feature, that feature to the front of its module, and that module to the front of the line, so the
  urgent work comes first without leaving [its owners](#owners-on-the-line). Each owner above it is
  marked _urgent_, its stop and its joins red. No separate heading is drawn.
- **The goal.** `LineGoal.urgent` is set once in `goalLine`. Its name, its run and the signal of the urgent ask are red, and the reason is written
  on its own line under the train's row, from Plan to the edge of the map, two lines at most with
  the whole of it on hover — beside the signal it ran off the strip, as Watch is the last station. Its tree opens on the stopped branches only (`shownParts`), or on all of them where none is stopped, with "+N more" to
  open the rest; the operator's own fold still stands. An agent out on a hidden branch is drawn on the
  goal's own train, as a folded goal draws it.
- **The ask in front.** The queue already puts urgent asks first, so the page opens on one, and the
  callout leads with "Why first:" and its reason.
- **The tab.** Needs you carries a red "N urgent" badge in the top bar.

## Priority goals

A goal the operator flagged a priority (`Issue.priority`, the flag the goal's header sets and the
[queue reads](priorities.md)) is drawn as an **express** on the line. Urgency and priority are two
things: an urgent ask is the project's judgement that customers are exposed now, and red; a priority
is the operator's word that this goal's work goes first, and gold (`--amber`), a hue no train state
uses — stopped is orange, urgent red, moving green, watching blue. A goal can be both, and both are
drawn. The line adds no order of its own for the flag: a priority goal stands where the queue's order,
which takes it first, puts it within [its owners](#owners-on-the-line).

`LineGoal.priority` is set once in `goalLine`. On a priority goal's row:

- **Its name** carries a gold ★, with a gold edge and wash on the row.
- **Its track** is gold from the feature's join to Watch, under a gold halo that pulses.
- **Ahead of its train**, gold chevrons stream toward Watch — from its train, or from where its
  branches rejoin where its parts are drawn — the clear road a priority has.
- **Its train** wears a gold livery: the worker's badge, ping and glow are gold, as is the dot or the
  signal's dot, unless that signal's ask is urgent, which stays red. A gold ring turns round it and
  sparks fly back off it. Only the goal's own train is dressed; its parts are not.
- **The light along its runs**, the goal's and its parts', runs faster than the rest of the fleet's.

Motion — the halo, the chevrons, the ring, the sparks — stops where the operator's system asks for
reduced motion; the gold stays.

## The ask in front

- The first ask in the queue's order ([`docs/v1/44-needs-you.md`](../v1/44-needs-you.md); [urgent ones first](#urgent-asks)) is in front
  until the operator picks another. Previous and Next step through the queue and wrap.
- It is drawn as the ask card v1 describes, opened: its body, its answer controls and the control
  that hands it to a Claude conversation ([reaching-the-operator](reaching-the-operator.md)). Its fold control folds
  it.
- An ask that leaves the queue while in front gives way to the queue's first.
- App errors that v1 listed under "Something's wrong" are listed under it.
- An ask on the line opens in [the callout](#the-callout) under its train. An ask not on the line
  opens in the card below the line instead, which takes the page's width with nothing beside it but
  [its own panel](#beside-the-ask). The fleet's row of tiles stands below both.

## The callout

The ask in front, where a train holds it, floats just under that train with a pointer to its signal
(`web/src/console/GoalLine.tsx`), so the operator reads it where they pressed it and the rows below
stay where they were. It opens to the right of a train in the left half of the line and to the left
of one in the right half, so it stays on the line. Stepping to an ask on another train moves it
there and scrolls it into view.

- Its header counts the asks, steps through them and carries two buttons: enlarge and close.
- **Enlarge** centres the callout over a dimmed page, wider, for reading a long ask. Esc, the shrink
  button or a press on the dimmed page puts it back on the line. Stepping keeps it enlarged.
- **Close** hides it, and so does Esc or a press anywhere off it, except on a signal or a goal's name
  (which pick an ask) or a menu the ask itself opened. Picking or stepping to an ask opens it again.
- Whether it is closed or enlarged is the callout's own state, as a menu's open state is, and not on
  [`Place`](#where-the-page-is): a reload opens the ask in front on the line.

## Beside the ask

`askContext` (`web/src/view/askContext.ts`) reads what the ask in front sits on. An ask with no goal
on the line has nothing beside it.

- **What the supervisor thinks.** Under the ask's headline, the newest `asked`, `decided` or
  `action` row the goal's supervisor wrote to the feed ([feed](feed.md#rows)), with its age, and
  three ways into that supervisor on the goal page: its wakes, its transcript and its notes. Nothing
  is drawn where no supervisor has written one.
- **If you say yes.** A strip above the card, for the kinds whose yes the line can follow: a merge
  ("If you say merge") and a plan ("If you approve the plan"). A merge on a part says the part
  merges and either how many other parts the goal waits on or that it moves to Validate; a merge on
  the goal says the station it moves to. A plan says its parts are released and, from Plan, that the goal moves to
  Build. A goal past
  the line's last station says nothing.
- **Waiting on this.** The agents out on the goal and its supervisor, where there are any.
- The strip sits above the card, full width, so the card keeps the page's whole width for the ask
  itself. Its two parts sit side by side where there is room and stack where there is not. It is
  drawn only while the ask is open.

## One card

Every ask is one **card kind**, declared once in `src/asks/cards/`: `card.ts` holds the shape and
`FAMILY_KINDS`, the list of every kind by the family Needs you draws it in, and one file per family
(`questions.ts`, `decisions.ts`, `work.ts`, `wrong.ts`, `descriptions.ts`, `fleet.ts`) holds that
family's cards. A card kind says, in one place:

- how it is named and drawn: `label`, `symbol`, `tone`, and `verb` (what its press does);
- where it sorts: `urgency` (its tier before held parts promote it) and `stage` (Focus mode's
  tie-break);
- its **frame**, `frame(row, inputs) → { why, waiting }`, read off the row and the snapshot.

`AskKind` is derived from `FAMILY_KINDS`, and `CARDS` (`src/asks/cards/index.ts`) is typed as total
over it, so a kind declared and not defined fails the typecheck. The old per-property tables
(`KIND_LABEL`, `KIND_TONE`, `KIND_SYMBOL`, `KIND_VERB`, the urgency and stage tables, the family map)
are now read off the cards rather than kept beside them.

**The frame** is the two lines every card carries under its headline, wherever the ask is drawn —
the ask card on Needs you, the band on a goal page, and the row `ask_next` hands Claude Code:

- **Why you**: why a person, not the fleet, has to handle it. One line, never empty, specific to
  this ask (its names, numbers and pull requests), in plain words.
- **Waiting**: what stands still until it is answered — a parked agent, a goal that cannot reach
  its next station, a pull request that cannot merge — or nothing, drawn as _Nothing — answer when it
  suits you_. Where parts of the plan are held behind the ask, the queue adds that itself
  (`frameOf`, `src/asks/queue.ts`), so no card kind says it.

`buildAskQueue` computes the frame once per row, so the cockpit and Claude Code read the same
words, and drops a closing full stop from either line so every card reads alike.

## What an author must say

An ask an agent or supervisor writes carries its own frame, and **the author's words win** over
the kind's default:

- `escalate` takes `why_you` (required) and `blocking` (optional), kept on the escalation's context
  as `whyYou` and `blocking`. Its `question` is the card headline, so it must be one line of at most
  160 characters; the rest goes in `detail`.
- `request_human_task` takes the same two, kept on the task as `why_you` and `blocking`
  (additive columns on `human_tasks`). An operator filing a task through the routes is not asked
  for them.
- `ask_operator` already required a `reason`; it is now the card's **Why you** as well as the feed's
  line, and it takes an optional `blocking`.

Each line is one line of at most 200 characters (`frameLineError`, `src/mcp/humanTasks.ts`), which
every tool refuses the same way — `ask_operator` included, naming its field `reason`, whether the
card is raised or the question goes to a feature's or module's supervisor first.

A headline and a reason were not enough: operators met cards that said what was asked but not what
had happened or what answer would do. So an ask also carries a **brief** (`readBrief`,
`src/mcp/humanTasks.ts`):

- `situation` — **The issue**: what the author was doing, what it found and what is at stake, for a
  reader who has not seen its transcript. Required on `escalate`, `ask_operator` and
  `request_human_task`; at most 600 characters.
- `expected` — **From you**: one line of at most 200 characters saying what the person must do
  ("Pick A or B", "Reply with the staging URL"). Required on `escalate` and `ask_operator`; a human
  task's title already is that instruction.

They are kept on the escalation's context (`situation`, `expected`) and on the task
(`human_tasks.situation`, an additive column), and the frame carries them as `issue` and `expected`
above **Why you**, on Needs you, the goal band and the row `ask_next` hands Claude Code. A card the
harness raises itself, or one an operator files, has neither and draws without those lines.

A goal's question its feature supervisor passes on to the operator, or up to a module supervisor,
keeps the brief: `feature_questions` and `module_questions` carry `situation` and `expected`
(additive columns), and the card the question becomes (`forwardQuestion`, `forwardModuleQuestion`)
carries them on its context like any other. A feature supervisor's own question to its module needs
the same two fields as any `ask_operator`. This changes v1's tools ([`docs/v1/11-mcp-tools.md`](../v1/11-mcp-tools.md)):
a call without `why_you` that v1 accepted is now refused, with a refusal saying what to add.

## The orchestrator strip

Under the page's heading, one strip (`web/src/console/orchestratorStrip.tsx`) says what the
orchestrator and the supervisors are doing, so the operator can dig in from home. It is the
Orchestrator's name and when its last cycle decided, then five readings, each a button that opens the
[Orchestrator tab](feed.md#the-orchestrator-tab) on all its supervisors, on the view behind it:

- **Last cycle** — what it ran, and how many moves are up next. Opens Cycles.
- **Supervisors** — how many are waking, and how many are failing (else how many there are). Opens
  Cycles, beside the supervisor tree.
- **Offered, not picked** — the moves no supervisor has picked, and the oldest one's age. Opens
  Cycles.
- **Wake budget** — the fleet's supervisor wakes this hour against `supervisor.fleetWakesPerHour`.
  Opens Cycles.
- **Next look** — the goal whose timer is due soonest, and when. Opens Cycles.

Beside the fleet's tiles, **Coming up** lists the six soonest supervisor timers — when, the goal and
the timer's note — with a way to the Orchestrator tab.

## Opening in place

Opening something from Needs you keeps the operator on Needs you wherever there is an ask to open.

- A goal's name on the line, where the goal holds an ask (its own or a part's), puts that ask in
  front. A goal holding none is drawn as plain text.
- A pull request card's title on [the PRs tab](#pull-requests), where an ask in the queue names that
  pull request, opens Needs you with that ask in front. Otherwise it opens the pull request's page,
  as before.
- The goal's and the pull request's own pages stay on their references (`<Ref/>`), never on the
  name.
- A goal or pull request page opened while on Needs you is drawn as a side panel over the page
  (`SidePage` in `web/src/console/ConsoleRoot.tsx`), not in its place, so closing it — its back
  button, Escape or the scrim — leaves the operator on Needs you as they left it. The address still
  names the goal or pull request (`?goal=` / `?pr=`), so reload and the back button keep the panel.
  Opening one shuts the panel, drawer or modal it was opened from, so the page is never drawn
  under the layer that opened it. While it, or any other panel, is open, Needs you's own
  [keys](#keys) are off: Escape closes the panel, not the callout. A goal or pull request opened
  from a tab that lists neither returns to Needs you ([Home](#home)), so it too opens as this panel.
- Every ask already answers on the page: the one in front is opened with its body, and an ask
  opened from elsewhere in the cockpit opens in the ask panel ([feed](feed.md#navigation)).

## Pull requests

The pull requests waiting on the operator are the PRs tab (`?tab=prs`,
`web/src/console/PullRequestsPage.tsx`), not columns beside the ask: drawn beside it they halved the
card's width for a list that answers a different question. Which pull requests are on it, how a card
reads and the listen loop's controls are as v1 says
([`docs/v1/44-needs-you.md#pull-requests-waiting-on-you`](../v1/44-needs-you.md#pull-requests-waiting-on-you)).

- The heading says how many are waiting, with the listen loop's state beside it as on Needs you.
- One column, no wider than a reading width, so a title and its sentence read in one line: Assigned
  to you on top, then Your pull requests, then **Every other open pull request**: the open ones
  not waiting on the operator, grouped by goal the same way, so every open pull request is on the
  tab. It took over from the Work tab's list ([the line](#the-line)). Assigned to you
  rarely holds more than two or three, so it never gets a column of its own: beside the other box
  it stood mostly empty and squeezed every card to half the page.
- Each goal heading in Your pull requests is the goal's title in full ink, with room above it, so
  the groups read apart.
- The tab carries the count on the bar. A pull request page opened from it returns to it.

## The Claude button

As v1 says ([`docs/v1/44-needs-you.md#the-claude-button`](../v1/44-needs-you.md#the-claude-button)),
except with no chat listening: it no longer says `Open in Claude ↗` and opens a one-off chat on
`/lubbdubb:next <id> only` or `/lubbdubb:pr <n>`. It says **`Talk it through ↗`**, sends the item
(`POST /api/listen/send`, so it waits in the queue) and opens a new chat on `/lubbdubb:listen`, whose
first wait takes it. One way to talk anything through, so what was sent shows its strip and the chat
stays open for the next one. The same holds on the PRs tab, which draws the same button.

The same holds for the two conversations a self-settling ask offers in place of Done and Decline,
**Stuck? Talk it through** on a validate row and **Not ready? Talk it through** on a close-out.
v1 drew them as a one-off chat on `/lubbdubb:ask <n>` with the question in the box
([`docs/v1/17-cockpit.md`](../v1/17-cockpit.md#an-ask-that-settles-itself-offers-a-conversation-not-a-dismissal));
v2 draws them as this button (`TalkAnswers`, `web/src/console/taskAnswers.tsx`), sending the ask
itself, so the listening chat works it on `/lubbdubb:next <id> only` like any other ask.

## Every Claude button

The listen loop is how the operator is meant to talk to Claude from the cockpit, so it is not only the
Needs you and PRs buttons that use it. Every other button that opens Claude Code (`DesktopLink`,
`web/src/components/DesktopLink.tsx`: plan, discuss, run, check, describe, make a ticket, Question?
and the rest) goes through it too, reading the listener's state from `ListenRouteProvider`
(`web/src/components/listenRoute.tsx`), which the shell (`web/src/App.tsx`) wraps the cockpit in:

- **A chat listening or busy**: the button is a send, not a link. It posts the button's prompt as a
  `{ kind: 'prompt', prompt, title }` item (`POST /api/listen/send`), and the listening chat starts a
  session on it, queued behind the one it is on when busy. `title` is the button's words and the
  prompt's first line.
- **No chat listening**: the button still says what it does, with `↗`. It sends the item and opens a
  new chat on `/lubbdubb:listen`, whose first wait takes it, exactly as the Claude button does.

Whatever the button did besides open the chat (an inbox item marked ticketed, a watch outcome marked
discussed) runs once the send is accepted.

`ask_wait` hands a prompt item back with the prompt as its `skill` line, trimmed. Two sends of the same
prompt while one is queued or on the chat are one. A prompt stands in the sent list for the day.

Three links open a chat on their own prompt (`direct`): **Start listen loop** and the Claude button
with no chat listening, which are how the loop is started, and **Set it up with Claude Code** on the
setup panel, which runs before the plugin the loop needs is there. A `DesktopLink` drawn outside the
shell, with no provider, opens its prompt directly too.

## The listen pill

v1 drew the listener's status only on the Needs you heading
([`docs/v1/44-needs-you.md#is-a-chat-listening`](../v1/44-needs-you.md#is-a-chat-listening)), so on
any other page an operator could not tell that Talk it through and a supervisor's
[conversation](reaching-the-operator.md#a-conversation) had nowhere to go. v2 also draws it on the
top bar, beside Question? (`ListenPill`, `web/src/console/listenControls.tsx`), reading the same
`listener.state`:

- **`listening`**: a green **Listening**, its dot beating (steady under reduced motion).
- **`busy`**: **Claude is on #212 · 1 queued**, as on the heading.
- **`off`**: an amber **Listen off**. Pressing it opens a box saying what cannot reach the operator
  and what is waiting, with **Start listen loop ↗** and **Copy**, the same two controls the heading
  draws. Amber rather than grey, because off is something to fix.

The heading's own status on Needs you and PRs stays as v1 says.

## The listen band

While the listener is `off` **and** something waits for a chat (an ask on Needs you, or a pull request
on the operator), a band stands under the top bar on every page (`ListenBand`), beside the plugin's:
**3 asks and 1 pull request waiting, and no Claude chat is listening.**, with **Start listen loop ↗**,
**Copy** and **Snooze today**. Nothing waiting, or a chat listening or busy, and it is gone: it pushes
only when a chat would take something. **Snooze today** keeps it hidden until the local date changes,
in this browser only (`localStorage`); the pill stays.

The pill's box counts as `listen.expand` and `listen.close`, and **Snooze today** as `listen.close`;
the deep link and Copy are `listen.open` and `listen.copy` wherever they are drawn.

## The listen loop across a restart

v1 kept the listener in memory ([`docs/v1/44-needs-you.md#the-wait`](../v1/44-needs-you.md#the-wait)), so a
restart dropped what the operator had sent and nobody had taken yet, emptied the sent strip, and made
auto-send forget what it had sent, which is why v1 had it learn quietly on every boot and skip anything
that became ready while the harness was down. v2 keeps all three in SQLite, in `listen_memory`
(`src/store/listen.ts`): one JSON row per holder, `listener` and `autoSend`, written whole whenever
it changes and read back once when the system is built.

- **The queue and the sent list** are restored. An item sent before the restart and not yet taken is
  handed to the next `ask_wait`, and the sent strip keeps its entries and their `sentAt`, still pruned on
  read as v1 says.
- **The open waiter and the item being worked are not.** A wait cannot outlive the process holding it;
  the skill already answers the error by waiting again, and that wait clears the item being worked
  anyway. So a restart still reads `off` until the chat calls again, and a chat closed while `busy` no
  longer reads `busy` for ever. The worked item stays in `sent`, so sending it again after a restart is
  not a duplicate — the same rule as when the chat has moved off it.
- **Auto-send's memory** is restored with its `primed` flag. Once primed, a restart neither sends again
  what it sent nor skips what became ready while the harness was down: the first pass after the restart
  sends it. A boot with no memory yet, and switching the keys on, still only learn, as v1 says; switching
  both keys off clears the memory.

A stored row that does not parse is read as no memory, and each entry that does not parse is dropped,
so a bad row costs what it held and never the boot.

## Keys

`useNeedsKeys` (`web/src/console/needsKeys.ts`) listens while the page is open.

- ← or K steps to the previous ask, → or J to the next, wrapping as Previous and Next do; the two
  buttons show their key.
- O folds or opens the ask in front.
- Esc puts an enlarged callout back on the line, and closes one on the line.
- A key with Ctrl, Alt or Meta held, or pressed in a field, an editable region or a dialog, is left
  alone. ↑ and ↓ still scroll.
- No key answers an ask. Merging, approving and sending to Claude stay presses on the ask's own
  controls, so a stray key can never act on the operator's behalf.

## Where the page is

The page's picks are on `Place` (`web/src/cockpit/place.ts`), never component state: the ask in
front is `?nask=` (absent, the queue's first), its fold `?nfold=1` (which holds only while that ask
is in front, so a fold never carries over to the next), and the goals the operator
opened or folded on the line `?nopen=` and `?nshut=`, as comma-separated goal refs. Picking an ask
opens it.

## In chat

`/lubbdubb:next` and `/lubbdubb:listen` put an ask to the operator as a **plain-markdown card, never a
widget**. This replaces the widget half of [v1 11 — The card](../v1/11-mcp-tools.md#the-card): a
rendered widget was slow to draw, held up the loop on every ask, and came out differently each time,
so an operator clearing ten asks read ten layouts. The markdown card is fixed — kind and urgency,
the title, one line of goal and links, the question and a few facts where they came back, then
Claude's view as a quoted line of its own — and is spelt out in the `next` skill's step 4. `card` on
`ask_next` is unchanged; only how it is drawn moved. The rest of v1's rules hold: no position, every
ticket and pull request a link, Claude's view set apart and never the harness's.

## The demo

`npm run demo` cuts the fixture world's queue down to nine asks and adds a reviewer ask for #411, puts its merge ask on the part
whose pull request it names, sends one more agent out on another part and moves #396's pull request
onto a person's branch (`scripts/demoWorld.ts`), so the page opens on a tree with a signal and a worker on
its branches, and a goal the harness only watches.
