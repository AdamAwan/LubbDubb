---
summary: "One supervisor per module: its conventions, its features' questions"
area: fleet turns
owns:
  - src/supervisor/module/**
  - src/store/moduleSupervisors.ts
  - src/store/schema/moduleSupervisors.ts
  - src/insights/moduleCounts.ts
  - src/supervisor/tools/questionAsk.ts
  - web/src/components/{moduleSupervisorCard,waitingQuestions}.tsx
---

# The module supervisor

A feature supervisor ([feature-supervisor](feature-supervisor.md)) owns one feature's requirements. Nothing owned
what sits above the features: a module's architecture and conventions. So architecture was decided
goal by goal, and two features in one module could drift apart with nobody placed to see it.

**The module supervisor** is one more supervisor per module that has a live feature supervisor in it.
Its source is the module's document in the product's repository, read fresh on every wake, and it
keeps as its notes what that document does not yet say. Those notes, with the document's path, are
handed to every feature supervisor in the module, and through them their goals' questions come up to
it: a feature's question goes to it before the operator. It may suggest a new text for the document,
as a card; nothing is written. It never dispatches work and never picks a goal's move.

It was proposed as the _ModuleBoss_ ([proposals/bosses.md](../proposals/bosses.md)). The name in
code, config and the cockpit is _module supervisor_. One supervisor over every module and feature was
weighed and rejected: it would hold far more than one turn can read, and ownership is what keeps each
supervisor's context small enough to be good.

## Invariants

- **Without `supervisor.moduleExtension` there are no modules**, and every feature, goal and question works as [feature-supervisor](feature-supervisor.md) says. There is no built-in answer. → [§](#which-module) · `test/moduleSupervisor.test.ts`
- **A module supervisor is a supervisor**: it is woken, renewed and recorded as a goal's is ([supervisor](supervisor.md)), under its module's key, and budgeted by `supervisor.moduleWakesPerHour`. → [§](#one-more-supervisor) · `test/moduleSupervisor.test.ts`
- **A module's key is never a tracker item's number**: it is the negative of the module's own id, so it cannot collide with an issue or the fleet's `0`. → [§](#one-more-supervisor) · `test/moduleSupervisor.test.ts`
- **It never dispatches and never picks a goal's move**: it is served the module tools, which hold no `menu_pick`, `run_agent`, goal or feature tool. → [§](#tools) · `test/moduleSupervisor.test.ts`
- **A module supervisor with no live feature is retired**, every question still open on it passed to the operator first; a feature placed in it later brings it back. → [§](#one-more-supervisor) · `test/insightsJudging.test.ts`
- **It hears only its own kinds of news**; any other source's event for its key is dropped. → [§](#what-wakes-it) · `test/moduleSupervisor.test.ts`
- **Its document is read from the repository on every wake**, never copied; a missing file is said, and a long one is cut and said. → [§](#the-wake) · `test/moduleSupervisor.test.ts`
- **A question a feature passes on reaches the operator unless the module supervisor answers it**, and one marked `operator_only` skips the module: passed on by it, at the end of the turn it was woken for, after `QUESTION_WAIT_MS`, or at once where the module has no live supervisor. A feature with no live module passes it to the operator as before. → [§](#questions) · `test/moduleSupervisor.test.ts`
- **Nothing is written to the repository**: a suggested document change is a card, and accepting it writes nothing. → [§](#suggesting-a-document-change) · `test/moduleSupervisor.test.ts`
- **It may tell a goal directly, and the goal's feature hears it too**: `notify_goal` wakes the goal with a `module_note` and its feature with one naming the goal, so the feature is never bypassed. → [§](#telling-a-goal) · `test/moduleSupervisor.test.ts`
- **The operator sees every question waiting on a feature or module supervisor, and can answer it there**: answered, it is closed where it waits, and the goal, the feature and the module it passed through each hear the answer; nothing answered is passed on again. → [§](#waiting-questions) · `test/moduleSupervisor.test.ts`
- **A feature the extension placed in no module, and each goal under it, says so in the cockpit**; one never asked, or with modules off, says nothing. → [§](#in-no-module) · `test/moduleSupervisor.test.ts`
- **A goal with no Feature is placed in a module for the line and [Robot Town](robot-town.md#where-things-stand) alone**: the extension is asked about the goal's own item, and its answer is read by those two and nothing else. No module supervisor is born, told, asked or given a tool over it; `{ module: null }` or no answer leaves it _In no module_. → [§](#a-goal-with-no-feature) · `test/moduleSupervisor.test.ts`
- **Its tools act only inside its module**: a feature, goal or question not in it is refused; a goal placed in it with no Feature is not in it. → [§](#tools) · `test/moduleSupervisor.test.ts`
- **It reaches the project's sources as a feature supervisor does**, through `sources.tools` only; a goal's supervisor does not. → [§](#sources) · `test/moduleSupervisor.test.ts`

## Which module

`ModuleOf` (`src/supervisor/module/moduleOf.ts`) answers, for a feature, the module it belongs to, or
none. Only a project's extension answers it, through the `moduleOf` slot, opted into with
`supervisor.moduleExtension: true`; opted out, no extension is asked and there are no modules. Opted
in with no loaded extension filling the slot, the harness refuses to start (`checkModuleExtension`).
The slot is in [extensions](extensions.md#the-slots), and the plugin's extension skill teaches it.

Its input is a work item, in `featureOf`'s shape: `{ item: { number, title, type, labels,
parent } }`. Usually that item is a Feature, but it may be a goal with no parent Feature
([a goal with no feature](#a-goal-with-no-feature)), so an extension must not assume the item's type. Its answer is `{ module: "<name>", doc: "<path>" }` or `{ module: null }`. The name is
one line of at most 80 characters; the path is relative to `repoRoot` and never climbs out of it. A
throw, a timeout (one minute) or a wrong-shaped answer is recorded through `errors.record` and reads
as _unknown_, which leaves the feature where it was last placed.

`ModuleDesk` (`src/supervisor/module/moduleDesk.ts`) runs at the end of every cycle, after
`FeatureDesk`. For each live feature supervisor it asks `ModuleOf` once, then again once its answer
is an hour old, never twice at once, and records the answer in `module_features`. The call is not
awaited by the cycle. An answer naming a module records it in `modules` by name, updating its
document's path where it changed.

A feature placed in no module, or a goal whose feature is in none, works as today: a question skips
the missing level. Its card says so, and the supervisor tree lists it under _In no module_ ([in no module](#in-no-module)). No card
is raised for it.

### A goal with no feature

A goal whose ticket has no parent Feature would otherwise always be drawn _In no module_, even where
the item plainly belongs to one (a project's extension may place it by a field of its own, such as
Azure DevOps' area path, which it reads by the item's number). So `ModuleDesk` also asks `ModuleOf`
about each open item in the world whose issue has no `parent` (skipping features, container types and
goals whose supervisor is retired), on the same hourly re-ask, and records the answer **by name** in
`module_goals`; unknown leaves the last answer standing. It does **not** ask only goals with a
supervisor row: the line draws goals the supervisor list does not hold (an unwatched goal with an
ask, a watched goal never offered a menu since its supervisor would have been born), and placement
must reach them too.

The placement is **for two readers only**: the line ([needs-you](needs-you.md#owners-on-the-line)), and
[Robot Town](robot-town.md#where-things-stand), which stands the goal on that module's island. The line's is surfaced as
`SupervisorSection.placedGoals` (dropped for a goal whose issue has since gained a parent, and empty
with modules off), independent of any supervisor row, and read nowhere else: it creates no row in `modules`, no module
supervisor is born or told of the goal, the goal's questions skip the module as before, a merge or
arrival on it reaches no module, and the module tools refuse it as outside their module. Making the
module the goal's owner was weighed and deferred: it would hand a module supervisor goals it never
asked to own on the extension's word alone. Once the goal's ticket gains a parent, the Feature's
module is what the line draws, and the goal is no longer asked about.

## One more supervisor

A module is not a tracker item, so it has no number of its own. Every supervisor table is keyed by
an integer `goal`: tracker items are positive and the fleet is `0` ([fleet-supervisor](fleet-supervisor.md#one-more-supervisor)).
A module's supervisor is keyed by the **negative of its row id in `modules`** (`moduleKey`,
`src/supervisor/module/moduleKey.ts`): module 1 is `-1`. The negative range is reserved for modules,
so a key can never be mistaken for an issue, and every table, budget and feed row works unchanged. A
separate key column was weighed and rejected: it would have meant a second key in every supervisor
table and every query over them. The module's name is kept beside the id in `modules`; renaming a
module in the extension is a new module.

- **Birth.** The first feature placed in the module enqueues `feature_joined`, which creates the row
  with its `goal_opened` event. Each feature placed in it later is another `feature_joined`, once per
  module and feature.
- **Death.** A module supervisor with no live feature left in it is retired (`retireModuleIfEmpty`,
  `src/supervisor/retire.ts`), on the supervisor desk's pass, where a goal's retires: once it is idle
  with no news unread. Every question still open on it is passed to the operator first, recording the
  gap the feature passed it up with, so none is lost; then a final feed row reads `retired: no live
feature is left in module <name>`. A rename in the extension is a new module, so it leaves the old
  one with no features, and the old one retires. With `supervisor.feature` or `supervisor.module` off
  nothing retires: a switch is not a death.
- **Rebirth.** A feature placed in a retired module later brings it back: its row is set idle, a feed
  row reads `reborn: …`, and the `feature_joined` is enqueued as at birth.
- **Anything that lists supervisors as goals skips it** (`isIssueKey`, `src/supervisor/fleet.ts`):
  `fleet_read`, the standup, the app-error sorting and the cockpit's goal list. Its feed rows are
  written under its key; the cockpit's feed draws them as _module_.

### What wakes it

| Kind                | Raised when                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `feature_joined`    | A feature was placed in the module.                                                                                                                                |
| `feature_question`  | A feature supervisor passed a goal's question up, or asked its own ([questions](#questions)).                                                                      |
| `feature_changed`   | A feature supervisor's `notes_write` changed its notes, or its feature's ticket was edited ([feature-supervisor](feature-supervisor.md#the-record-and-the-notes)). |
| `inbox_shared`      | The operator shared an inbox entry on a story of one of its features ([feature-supervisor](feature-supervisor.md#inbox-entries)).                                  |
| `pr_merged`         | A pull request delivering a goal merged, where the goal's feature is in the module.                                                                                |
| `arrived`           | A goal's work reached an environment ([post-merge](post-merge.md#arrival)), same attribution.                                                                      |
| `operator_answered` | Its card, a question it passed on, or a document change it suggested was answered.                                                                                 |
| `timer`             | A timer it set came due, or the weekly look.                                                                                                                       |
| `source_changed`    | A signals refresh changed an entry for the module, by its name, or for everyone ([signals](signals.md#who-it-wakes)).                                              |
| `count_tripped`     | A count tripped on the module, or on a goal in it whose feature has no live supervisor ([insights](insights.md#who-counts-and-who-judges)).                        |
| `check_ended`       | The fortnight after acting on a finding it filed is up ([insights](insights.md#after-you-act)).                                                                    |
| `read_matched`      | A standing read it registered matched; also `read_failing`, `read_ended` ([source-reads](source-reads.md#standing-reads)).                                         |
| `question_answered` | A question it asked with `question_ask` has its answer ([source-reads](source-reads.md#questions)).                                                                |
| `notes_corrected`   | The operator rewrote its notes from the cockpit ([feature-supervisor](feature-supervisor.md#correcting-the-notes)).                                                |
| `doc_change_asked`  | The operator asked, from a finding on Insights, that the document say what it shows ([insights](insights.md#acting-on-a-finding)).                                 |

`MODULE_EVENT_KINDS` (`src/supervisor/module/modules.ts`) is that list; `SupervisorEvents.enqueue`
drops any other kind for a module's key.

**Attribution** of a merge or an arrival is goal → feature → module (`tellModuleOfGoal`): the
`world` source already sorts a `pr_merged` event to its goal, and the arrival desk an arrival; where
that goal is under a live feature supervisor whose feature is in a live module, the module hears it
too, keyed by the same event. A merge or an arrival on a goal with no feature, or a feature with no
module, reaches no module.

**The weekly look.** `ModuleDesk` enqueues a `timer` (`payload.weekly`) for a live module supervisor
with live features that has not been woken for seven days, once per week-long window. It is set by
the harness rather than left to the supervisor to keep, so a quiet module is still looked across. Its
wake message carries **Your module’s counts** (`moduleCountLines`, `src/insights/moduleCounts.ts`):
agent time on the module's goals this week and the week before, by goal and kind, then send-backs and
gaps by label, so it can file with `finding_write` what no count tripped
([insights](insights.md#who-counts-and-who-judges)).

## The wake

`SupervisorDesk` wakes it as any supervisor. Its message (`renderModuleWakeMessage`,
`src/supervisor/module/moduleWake.ts`) is: the module's document as `repoRoot` holds it now (read on
every wake by `readModuleDoc`, cut at `DOC_MAX`, 8,000 characters, with a line saying so and that
`module_read` or reading the file gives the rest; a missing file says it is not in the repository; an
unreadable one says why), its live features each with its supervisor's notes, the events, the
questions put to it, its open cards, its timers and its notes, then the sources section where any is
shared ([sources](#sources)) and a closing line on how to choose. Its prompt is the `PromptId`
`module-supervisor` (`src/dispatcher/supervisorPrompts.ts`, sample in
`docs/prompt-templates/module-supervisor.md`), operator-overridable like every other, with the one
placeholder `{skill}`. Its turn is launched as a feature's is, with the module tool names allowed.

## Context flows down

The notes are the module's decisions not yet in its document, what it watches and what it raised, at
most 4,000 characters. A feature's wake message carries, under **Your module: <name>**, the
document's path (the feature reads it with its reading tools when it needs to) and the module's
notes (`renderFeatureWakeMessage`), on every wake of a feature in a live module. `feature_read`
returns the same. Through the feature's own notes, what matters reaches its goals.

What the operator answers the module is kept in these notes until its document carries it
([supervisor](supervisor.md#keeping-what-the-operator-said)).

When `notes_write` changes them, every live feature in the module is enqueued a `module_note`
(`notifyFeatures`). A write that leaves them as they were wakes no one. `notify_feature` is a
`module_note` for one feature.

### Telling a goal

Where a goal's work drifts from the module's conventions, `notify_goal` tells that goal's supervisor
directly rather than through its feature. The goal must be live, under a live feature in this module.
The goal is enqueued a `module_note` (summary `module <name>: …`, payload the module, the feature and
the note), and its feature a `module_note` reading `module <name> told #<goal>: …`, so the feature's
record stays the one the goal reads and it can follow up. The goal decides for itself, as with any
note. `module_note` and `module_answered` are in `FEATURE_EVENT_KINDS`.

## Questions

A feature supervisor in a live module passes on a goal's question — with `forward_question`, at the
end of its turn, or by `FeatureDesk` after `QUESTION_WAIT_MS` — to the module, not the operator
(`passOnQuestion`, `src/supervisor/module/questions.ts`). A question the goal marked `operator_only`
is the exception: it goes straight to the operator, never to the module
([feature-supervisor](feature-supervisor.md#questions)). The feature's question is settled
`passed_up`, a row is stored in `module_questions` with the goal, the feature, the feature's note and
`from_question`, the feature question's id, so the two read as one thread ([source-reads](source-reads.md#the-history)),
and a `feature_question` event goes to the module. The goal's feed reads `question passed up by
feature #N to module …`; its wake message lists the question under what is waiting, and it counts
toward the goal's three open cards and questions (`cardLimitRefusal`). A row from before the column is
linked on the boot that adds it to the `passed_up` feature question with the same goal, feature and
prompt settled last before it; one with no such question stays unlinked.

A feature's own `ask_operator`, in a live module, is put to the module the same way, with no goal;
it counts toward the feature's three.

The module settles a question one of two ways:

- **`answer_question`** — the goal hears `feature_answered` (summary `module <name> answered …`),
  and the feature `module_answered`. A feature's own question: the feature hears `module_answered`. An agent's
  question is typed to the agent. Each answer carries what it rests on ([guidance](guidance.md#the-basis)).
- **`forward_question`** — a card (`forwardModuleQuestion`): on the goal, exactly as its feature's
  `forward_question` would have raised it, or on the feature where it is the feature's own. Its
  context carries `module` (the key), and `feature` where a goal asked, so when it is answered or
  dismissed the goal, the feature and the module each hear it as `operator_answered`
  ([reaching-the-operator](reaching-the-operator.md#the-answer)). The feature's and the module's notes are added to
  the prompt. It requires a `gap` — what was missing, as a label and a line
  ([insights](insights.md#gaps)) — which replaces the one the feature passed it up with.

A question is never lost. One left open is passed to the operator the same way, recording the gap
the feature passed it up with, else `other`:

- at the end of a successful module wake that carried it (`forwardUnhandled`);
- by `ModuleDesk` once it is `QUESTION_WAIT_MS` (30 minutes) old;
- by `ModuleDesk` at once where the module has no live supervisor, or module supervisors are off.

A goal's question can so wait up to 30 minutes at its feature and 30 more at its module before it
reaches the operator. That is decided, and the wait stays, on one condition: the operator sees every
waiting question — the question, where it waits, and for how long — and can answer it there, before
it reaches them ([waiting questions](#waiting-questions)).

### Waiting questions

Each feature and module card, and a goal's Supervisor tab where its own agents asked it, lists the questions still open on it (`WaitingQuestions`,
`web/src/components/waitingQuestions.tsx`): who asked, the question and its options, the reason, the
recommended answer and why (the line **Recommended: _answer_ — _why_**, its button in the primary tone and
marked `★`; [reaching-the-operator](reaching-the-operator.md#a-card)), the feature's note where one passed it up, how long ago it was asked, and when it is passed on
(`passesOnAt`, its `createdAt` plus `QUESTION_WAIT_MS`). `FeatureSupervisorLine.questions`,
`ModuleSupervisorLine.questions` and `GoalSupervisorLine.questions` carry them as `WaitingQuestion`s.

The operator answers with an option or a line of their own. That sends
`POST /api/supervisor/:key/questions/:id/answer` with `{ answer }` (`src/server/routes/supervisor.ts`),
where the key is the feature's number, the goal's own, or the module's negative key. `answerWaiting`
(`src/supervisor/module/questions.ts`) settles it `answered` where it waits, and an
`operator_answered` event goes to the goal that asked, to the feature, and, for a question waiting on
a module, to the module, so every level it passed through hears it. The goal's feed reads
`question answered by the operator while it waited on …`. A question no longer open there — answered,
passed on, or waiting somewhere else — is a 409, and nothing changes. An answer given this way raises
no card and records no gap: the gap is recorded when a question is passed on to the operator
([insights](insights.md#gaps)).

## Suggesting a document change

`suggest_doc_change { text, source, reason }` puts the module document's whole new text to the
operator as a card, marked `{ goal: <key>, kind: 'doc_change' }`, with the options **Accept** and
**Decline** and the change — module, path, the text as it read when suggested (`before`), the new text, source, reason — in its context. It carries no
`originRef`: a module is not a tracker item. It is refused where the document already reads that way,
and counts toward the module's three open cards.

A supervisor may not commit, so **accepting writes nothing**: the card says the operator commits the
text themselves, and the module hears the answer. This is decided, not a gap: the module document is
the team's record, and a person keeps its writes ([mission](../mission.md#principles)). Since the document is read fresh on every wake, the
module sees the change once it lands.

The card draws the change as a line diff of the document as it read against the new text, as a
suggested ticket change is drawn ([feature-supervisor](feature-supervisor.md#tools)), but on the raw
markdown, since that is what the operator commits; the whole new text sits folded beneath it to copy. A
card raised before `before` was kept shows its prompt as it always did.

## Tools

`toolsFor` (`src/supervisor/tools.ts`) serves a module's supervisor `buildModuleTools`
(`src/supervisor/module/moduleTools.ts`).

| Tool                 | Does                                                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `module_read`        | The document, up to 40,000 characters; its features with notes and goals; its open questions.                                                             |
| `answer_question`    | Answers a feature's question ([questions](#questions)).                                                                                                   |
| `forward_question`   | Passes it to the operator as a card, with its gap.                                                                                                        |
| `notify_feature`     | A `module_note` for one live feature in the module; the feature decides.                                                                                  |
| `notify_goal`        | A `module_note` for one live goal in the module, and one to its feature ([§](#telling-a-goal)).                                                           |
| `suggest_doc_change` | A card suggesting the document's new text ([§](#suggesting-a-document-change)).                                                                           |
| `ask_operator`       | A card about the module itself: a conflict between features, or with a company goal.                                                                      |
| `card_withdraw`      | Takes down a card of its own that no longer needs an answer ([reaching-the-operator](reaching-the-operator.md#taking-a-card-down)).                       |
| `timer_set`          | Wake me later ([post-merge](post-merge.md#timers)).                                                                                                       |
| `notes_write`        | Replaces its notes and tells its features ([context](#context-flows-down)).                                                                               |
| `case_write`         | Replaces its case for the ranking, as a feature's ([priorities](priorities.md#the-owners-case)).                                                          |
| `finding_write`      | Judges a tripped count it owns, files on its own module, or writes a line on an ended check it filed ([insights](insights.md#who-counts-and-who-judges)). |
| `explain_step_in`    | Says why the operator had to step in and what was done about it ([step-ins](step-ins.md#the-cause)).                                                      |
| `read_try`           | Runs a script, a query or a discussion read now, guarded and recorded ([source-reads](source-reads.md#read-now)).                                         |
| `question_ask`       | Asks a fixed question of what a read finds, answered later ([source-reads](source-reads.md#questions)).                                                   |
| `script_write`       | Saves a script to this harness's library ([source-reads](source-reads.md#scripts)).                                                                       |
| `read_register`      | A standing read the harness runs; `read_change`, `read_stop` ([source-reads](source-reads.md#standing-reads)).                                            |
| `hold`               | Decides to do nothing now.                                                                                                                                |

`notify_feature`, `notify_goal`, `answer_question` and `forward_question` name a feature, goal or question without acting
on it, each refused for one not in its own module. The key a tool acts on is the wake's, never an
argument ([supervisor](supervisor.md#tools)).

## Sources

A module supervisor queries the project's sources as a feature supervisor does
([feature-supervisor](feature-supervisor.md#sources)): `sourcesFor('module', …)` answers the same servers and the
same `sources.tools` allowlist, under `--permission-mode dontAsk`, and runs reads the harness records
as a feature does ([source-reads](source-reads.md)). Its wake message carries the same
**Sources you may read** section, worded for one module, with the same privacy rule. Its queries count
against `supervisor.moduleWakesPerHour`. A wake carrying a `source_changed` event has the same **A source changed**
section after its events ([feature-supervisor](feature-supervisor.md#sources)). An unscoped entry — what concerns
everyone, such as company goals — wakes every live module supervisor rather than the features, so a
module hands down what matters for it in its notes ([signals](signals.md#who-it-wakes)).

## In the cockpit

The Orchestrator tab's supervisor tree ([feed](feed.md#the-orchestrator-tab)) puts each module
first, its features under it and their goals under them; opening a module draws its card
(`ModuleSupervisorCard`, `web/src/components/moduleSupervisorCard.tsx`): the module's name and
document path, its notes in full, wakes this hour against `moduleWakesPerHour`, its live features as
references, and the questions waiting on it ([waiting questions](#waiting-questions)).
`SupervisorSection.modules` carries them. The
operator corrects the notes from the card as a feature's are, under the module's negative key
([feature-supervisor](feature-supervisor.md#correcting-the-notes)): every live feature in the module hears a
`module_note`, and the module supervisor a `notes_corrected`. The demo cockpit's fixture world has
one.

### In no module

A feature supervisor's card reads _in no module_, and a goal supervisor's card _its feature is in no
module_, where the extension's last answer for the feature was `{ module: null }`
(`FeatureSupervisorLine.noModule`, `GoalSupervisorLine.noModule`). A feature not yet asked, or any
feature while `supervisor.module` or `supervisor.moduleExtension` is off, reads as nothing: no
answer is not the answer _none_. A goal with no Feature is in `placedGoals` instead
([a goal with no feature](#a-goal-with-no-feature)); absent, also with modules off, draws it _In no module_. It is a fact on the card, not a card of its own; a project may
leave features out of modules on purpose.

## Configuration

| Key                             | Default | Meaning                                                                                                                         |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `supervisor.module`             | `true`  | Whether modules get supervisors. Inert without `moduleExtension`. Off, every question a feature passes on goes to the operator. |
| `supervisor.moduleWakesPerHour` | `4`     | Wakes one module supervisor may have in any hour, in place of `wakesPerHour`.                                                   |
| `supervisor.moduleExtension`    | `false` | Ask the `moduleOf` slot which module a feature belongs to. Off, no modules.                                                     |

Its wakes count toward `supervisor.fleetWakesPerHour` and `supervisor.maxWakes` with every other
supervisor's. Its model, effort and session renewal are the `supervisor.*` keys every supervisor
shares. Turned off, a module supervisor already born keeps its row and history and hears nothing new:
`SupervisorEvents` refuses every event for its key, its own timers included, and the desk does not wake it.
