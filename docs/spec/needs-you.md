---
summary: 'The home page: the line of goals, a numbered stop per ask, the ask rail and the ask modal'
area: cockpit
owns:
  - src/asks/**
  - src/mcp/humanTasks.ts
  - src/types/asks.ts
  - src/listen/**
  - src/types/listen.ts
  - src/server/routes/listen.ts
  - src/system/systemListen.ts
  - web/src/console/{NeedsYouPage,NeedsBand,GoalLine,ConsoleRoot,orchestratorStrip,celebrations,confetti,taskAnswers,listenControls,stepModal}.tsx
  - web/src/console/goalLine*.tsx
  - web/src/console/needsKeys.ts
  - web/src/view/{home,celebrate,goalLine,askContext,needsYou,needsYouPage,workPage,releaseWatch}.ts
  - web/src/components/{HomePage,listenRoute,DesktopLink}.tsx
---

# Needs you

The cockpit's queue: every goal in flight drawn as a train on a line, a numbered stop for each ask
it is stopped on, a rail beside it listing every ask by those numbers, and the ask the operator
picks opened in a modal over the page. The cockpit
opens on [Home](#home), which leads here. The pull requests waiting on the operator have
[a tab of their own](#pull-requests), and the [listen loop](#is-a-chat-listening) hands an ask or a
pull request to a Claude chat, where the operator talks it through rather than answering with a
button.

## Invariants

- **The cockpit opens on Home; the overview is gone, and its address lands on Home.** → [§](#home) · `test/cockpitPlace.test.ts`
- **Home's attention list is five lines at most, most pressing first**: urgent asks, supervisors whose wakes fail, owner questions by when they pass on, then one line for the rest of the queue. → [§](#home) · `test/orchestratorView.test.ts`
- **Home splits the quick asks from the rest**: an ask answered on its row is answered there, under _Rattle through_, and is in neither the attention list nor its count; every other ask is counted there and opens on Needs you. → [§](#rattle-through) · `test/orchestratorView.test.ts`
- **A small plan is one the harness works out to be small, never one its planner calls small**, and it keeps its ask on the line and the rail: the strip is a shorter way to the same proposal. → [§](#small-plans) · `test/smallPlans.test.ts`
- **Every standing ask is reachable from the page**: on its goal's train or on its part's, and always on [the rail](#the-rail), where the asks on no goal have their own group. → [§](#the-line) · `test/goalLine.test.ts`
- **Every ask has one number, the same on its stop, its rail row and its modal, and the arrows follow it**: each goal's asks together, the goals in the order of their most pressing ask in the queue, the queue's order within a goal. → [§](#the-rail) · `test/needsYouPage.test.ts`
- **A train draws one stop per ask, each with its number and its kind**, side by side from its station, so asks never make a row taller; no ask is hidden behind another's count. → [§](#the-line) · `test/needsYouPage.test.ts`
- **Every agent out on a goal on the line is drawn on one train**: its part's where its origin or pull request is the part's, else the goal's. → [§](#the-line) · `test/goalLine.test.ts`
- **A lighthouse stands at Watch only while a goal's watch window is open, and colours no track**; a regressed or unread check never looks calm, and it never takes the place of an ask, a worker or the _watching_ eye. → [§](#the-lighthouse) · `test/goalLinePlaces.test.ts`
- **A goal stays on the line until its release's watch ends**, though its work is over and the tracker has closed it, after the goals still being worked. → [§](#the-lighthouse) · `test/goalLinePlaces.test.ts`
- **The pet by the Watch heading is awake exactly while an ask is waiting**, and with no hatched pet, or pets off or hidden, nothing is drawn and no room is kept. → [§](#the-platform) · `test/goalLinePlaces.test.ts`
- **A goal the harness only watches never reads as the fleet's work**: with no agent out and every open pull request on a person's branch, it is _watching_, not _moving_. → [§](#the-line) · `test/goalLine.test.ts`
- **A goal is never drawn past Intake while its appraisal or investigation holds it, nor past Plan while its planner is out**: only an agent doing build work or later moves a goal with no plan to Build. → [§](#the-line) · `test/goalLine.test.ts`
- **Every open story under a feature is on the line**, whether or not anything is moving it; one that nothing is moving is drawn _idle_, with its pickup reason as what holds it. → [§](#idle-stories) · `test/goalLine.test.ts`
- **A goal's parts are drawn as branches where the goal is stopped on an ask**, unless the operator has folded or opened it themselves. → [§](#parts) · `test/goalLine.test.ts`
- **While a goal's parts are drawn, the goal has no track of its own between the fork and the rejoin**: nothing is drawn there that is not a part's work. → [§](#parts) · `test/needsYouPage.test.ts`
- **The line is grouped by owner**: each goal hangs from its feature and each feature from its module, upstream of Intake, and no module or feature is drawn in two places. A goal with no feature hangs from the module the extension placed its own item in, under _No feature_; with no answer, or `{ module: null }`, it is _In no module_. → [§](#owners-on-the-line) · `test/goalLine.test.ts`
- **An urgent ask comes first, and says why**: a goal holding an ask with a priority reason leads its feature, its feature leads its module, and its module leads the line; that ask is number one before any other but a recovery. → [§](#urgent-asks) · `test/goalLine.test.ts`
- **A goal the operator flagged a priority is marked by its name and by the agents on it, never by its track**: a track's colour says only state and how far the work has got. → [§](#priority-goals) · `test/needsYouPage.test.ts`
- **What a robot on the line wears is what its agent's origin says it is doing, and nothing where the origin does not say**; its title says the same in words. → [§](#robots) · `test/robots.test.ts`
- **An agent the town has a crew member for is drawn as that crew member**, by name and in its outfit; what it holds still says its job, every mark that states a fact wins over the outfit, and with the town off nothing is different. → [§](#the-crew-on-the-line) · `test/robots.test.ts`
- **A robot waiting on an ask holds that ask's number up, and pressing the number opens the ask**, as it does on any other stop; pressing the robot opens its agent. → [§](#robots) · `test/robots.test.ts`
- **A robot whose train is stopped on an ask shows how long the oldest one has waited**, in its picture and in its title. → [§](#robots) · `test/robots.test.ts`
- **A robot walks, or takes over from another, only for a move that happened since this browser last had the line in view**: never on a first visit, never on a train stopped on an ask, and nothing ahead of it is lit while it walks. → [§](#what-moved) · `test/lineNews.test.ts`
- **A goal's tower has one block for each part and fills exactly those that are merged.** → [§](#what-moved) · `test/lineNews.test.ts`
- **A robot says _Thanks!_ only for an ask the operator had open**; one that went by itself gets a hop. → [§](#robots) · `test/lineNews.test.ts`
- **A supervisor stands on the line only while it is awake on that goal, or for the moment after when it has something new to say**, and pressing it opens that supervisor. → [§](#the-supervisors-visit) · `test/lineNews.test.ts`
- **The bench seats only agents the cap has room for**, and sleeps while the fleet is paused. → [§](#the-bench) · `test/lineNews.test.ts`
- **Home's mascot never says all is calm while an ask waits, a line stands in the attention list, the fleet is paused or the link is down.** → [§](#the-greeter) · `test/lineNews.test.ts`
- **A ghost stands on a train only where its newest agent died, its work is still undone and nobody is on it**; it never takes the place of an ask, a worker, an eye or a snooze, and never stands for a goal that is only waiting its turn. → [§](#the-ghost) · `test/troubles.test.ts`
- **It rains only on a robot whose train's CI is failing now**, and the sun follows only when that CI then passes. → [§](#the-weather) · `test/troubles.test.ts`
- **The trophy shelf holds the closed goals of the last thirty days and nothing else**: the same goals the page celebrates, sized by their parts, with no target and no streak; **it is drawn only while there is no town**, whose postcards stand in its place. → [§](#the-trophy-shelf) · `test/trophies.test.ts`
- **At most one ask is open at a time, opened with its own controls, and none until the operator picks one**; the line adds no way to answer that the ask card lacks. → [§](#the-ask-in-front) · `test/needsYouPage.test.ts`
- **The line is never capped in height, and opening an ask never moves it**: an ask opens in a modal fixed over the page, in the same place wherever it was picked from. → [§](#the-modal) · `test/needsYouPage.test.ts`
- **Which ask is open, its fold and the operator's folds on the line live in the address**, so reload and the back button keep them. → [§](#where-the-page-is) · `test/needsYouPage.test.ts`
- **Beside the ask, the page says only what the harness already knows**: the supervisor's own last reason on the goal, what the line says a yes moves, and who is out on the goal — never a guess. → [§](#beside-the-ask) · `test/askContext.test.ts`
- **A card that names its issue or an error key can be copied** to send to someone: **Copy details** under its frame, which for an error key is the error's own report. → [§](#copying-a-card) · `test/askCards.test.ts`
- **Every card says why it is yours and what waits on it**, in the same two lines in the same place, whatever its kind; a kind cannot exist without saying how. → [§](#one-card) · `test/askCards.test.ts`
- **An agent's question reaches you only once the supervisor above it could not settle it**, an approval or a review excepted ([guidance](guidance.md#an-agents-question)). → [§](#what-an-author-must-say) · `test/guidance.test.ts`
- **An agent cannot raise a card without saying why a person is needed**: `escalate` and `request_human_task` refuse one with no `why_you`, and the author's words win over the kind's default. → [§](#what-an-author-must-say) · `test/mcpChannel.test.ts`
- **An agent cannot raise a card without saying what the issue is and what it wants from you**: `escalate` and `ask_operator` refuse one with no `situation` or no `expected`, and `request_human_task` one with no `situation` (its title already says what to do). The card draws them as **The issue** and **From you**. → [§](#what-an-author-must-say) · `test/mcpChannel.test.ts`
- **No key answers an ask**: keys only move between asks, fold the one open and close its modal, and none fires while the operator is typing. → [§](#keys) · `test/needsKeys.test.ts`
- **A goal or pull request on the page that holds an ask opens that ask in front**, and its own page stays a press away on its reference. → [§](#opening-in-place) · `test/needsYouPage.test.ts`
- **A goal or pull request page opened from Needs you is a page, drawn in its place like from any other tab, with a crumb back.** → [§](#opening-in-place) · `test/needsYouPage.test.ts`
- **The page is the line and the asks; the pull requests waiting on the operator are on their own tab**, PRs. → [§](#pull-requests) · `test/needsYouPage.test.ts`
- **Every reading on the orchestrator strip is a way into the Orchestrator tab**, and the supervisor's word beside the ask is a way into that supervisor. → [§](#the-orchestrator-strip) · `test/orchestratorView.test.ts`
- **Every Claude button talks it through the listen loop**: with no chat listening it sends the item and opens a new chat on `/lubbdubb:listen`, never a one-off chat on the item's own skill. → [§](#the-claude-button) · `test/needsYouPage.test.ts`
- **Every other Claude button in the cockpit goes through the listen loop too**: with a chat listening it sends its prompt there, and with none it sends it and opens a new chat on `/lubbdubb:listen`; one whose prompt the chat is on or has queued is the held mark instead. Only the loop's own links and setup open a chat on their prompt. → [§](#every-claude-button) · `test/desktopLinkListen.test.ts`
- **Whether a chat is listening is a line under the wordmark on every page**, and while none is and something waits, a band under the bar says so until it is snoozed for the day. → [§](#the-listen-mark) · `test/needsYouPage.test.ts`
- **An ask opens with the same body the ask panel draws.** The opened card renders `needBody`, never a second copy of an ask's actions, so the card and the panel cannot disagree about how an ask is closed. → [§](#the-ask-card) · `test/needsYouPage.test.ts`
- **A closed goal is celebrated once in a browser, the next time the page is in view, and never on a browser's first visit**: only a goal the harness worked, that the tracker says is closed and the harness judged done. → [§](#celebrations) · `test/celebrate.test.ts`
- **What a closed goal earned is said only where the town recorded it**, never worked out in the browser. → [§](#celebrations) · `test/celebrate.test.ts`
- **The strip of town on Home asks for nothing**: it says what is so, counts nothing as waiting, and is not there with the town off. → [§](#the-strip-of-town) · `test/homeTown.test.ts`
- **The page says nothing needs the operator only after watching the last ask go and none come back**: never on a first load, a remount, a reconnection or a flicker. → [§](#celebrations) · `test/celebrate.test.ts`
- **A celebration is drawn over the line's card and moves nothing in it**, covers no ask's number, no agent and not the pet, and under reduced motion is a still card with the same words. → [§](#celebrations) · `test/celebrate.test.ts`
- **Only the cockpit's Claude buttons and the harness's own sending send to the listening chat.** `listenSend` is called only from `listenControls.tsx`, and the shell hands it to every `DesktopLink`; the one server-side sender is `AutoSend`. → [§](#scope) · `test/needsYouPage.test.ts`
- **Sending by itself is off by default, and needs every CI check passing.** Both `listen.autoSend*` keys default to false; a pull request with any check failing, pending, unread or withheld — advisory ones included — is never sent. → [§](#sending-by-itself) · `test/listenAutoSend.test.ts`
- **A pull request is sent by itself at most once per reason while it is open**, and never for what already qualified on the first pass after sending was turned on. → [§](#sending-by-itself) · `test/listenAutoSend.test.ts`
- **Which pull requests wait on the operator is `prOnYouReasons`, one pure function the server and the page share.** A pull request waits on the operator when any one of its reasons holds, and a reason is read off fields the server already decided — never re-derived in the browser. The PRs tab, the pruning of `sent` and `pr_read`'s `onYou` all read its keys. → [§](#pull-requests) · `test/prsOnYou.test.ts`
- **An item the chat is on can be taken back, and only on purpose.** **Send again** on its mark posts it with `again: true`, which clears `on` and queues it for a new chat; a plain send of it stays a duplicate. → [§](#the-claude-button) · `test/listener.test.ts`
- **An item the chat already holds is never offered again.** While the chat is on an item or has it queued (`heldByChat`), every Claude button for it — the Needs you and PRs buttons and every `DesktopLink` — is a mark, **Claude is on this** or **Queued for your Claude chat**, whatever the listener's state, so a second press cannot open a duplicate chat. → [§](#the-claude-button) · `test/needsYouPage.test.ts`
- **The page reads `listener.state`; it never guesses.** `listening`, `busy` and `off` are the server's, off whether a wait is open. → [§](#is-a-chat-listening) · `test/needsYouPage.test.ts`
- **A wait is bounded.** `ask_wait` returns by itself after `LISTEN_WAIT_MS` (10 minutes) with nothing, and the skill calls it again; a held call never outlives that bound. → [§](#the-wait) · `test/listener.test.ts`
- **The listener tells the cockpit only when what it shows has changed**, and that is its own `listener` section — never a rebuild of the ask queue. → [§](#the-wait) · `test/listener.test.ts`
- **An item on a feature's work goes to that feature's one chat**: `ask_wait` names it `session`, `Feature #<n> · <title>`, for an ask, a pull request or a goal whose goal is placed under a feature, and the loop sends the item to the running session of that name or starts it. An item on no feature, and every prompt item, gets a session of its own as before. → [§](#the-feature-chat) · `test/listenFeatureSession.test.ts`
- **An item is handed out once.** A sent item leaves the queue the moment one `ask_wait` returns it; a second waiter never receives it too. → [§](#the-wait) · `test/listener.test.ts`
- **The listen loop decides nothing.** `/lubbdubb:listen` hands each item to the same reading the `next` skill does; the operator answers. → [§](#the-listen-skill) · _no test_
- **`ask_wait` names the skill line and the title; the skill only runs them.** Which skill a pull request is talked through with is `listen.prSkill`, read by the tool, never by the chat. → [§](#the-wait) · `test/listenAutoSend.test.ts`
- **A restart loses nothing sent to the listen loop**: the queue, the sent list and which pull requests auto-send has sent all outlive it. → [§](#the-listen-loop-across-a-restart) · `test/listener.test.ts`

## Home

Home (`web/src/components/HomePage.tsx`) answers "what deserves my attention today?" across every
tab, each line one press from where it is dealt with. Each part is a card whose lines are rows and whose
readings are cells split by a hairline, never boxes inside it
([the component library](look.md#the-component-library)).

- **The greeter**: the mascot, and the state of the day in two lines ([below](#the-greeter)).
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
  supervisors waking and failing, untriaged tickets, Sources — each opening its tab, with an arrow
  in its corner so it reads as a link.
- **What should you change?**: the Insights vitals, the top two findings with their actions, and the
  newest before/after check ([insights](insights.md#home)). A finding here is still a suggestion, not an
  ask: it sits apart from the attention list.
- **A strip of Robot Town**, last ([below](#the-strip-of-town)).

### The greeter

The first card on Home is the [mascot](#robots), saying how things stand before anything has to be read
(`web/src/components/HomeGreeter.tsx`, `greeting` in `web/src/view/greeting.ts`). The first of these that is true is shown:

| What is true                            | It                                                   |
| --------------------------------------- | ---------------------------------------------------- |
| The link to the harness is down         | says what is on the page may be old                  |
| The fleet is paused                     | sleeps in its nightcap, and says what still waits    |
| Asks wait                               | carries them in a pile, the urgent red, nine at most |
| The attention list holds something else | looks down at it                                     |
| None of these                           | waves, and says how many agents are working          |

The ninth ask of a bigger pile says how many more there are (_+8_). The quick asks count, since they are asks.

### Rattle through

The operator's queue mixes asks answered in one press with asks that need reading and a real call,
and Needs you draws both the same way: one at a time, in a modal stepped through ask by ask.
Clearing the small ones that way is slow, and seeing them mixed in with the big ones makes the queue
feel heavier than it is. So Home splits them (`quickAsks`, `web/src/view/home.ts`).

- **An ask is quick when its answer fits on its row**: the same test the goal page uses to draw an
  ask as a row answered in place ([cockpit](cockpit.md#an-ask-with-a-proposal-is-answered-on-its-row)):
  a profile or area-path ask with a proposal, or an assign ask with its shortlist. Quickness is read
  off the ask, never declared by its author, so an ask cannot be called quick and then need a form.
- Each is drawn as that row (`NeedsBand` with `line`), flat in its card: its text opens the ask panel, its buttons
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

### The strip of town

With a [town](robot-town.md), Home ends in a slice of its coast (`web/src/town/HomeTown.tsx`), off the glance
`/api/state` carries. Each of the crew stands on it in its outfit, and one that is out on a goal is a dashed gap where it
would stand. It says how many goals are finished and how many cogs and free goes there are. Pressing it opens the town.

It is the last thing on the page and it never says a pick is waiting, because nothing in the town waits on anyone.
At phone width the crew stand in two rows, so a full town still fits.

## The line

`goalLine` (`web/src/view/goalLine.ts`) reads each goal's work (`goalsOfWork`,
`web/src/view/workPage.ts`) and draws one row per goal that is in flight, holds an ask
or [has its release watched](#the-lighthouse) (`web/src/console/GoalLine.tsx`), and one row for each
[idle story](#idle-stories) under a feature.

The line is the one list of goals in flight: a goal's held reasons and its spend are on its row,
every open pull request is on [the PRs tab](#pull-requests), a goal's Feature is on its own page, and
Tickets lists every goal. A saved `?tab=inflight` link opens Needs you.

- **Stations**, left to right: Intake, Plan, Build, Review, Validate, Close, Watch. A goal's owners
  are drawn in the labels beside the map, not as stations on it ([owners on the line](#owners-on-the-line)). They are the goal's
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
  in its group with a sleeping robot in place of its signal ([snooze](snooze.md#on-the-line)).
- **Watching** is drawn apart from the fleet's work: a dashed blue run to an eye in place of the dot,
  and the word beside the goal's name. A pull request is a person's when its branch is none of the
  shapes only the fleet cuts (`issue/<n>`, `issue/<n>/<slug>`, `job/<id>`, `lesson/<tag>/<id>`,
  [pull-requests](pull-requests.md#whose-pull-request-is-it)).
  The harness reads its CI and reviews but is not building it; an agent sent out on it turns it
  back to moving.
- **A stop** is drawn for each ask a train holds: its [number](#the-rail) and its kind, side by side
  from the train's station, a run of asks of one kind sharing one kind word after the last of its
  numbers (⑤⑥⑦ QUESTION). A count would hide all but one ask behind it and make stepping between
  them depend on which was last pressed, so each ask is its own button. Stacking them instead grew
  the row, which pushed the labels out of line with their tracks; asks never make a row taller now.
  Hovering one shows its headline and why it is yours; pressing it opens it in [the modal](#the-modal).
- **A worker** is the LubbDubb [robot](#robots), standing on the track where a train's dot would be, drawn
  wherever an agent is out on that train, with a count (_×2_) where more than one is. It stands in a pool of its
  state's light and the train's run glows, with a light running along it toward the robot
  (`Comets`; none while the robot is [walking](#what-moved)), so the fleet's live work is
  the one thing on the line that moves. Motion stops where the operator's system asks for reduced
  motion. An agent is on a part's train when its
  origin, read through `standsFor`, is the part's (`issue:<n>:part:<slug>`) or the part's pull
  request's (`pr:<n>`, or any concern on it such as `pr:<n>:review`), and on the goal's own train
  otherwise. Pressing the robot opens the agent. What it wears is its job ([robots](#robots)).
- **Under the goal's name**, on a second line, so the name keeps the row's width: the urgent ask's
  reason where there is one ([urgent asks](#urgent-asks)), otherwise **held:** with the first
  thing holding it that is not an ask, and a count of the rest, all of them on hover, or how
  [its release's watch](#the-lighthouse) is going where nothing holds it or a check has regressed; then its spend
  so far, where any is recorded. Why a goal whose work is over is not picked up (_assessed as delivered_)
  holds nothing, so it is not said. A goal with none of these is one line tall. Those are a
  stack that cannot land, a blocked part, and the queue's own reason for holding the goal's work,
  each quoted as the place that knows it says it and said once. An ask is never said here: it is
  the train's signal.
- **Asks not on the line** — those with no goal, or whose goal the tracker no longer returns — are
  [the rail](#the-rail)'s _Not on the line_ group.
- The strip is as tall as its rows; [the modal](#the-modal) opens over it, never in it.

## Idle stories

Every open story under a feature is drawn under it, moving or not, so a feature whose stories are
not moving shows all of them and why, rather than looking as if it had one or two.

- **Which.** An issue with a parent, open, whose pickup status is neither in flight nor one that says
  there is nothing to do (`done`, `retained`, `abandoned`, `delivered`, `container`). A story under no
  feature is drawn only while it is in flight, as before.
- **How.** A grey _waiting_ dot at its first unfinished stage, its title dimmed, after the feature's
  goals in flight. **held:** beside its name quotes its pickup reasons (the dispatcher's own words, for
  example _no agent capacity_ or _awaiting a goal appraisal_), then the queue's; an `eligible` story
  with no other reason reads _ready; not picked up yet_.

## Owners on the line

Every goal has owners above it: the feature its story sits under ([feature-supervisor](feature-supervisor.md)) and
the module that feature is in ([module-supervisor](module-supervisor.md)). The labels beside the map
draw them as a tree over the goals, so the operator sees whose work a stopped train is before reading
the ask, and sees where an owner is waiting on them.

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
- **The tree.** A module or feature row is a square node, then its reference and name, _urgent_
  where it holds an urgent goal, and a "N questions waiting" chip where questions are waiting on that
  owner before they pass on ([module-supervisor](module-supervisor.md#waiting-questions)). The node is
  violet, red where it holds an urgent goal, and filled amber where questions wait. Each level steps in
  under its owner — feature under module, goal under feature, a goal's parts under the goal — with a
  guide line down from each node through the rows under it. The tree was once drawn on the map as two
  stations with their names beside the nodes; names to the right of the goals they own read backwards,
  and the two columns took width from the tracks.
- **Folding.** An owner's node is its fold: pressed, every row under it is hidden and the node shows
  a plus, with the count of goals under it beside its name. The owner's row then carries every train
  under it as one (`foldedOwner`, `web/src/view/goalLine.ts`), at the first station anything under it is stopped or worked at — each ask still
  its own button, every agent still pressable — so folding hides rows, never an ask. A snoozed goal
  stays out of the merged train, as its asks are out of the open line's stops. A folded module hides
  its features too. The fold is the operator's, kept in the address with the goals'
  ([where the page is](#where-the-page-is)), keyed per module and per feature within its module
  (`module:<name>`, `feature:<module>:<n>`, the module's name URL-encoded since the address joins keys
  with commas), since _No feature_ stands in each module. Owners are open by default, so opening one
  only takes its key out of `?nshut=`; it never writes `?nopen=`.
- **A feature's name opens it.** Pressing a feature's name opens that Feature on the Features
  tab; its reference beside the name still opens the issue. A module has no page, so its name is
  plain text, as is _No feature_.
- **What it does not add.** An owner's stop answers nothing and opens nothing; an owner's cards are
  asks like any other, on the goal they name or among the asks not on the line.

## Parts

- A goal whose plan has at least two live parts can be drawn as a tree: its track forks after Plan
  into one branch per part, in plan order, and the branches rejoin before Validate.
- **Between the fork and the rejoin the goal is its parts**, so its own track stops at the fork and
  starts again at the rejoin, for a plan not yet approved too. It was once drawn straight through,
  and read as one more piece of work that nobody was doing.
- What is the goal's and no one part's — an ask that names no part's pull request, an agent on the
  goal itself — stands at the fork while the goal is at Build or Review.
- In the gap the line says how many parts are merged (`builtOf`, "2 of 6 merged"), counting the
  hidden ones, once the plan is approved, beside [a tower](#what-moved) with a block for each.
- A part stands at Build, at Review once it has an open pull request, and at the end of its branch
  once merged. Before the plan is approved every branch is drawn unstarted.
- A part's name, in the labels beside its branch, is a reference to its pull request once it has
  one, so a click opens that pull request; before then it is plain text.
- An ask belongs to a part when it names that part's pull request; every other ask of the goal is on
  the goal's own train.
- The tree is open where any train of the goal is stopped, and folded otherwise. The control beside
  the goal's name folds or opens it, and the operator's choice then stands for that goal. Folded, the row says how many parts it has, with its tower in small, and the goal's own train carries its
  parts' asks and agents, so a stop on a branch still shows as a signal and a worker on one as the logo.

### Gate icons

`prGates` (`web/src/view/prGates.ts`) reads three gates off a part's open pull request, and the
part's label draws them after its name as three icons — CI, review, comments, the same icons the PRs
tab uses — each coloured by its gate, then a word naming what holds the part. Before them a part's
label said only _moving_ or _waiting_, so the operator could not tell from the tree whether a part
was held by a red check, unanswered comments or a review the fleet had not run. Drawing them as
lights on the map instead was tried and read as too busy beside the stops and the agents' robots.

- **CI**: _fail_ (red) where the CI policy hands a failed check to the fleet, or a check failed and
  the policy muted none; _yours_ (amber) where the policy escalates it; _pass_ (green) when passing or
  every failure is muted; _fleet_ (blue) while running; _none_ (faint) when not read.
- **Review**, the fleet review's state: _pass_ when clear, addressed, skipped or reviewed elsewhere —
  a skip does not hold the merge; _fail_ with unaddressed findings; _fleet_ while routed and not run,
  or while the triage decides; _none_ with no review record.
- **Comments**: _yours_ while any thread is unhandled; _pass_ otherwise.
- **The word** names the first gate, in that order, that is neither passed nor unread — `CI failing`,
  `3 comments to resolve`, `review not run` — and reads `ready` once all three pass. With only
  passed and unread gates it is left off rather than claim a state nobody read.
- The gates take the place of the state word, which stays only where the part is _stopped_ on an
  ask. The label's tooltip names all three gates. A part with no open pull request, and a merged one,
  keeps its state word and has no gates.

## Places on the line

Two drawings stand at a place on the map and not on a train (`web/src/console/goalLinePlaces.tsx`).

### The lighthouse

A goal whose release is being watched now has a small lighthouse at Watch on its row, which shows how
the watch is going.

- **When.** Only while one of the goal's [watch windows](post-merge.md#the-window) is open: not
  settled, on an environment that is watched, with at least one check in it (`releaseWatches`,
  `web/src/view/releaseWatch.ts`). A watch that is planned, not opened yet, or settled draws none.
- **It says nothing about the goal's progress.** A window opens when the work arrives on an
  environment, which is often before the goal's checks or its close are done, so the lighthouse
  stands at Watch whatever station the train is at. The track is still coloured only up to the
  train, and the lighthouse's title names the station the goal is at.
- **Where the train is at Watch too**, the lighthouse takes the place of the plain dot. An ask, a
  worker, the eye of a goal that is _watching_ and a snoozed goal's mark keep their place, and the
  lighthouse stands to their left.
- **Its title** has a line per open window: the environment, when the window ends, how many checks it
  has, and _clean so far_, _not every check has a reading yet_, or the checks that regressed; then how
  much of the watch has passed.
- **The lamp is the reading**, the worst of the goal's open windows, folded as the Watch stage folds
  one ([post-merge](post-merge.md#the-watch-in-the-cockpit)):
  - _clean_: every check's latest reading is clean. A green lamp, and a full beam sweeping slowly.
  - _not read_: some check has no reading, or one that could not be taken. The lamp is hollow and grey,
    and the beam reaches as far as the share of checks that are clean; with none clean there is no beam.
  - _regressed_: any check's latest reading is a regression. The lamp, the tower's fill and the beam are
    in the stop colour, and the beam holds still while the lamp blinks. It is never the calm lighthouse.
- **The tower is the clock.** It fills from the foot up with the share of the watch's time that has
  passed, from when the window opened to when it ends; with several windows, the one that ends last.
  Time passing is not a good reading, so the fill never changes the lamp.
- **In words**, under the goal's name: _release clean so far · 36h left_, _release: 1 of 2 checks clean_,
  _release not read yet_ or _release regressed_, and _due to end_ once its time is up and it is not
  settled. It gives way to what holds the goal, except when regressed.
- Only each check's latest reading is known to the page, so nothing here is a trend.
- It is not the line's _watching_ state, which is a person's pull request, drawn as an eye.
- **It keeps the goal on [the line](#the-line).** A goal whose work is over, delivered or closed in the
  tracker, keeps its row until its last open window settles: a release is not proven until then. It
  stands after the other goals of its feature, before only the snoozed ones, a group holding nothing else
  stands after the groups that do, and it is not [idle](#idle-stories): nothing is said to hold it. A
  goal the cockpit no longer holds any record of has no row.
- A folded module's or feature's row draws no lighthouse.
- With reduced motion the beam and lamp are still.

### The platform

Pets are off by default, and then this platform is not drawn. Where they are on, one of the
operator's [pets](pets.md#the-platform) sits on a wooden platform in the map's header
band, beside the Watch heading and on no goal's track. It is asleep, eyes shut, with small z's, while
no ask is waiting, and awake and hopping gently while one is: the same asks the page's heading counts.
Pressing it opens the Pets page. It says nothing more than that, and it takes no room: the band is the
same height with a pet or without one, so the labels stay level with their tracks. With reduced
motion it is still, and its eyes, its z's and its title still say which.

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
  under its name in the labels, in place of **held:**, one line with the whole of it on hover. It was
  once a line of its own across the map, which put a gap row under the train that its label had no
  part in. Its tree opens on the stopped branches only (`shownParts`), or on all of them where none is stopped. The
  rest are one last branch, "+N more parts" (`hiddenParts`), which carries the agents out on them and
  stands where the first of its moving parts does, or the first unfinished one where none is moving;
  pressing its name opens them all. The operator's own fold still stands.
- **The ask in front.** The queue already puts urgent asks first, so an urgent ask is number one on
  [the rail](#the-rail), and the modal leads with "Why first:" and its reason.
- **The tab.** Needs you carries a red "N urgent" badge in the top bar.

## Priority goals

A goal the operator flagged a priority (`Issue.priority`, the flag the goal's header sets and the
[queue reads](priorities.md)) is marked on the line. Urgency and priority are two
things: an urgent ask is the project's judgement that customers are exposed now, and red; a priority
is the operator's word that this goal's work goes first, and gold (`--amber`), a hue no train state
uses — stopped is orange, urgent red, moving green, watching blue. A goal can be both, and both are
drawn. The line adds no order of its own for the flag: a priority goal stands where the queue's order,
which takes it first, puts it within [its owners](#owners-on-the-line).

`LineGoal.priority` is set once in `goalLine`. On a priority goal's row:

- **Its name** carries a gold ★, with a gold edge and wash on the row. It is there whether or not
  anything is moving.
- **Every agent out on it rides a rocket** (`Rocket`, `web/src/console/goalLineGear.tsx`), on the
  goal's own train, a part's or the hidden parts': one leg over it, a flame behind, and a spinning
  propeller on its head: on the hat its [job](#robots) gives it, or on a beanie where the job gives it none.
  It puts its tools down to ride. The light under it keeps its state's colour. A star with no flame is a priority
  nobody is working on.
- **The light along its runs**, the goal's and its parts', runs faster than the rest of the fleet's.

**Its track is drawn like any other goal's.** It was once gold from end to end with chevrons streaming
to Watch, which read as work that had already got there. The flame is behind the agent, over track it
has travelled, and nothing ahead of it is lit.

Where the operator's system asks for reduced motion the rocket holds still.

## Robots

Each worker (`Worker`, `web/src/console/goalLineRobot.tsx`) is the mascot: the logo's head on a small body, with
its heartbeat on a screen on its chest. It says what its agent is doing and, where its train is stopped, how long
the operator has kept it waiting. The figure is in `web/src/console/goalLineMascot.tsx`, what it wears and holds in
`web/src/console/goalLineGear.tsx`, and what those stand for in `web/src/view/robots.ts`. It was the logo in a ring
until it had too much to carry for a head alone.

**It looks the same in every theme**: white, with its own fixed colours (`.cn-bot`, `console.css`) and a dark outline
that keeps it clear of a light card. The logo inverts with the theme and the mascot does not, because it is a
character and not a mark. The light under it, its track and the number on its sign keep the theme's colours, since
those say its state.

**It stands on its track**, taller than a row, so a row with a robot or a [ghost](#the-ghost) has more room above
its track (`headroom`), its label moved down with it, and a rocket's row a little more. The heart beats quickly while
it works, slowly while it waits on the operator, and is flat on a ghost.

**Its job** is read off the task's origin, through `standsFor` (`robotJob`; `LineTrain.jobs`, one per
agent in `working`'s order). With several agents it is the first one's, the one a press opens.

| Looks like                                   | Job           | Origins                                                                                              |
| -------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------- |
| Beret, drawing on a big sheet                | planning      | `issue:<n>:plan`                                                                                     |
| Hard hat, walking with a toolbox and spanner | building      | `issue:<n>`, `:part:`                                                                                |
| Hard hat, spanner                            | fixing        | `pr:<n>:ci`, `:mergeable`, `:comments`, `:comment:`, `:answers-fix`; `issue:<n>:validate-local-fix:` |
| Deerstalker                                  | investigating | `issue:<n>:appraisal`, `:investigate`, `:validate-failure:`                                          |
| Glasses, magnifying glass                    | reviewing     | `pr:<n>:review`                                                                                      |
| Goggles, bubbling flask                      | testing       | `issue:<n>:validate:`, `:validate-local:`, `:validate-remote:`, `:local:`                            |

Every other origin wears nothing: descriptions, assessments and retros are none of these jobs,
a supervisor's own `:run:` is whatever its brief says, and a bare `pr:<n>` does not say whether the agent
is reviewing or fixing. No agent is ever sent out to watch a release, so nothing is worn for it.

**Its wait** is the age of the oldest ask on its own train (`oldestAsk`, `robotMood`). It puts its tools down and keeps
on what it wears:

- under an hour, it holds the train's first ask up on a sign, tapping a foot;
- from an hour, it also keeps checking a watch in its other hand;
- from four hours, it has put the sign down and sits on the track with a steaming cup of tea and half-closed eyes.

**The sign is the ask's own stop.** The number on it is the same button, moved up onto the stick (`holdsSign`), with its kind
where it always is, on the track; the other asks follow there as before, and all of them do once the sign is down. So
the robot can never hold a number the queue does not have. An ask that does not say when it was raised gives no mood, and no sign. When the last ask on the train goes and the same agent is still out, the robot hops, once; folding
or opening a row is not an answer and does not make it hop.

**Its thanks.** Where the operator had one of those asks open since the page loaded, it also puts its thumb up and says
_Thanks!_ for three seconds, once the ask's modal is out of the way. The page cannot tell an answered ask from a withdrawn
one, because only open asks reach it, so an ask nobody opened gets the hop and no thanks.

Everything worn is hidden from assistive technology and takes no presses: the robot's title is where the job and the wait are said. Where the operator's system asks for reduced motion it all holds still.

### The crew on the line

With a [town](robot-town.md), each agent's task is one crew member's job. The glance says who (`town.out`, by task id), and
`CrewProvider` (`web/src/console/goalLineCrew.tsx`) hands it to the line. That robot has its name in its title, and beside
it while nothing else is drawn there: an ask's sign, its thanks, a walk or the weather.

- **Its outfit's hat takes the place of the job's hat, glasses or goggles.** The job is still in its hand, and an
  investigator, which holds nothing otherwise, has a torch. An agent whose origin does not say what it is doing holds nothing.
- **What states a fact wins.** On a priority goal it has the rocket, and the job's own hat with the propeller, as
  anyone does. The sign, watch, tea, umbrella and nightcap are as they are for any robot.
- An agent with no crew member, the one a robot takes over from, a ghost and the bench are drawn as they are with no town.

## What moved

The operator is rarely watching when a goal moves, so a move is kept until the line is next in view: the tab visible,
the link up and no ask open over it. This browser remembers what it last saw (`localStorage`, `lubbdubb.needs.lastLine`):
each train's last agent, its job and its station, and which parts of each goal were merged. `lineNews`
(`web/src/view/lineNews.ts`) compares the line with that, and `web/src/console/lineNewsContext.tsx` hands the difference to
the rows for seven seconds. The look is written before anything plays, so a reload replays nothing. With no last look, or
where the browser refuses storage, nothing plays.

- **A walk.** Where a train stands further on than it did, its robot walks there from its old station, and its track
  lights behind it as it goes, never ahead. A train that went back a station is just drawn there.
- **A hand-over.** Where another agent is on the train and the last one seen finished its work (`done`), the last one is
  drawn where it stood, dressed for its job. It hands over a sheet and leaves, and the new one walks on, or takes its
  place at the same station. An agent that failed or was stopped hands nothing over.
- **A block carried home.** A part merged since the last look has a robot carry a block along its branch to the goal's
  tower, where the block drops in. It is drawn only while the branches are open, and stands for no agent: it takes no press.
- **The tower** (`Tower`, `web/src/console/goalLineNews.tsx`) is always there, in the gap and, in small, on a folded goal's row: one block a part,
  three high, filled from the bottom as parts merge. It says how far a goal has got to somebody who missed every walk.

A train stopped on an ask never walks, since its number has to stay where it can be pressed. Rows that stand for several
trains, a folded owner's and the hidden parts', do not walk either. With reduced motion everything is just where it got to.

## The supervisor's visit

While a goal's supervisor is awake (`waking`), it stands a little behind the goal's train, with a tie and a clipboard,
thinking (`web/src/console/goalLineSupervisor.tsx`). When the wake ends while the page is open and left a new last word, it
says it for seven seconds, in one line cut to fit, and goes. Pressing it opens [that supervisor](feed.md#the-orchestrator-tab), and its
title has the whole of what it said.

- It is smaller than an agent's robot and its row grows no taller for it, because supervisors wake often and the line
  must not jump each time one does.
- Its words are drawn over the track behind it, or in the gap of a goal drawn as its parts. Where neither is free, at
  Intake and Plan or with something at the fork, they are in its title only, so they never cover an ask's number or a goal's name.
- Feature, module and fleet supervisors own no train, so they are not drawn.

## Trouble on the line

What has gone wrong on a train is drawn beside it (`web/src/console/goalLineTroubles.tsx`), and read by
pure functions in `web/src/view/troubles.ts`.

### The ghost

Where an agent died at its work and nobody has taken it up, its ghost floats in place of the train's dot,
with _agent died 20m ago_ beside it. Pressing it opens that agent. A dead agent used to leave a plain
dot, the same as a goal nobody had started.

- **Died** is the agent's own status: `failed`, or `crashed` where a restart found its process gone. One
  the operator killed, and one a clean shutdown interrupted, leave no ghost.
- **Its newest agent.** `ghostOn` reads the train's agents, live and ended, and only the one that started
  last counts, so any later agent on the train ends the haunting. An agent being readied for the same
  origin does too.
- **Still undone.** The goal must still stand where that work is: a planner's at Plan, a builder's at Build,
  a tester's at Validate. Work on a pull request must still be needed on it: its CI, review or comments gate not
  passed, or a conflict still there. So CI that passed without the agent leaves no ghost. An agent whose origin says no
  [job](#robots) leaves none.
- **A builder's goal stands at Build.** With no plan and its builder dead, nothing else says the goal got past
  Plan, so the ghost does.
- **The track goes grey**: a train with a ghost is _waiting_, even with its pull request open, because
  nobody is moving it.
- An ask on the train, a worker, a person's pull request and a snooze each stand in front of a ghost. A
  folded row shows the first ghost under it where it has no ask and no agent.
- When an agent takes the train over while the page is open, the ghost drifts off.
- The snapshot carries the last 200 agents that ended, so a death older than those leaves no ghost.

### The weather

While a train's CI is failing and a robot is out on it, a small rain cloud hangs just ahead of the robot, which
holds an umbrella out in place of its tool, and the robot's title says _CI failing_. It is ahead and not above because a
row has no room above its robot's hat. An ask on the train hides the weather, because the robot's [wait](#robots)
is what matters then, and the ask's number stands there.

The CI is that of the train's own pull requests, read as [the gate icon](#gate-icons) reads it: failing where
any is. When it passes after having failed while the page was open, the sun comes out for six seconds, whether or
not the robot is still there. A run in progress says nothing either way, so the sun still follows it. Trains drawn
as one have the weather of those with an agent out.

With reduced motion the ghost, the rain and the sun hold still, and a ghost that leaves is simply gone.

## The ask in front

- Nothing is open when the page opens. Picking an ask, on its stop, its rail row, a goal's name or
  from another page, opens it in [the modal](#the-modal). Previous and Next step through
  [the rail's numbers](#the-rail) and wrap; with nothing open, Next opens the first.
- It is drawn as [the ask card](#the-ask-card), opened: its body, its answer controls and the
  [Claude button](#the-claude-button) that hands it to a Claude conversation
  ([reaching-the-operator](reaching-the-operator.md)). Its fold control folds it.
- An ask that leaves the queue while open gives way to the rail's first, so answering one moves
  straight to the next.
- [Something's wrong](#somethings-wrong) is listed in its own card under the line, above the fleet's
  row of tiles.

### The ask card

Each ask is a card (`AskCard`, `web/src/console/askCard.tsx`) of three parts, so the eye finds what it
is about before reading what it asks:

1. **A small top line**: the kind in its tone's colour (`Escalation`, `Plan`, …), the age after it,
   a red dot when the ask is `urgency: 'now'`, and the card's two controls at the right.
2. **The headline**, bold: what the ask is about — its goal's title, else the run it came from
   (`agentLabel`) — with its `<Ref>` beside it as a plain link. An ask with neither has its own text
   as the headline and no body.
3. **The body**: the ask itself, with its [frame](#one-card) under it.

The server's `title` is one line, `<ask>[ for #n] · <goal title>`, for Claude Code. A row built by
`askTitle` (`src/asks/lines.ts`) also carries `summary`, the ask without that suffix, and the card's
body is `summary`, falling back to `title` on a row without one. The headline reads the goal's own
title off the world, never out of the joined string. The ask's `note` (or a setup check's remedy) is a
faint line only when it says something the headline does not.

The card has no frame of its own, because the modal it is drawn in is one: a hairline sets it off from
what is above, and a body that is a card elsewhere loses its frame here. References are plain links, and
the two controls are the Claude button and the kind's verb. The urgency tier, `Blocking`, the holding count and the
agent's name are not drawn: the dot carries the first and the rest are one press away.

**Opened**, the card draws `needBody` (`web/src/console/NeedsBand.tsx`) — the very body the ask panel
shows under its own header — below the headline, so an ask is closed without leaving the page: picking
a parent, OK-ing or declining a check set, answering a question. It then drops what the body says for
itself — the summary, the note and the kind's verb button — and keeps the headline, its reference and
the Claude button. An ask whose `needBody` is null (a setup check, an ask that opens a goal or pull
request) has nothing to draw in place; it opens to its full text and keeps the verb button, which goes
where it always went.

The press lands on one button laid under the card's text (`cn-ny-askfold`); the text lets clicks
through to it except on the references, the two controls and the opened body, so a link or a
control inside the card never also folds it. Anything new on the card that must take a press or a
hover joins that list (`console.css`), or it silently stops answering.

**`inGoal`.** Drawn under a goal's own heading, the goal is already said, so with `inGoal` the card
drops the goal's title from the headline and its reference: the ask leads. An ask about no goal keeps
its run's name. Opened, a task's body leads with the task's own title, so an in-goal card drops its
headline then rather than say the title twice (`bodyLeads`).

### Something's wrong

A declared watch check that read regressed ([post-merge](post-merge.md#the-bench-row)) and an app
error put on a goal ([app-errors](app-errors.md#on-the-goal)) are the same thing to the operator —
_something on an environment is not working as it should, and it is probably this work_ — so they
share a family, **Something's wrong** (`FAMILY_LABEL.wrong`, `web/src/view/askFamilies.ts`), listed
under the line: one card with its count, each error a row of it.

- **Watch findings** are the queue's own `watch` asks, drawn as every ask is, with **Raise a bug** and
  **It's fine** in their body.
- **App errors are not in the queue.** The linked payload is too heavy for the snapshot
  ([app-errors](app-errors.md#where-it-is-computed)), so the page reads the Errors tab's one poll
  (`useAppErrors`) — only where `CockpitConfig.appErrors` is true — and draws `needsYouProblems`
  (`web/src/view/appErrors.ts`): the moved errors put on a goal with no bug open, linked or guessed at
  `medium` confidence or above, **one per key** since filing is per key. A `low` guess stays on the
  goal and the Errors tab. Each says what broke, where, the goal and how the error was put on it — the link's
  `how` as words, or an amber _Agent's guess · high_ tag, with the agent's reason under _Is this goal the
  cause?_ — then the presses ([app-errors](app-errors.md#on-the-goal)): **File
  bug** or **Yes, file bug**, **Not it**, and **Open errors**. A filed bug or a Not it takes it off on
  the poll that follows the press.
- Being off the queue, an app error is not an ask: `ask_next`, `attention_read` and the listen loop
  do not see it. This page and the goal strip are where it is answered.

### An amendment nobody was asked about

A pending amendment to a running plan is only an ask once its card is up. One left with no card is
otherwise invisible outside the plan sheet, and the plan waits on an approval nobody was asked for. So
the server lists, as `uncardedAmendments` on the snapshot (`uncardedAmendments`,
`src/plans/amendmentCards.ts`), each pending amendment on an `active` plan with no pending
`plan_amendment` proposal, older than two heartbeats, and either:

- the operator's own, whose card should have gone up on the next cycle without a pick
  ([moves](moves.md#an-operators-amendment-goes-straight-to-the-operator)); or
- an agent's, once a wake of its goal's supervisor that started after the amendment was recorded has
  ended without picking it, or where the goal has no live supervisor to pick it.

Each is an `amendment` ask in the _decisions_ family (`uncardedAmendmentRows`,
`src/asks/amendmentAsks.ts`), on its goal, opening the goal's plan pane, where the amendment is
accepted or rejected. `attention_read` lists the same rows as `uncardedAmendments`. The row leaves when
the card goes up or the amendment is settled.

### The fleet panel

Below the ask, a full-width card (`FleetPanel`, `web/src/console/NeedsYouPage.tsx`). Its heading is
`n of cap out`, `n queued`, and a thin bar for how full the cap is. Under that, **one tile per live
agent**, in a grid that fills the width and wraps: its status lamp (the fleet's own, from
`agentLamp`), its task title, how long it has been out, and a second line — a state chip where the
agent is stopped (`question` red, `limit` or `waiting` amber) and its latest note, or `running`.
Agents with an open ask come first, then waiting or limit-parked ones. A tile has no frame: its lamp
and its chip carry the state. Pressing a tile opens that agent's drawer — except a tile with a question
in the queue, which opens that question in [the modal](#the-modal) (`tileAsk`): the red chip is
what the operator sees, and the answer is what they came for. Every agent out is listed, and the
grid shows two rows and scrolls past that, so a big fleet never pushes the page below the screen. With
none out it says `No agents out.`

#### The bench

Between the heading and the tiles, the agents the cap has room for and no work has called for sit on a bench
(`web/src/console/bench.tsx`), eight at most, with how many are free in words. When an agent goes out while the page is
open, one gets a hard hat and runs off, three at most at once. An empty bench says everyone is out. While the fleet is
paused they are asleep, because nobody will be sent out however many are free. Under reduced motion nobody is seen leaving.

## The rail

Beside the line, a card lists every ask (`AskRail`, `web/src/console/askRail.tsx`): one row each, its
number, headline, kind and how long it has waited (`waitedFor` on its `raisedAt`, the reading pull requests use too), under a heading for its goal (the goal's reference, name and station) or
_Not on the line_. Hovering a row shows its headline and why it is yours, and lights its stop on the
line; hovering a stop lights its row. Pressing a row opens the ask in [the modal](#the-modal).

- **The order** is `railRows`: the queue's order ([urgent first](#urgent-asks)), regrouped so each
  goal's asks are together, the goals in the order of their most pressing ask. The number of an ask
  is its place in that order, drawn on its stop, its row and the modal's header, and Previous and
  Next follow it. The queue alone would scatter one goal's asks down the list; grouping alone would
  lose the priority — this keeps both, and ask 1 is always the queue's first.
- **Folding** it away leaves a tab with the count; the line takes the width. Whether it is folded is
  kept in this browser (`localStorage`), not the address: it is how the operator likes the page, not
  where they are on it.
- At phone width it stands under the line.

## The modal

A picked ask opens in a dialog fixed over a dimmed page, the same place wherever it was picked from,
so stepping never moves it (`StepModal`, `web/src/console/stepModal.tsx`, which the PRs tab's
[pull-request modal](pull-requests.md#the-pull-request-modal) is drawn in too). The line stays where it
was underneath, with the open ask's stop and rail row marked.

- Its header carries the ask's number, the count, how long it has waited (`waiting 3h`, the same
  reading as its rail row), Previous and Next, and close.
- **Close** clears the open ask from the address; so do Esc and a press on the dimmed page.
- Its body is [the ask card](#the-ask-card), opened, with [beside the ask](#beside-the-ask) and an
  urgent ask's _Why first_.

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
- The strip sits above the card, unframed and full width, so the card keeps the page's whole width for the ask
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
over it, so a kind declared and not defined fails the typecheck. The per-property tables
(`KIND_LABEL`, `KIND_TONE`, `KIND_SYMBOL`, `KIND_VERB`, the urgency and stage tables, the family map)
are read off the cards rather than kept beside them.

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

### An ask about an app error

A card whose subject or **The issue** names an app error's key (`errorKeyIn`) draws two more lines
in its frame, read live from the one Errors poll (`useAppErrors`) for the group the card names
(`errorReportSource`, the same pick as [Copy details](#copying-a-card)). The supervisor wrote the card
once; these lines move with the error after it.

- **Found**: the [triage agent's note](app-errors.md#the-note) on the group's current episode, or
  _An agent is looking into it now._ while a run holding it is out. No line before either.
- **Links**: **Open in telemetry** off the group's `url` and **Open query** off its environment's
  last answered `queryLink` ([the output contract](app-errors.md#the-output-contract)), each drawn only
  when the environment's script printed it.

A key the Errors route does not hold draws neither line: the card keeps its own words.

### Copying a card

A card about something on an environment is often one the operator wants to hand to someone else,
who has never seen the cockpit and has to decide from the paste alone whether it is theirs. Under its
frame, a card that says what **The issue** is, or names an app error's key (`err:<project>:<hash>`),
draws **Copy details**.

- **A card that names an error key copies the error itself**, not the card: the
  [error report](app-errors.md#copying-an-error), read fresh on the press, on the environment the
  card names when it names one. That is what the person it is sent to needs — what moved, since
  which deploy, against what normal, and the stack — and the card's own lines are about the
  operator's decision, not theirs.
- **Any other card, or a key the Errors route no longer holds**, copies the ask and its frame as plain
  text (`askFrameText`, `web/src/console/askFrame.tsx`), without **From you**, which is the
  operator's.
- A card with neither has nothing worth passing on and draws no copy. A copy that cannot be built
  says **Copy failed** on the button, never a silent nothing.

### The spot-check card

`spot_check` is a `work` card: once a day, when sign-offs went through without a click
([autonomy](autonomy.md#the-spot-check)), one human task of that kind asks the operator to look them
over. Its body (`web/src/console/spotCheckAsk.tsx`) reads the passes since the last spot-check from
`GET /api/autonomy`, each with a **Send back** that needs a note, and one **Done**. It waits on nothing,
so it sorts `later`; `ask_next` points Claude Code at the cockpit for it, because sending a pass back
is a press there.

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
  line, and it takes an optional `blocking`, and a `recommend_why` that is required with `recommend`
  ([reaching-the-operator](reaching-the-operator.md#a-card)).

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
the same two fields as any `ask_operator`. A call to `escalate` or `request_human_task`
([tool-channel](tool-channel.md)) without `why_you` is refused, with a refusal saying what to add.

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
- **Wake budget** — the fleet's supervisor wakes left of `supervisor.fleetWakesPerHour`, and how soon
  the next spent one comes back ([supervisor](supervisor.md#budget)).
  Opens Cycles.
- **Next look** — the goal whose timer is due soonest, and when. Opens Cycles.

Beside the fleet's tiles, **Coming up** lists the six soonest supervisor timers — when, the goal and
the timer's note — with a way to the Orchestrator tab.

## Small plans

Under the orchestrator strip, the plans with nothing in them to decide, one line each
(`web/src/console/smallPlans.tsx`): the goal, the part's title and its tag, **Plan** to read it and
**Build** to approve it. The first line's Build is the card's filled button. A plan whose whole content is one small change was asked about on the same card as
one that sets a direction, and the size of the card taught people to approve both alike.

`smallPlans` (`web/src/view/smallPlans.ts`) reads a waiting plan as small when all of these hold:

- it has a [card](planning.md#what-the-operator-is-shown), with no choice to make and no gap;
- it has one live part, sized `s`, for an agent rather than a person;
- that part `reuses`, `changes` or `removes` something. A `new` part is never small, because building new
  where something could be reused is the mistake most worth a look;
- nothing on it needs a tick, and its planner left no open question;
- where its goal is under a feature with a supervisor, that supervisor endorsed it, and never sent it back: a corrected
  direction is worth reading. Reusing what is there is what
  makes a plan small, and it is exactly the mistake where the feature is leaving that pattern behind.

It is worked out from the plan, not declared on it: a planner that could call its own plan small would be
approving it. A line says, muted, when the ticket listed no criteria and when the goal's supervisor has
not looked yet; neither holds it. **Build** is the ordinary accept. With no small plan waiting, nothing
is drawn.

## Opening in place

Opening something from Needs you keeps the operator on Needs you wherever there is an ask to open.

- A goal's name on the line, where the goal holds an ask (its own or a part's), puts that ask in
  front. A goal holding none is drawn as plain text.
- A pull request card's title on [the PRs tab](#pull-requests), where an ask in the queue names that
  pull request, opens Needs you with that ask in front. Otherwise it opens the pull request's page,
  as before.
- The goal's and the pull request's own pages stay on their references (`<Ref/>`), never on the
  name.
- A goal or pull request page opened while on Needs you is a page, like from any other tab
  ([how a surface opens](cockpit.md#how-a-surface-opens)): it is drawn in Needs you's place and its
  crumb leads back. Opening one shuts the panel, agent drawer, retrospective or notepad it was opened
  from. A goal or pull request opened from a tab that lists neither returns to Needs you
  ([Home](#home)), so its crumb leads there.
- Every ask already answers on the page: the one in front is opened with its body, and an ask
  opened from elsewhere in the cockpit opens in the ask panel ([feed](feed.md#navigation)).

## Pull requests

The pull requests are the PRs tab ([pull-requests](pull-requests.md#the-prs-tab)), not columns beside
the ask: drawn beside it they would halve the card's width for a list that answers a different
question. This section owns which of them wait on the operator, which the tab, the listen loop and
`pr_read` all read.

`prOnYouReasons` (`src/listen/prsOnYou.ts`) is the table, once: it answers a pull request's reasons as
keys, in this order, and is re-exported as a runtime value from `src/wire.ts` so the page calls the same
function the server does. A pull request waits on the operator when any of these hold:

| Key        | Tag                | Read off                                                              |
| ---------- | ------------------ | --------------------------------------------------------------------- |
| `review`   | `Your review`      | `attention.assignedToYou` is set                                      |
| `call`     | `Your call`        | `attention.status === 'you'` and not assigned to you                  |
| `comments` | `Comments`         | `unresolvedComments` is not empty — even while the fleet answers them |
| `assign`   | `Needs a reviewer` | `assignAsk` is set and not empty                                      |
| `describe` | `No description`   | `body` is read and empty after trimming                               |

The page's `prsOnYou` (`web/src/view/prsOnYou.ts`) holds only what is the page's own: the reason words
and which pull requests are drawn. The same keys drop a sent pull request's strip once it no longer
waits on the operator, and are `pr_read`'s `onYou`.

How the tab draws them — by what the operator does, stacks worked together, and the modal a row opens
— is [pull-requests](pull-requests.md#the-prs-tab).

## The Claude button

On every ask and every pull request card. What it does depends on the [listener](#is-a-chat-listening):

| Listener    | Label               | Press                                                                                             |
| ----------- | ------------------- | ------------------------------------------------------------------------------------------------- |
| `listening` | `Talk it through`   | `POST /api/listen/send` with the item                                                             |
| `busy`      | `Talk it through`   | the same; the item queues behind the one the chat is on                                           |
| `off`       | `Talk it through ↗` | sends the item the same way and opens a new chat on `/lubbdubb:listen`, whose first wait takes it |

Whatever the listener's state, an item the chat is on, or has queued, draws no button: it draws a
mark in its place — **Claude is on this**, or **Queued for your Claude chat** — so the item is not
sent twice and, with no chat listening, a press does not open a second chat for it. `heldByChat`
(`src/listen/sameItem.ts`) is the test: `on`, or in `queue`; `HeldMark` (`web/src/components/DesktopLink.tsx`) draws it,
for this button and every [other](#every-claude-button). On a PRs row the slot is the size of an icon, so it holds the
icon alone and the mark's words go in the strip under the row, with when it was sent.

A chat closed while it works an item leaves the listener `busy` on it until the next wait. So the
**Claude is on this** mark carries **Not there? Send again ↗**: a deep link to a new chat on
`/lubbdubb:listen` that first posts the item with `again: true`. `Listener.send(item, again)` then
lets go of the item it was on — the listener reads `off`, not `busy` — and queues it, so the new
chat's first wait takes it. A queued item offers no such link: it has not reached any chat yet. An item only in `sent` (the chat has
moved off it, or the harness restarted) keeps its button, since sending it again then is not a
duplicate ([the listen loop across a restart](#the-listen-loop-across-a-restart)).

One way to talk anything through, so what was sent shows its strip and the chat stays open for the
next one. An item in `listener.sent` draws a strip under its card — **In your Claude chat**, with when
it was sent — until it no longer stands (the ask settled, the pull request no longer waiting).

The same holds for the two conversations a self-settling ask offers in place of Done and Decline
([cockpit](cockpit.md#an-ask-that-settles-itself-offers-a-conversation-not-a-dismissal)),
**Stuck? Talk it through** on a validate row and **Not ready? Talk it through** on a close-out: they
are this button (`TalkAnswers`, `web/src/console/taskAnswers.tsx`), sending the ask itself, so the
listening chat works it on `/lubbdubb:next <id> only` like any other ask. A verdict riding the close-out row is not self-settling: its **Talk it through** sits beside **Sign off** and **Send back** (`VerdictAnswers`, same module; [cockpit](cockpit.md#a-verdict-is-signed-off-or-sent-back)).

`ClaudeButton`, `ListenerStatus` and `SentLine` live in `web/src/console/listenControls.tsx`, the one
module that calls `listenSend` for an item. Whether the chat holds an item — `inChat`, working it or
handed it — and whether it holds anything of a goal's (`goalInChat`) sit beside `sameItem` in
`src/listen/sameItem.ts`, so every `in Claude` mark and the listener read one match.

## Every Claude button

The listen loop is how the operator is meant to talk to Claude from the cockpit, so it is not only the
Needs you and PRs buttons that use it. Every other button that opens Claude Code (`DesktopLink`,
`web/src/components/DesktopLink.tsx`: plan, discuss, run, check, describe, make a ticket and the
rest) goes through it too, reading the listener's state from `ListenRouteProvider`
(`web/src/components/listenRoute.tsx`), which the shell (`web/src/App.tsx`) wraps the cockpit in:

- **A chat listening or busy**: the button is a send, not a link. It posts the button's prompt as a
  `{ kind: 'prompt', prompt, title }` item (`POST /api/listen/send`), and the listening chat starts a
  session on it, queued behind the one it is on when busy. `title` is the button's words and the
  prompt's first line.
- **No chat listening**: the button still says what it does, with `↗`. It sends the item and opens a
  new chat on `/lubbdubb:listen`, whose first wait takes it, exactly as the Claude button does.

Whatever the button did besides open the chat (an inbox item marked ticketed, a watch outcome marked
discussed) runs once the send is accepted.

- **The chat on its prompt or holding it queued**: the held mark of [the Claude button](#the-claude-button)
  in place of the button, so a second press neither sends again nor, with no chat listening, opens a
  second chat. `ListenRouteProvider` carries the whole `listener` for this.

`ask_wait` hands a prompt item back with the prompt as its `skill` line, trimmed. Two sends of the same
prompt while one is queued or on the chat are one — `Listener.send` asks the same `heldByChat`. A prompt stands in the sent list for the day.

Three links open a chat on their own prompt (`direct`): **Start listen loop** and the Claude button
with no chat listening, which are how the loop is started, and **Set it up with Claude Code** on the
setup panel, which runs before the plugin the loop needs is there. A `DesktopLink` drawn outside the
shell, with no provider, opens its prompt directly too.

## Is a chat listening

`ListenerView` (`src/types/listen.ts`) on the snapshot as `listener`, a [section](http-api.md#sections)
of its own:

- **`listening`** — an `ask_wait` call is open, or one returned less than `LISTEN_GRACE_MS` (60
  seconds) ago. The grace covers the gap between one bounded wait and the next.
- **`queue`** — on every state, the items sent and not yet handed to the chat, in the order it will
  take them; the status counts them and the [Claude button](#the-claude-button) reads them.
- **`busy`** — the chat was handed an item and has not called `ask_wait` since. `on` names the item;
  `queue` holds what is waiting behind it.
- **`off`** — neither. A closed chat, a sleeping laptop and a restarted harness all land here.

The status draws on the Needs you and PRs headings: a soft violet pill **Claude is listening**; **Claude is
on #212 · 1 queued**; or a dashed **No Claude chat listening** with **Start listen loop ↗** — a deep
link opening a new chat with `/lubbdubb:listen` typed in — and **Copy**, which puts the same command
on the clipboard for a chat already open. The prompts are `listenPrompt`, `prPrompt` and
`askOnlyPrompt` in `web/src/cockpit/desktopLink.ts`, beside every other skill prompt.

The controls count under their own usage subject, `listen` ([usage-metrics](usage-metrics.md)): the
tab is `listen.view` at place `needs`, **Talk it through** is `listen.send`, the deep links are
`listen.open` and **Copy** is `listen.copy`.

## The listen mark

So that on any page an operator can tell whether Talk it through and a supervisor's
[conversation](reaching-the-operator.md#a-conversation) have anywhere to go, the status is also a line
under the top bar's wordmark (`ListenMark`, `web/src/console/listenControls.tsx`), reading the same
`listener.state`, a dot and two words:

- **`listening`**: green **Claude listening**, its dot beating (steady under reduced motion).
- **`busy`**: blue **Claude working**, its dot beating faster. It does not say which item — the heading
  here does, and elsewhere knowing a chat is there is enough.
- The logo glows in the same colour while a chat listens (steady) or works (breathing), and not at all
  while none does.
- **`off`**: grey **Claude off**, and a button. Pressing it opens a box saying what cannot reach the
  operator and what is waiting, with **Start listen loop ↗** and **Copy**, the same two controls the
  heading draws. The [band](#the-listen-band) is what shouts about off; the line only says it.

It was once a pill on the strip reading _Claude is on #212 · 1 queued_, one of too many things on the
bar, and then a bare dot on the logo's corner, which nobody noticed. Words under the name are read with
the name, without saying more than whether a chat is there.

## The listen band

While the listener is `off` **and** something waits for a chat (an ask on Needs you, or a pull request
on the operator), a band stands under the top bar on every page (`ListenBand`), beside the plugin's:
**3 asks and 1 pull request waiting, and no Claude chat is listening.**, with **Start listen loop ↗**,
**Copy** and **Snooze today**. Nothing waiting, or a chat listening or busy, and it is gone: it pushes
only when a chat would take something. **Snooze today** keeps it hidden until the local date changes,
in this browser only (`localStorage`); the line stays.

The line's box counts as `listen.expand` and `listen.close`, and **Snooze today** as `listen.close`;
the deep link and Copy are `listen.open` and `listen.copy` wherever they are drawn.

## The wait

`src/listen/listener.ts` holds the state: the open waiter, the queue of sent items, the item being
worked and the sent list ([across a restart](#the-listen-loop-across-a-restart)).

`ask_wait` is a desktop tool (`DESKTOP_TOOL_NAMES`, [tool-channel](tool-channel.md#the-desktop-channel)). It
returns at once with the head of the queue if there is one; otherwise it holds until an item is sent
or `LISTEN_WAIT_MS` passes, and returns `{ item }` or `{ item: null }`. One waiter at a time: a new
call answers the older one with `{ item: null, superseded: true }`. Returning an item marks the chat
`busy` on it and records it in `sent`.

An item comes back with two more fields, so the skill never works out what to run
(`src/mcp/desktopListen.ts`):

- **`skill`** — the line its thread runs: `/lubbdubb:next <id> only` for an ask; for a pull request,
  `listen.prSkill` (empty is `/lubbdubb:pr`) followed by its number; for a prompt item
  ([every Claude button](#every-claude-button)), the prompt. That is how an operator's own skill for
  reading a pull request replaces the harness's.
- **`title`** — the thread's name: `Talk through ask <id>`; for a pull request `Review #<n>` or
  `Ready #<n>` when the harness [sent it by itself](#sending-by-itself), `Talk through #<n>` when a
  button did.
- **`session`** — only for an item on a feature's work: `{ feature, title }`, the title
  `Feature #<n> · <feature title>`. See [the feature chat](#the-feature-chat).

`POST /api/listen/send` (`{ item: ListenItem }`) appends to the queue and answers the open waiter if
there is one. Sending an item already queued or already on the chat is a no-op. A sent entry is
dropped when the ask no longer stands or the pull request no longer [waits on the operator](#pull-requests),
or after a day. Those are read off the snapshot as it is built, and only for what is in `sent`: nothing
at all when `sent` is empty, the standing rows of `asks` (the reply's own, or the queue built for the
`listener` section alone) for a sent ask, and `prOnYouReasons` over that one open pull request for a sent
one. So the pruning happens on read, and `sentAt` is when the operator pressed the button, not when the
chat took the item. Every broadcast that refreshes `asks` refreshes `listener` too, so a settled ask
leaves `sent` on the same refetch that takes it off the page. Sending an item again once the chat has
moved off it is not a duplicate: it queues, and its `sent` entry moves to the top.

The listener's changes — a wait opened or answered, a send, the grace running out — broadcast
`dirty` for `listener`, so the status follows without polling, and only when the view it would
answer has changed from the last one it announced: a newer wait replacing an open one, or a send that is
a no-op, is silent. The section is its own so that a wait opening every ten minutes rebuilds the
listener and nothing else, never the ask queue. Its clock and timers are a seam
(`ListenClock`); a test injects `FakeListenClock` as `listenClock`.

The grace timer reads the clock when it fires: a timer that fires early re-arms for what is left
rather than announcing a view that still reads `listening`.

## Sending by itself

With `listen.autoSendReviews` or `listen.autoSendReady` on, the harness presses the Claude button for
the operator on each pull request that became ready or that they were asked to review: `AutoSend`
(`src/listen/autoSend.ts`), wired by `wireAutoSend` (`src/system/systemListen.ts`), reads the open pull
requests (`openPrs`) at the end of every cycle that ran and sends each new one to the listener as
`{ kind: 'pr', number, why }` — the same queue the button feeds, so it lands as a linked session under
the listen chat. The desktop app offers no way to put a session into a sidebar Section, so nesting
under the one listen chat is the grouping there is.

`autoSendWhy` answers one reason or none, built on [`prOnYouReasons`](#pull-requests) so the two cannot
disagree about what is on the operator — and only for a pull request whose **every CI check passed**
(`ciStatus` passing, nothing withheld, every check `passing` — an advisory failure holds it too, since
the operator asked for nothing failing at all):

| `why`    | Holds when                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review` | `prOnYouReasons` holds `review` — somebody asked the operator, and attention puts it on them (not once they have approved it)                        |
| `ready`  | it holds `call` or `assign`; or the operator opened it (`viewerAuthored`) and no agent is on it (`attention.status` is neither `harness` nor `done`) |

A pass only counts once a whole world has been read: with no baseline yet, or one with `staleSources`,
`wireAutoSend` hands it no read and the pass learns, sends and forgets nothing — so a first cycle on an
empty read never primes on nothing, and a partial read never drops a pull request it would then send
again.

Each key gates its own reason. A pull request is sent **once per reason** while it is open: going red
and green again does not send it twice, and a key is forgotten only when the pull request is no longer
open. The **first pass after sending is turned on** — a boot with no memory yet, or the keys switched
on — only learns what already qualifies and sends none of it, so switching it on never sends a burst of
every ready pull request at once. While both keys are off nothing is read at all.

The listener queues an item whether or not a chat is listening, so what is sent while no chat
listens waits for the next `ask_wait`. A pull request already sent, queued or on the chat is not sent
again ([the wait](#the-wait)).

Both keys and `listen.prSkill` are restart-only ([configuration](configuration.md#liveness)).

## The listen skill

`/lubbdubb:listen` (`plugin/skills/listen/SKILL.md`). The chat loops on `ask_wait`:

1. Call `ask_wait`. `{ item: null }` → call it again, saying nothing; say "still waiting" at most
   once per session. An error (the harness restarted) → call it again. `superseded: true` → another
   wait took over, so this loop stops and says so in one line.
2. An item → hand it to a thread of its own, in this order of preference. Each runs one skill for the
   one item and nothing else — the `skill` line `ask_wait` returned — told to talk it through with the
   operator, decide nothing, and end with one line: what landed, or "left open".
   - **A linked session**, where the Claude desktop app offers `start_session`
     (`mcp__ccd_session__start_session`): a Claude Code session nested under the listen session in
     the sidebar, which the operator opens and talks to. It is started fresh, in this checkout (no
     worktree), titled with the `title` `ask_wait` returned, with a background note that the item came
     through the listen loop — from a button or from the harness sending it by itself — and that the
     session holds the conversation for that one item. A fork in the desktop app runs as a background
     task the operator cannot open, which defeats "Talk it through" — so the linked session comes first.
   - **A fork**, where the `Agent` tool can start one, exactly as the `next` skill's side thread does
     ([tool-channel](tool-channel.md#the-next-ask-loop)).

   Then go back to step 1 at once — the thread holds the conversation, the main chat keeps only its
   one-line outcome (repeated in one line when it arrives), so its context stays small. A linked
   session reported blocked or waiting on the operator is said in one line with a link to it.

3. Where neither can be started, work the item inline, then go back to step 1. While it does, the
   status reads `busy`.

The loop decides nothing at any of the three: the item is a conversation the operator asked for, and
the thread it lands in — session, fork or this chat — only acts on the operator's word.

The operator can press Esc to stop the wait and talk to the chat; `/lubbdubb:listen` starts it again.

### The feature chat

A feature's goals are worked across a day of separate conversations, and a session per item scatters
them: the talk about goal #1's timezones sits beside an unrelated review, and the next talk about the
same feature starts from nothing. So everything on one feature's work goes to **one chat for the
feature**, which holds the day's thread of it. That chat does not work the items itself: each one is
talked through in a **child chat** the feature chat starts under itself, handed what the feature chat
knows, so the feature chat stays small and one item's talk does not bury the next
([tool-channel](tool-channel.md#the-feature-chat)). Single-goal work on no feature keeps a session per
item; it has no cross-goal knowledge to lose.

**Which items.** `listenSession` (`src/listen/featureSession.ts`, pure) reads the feature an item is
on: for an ask, the feature its goal (`issueSubtreeNumber` of the standing ask's goal ref, else of its
origin) is placed under (`store.features.featureOf`); for a pull request, the goal it delivers
(`goalOfPr`), then the same; for a goal item, that goal's. For any of them a goal that is itself a
feature (`store.features.isFeature`) is its own. An ask no longer standing, a goal on no feature, a
feature the world baseline does not list, and every prompt item read none. Placement, not liveness: a feature whose supervisor retired
still groups its talk.

**Finding the chat.** The harness keeps no record of sessions: the desktop app owns them and the
harness only hears from one when it calls a tool. The chat is found by its title. Where `ask_wait`
returns a `session`, the listen skill:

1. lists the running sessions (`ListAgents`) and looks for one whose title starts `Feature #<n> ·`;
2. **found** — sends it the item with `SendMessage`: the `skill` line, and for a goal item `why` and the
   `goal_instruct` closing, exactly as a new session would be given them; and says in one line which
   chat took it;
3. **not found** — starts a linked session titled `session.title`, whose prompt is
   `/lubbdubb:feature <n> chat` followed by the item as above ([tool-channel](tool-channel.md#the-feature-chat));
4. two running with that title — sends to neither, starts none, and says in one line that there are
   two, so the operator closes one.

A fork cannot be found again by title, so where only a fork can be started the item gets a fork of
its own, as before; so does an item where `ListAgents` or `SendMessage` is not available. A message reaches the chat at its next tool round or once it is idle, never in the
middle of a reply; that is the price of one door.

Nothing is lost when any chat goes. The listen chat closing leaves the feature chat working and
its notes reaching the harness; items queue until a listen loop waits again. A child chat closing
loses only that item's talk. The feature chat closing loses only its scroll-back: everything decided was written down as it was decided
([tool-channel](tool-channel.md#the-feature-chat)), and the next item starts a new one, which reads the
feature fresh.

## The pull request skill

`/lubbdubb:pr <n>` (`plugin/skills/pr/SKILL.md`), and the desktop tool it reads with, `pr_read`: the
harness's record of one open pull request — `world_read`'s view of it (`prView` in
`src/mcp/worldRead.ts`), with the body, `ciVerdict`, review threads with their replies, `attention` with
its reasons, `onYou` (the [keys](#pull-requests)), `assignAsk`, and the goal it delivers — the goal
`goalOfPr` names, as every ask line reads it, with its issue and plan part. It reads its inputs off
`prInputs` (`src/server/askReads.ts`): the open pull requests and the plans, with no ask queue built.
A number that is not open is refused with what the harness does hold, as `world_read` refuses. The
skill puts the pull request in front of the operator, reads the diff in the checkout or through a
subagent where the conversation turns on it, and acts only on the operator's word through the tools
that already exist (`pr_assign`, `description_read`, `description_check`).

## Celebrations

Two moments are marked, each once and then gone (`web/src/console/celebrations.tsx`). Both are drawn
over the line's card, so no row is added and nothing on the line moves. What to celebrate is decided by
pure functions in `web/src/view/celebrate.ts`.

**A goal closed.** The operator is rarely watching when a goal closes, so it is kept until the page is
next in view: the tab visible, the link up and no ask open over the page. Then a note at the card's top
right says _Since you last looked: #364 closed_ with the goal's title, a robot in a party hat rides a
small track to its end, and confetti bursts (`web/src/console/confetti.tsx`, its colours read from the
theme's tokens). The note leaves by itself after ten seconds, or when dismissed, and stays while the
pointer or the keyboard is on it. Several closures are one note, which lists the newest three and says
how many more there are. Where a goal closed before the last look, or while the page was open, the note
says _Good news_ instead, because "since you last looked" would be untrue.

- **What it earned** is said under the titles, _+16 cogs and a free go_, added up where several closed. It is what the town
  [recorded](robot-town.md) for those goals (`town.paid`), so a goal it has not recorded yet says nothing until it has.
- **Closed is the ticket mirror's word**, read off a [retained run](http-api.md) (`retainedRuns`,
  `stale.tracker.state`), never the `issue_closed` world event, which no real provider produces
  ([world-model](world-model.md#world-events-the-activity-feed)). A retained run is by definition a goal
  the harness worked, so a ticket it only saw is never celebrated. A reopened goal is open in the
  tracker and is not either.
- **Done is the harness's own judgement**: a standing delivery, or a conclusion of `done`, and never one
  of `more_work`. The reason a tracker gives for a close is not read, so a goal judged done and then
  closed as not planned is still celebrated.
- **The last look is this browser's** (`localStorage`, `lubbdubb.needs.lastLook`): when the page was last
  in view, and which closed goals it knew of then. It is written before the note plays, so a reload
  does not replay it. The goals are kept as well as the time because the mirror is swept, and the
  verdict lands, after the close: on the time alone, a goal that closed a minute before a look and was
  read a minute after it would never be told. One that closed more than a day before the last look is
  not news. With no last look, the mark is set and nothing plays. A browser that refuses storage
  celebrates nothing, because it would do so on every reading.

**Nothing needs you.** When the last ask on the page goes, and the app errors under the line with it,
while the operator has the page in view, a light runs once along each goal's track as far as its train
has run and no further, one rocket does a lap of the card, and a note says _Nothing needs you._
`watchQueue` fires only after asks have stood in view for two seconds and then none has for two
seconds. A first load with nothing waiting, a hidden tab, a dropped link and leaving the page each start
the watch again, and an ask that arrives takes the note away. Afterwards the rail says _Nothing is
waiting on you._, as it does whenever the queue is empty.

The notes are a polite live region. They stand at the card's top right, or as near under it as covers
no stop and no agent (`clearTop`); at phone width, where the card is a scroll away, they stand at the foot
of the window. Everything else is hidden from assistive technology and takes no pointer. Under reduced
motion there is no ride, light, lap or confetti: the robot stands at the end of its track.

Neither is a score. Nothing is compared, there is no streak, and nothing is said
about an ask left waiting, for the reasons [pets](pets.md#what-it-is-not) gives: answering nothing today
is often the right decision.

### The trophy shelf

Only while there is no [town](robot-town.md). With one, the town shows every finished goal, so a postcard that opens it
stands in the shelf's place (`web/src/town/TownPostcard.tsx`), and none does before the first goal is finished.

Under the line, each goal closed in the last thirty days has a trophy on a shelf
(`web/src/console/trophyShelf.tsx`, `web/src/view/trophies.ts`), oldest first. They are the goals a
celebration would play for (`closedGoals`), so the shelf and the party cannot disagree. With none, there is no
shelf.

- **Its size is how many parts the plan had**, retired ones left out: a medal for a single pull request, a
  silver cup for two or three parts, a gold one from four.
- Pointing at one, or reaching it with the keyboard, says its number, title, day closed and parts in the
  shelf's heading; pressing it opens the goal.
- **When a goal is celebrated**, its trophy flies from where the robot finished down to its place. With
  reduced motion it is just there.
- **Closed when** is the tracker's last change to the ticket, as it is for the celebration, so a closed
  ticket edited later moves along the shelf.
- It is a rolling thirty days and not a calendar month, which would empty the shelf on the first. It says how many closed
  and nothing about how many should have.

## Scope

What is sent to the listening chat comes from the cockpit's Claude buttons
([the Claude button](#the-claude-button), [every Claude button](#every-claude-button)) and from
[sending by itself](#sending-by-itself), which the operator turns on. Nothing else calls
`POST /api/listen/send`.

## The listen loop across a restart

The listener and auto-send's memory are kept in SQLite, in `listen_memory` (`src/store/listen.ts`):
one JSON row per holder, `listener` and `autoSend`, written whole whenever it changes and read back
once when the system is built.

- **The queue and the sent list** are restored. An item sent before the restart and not yet taken is
  handed to the next `ask_wait`, and the sent strip keeps its entries and their `sentAt`, still pruned
  on read ([the wait](#the-wait)).
- **The open waiter and the item being worked are not.** A wait cannot outlive the process holding it;
  the skill answers the error by waiting again, and that wait clears the item being worked anyway. So
  a restart reads `off` until the chat calls again, and a chat closed while `busy` does not read
  `busy` for ever. The worked item stays in `sent`, so sending it again after a restart is not a
  duplicate — the same rule as when the chat has moved off it.
- **Auto-send's memory** is restored with its `primed` flag. Once primed, a restart neither sends again
  what it sent nor skips what became ready while the harness was down: the first pass after the restart
  sends it. A boot with no memory yet, and switching the keys on, only learn
  ([sending by itself](#sending-by-itself)); switching both keys off clears the memory.

A stored row that does not parse is read as no memory, and each entry that does not parse is dropped,
so a bad row costs what it held and never the boot.

## Keys

`useNeedsKeys` (`web/src/console/needsKeys.ts`) listens while the page is open.

- ← or K steps to the previous ask, → or J to the next, wrapping as Previous and Next do; the two
  buttons show their key.
- O folds or opens the ask in front.
- Esc closes the modal.
- A key with Ctrl, Alt or Meta held, or pressed in a field, an editable region or a native `<dialog>`,
  is left alone, and so is any key while another layer (`Modal`) is open. A press inside the step
  modal itself still steps and closes: clicking one of its controls must not take the keys away. ↑ and
  ↓ still scroll.
- No key answers an ask. Merging, approving and sending to Claude stay presses on the ask's own
  controls, so a stray key can never act on the operator's behalf.

## Where the page is

The page's picks are on `Place` (`web/src/cockpit/place.ts`), never component state: the open ask
is `?nask=` (absent, none is open), its fold `?nfold=1` (which holds only while that ask
is in front, so a fold never carries over to the next), and the goals the operator
opened or folded on the line `?nopen=` and `?nshut=`, as comma-separated goal refs and owner fold keys
(`module:<name>`, `feature:<module>:<n>`). Picking an ask
opens it.

## In chat

`/lubbdubb:next` and `/lubbdubb:listen` put an ask to the operator as a **plain-markdown card, never a
widget**: a rendered widget is slow to draw, holds up the loop on every ask, and comes out differently
each time, so an operator clearing ten asks would read ten layouts. The markdown card is fixed — kind and urgency,
the title, one line of goal and links, the question and a few facts where they came back, then
Claude's view as a quoted line of its own — and is spelt out in the `next` skill's step 4. `card` on
`ask_next` carries the data ([tool-channel](tool-channel.md#the-card)), and the rest of its rules hold
here: no position, every ticket and pull request a link, Claude's view set apart and never the
harness's. The rule is the card's, not the conversation's: past the card, a session or fork may draw a
widget when it helps explain something or the operator asks for one.

## The demo

`npm run demo` cuts the fixture world's queue down to thirteen asks — three on #368 and two each on
#376 and #388, so stops stack on a train — and adds a reviewer ask for #411, puts its merge ask on the part
whose pull request it names, sends three more agents out — on another part, reviewing a part's pull request and testing #395 — and moves
#396's pull request onto a person's branch (`scripts/demoWorld.ts`). It also gives the fixture's agents the
origins of the work they are on, ages two of their asks past one hour and past four, raises the cap to twelve so four are on the bench, snoozes #359 and opens a
watch window on #364 with one of its two checks unread, beside the delivered #398, whose watch is clean so far. A builder on #345 has died, #384 is being planned, and six more goals have closed
this month. So the page opens on a tree with a signal and a worker on its branches, a goal the harness
only watches, two lighthouses, a ghost, rain on #390, and [robots](#robots) in every job and mood.
Its town is on and a year old, where the hosted demo has none ([development](development.md#the-hosted-demo)), so those robots are its crew and a postcard stands where the trophy shelf would.
