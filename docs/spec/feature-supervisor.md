---
summary: 'One supervisor per feature: its requirements, questions, story changes'
area: fleet turns
owns:
  - src/supervisor/feature/**
  - src/supervisor/bossNotes.ts
  - src/store/featureSupervisors.ts
  - src/store/schema/featureSupervisors.ts
  - web/src/components/{featureSupervisorCard,bossNotes}.tsx
---

# The feature supervisor

A goal's supervisor ([supervisor](supervisor.md)) owns one piece of work. Nothing owned what sits above a
goal: a feature's requirements and the reasoning behind them. So each goal started from its ticket
alone, two goals in one feature could drift apart, and anything new reached the operator instead of
whoever should own it.

**The feature supervisor** is one more supervisor per feature that has supervised goals under it.
It **owns** the feature: it makes sure what the feature is and why is right and current. Its
understanding is written where the team reads it, the feature's **ticket**, which is read fresh and
never copied ([the record and the notes](#the-record-and-the-notes)). Others depend on the ticket, so
the supervisor keeps it current by suggesting changes to it, and keeps as its **notes** only
what the ticket does not hold: what it is watching, changes it has suggested and not yet had
accepted, and the evidence behind them. Every goal under it is handed both on each wake. A goal's
question goes to it first, and only what it cannot answer reaches the operator. A shared inbox entry
on one of its stories reaches it as news. It may suggest a change to the feature or a story, as a
card; nothing changes in the tracker unless the operator accepts. It reviews each plan a goal under it
proposes before the operator is asked to approve it, sending back one that goes the wrong way, and judges each goal's whole once its every part
is done ([raised, not buried](#raised-not-buried)). It never dispatches work and never picks a goal's
move.

It was proposed as the _FeatureBoss_ ([proposals/bosses.md](../proposals/bosses.md)). The level
above it, a module's, is the module supervisor ([module-supervisor](module-supervisor.md)). The name in code, config and the cockpit is _feature
supervisor_; personas for the levels are for later.

### The senior

A goal is narrow by design, and behaves like a capable newcomer: it finds how the code does something
today and does the same, because from one ticket that is easy and looks sensible. Usually it is right. A
feature sometimes exists to go another way, and then following the pattern is the mistake, however many
places do it. The operator used to find that at the pull request.

The feature supervisor is the senior: it holds the problem, the customers, the outcome and the direction.
So it speaks **before** a goal is planned ([the brief](#the-brief)) and it can say **no** afterwards
([sending it back](#sending-it-back)). It is not given a checklist to compare a plan with: a checklist
finds only what somebody thought to write down, and judging the direction is what this level is for.

**Reuse is the default for every feature.** How far a feature departs from it is that feature's own, so it
is never a setting or a rule: the supervisor names the pattern being left behind in the brief, and where it
names none, reusing what is there stands.

## Invariants

- **A feature supervisor is a supervisor**: it is woken, renewed and recorded exactly as a goal's is ([supervisor](supervisor.md)), under the Feature work item's number, and budgeted by `supervisor.featureWakesPerHour`. → [§](#one-more-supervisor) · `test/featureSupervisor.test.ts`
- **It never dispatches and never picks a goal's move**: it is served the feature tools, which hold no `menu_pick`, `run_agent` or goal tool. → [§](#tools) · `test/featureSupervisor.test.ts`
- **It hears only its own kinds of news**; any other source's event for its number is dropped. → [§](#what-wakes-it) · `test/featureSupervisor.test.ts`
- **A goal's question reaches the operator unless its feature supervisor, or its feature's module supervisor, answers it**: passed on by the supervisor, at the end of the turn it was woken for, after `QUESTION_WAIT_MS`, or at once where the feature has no live supervisor. → [§](#questions) · `test/featureSupervisor.test.ts`
- **A goal holds at most three open cards and questions to its feature together.** → [§](#questions) · `test/featureSupervisor.test.ts`
- **The feature's ticket is the record of what the feature is and why; the notes never copy it.** A goal's wake carries the ticket, read from the world, beside the notes. → [§](#the-record-and-the-notes) · `test/featureSupervisor.test.ts`
- **A change to the feature's ticket wakes every live goal under it**, as a change to the notes does, and expires no hold. → [§](#the-record-and-the-notes) · `test/featureSupervisor.test.ts`
- **Nothing changes in the tracker unless the operator accepts**, and an accepted change is not written over a description or title that changed since it was suggested. → [§](#suggesting-a-change) · `test/featureSupervisor.test.ts`
- **A change may be to the feature's own ticket as well as a story, and to its title, description or acceptance criteria; a part the tracker cannot write is refused before it reaches the operator.** → [§](#suggesting-a-change) · `test/featureSupervisor.test.ts`
- **An inbox entry reaches it only once the operator shares it**, so nothing private ([inbox](inbox.md#private-until-shared)) reaches its notes and from there a goal or a worker. → [§](#inbox-entries) · `test/featureSupervisor.test.ts`
- **An operator's correction of a boss's notes is the supervisor's own write, and the supervisor hears it**: those below are told as for `notes_write`, and the boss is woken with `notes_corrected`. → [§](#correcting-the-notes) · `test/featureSupervisor.test.ts`
- **A doubt about the ticket is raised, never settled by the goal alone**: a plan declares where the ticket disagrees with what the planner found, and each declared conflict is a caveat ticked before approval. → [§](#the-plan) · `test/featureReviews.test.ts`
- **A plan is searched against the project's sources before the operator sees it**: where sources are shared, a review that lists no search is refused, and every search is on the ask with what it found. → [§](#the-plan) · `test/featureReviews.test.ts`
- **An unknown only a person can settle is a caveat ticked before approval, never an endorsement.** → [§](#the-plan) · `test/featureReviews.test.ts`
- **A goal newly placed under a feature is planned once its feature supervisor has briefed the planner, or half an hour later**; only a question the feature itself asked holds it longer. → [§](#the-brief) · `test/featureBrief.test.ts`
- **The planner is handed its feature's ticket, notes and brief**, appended to its prompt; so are its builders and reviewers, less the ticket. → [§](#the-brief) · `test/featureBrief.test.ts`
- **A plan going the wrong way is sent back to its planner before the operator sees it**, at most `SEND_BACKS_MAX` times; then the operator settles it, and the ask always says it was sent back and why. → [§](#sending-it-back) · `test/featureBrief.test.ts`
- **Reuse is the default; only the feature's supervisor says a pattern is being left behind.** → [§](#the-senior) · `test/featureBrief.test.ts`
- **A plan's approval ask waits on its live feature supervisor's review, for at most `REVIEW_WAIT_MS`**, in the rule itself, so a feature that never answers delays a plan by half an hour and never holds it. A plan whose goal is under no feature supervisor is not held at all. → [§](#the-plan) · `test/featureReviews.test.ts`
- **A review or check left open is passed on, never lost**: at the end of the turn it was woken for, after `REVIEW_WAIT_MS`, or at once where the feature has no live supervisor. → [§](#the-plan) · `test/featureReviews.test.ts`
- **A goal's whole is judged once, when its plan completes, and the judgement holds nothing back**: a miss is a card with the follow-up, and the goal is neither held open nor reopened. → [§](#the-whole) · `test/featureReviews.test.ts`
- **The builder and the fleet reviewer are told the declared conflicts, the feature's ruling, the goal's and the feature's notes and the module's conventions, appended to their prompt**, and a review's departures from them reach the feature. → [§](#building-to-the-ruling) · `test/featureReviews.test.ts`
- **Everything the operator decides on a goal under a live feature, or on one of its parts, reaches the feature supervisor as `goal_decision`**, by the harness, never by a goal's judgement that it was only local; a dismissal, or an answer the feature already hears, sends none. → [§](#decisions-travel-up) · `test/decisionsTravelUp.test.ts`
- **A decision travels up as far as the feature and stops there**: no module supervisor and no other feature is ever told of it. → [§](#decisions-travel-up) · `test/decisionsTravelUp.test.ts`
- **The feature supervisor decides who below it hears a decision**: its notes (every goal), `notify_goal` (one), or nothing; the harness tells no other goal by itself. → [§](#decisions-travel-up) · `test/decisionsTravelUp.test.ts`
- **A feature supervisor replans a goal from scratch only where nothing has started under its plan, at most once a day per plan and `supervisor.featureReplansPerDay` a day per feature**; the plan it draws is reviewed and approved like any other. → [§](#a-plan-the-code-has-moved-past) · `test/freshReplan.test.ts`
- **A plan the default branch has moved past is raised to its feature supervisor, never replanned by the harness alone**: one `plan_stale` per `supervisor.stalePlanMerges` merges since it was written. → [§](#a-plan-the-code-has-moved-past) · `test/freshReplan.test.ts`
- **Without `supervisor.featureExtension` the extension is not asked**: the feature is the item's parent Feature. → [§](#which-feature) · `test/featureSupervisor.test.ts`
- **With `supervisor.feature` off none is born**, and every question is a card at once. → [§](#configuration) · `test/featureSupervisor.test.ts`
- **A feature supervisor reaches a project source only through a tool listed in `sources.tools`**, under `--permission-mode dontAsk`, so any other tool on the project's servers is refused, not asked. A goal's supervisor and the fleet's get no project server. → [§](#sources) · `test/featureSources.test.ts`
- **The wake message says what it may read, and the privacy rule, only when sources are shared.** → [§](#sources) · `test/featureSources.test.ts`

## Which feature

`FeatureOf` (`src/supervisor/feature/featureOf.ts`) answers, for a work item, the number of the
Feature work item it belongs to, or none.

- **Built in**: the item's parent, where the parent's type is `Feature` (`parentFeature`).
- **From the project's extension**, with `supervisor.featureExtension: true`: the `featureOf` slot.
  Its input is `{ item: { number, title, type, labels, parent } }`, its answer
  `{ feature: <number> }` or `{ feature: null }`. A throw, a timeout (one minute) or a wrong-shaped
  answer is recorded through `errors.record` and reads as _unknown_, which leaves the item where it
  was last placed. Opted in with no loaded extension filling the slot, the harness refuses to start
  (`checkFeatureExtension`). The slot is in [extensions](extensions.md#the-slots), and the plugin's extension skill teaches it.

The answer is a Feature work item, so a project whose features are labels or folders answers with
the work item that stands for each.

`FeatureDesk` (`src/supervisor/feature/featureDesk.ts`) runs at the end of every cycle. For each live
goal supervisor it asks `FeatureOf` once, then again once its answer is an hour old, never twice at
once, and records the answer in `feature_goals`. The call is not awaited by the cycle. An answer that
names the goal itself is no feature.

## One more supervisor

A feature's supervisor is the `supervisors` row whose goal is the Feature's number, marked as a
feature's in `feature_supervisors`. A Feature is a container: it never has a goal supervisor of its
own ([moves](moves.md#pass-through)), so the number is free. A row already some goal's is never
marked.

- **Birth.** The first goal placed under the feature marks the row and enqueues `goal_joined`, which
  creates it with its `goal_opened` event ([supervisor](supervisor.md#events)). Each goal placed under it
  later is another `goal_joined`, once per placement. A brief already given stands
  when a goal leaves the feature and comes back.
- **Death.** As for any goal: the Feature's issue is closed and nothing is owed on it
  (`src/supervisor/retire.ts`). A goal placed under a retired feature has no feature supervisor.
- **Its feed rows** are written under the Feature's number, so they read as that issue's.

### What wakes it

| Kind                | Raised when                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal_joined`       | A supervised goal was placed under the feature; one with no plan waits for [its brief](#the-brief).                                                   |
| `goal_question`     | A goal's supervisor asked something ([questions](#questions)).                                                                                        |
| `inbox_shared`      | The operator shared an inbox entry on one of its stories ([inbox entries](#inbox-entries)).                                                           |
| `operator_answered` | Its card, a question it passed on, or a change it suggested was answered.                                                                             |
| `world`             | A `WorldEvent` concerns the Feature's own work item ([supervisor](supervisor.md#events)).                                                             |
| `timer`             | A timer it set came due.                                                                                                                              |
| `module_note`       | Its module supervisor changed its notes or told it something ([module-supervisor](module-supervisor.md#context-flows-down)).                          |
| `module_answered`   | Its module supervisor answered a question it passed up or asked ([module-supervisor](module-supervisor.md#questions)).                                |
| `source_changed`    | A signals refresh changed an entry for the feature, or for everyone ([signals](signals.md#who-it-wakes)).                                             |
| `count_tripped`     | A count tripped on one of its goals ([insights](insights.md#who-counts-and-who-judges)).                                                              |
| `check_ended`       | The fortnight after acting on a finding it filed is up ([insights](insights.md#after-you-act)).                                                       |
| `read_matched`      | A standing read it registered matched, or kept failing, or ended ([source-reads](source-reads.md#standing-reads)); also `read_failing`, `read_ended`. |
| `question_answered` | A question it asked with `question_ask` has its answer ([source-reads](source-reads.md#questions)).                                                   |
| `notes_corrected`   | The operator rewrote its notes from the cockpit ([correcting the notes](#correcting-the-notes)).                                                      |
| `plan_proposed`     | A goal under it proposed a plan, which waits on its review ([the plan](#the-plan)).                                                                   |
| `goal_built`        | Every part of a goal under it is done ([the whole](#the-whole)).                                                                                      |
| `review_departure`  | The fleet review of a goal's pull request found it departing from the plan, the ruling or the module ([§](#building-to-the-ruling)).                  |
| `goal_decision`     | The operator decided something on a goal under it, or on one of its parts ([decisions travel up](#decisions-travel-up)).                              |
| `plan_stale`        | The default branch moved on under a plan of one of its goals that nothing has started on ([§](#a-plan-the-code-has-moved-past)).                      |

`FEATURE_EVENT_KINDS` (`src/supervisor/feature/features.ts`) is that list; `SupervisorEvents.enqueue`
drops any other kind for a feature, so a worker on Feature-level work, which passes through
([moves](moves.md#pass-through)), wakes no one.

## The wake

`SupervisorDesk` wakes it as any supervisor. Its message (`renderFeatureWakeMessage`,
`src/supervisor/feature/featureWake.ts`) is: the feature (title, state, the first 4,000
characters of its description), its live goals, each with its plan's status and, once released, who released it and when
(`goalPlanState`, [planning](planning.md#a-release-is-news)), the events, the questions put to it, its own open cards, its timers and
its notes, then, where its feature is in a live module, **Your module** ([context from above](#context-from-above)),
then a closing line on how to choose. There is no menu. Its prompt is the `PromptId`
`feature-supervisor` (`src/dispatcher/supervisorPrompts.ts`, sample in
`docs/prompt-templates/feature-supervisor.md`), operator-overridable like every other, with the one
placeholder `{skill}`. Its turn is launched as a goal's is, with the feature tool names allowed and,
where the operator shares any, the project's sources ([sources](#sources)).

## Context flows down

### The record and the notes

The feature supervisor owns the feature, and the feature's ticket in the tracker is where that
ownership is written down: the **record** of what the feature is and why. Owning it is keeping the
ticket right, not keeping the truth in its own notes. The team works from the ticket, depends on it
and may edit it too, so it is read fresh from the world on every wake,
never copied, and never written except through a change the operator accepts
([suggesting a change](#suggesting-a-change)). A module's document is the same for a module
([module-supervisor](module-supervisor.md#context-flows-down)).

The **notes**, at most 4,000 characters, hold only what the record does not:

- what the feature supervisor is watching, and what it has raised;
- a change it has suggested and not yet had accepted, so its goals work to it meanwhile;
- the evidence behind its view: what it read, where, the query or read it used and the record's
  reference, so a conclusion can be reproduced ([source-reads](source-reads.md#the-record)).

What the operator answers is kept here until the ticket carries it: a question's answer goes into the
notes, and where it belongs on a story's ticket, `suggest_change` puts it there
([supervisor](supervisor.md#keeping-what-the-operator-said)).

The notes never restate the ticket. A second copy drifts: the supervisor learns something and the
ticket lags, or someone on the team edits the ticket and the notes lag.

A goal's wake message carries, under **Your feature: #N** (`renderWakeMessage`,
`src/supervisor/wakeMessage.ts`), **The ticket** — the feature's title and description as the world
baseline reads them, the description cut at 3,000 characters — then **Its supervisor's notes**, on
every wake of a goal placed under a live feature supervisor. A Feature not in the current reading says
so in the ticket's place. A goal works from the
feature's ticket and its own; it does not second-guess them, and what it cannot settle from them it
asks up ([questions](#questions)). A goal that has to ask why its work exists is a gap, recorded
once its question is passed on to the operator ([insights](insights.md#gaps)).

When `notes_write` changes the notes, or a `world` event says the feature's ticket changed, every live
goal under the feature is enqueued a `feature_note`, and its live module supervisor a
`feature_changed` (`tellFeatureChanged`, `src/supervisor/bossNotes.ts`). A write that leaves the notes
as they were wakes no one.

The ticket changed is an `issue_edited` world event: a world read sees an issue's title or
description differ from the last reading (`diffWorlds`, `src/world/worldDiff.ts`), a kind beyond
those the [world model](world-model.md) lists. Labels, state and relations do not count. It reaches
the feature supervisor as any `world` event; `src/supervisor/sources.ts` then tells the goals and the
module, each keyed `world:<event id>:goal:<n>` or `world:<event id>:module`, so a replayed batch tells
no one twice. A goal's own ticket edited wakes its supervisor with `world` as any event on its issue.
An edit is not a signal: `listWorldEventsSince`, which every hold that lapses on news of its ref
reads ([dispatch](dispatch.md)), leaves it out, so editing a ticket never lifts a rejection
or a delivery hold.

### Context from above

Where the feature is in a module with a live supervisor ([module-supervisor](module-supervisor.md)), its wake
message carries, under **Your module: <name>**, the module document's path in the repository and the
module supervisor's notes, and `feature_read` returns them as `module`. A change to the module's notes
wakes it with a `module_note`.

## Questions

A goal placed under a live feature supervisor that calls `ask_operator`
(`src/supervisor/tools/askOperator.ts`) raises no card. Its question is stored in
`feature_questions` and a `goal_question` event goes to the feature. The goal's feed reads
`question to feature #N: …`, and its wake message lists the question under what is waiting, as it
lists its cards. Open cards and open questions count together toward the goal's three
(`cardLimitRefusal`, `src/supervisor/cards.ts`). A question that only chases an ask already open on
the goal is refused before it is stored, and a feature's own question to its module the same way
([reaching-the-operator](reaching-the-operator.md#no-chasing)).

A goal marks a question `operator_only` when only the operator can settle it: whose some work is,
what happens to it, a decision no record holds. Such a question still goes to the feature first, so
it can add what it knows, but the feature cannot answer it: `answer_question` refuses it, the
feature's wake message says it must be passed on, and passing it on (by the feature, at the end of
its turn or by the wait) goes straight to the operator, never to a module.

The feature settles it one of two ways:

- **`answer_question`** — a `feature_answered` event for the goal, with the answer and what it rests on
  ([guidance](guidance.md#the-basis)). Only what the
  feature knows settles a question: an answer that is only "wait", because the feature does not know
  whose the work is or what should happen to it, is a `forward_question`.
- **`forward_question`** — where the feature is in a live module, the question goes up to the module
  supervisor instead ([module-supervisor](module-supervisor.md#questions)), which answers it or passes it on;
  otherwise a card on the goal, exactly as the goal's own `ask_operator` would have raised
  (`forwardQuestion`): its `originRef` is the goal's, its mark is `{ goal, kind: 'card' }`, it
  carries the options, the recommendation and why, and the feature's note is added to the prompt. Its
  context also carries `feature`, so when it is answered or dismissed the feature hears it too, as
  `operator_answered` ([reaching-the-operator](reaching-the-operator.md#the-answer)).

A question is never lost. One left open is passed on the same way (`passOnQuestion`,
`src/supervisor/module/questions.ts`), up to a live module first:

- at the end of a successful feature wake that carried it, with the reason _its turn ended without
  an answer_ (`forwardUnhandled`);
- by `FeatureDesk` once it is `QUESTION_WAIT_MS` (30 minutes) old, which covers a feature over its
  budget or failing to wake;
- by `FeatureDesk` at once, to the operator, where the feature has no live supervisor, or feature
  supervisors are off.

An agent's question, and a goal it concluded blocked, reach the feature the same way and are settled with
the same two tools ([guidance](guidance.md#an-agents-question)).

The feature's own `ask_operator` goes to its live module supervisor first too, and is a card only
where it has none ([module-supervisor](module-supervisor.md#questions)).

`open_conversation` is not routed: something to talk through reaches the operator as before.

A question that reaches the operator carries a **gap** — what was missing, as a label from a short
list and one line ([insights](insights.md#gaps)). `forward_question` requires one (`gap: {label, line}`
or a proposed label); where the question goes up to the module, it travels with the question, and the
module's own replaces it. A question passed on with no judgement — the end of a turn, the wait, no
live supervisor — records the gap it was passed up with, else `other` with its first line.

## Decisions travel up

A goal is short and contained; a feature is not. Goal #1 meets a timezone problem and the operator
settles it with goal #1; goal #2 under the same feature never hears, or hears nothing and fixes the
same thing another way. A decision belongs to its **owner**, and above a goal the owner is the
feature. So everything the operator decides on a goal is sent up to the feature, and the feature —
which sees every goal under it — decides who else needs it. The feature is the top: a module holds
the product's direction, already decided, and is never moved by a decision made inside one feature;
nothing crosses into another feature either.

**The harness sends it, every time.** `relayDecision` (`src/supervisor/answers.ts`) runs beside
`wireOperatorAnswers` ([reaching-the-operator](reaching-the-operator.md#the-answer)): each
`operator_answered` event it writes for a goal that carries the operator's words — a card or a
worker's ask answered (`response`), a note on the goal (`text`), a verdict with a note (`note`) — is
also enqueued for the goal's live feature supervisor (`liveFeatureOf`) as **`goal_decision`**:

- summary `#<goal>: <the goal's summary>`, or `#<goal> part <slug>: …` where the ask's origin is one of
  the goal's parts (`issue:<n>:part:<slug>`);
- payload `{ goal, part, from, text }` — `from` the kind of the event it came from (`card`, `ask`,
  `note`, `outcome`, …), `text` the operator's words;
- keyed by the goal's own dedupe key with `:decision`, so a replay tells the feature once.

None is sent for a dismissal (no words), for a goal with no live feature supervisor, for an event
written for the feature itself, or where the feature already hears the answer — a question it passed
on, whose card carries `feature` ([questions](#questions)). Nothing is sent to a module: `goal_decision`
is not among a module's kinds and nothing forwards it.

It is not the goal's to decide whether a decision is only local. That judgement is exactly where it
would go wrong, and it is the arrangement, not an agent's account, that is trusted
([mission](../mission.md)).

**The feature decides who hears it.** A wake that carries a `goal_decision` is appended **Decide who
else needs this** (`decisionLines`, `src/supervisor/feature/featureWake.ts`) after **Keep what the
operator told you** ([supervisor](supervisor.md#keeping-what-the-operator-said)), which a
`goal_decision` triggers as `operator_answered` does. It names the three answers:

- **Feature-wide** — write it into the notes with `notes_write`, saying which goal it came from and
  that it is the operator's word. Every live goal is woken with `feature_note`, and every part's
  builder and reviewer is told the notes ([building to the ruling](#building-to-the-ruling)). Where it
  belongs on a ticket, `suggest_change` as well.
- **Some goals** — `notify_goal` each one it bears on.
- **Only that goal** — nothing, with `hold` saying so.

Appended to the message, never a placeholder, so a prompt override cannot drop it.

**Within a goal** the same rule is one level down: a decision on a part reaches the goal's supervisor
already, as `operator_answered` carrying `part` ([reaching-the-operator](reaching-the-operator.md#the-answer)),
and the goal's notes are told to every part's builder ([building to the ruling](#building-to-the-ruling)),
so what the goal's supervisor keeps there reaches its other parts. A part already running hears neither
until its next dispatch — not yet built.

## Inbox entries

An entry the inbox writes into a discussion file is private until the operator shares it
([inbox](inbox.md#private-until-shared)). When it is shared (`DiscussionFiles.share`, which tells its
`onShared` listeners), `wireFeatureInbox` (`src/supervisor/feature/featureInbox.ts`) finds the
feature of the entry's number — the number itself where it is a feature, else where its goal was
placed, else `FeatureOf` on the world's issue — and enqueues `inbox_shared` with the entry's kind,
heading and body, keyed by number and entry id. Nothing is enqueued for a feature with no live
supervisor; an entry does not give birth to one.

A private entry never reaches it, so nothing private can reach its notes and from them a goal or a
worker. Sharing by editing the entry's author in the file, rather than the cockpit's **Share with
agents**, tells no one.

## Raised, not buried

A goal works from its ticket, and the ticket can be wrong. An agent that sees the ticket disagree with
the code, the module's document, the feature's notes or a source can bury the doubt two ways: follow
the ticket against what it found, or override the record nobody asked it to override. Telling it not
to in a prompt is the agent's account; what follows is the arrangement. A doubt goes up, the owner
rules, and the goal works to the ruling. The ruling is over _what is right_; the feature supervisor
still never dispatches, picks a move or writes the tracker.

It costs one feature wake per plan and one per goal, never one per push or comment.

### The brief

**It is asked for.** When a goal is placed under a feature and has no plan, `askForBrief`
(`src/supervisor/feature/briefs.ts`) writes a `due` row in `feature_briefs`, and the `goal_joined` that
follows wakes the feature with **Goals to brief**: each goal's ticket, and what to say. It costs no wake of
its own. `brief_goal { goal, brief, leaveBehind?, reason }` gives it: what the goal is really for and for whom,
the direction it has to fit, and in `leaveBehind`, only where the feature means it, the existing way of doing
it that must not be copied and what to do instead. What it is not sure of it asks rather than guesses.
Direction that holds for every goal belongs on the feature's ticket, so it is a `suggest_change` as well.

**The planner waits for it.** Rule `issue-plan` holds the goal as `briefing` (`briefHoldFor`) while the brief
is `due` and younger than `REVIEW_WAIT_MS`. A feature that never answers delays a goal by half an hour and
never holds it, and an operator's push lifts it ([dispatch](dispatch.md#pushing-one-item-through)).

**It may wait on an answer.** `brief_goal { goal, waitsOn }` names the card or module question the feature has
just asked: the goal is `waiting`, and is not planned until that is answered, however long it takes. It is the
operator's own open card, so the wait is in front of them. A question its module passed on is followed to the card
it became. Once it is answered `settleBriefs` makes the brief `due` again with a fresh half hour and wakes the feature with
another `goal_joined`, and until that has run the hold stays, so no planner slips in between the answer and the brief.

**Who reads it.** `alignmentNoteFor` with the audience `plan` is appended to `issue-plan` and `issue-replan`:
the feature's ticket (cut at 3,000 characters), the brief, the feature's notes and the module's. The goal's
supervisor is shown it under **Your feature**, by a `feature_note` held for its next wake. The builders and
the fleet reviewer read it too ([building to the ruling](#building-to-the-ruling)): a plan can say _reuse the shared
bar_ and its builder still follow the page next door.

**Never lost.** A turn told of the goal that ends without a brief (`passOnUnbriefed`), one left past the half
hour, and one whose feature supervisor is gone are `passed`, with a feed row saying why, and the goal is
planned. A goal placed only after its planner went out has no brief; the review still reads its plan.

### The plan

**The planner declares.** The plan document takes `conflicts` (`src/plans/planDocument.ts`, and
`plan_submit`, `plan_correct` and the desktop plan tools): where the ticket disagrees with what the
planner found, with what each says and where. The `issue-plan` prompt is told so by `conflictsNote`
(`src/plans/featureReview.ts`), appended, never interpolated. Leaving it out claims there is none, and
that claim is what the review checks. The same note tells it to put what the plan depends on that
nothing it read settles — a customer's real need, a decision, a constraint nobody wrote down — in
`openQuestions`, which the review searches for. It is stored on `plans.conflicts`, and a non-empty one is the
plan caveat `conflicts` ([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)),
ticked before an accept.

**The ask waits on the review.** A plan ingested as `awaiting_approval` whose goal is placed under a
feature with an unretired supervisor is marked `due` on `plans.feature_review` (`{status, feature,
note, at}`); any other plan is left unmarked and is asked about as before. Rule `plan-approval` raises no ask while the
review is `due` or `pending` and younger than `REVIEW_WAIT_MS` (30 minutes, `reviewHolds`), so a
feature that never answers delays a plan and never holds it, desk or no desk. At the end of each cycle
`FeatureDesk` (`startFeatureReviews`, `src/supervisor/feature/featureReviews.ts`) puts each `due` plan
to its goal's live feature supervisor as `pending` with a `plan_proposed` event, or settles it `none`
where there is none, or feature supervisors are off. A replan is `due` again.

**The feature searches.** A goal's planner works from the ticket, which may not hold what customers
asked for: a month-old support ticket asking for the very thing the goal builds is in a source, not the
ticket. So before it rules, the feature supervisor searches the project's sources it may read
([sources](#sources)) for what bears on the plan — requests old and new, live bugs, usage, company
goals — and for each open question the planner named. The wake shows the open questions beside the
conflicts and says where each finding goes:

- a request or need the ticket lacks is a `suggest_change` naming its record ([§](#suggesting-a-change));
- a question a source could answer later is a `question_ask` ([source-reads](source-reads.md#questions));
- one only a person can settle is an **unknown** on the review, below.

It costs no wake of its own: the search runs inside the review's.

**The feature rules.** The wake lists each plan waiting on it under **Plans to review**: why this
shape, the approach, the declared conflicts, the open questions, the [card](planning.md#what-the-operator-is-shown)
and the parts with what each builds on, and what to
[check the card for](planning.md#the-supervisors-check-the-card). `review_plan { goal,
verdict, note, undeclared?, searched?, unknowns?, reason }` settles it:

- `send_back` — `sent_back`; the plan is written again before the operator sees it ([§](#sending-it-back)).
- `endorse` — `endorsed`; the ask carries a line saying so (`featureReviewNote`).
- `concerns` — `concerns`; the note is the caveat `feature-review`, ticked before an accept.
- `undeclared { label, line }` — a conflict the plan should have declared and did not: a buried
  doubt. It is added to the note, recorded as a `send_back` use (`misread` or `convention`) on the
  subject `plan:<id>` ([insights](insights.md)), and refuses `endorse`.
- `searched [{ source, query, found }]` — each search it ran, at most ten, with what it found or
  "nothing", so it can be run again. Where sources are shared (`sourcesFor('feature', …)`), a review
  with none is refused; where none are, it may be empty. Each is added to the note under `Searched:`,
  so the operator sees what was looked for on the ask.
- `unknowns` — what the plan depends on that neither it nor any source settles. It is added to the
  note as `Unknown, for a person to settle:` and refuses `endorse`, so it is on the `feature-review`
  caveat, ticked before an accept.

The note is the ruling on each declared conflict, and the goal hears it as a `feature_note`. A
standing ruling belongs in the notes as well, and a wrong ticket in `suggest_change`: the ruling binds
the goal until the operator accepts or declines the change it implies.

**Never lost.** A review the feature's turn ended without settling, one older than `REVIEW_WAIT_MS`,
and one whose feature supervisor is gone are settled `passed` (`passOnUnreviewed`,
`passOnStaleReviews`), and the ask goes out saying it was not reviewed and why. On a plan with a
[card](planning.md#what-the-operator-is-shown), drawn in place of that prose, it is the note
`feature-unreviewed`. The operator still
approves every plan.

### A plan the code has moved past

A plan written today and started next month was written against code that has since changed. An
operator keeping the work in flight small leaves plans waiting on purpose, and when they come to one it
should still be right. Amending it — the ordinary Replan — shows the planner the old plan, and a planner
shown a plan tweaks it, carrying its stale assumptions forward. So the feature owns this: it is told
when the code has moved under a plan nobody has started, and it may send it back to be **planned from
scratch** ([planning](planning.md#replanning-from-scratch)).

**It is told.** At the end of each cycle `flagStalePlans` (`src/supervisor/feature/stalePlans.ts`)
counts, for each `awaiting_approval` or `active` plan of a goal under a live feature supervisor that
`freshReplanRefusal` allows, the pull requests merged into `defaultBranch` since the plan was last
written (its latest revision) — read off the world's closed-pull-request window
([world-model](world-model.md)), so a merge older than the window is not counted. Each multiple of
`supervisor.stalePlanMerges` raises one `plan_stale`, listing the merges, deduplicated on the plan, its
revision and the multiple: told at five merges, again at ten, and never twice for the same reading.
A fresh plan is a new revision, so the count starts again. `0` never tells it.

**It decides.** Old is not wrong. The supervisor reads what merged — with `read_try`, the feature's
notes and its sources — and holds where the plan still stands. Where it does not, `replan_goal { goal,
why, reason }` sends it back from scratch, and `why` is what the planner is told changed. Each one
spends a planner, so it is bounded twice: once a day per plan (`FRESH_REPLAN_COOLDOWN_MS`), and
`supervisor.featureReplansPerDay` a day per feature (`featureReplanLimit`). It is refused for a goal not
under this feature, a goal with no plan, and anything `freshReplanRefusal` refuses — above all a plan
with a part started, where Replan amends around the work instead.

**It does not approve.** The new plan comes back as `plan_proposed` for the feature's review and goes
to the operator for approval like any other; a replan from scratch withdraws the old plan's approval
ask, so nothing is approved that nobody read. The harness never replans on a count alone: the count
wakes the owner, and the owner decides.

### Building to the ruling

`alignmentNoteFor` (`src/supervisor/feature/alignment.ts`) is appended to the `plan-part` prompt
and to the `pr-review` prompt of a pull request whose issue is the goal: the conflicts the plan
declared, the feature's ruling, its [brief](#the-brief) for the goal, **the goal's own supervisor's notes**, the feature's notes and the
module's document and notes, each where there is one, and nothing at all where there is none. The
goal's notes are told whether or not the goal is under a feature: they are how a decision made on one
part reaches the others ([decisions travel up](#decisions-travel-up)); the review's prompt then carries the signal entries on
the feature and its module ([signals](signals.md#who-reads-them-at-review)). The builder is told to build to them and to `escalate`
a disagreement it finds, which reaches the feature before the operator ([guidance](guidance.md#an-agents-question)).
The reviewer is told to list each place the diff departs from them without saying why in
`departures` on `review_report`: each is also a finding (`Departs from the plan: …`), so a departure
cannot be a `clear` verdict, and it is kept on `pr_reviews.departures`. `FeatureDesk`
(`relayDepartures`) tells the goal's live feature supervisor of a review with departures from the last
day as `review_departure`, once per review. The review is still one round
([pull-requests](pull-requests.md#one-round-and-what-that-decides)).

### The whole

Each part is reviewed alone, so the parts can each pass and the whole still miss. When a plan's
status reaches `complete`, `FeatureDesk` puts it to the goal's live feature supervisor as `pending` on
`plans.feature_check` with a `goal_built` event, or settles it `none`. The wake lists it under **Goals
built, to check**: how the plan said it would be known to work, and each part with its pull request
and outcome. `judge_goal { goal, aligned, note, followUp?, gap?, reason }` settles it:

- aligned — `aligned`, recorded.
- not aligned — `misaligned`, and a card on the feature: what the whole misses and the follow-up it
  would file, with **File the follow-up** and **Leave it as built**. A miss needs `followUp`, and the
  card records the gap ([insights](insights.md#gaps)). It counts toward the feature's three cards.

A merge releases, so nothing here holds a release or reopens the goal: the check runs as soon as the
whole exists, and a miss is put right by a follow-up the operator decides on. It sits beside the
proof plan ([post-merge](post-merge.md)), which asks whether the change works; this asks whether it is what
the feature meant. A check is passed on unjudged as a review is. Plans already complete when
`plans.feature_check` arrived are settled `none` on that boot (`settleChecksFromBeforeTheColumn`).

## Suggesting a change

`suggest_change { story, title?, description?, acceptanceCriteria?, source, reason }` puts a new
title, description or acceptance criteria, each given whole, for one of the feature's stories or the
feature's own ticket (`story` its own number) to the operator as one card. It is how the feature
supervisor keeps the record current: what it learns goes onto the ticket by a change a person
accepts, never into its notes in the ticket's place. The card is an `answer_question` escalation on
the ticket (`originRef` its root), marked `{ goal: <feature>, kind: 'story_change' }`, with the
options **Accept** and **Decline**, and the change — the ticket, its type, its description and title
as they read when suggested, the new parts, the source and the reason — in its context. It is
refused for a ticket that is neither the feature nor a story open in the world placed under it or
its child; when it names no part; when a part it names is one the tracker cannot write
(`canSetIssueField`), so a change that could never be made never costs the operator a tap; and when
every part named already reads that way. It counts toward the feature's three open cards.

Acceptance criteria are their own field only where the tracker keeps one: Azure DevOps
(`Microsoft.VSTS.Common.AcceptanceCriteria`). GitHub keeps them in the description, so there a
change to them is a change to the description, and `acceptanceCriteria` is refused saying so. The
world reads an Azure work item's acceptance criteria into its body
([integrations](integrations.md#where-a-work-items-body-lives)), so the body as suggested guards them
as it guards the description.

`wireStoryChanges` (`src/supervisor/feature/storyChanges.ts`) acts on an answer that starts with
_accept_. It writes nothing when the ticket's description or title in the world is no longer the one
the suggestion was made against, or when no tracker can write a part it names. Otherwise it writes
each part in turn — title, description, acceptance criteria — through `setIssueField` (`PATCH` the
issue's title or body on GitHub; on Azure DevOps `System.Title`, the field the item's type keeps its
body in, `workItemBodyField`, or the acceptance criteria field, `workItemField`) and posts a comment
saying which parts were changed at the operator's word, why, and the source. The feature hears the
outcome as `operator_answered` (`applied`, `not_applied` or `failed`, a failure naming the parts
already written), beside the card's own answer. A decline writes nothing. The write is not retried:
a restart between the accept and the write loses it, and the feature can suggest it again. A card
raised before titles could be changed carries no title as suggested and is checked on its
description alone.

The description is written in the tracker's own format; on Azure DevOps that is HTML, as the world
reads it.

## Tools

`toolsFor` (`src/supervisor/tools.ts`) serves a feature's supervisor `buildFeatureTools`
(`src/supervisor/feature/featureTools.ts`).

| Tool               | Does                                                                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature_read`     | The feature, its stories, its goals with their supervisors' notes, its open questions.                                                                                                                     |
| `answer_question`  | Answers a goal's question, or one of its agents', with its basis ([questions](#questions)).                                                                                                                |
| `forward_question` | Passes a goal's question to its module, or to the operator as the goal's card, with its gap.                                                                                                               |
| `notify_goal`      | A `feature_note` for one live goal under the feature; the goal decides.                                                                                                                                    |
| `suggest_change`   | A card suggesting a new title, description or acceptance criteria for a story or the feature's own ticket ([§](#suggesting-a-change)).                                                                     |
| `brief_goal`       | Tells a goal's planner what it is for and where the feature is heading, or has it wait on a question ([the brief](#the-brief)).                                                                            |
| `review_plan`      | Endorses a goal's plan, sends it back to be planned again, or raises concerns the operator ticks, ruling on its conflicts and listing the sources it searched ([the plan](#the-plan)).                     |
| `judge_goal`       | Judges a goal's whole once its every part is done; a miss is a card with a follow-up ([the whole](#the-whole)).                                                                                            |
| `replan_goal`      | Sends a goal's unstarted plan back to be planned from scratch, within its limits ([§](#a-plan-the-code-has-moved-past)).                                                                                   |
| `ask_operator`     | Asks its module, or raises a card, about the feature itself ([module-supervisor](module-supervisor.md#questions)).                                                                                         |
| `card_withdraw`    | Takes down a card of its own that no longer needs an answer ([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)).                                                                        |
| `timer_set`        | Wake me later ([post-merge](post-merge.md#timers)).                                                                                                                                                        |
| `notes_write`      | Replaces its notes (never a copy of the ticket) and tells its goals ([context](#the-record-and-the-notes)).                                                                                                |
| `case_write`       | Replaces its case for the ranking ([priorities](priorities.md#the-owners-case)).                                                                                                                           |
| `finding_write`    | Judges a tripped count on one of its goals, or writes a line on an ended check it filed ([insights](insights.md#who-counts-and-who-judges)).                                                               |
| `explain_step_in`  | Says why the operator had to step in and what was done about it ([step-ins](step-ins.md#the-cause)).                                                                                                       |
| `read_try`         | Runs a script, a query or a discussion read now, guarded and recorded ([source-reads](source-reads.md#read-now)).                                                                                          |
| `question_ask`     | Asks a fixed question of what a read finds, answered later ([source-reads](source-reads.md#questions)).                                                                                                    |
| `script_write`     | Saves a script to this harness's library ([source-reads](source-reads.md#scripts)).                                                                                                                        |
| `read_register`    | A standing read the harness runs; `read_change`, `read_stop` ([source-reads](source-reads.md#standing-reads)); a goal may hand it one once signed off ([source-reads](source-reads.md#handing-a-read-up)). |
| `hold`             | Decides to do nothing now.                                                                                                                                                                                 |

Like `notify_supervisor` ([fleet-supervisor](fleet-supervisor.md#tools)), `notify_goal`, `answer_question`,
`forward_question`, `review_plan` and `judge_goal` name a goal without acting on it: each writes an event or a card, refused for a
goal or question not under its own feature, and the goal's supervisor decides on its own turn.

Beside these, its turn may call the project's tools listed in `sources.tools`, and only those
([sources](#sources)). The MCP allowlist stays for a one-off query; a read the harness can run again —
a script or a query on an environment source — goes through `read_try` ([source-reads](source-reads.md)).

### Sending it back

A concern is a tick on the operator's card, and people tick. So where a plan goes the wrong way and the supervisor
knows the right one, it does not leave it for them to spot: `review_plan` with `send_back`, whose `note` says what is
wrong with the direction, why, and what to do instead. `concerns` is for what only the operator can settle.

`sendPlanBack` (`src/plans/planApproval.ts`) does what the operator's refusal does: unstarted parts are retired, work in
flight is kept, the plan goes to `planning` and any ask is withdrawn. It also starts the planner's attempts again, because
the last one wrote a plan and is not a failure to count toward the cap ([dispatch](dispatch.md#the-re-dispatch-cooldown)).
The next planner's prompt is appended every note (`sentBackNote`), and told how to disagree: what the code makes wrong or
impossible goes in `conflicts`, which the supervisor and the operator both read. The new plan is reviewed again.

**Twice, then the operator.** After `SEND_BACKS_MAX` (2) it is refused, so two agents cannot argue without end: the supervisor
endorses, or says `concerns` and the operator settles it with both sides on the card. The count is `plans.feature_sent_back`,
which `setPlanStatus` clears whenever anyone else sends the plan to `planning`: the operator's word starts it again, and
the feature's own `replan_goal` does not. `unknowns` are refused with `send_back`, since no planner can settle them. The
supervisor is told never to send back what the operator has decided; nothing enforces that.

**The operator is told.** The ask carries the note `feature-sent-back`, holding nothing: how often, and what was wrong. They still
approve every plan.

## Sources

A feature supervisor queries the project's sources itself, while it is awake, so it can keep the
feature's requirements from what customers, usage and company goals say, and name the record on a
card. The signals' summaries ([signals](signals.md)) are a headline per source; this is the source
itself.

- **The servers.** `sources.mcpConfig` names an MCP config file, relative to `repoRoot`. Its servers
  are loaded beside the supervisor's own channel: `--mcp-config` names both files, still with
  `--strict-mcp-config`. The signals turn reads the same file.
- **Read only, by allowlist.** `sources.tools` lists the MCP tools a feature supervisor may call,
  each `mcp__<server>__<tool>`. Exactly those are added to `--allowedTools`, and the turn runs under
  `--permission-mode dontAsk`, so any other tool on those servers is refused rather than asked. A
  server that can also write never writes through a feature supervisor. A skill cannot enforce this;
  config can.
- **Only the levels above a goal.** `sourcesFor` (`src/sources/sources.ts`) says which kind of
  supervisor queries sources: a feature's and a module's ([module-supervisor](module-supervisor.md#sources)) do;
  a goal's and the fleet's do not. A goal works from its feature's ticket and notes, and asks up.
- **Either key empty: none.** With no file or no listed tool, a feature's turn is launched exactly
  as before and its wake message says nothing of sources.
- **A broken file fails the turn.** A file that cannot be read, has no `mcpServers` object, or
  declares a server named `lubbdubb` (the channel's own) fails the feature's wake with why, as a
  failed wake ([supervisor](supervisor.md#the-wake)); a goal's wake is unaffected.

The feature wake message ends, before its closing line, with **Sources you may read**
(`renderFeatureWakeMessage`), only when sources are shared. It lists the tools, names the skill in
`signals.skill` (`lubbdubb-signals` by default) as where the project says what each source is and how
to narrow a query to one feature, and states the rules:

- Listing a tool is the operator sharing that source; no other tool on its server will run.
- It never copies a person's details — names, emails, contact details, the text of a private
  conversation — into its notes or a card.
- Its notes keep its own account of what it read, with a reference to the record, never the record.
- Every card and suggested change names the source and the record it read.

Where the wake carries a `source_changed` event, an **A source changed** section follows the events
(`sourceChangedLines`): the event's text is only the headline the signals turn kept, a cue; with
sources shared it says to query them for the rest before acting, and without, to weigh the headline as
it is ([signals](signals.md#who-it-wakes)).

The section is appended to the message, never a placeholder in the `feature-supervisor` prompt, so
an operator's override of the prompt cannot drop it.

A query runs inside the wake: it counts against `supervisor.featureWakesPerHour`, and the ten-minute
turn limit holds. A source that refuses or rate-limits a query is reported in the turn and not
retried by the harness.

## In the cockpit

The Orchestrator tab's supervisor tree ([feed](feed.md#the-orchestrator-tab)) puts each feature
under its module with its goals under it; opening a feature draws its card
(`FeatureSupervisorCard`, `web/src/components/featureSupervisorCard.tsx`): the feature, its notes
in full, wakes this hour against `featureWakesPerHour`, its goals as references, and each question
waiting on it, answerable there ([module-supervisor](module-supervisor.md#waiting-questions)). `SupervisorSection.features` carries them; `SupervisorSection.supervisors`
lists goals only. The demo cockpit's fixture world has one.

Whether the layer earns its keep is on Insights, under **What the feature layer adds**
([insights](insights.md#what-the-feature-layer-adds)): the questions it answered, the plans it
ruled on, the goals it checked once built, and the drift review found, against the week before.

### Correcting the notes

**Correct** under the notes (`BossNotes`, `web/src/components/bossNotes.tsx`) opens them for editing,
with a line for the reason. **Save** sends `PUT /api/supervisor/:key/notes` with `{ notes, reason? }`
(`src/server/routes/supervisor.ts`); the key is the Feature's number, or a module's negative key
([module-supervisor](module-supervisor.md#in-the-cockpit)). The write is the one `notes_write` makes
(`writeBossNotes`, `src/supervisor/bossNotes.ts`): the same 4,000-character limit (over it, a 400),
and notes that already read that way change nothing and wake no one. A key that is not a live feature
or module supervisor is a 404: a goal's notes are its own and are not corrected here.

A correction tells everyone below exactly as the supervisor's own write would, with the summary
saying the operator corrected them and why, and wakes the supervisor itself with `notes_corrected`,
which carries the notes as they were, the new ones and the reason, so it works from the correction
and does not write back what was removed. The feed records `notes corrected by the operator` under
the supervisor.

A suggested change is a card on Needs you under its ticket, naming the parts it changes, with **Accept** and **Decline** as its
one-tap answers. The card draws the change from its context, not its prompt: the why and the source,
then each part as a plain-text diff of how it reads now against how it would read, lines removed
struck through and lines added marked, long unchanged runs folded to a count (`ticketChangeOf`,
`web/src/components/ticketChange.ts`). HTML, entities and BB codes are stripped before the diff, so an
Azure DevOps description reads as words rather than markup; an Azure body composed of sections is split
back by its `<h3>` headings, so a new description is diffed against the old description alone and new
acceptance criteria against the old ones. The prompt keeps the raw text for the supervisor and the
history; only the card's drawing changes.

## Configuration

| Key                               | Default | Meaning                                                                                                       |
| --------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `supervisor.feature`              | `true`  | Whether features get supervisors. Off, none is born and every question is a card.                             |
| `supervisor.featureWakesPerHour`  | `6`     | Wakes one feature supervisor may have in any hour, in place of `wakesPerHour`.                                |
| `supervisor.featureReplansPerDay` | `2`     | Goals it may send back to be planned from scratch in any day; 0 never.                                        |
| `supervisor.stalePlanMerges`      | `5`     | Merges since an unstarted plan was written before it is told; 0 never ([§](#a-plan-the-code-has-moved-past)). |
| `supervisor.featureExtension`     | `false` | Ask the `featureOf` slot which feature an item belongs to.                                                    |
| `sources.mcpConfig`               | `""`    | Path, relative to `repoRoot`, of the MCP config naming the project's sources.                                 |
| `sources.tools`                   | `[]`    | The tools on those servers a feature or module supervisor may call ([sources](#sources)).                     |
| `sources.readsPerOwner`           | `10`    | Standing reads one supervisor may hold ([source-reads](source-reads.md#standing-reads)).                      |
| `sources.readsPerPulse`           | `20`    | Standing reads run in one pulse, oldest due first; the rest wait.                                             |
| `sources.minEveryMinutes`         | `15`    | The shortest cadence a standing read may have.                                                                |

`sources` is deep-merged across layers. `mcpConfig` is a string; each entry of `tools` is a single
MCP tool, `mcp__<server>__<tool>` with no wildcard, listed once and not on LubbDubb's own `lubbdubb`
server, or the harness refuses to start. Neither is a credential: the MCP config file holds whatever
its servers need, and is the project's.

Its wakes count toward `supervisor.fleetWakesPerHour` and `supervisor.maxWakes` with every other
supervisor's. Its model, effort and session renewal are the `supervisor.*` keys every supervisor
shares. Turned off, a feature supervisor already born keeps its row and history and hears nothing
more.
