---
summary: 'The watch tag, the pickup policy and verdict, hierarchy, conclusions, delivery and the goal appraisal'
area: core
owns:
  - src/dispatcher/issuePickup.ts
  - src/{watchLabels,issueWatch,issueRelations,issueConclusion}.ts
  - src/intake/**
  - src/delivery/**
  - src/escalation/blocked.ts
  - src/features/{unwatchedChildren,unwatchedDesk}.ts
---

# Issue pickup

Which issues the fleet works, and what stands between a watched issue and the planner: the watch
tag, the operator's pickup policy, the hierarchy, the per-issue verdict the cockpit shows, how an issue
is concluded and parked as delivered, and the goal appraisal that asks whether the ticket says
anything to act on. The rules that act on all of this are in [dispatch](dispatch.md); pausing a goal
is [snooze](snooze.md).

## Invariants

- **With `requireOwnLabel` on, the watch gate reads `labelsAddedByViewer` and fails closed when a provider leaves it unset.** A provider that cannot report label authorship therefore picks up nothing, with nothing red. → [§](#intrinsic-eligibility) · `test/issuePickup.test.ts`
- **Every pickup gate reads `effectivePickupStates`, which folds `inProgressState` into the operator's list; `deliveryHold` alone keeps the configured list.** An item the harness moved out of the list otherwise falls into a hole — never picked up, never advanced, never returned. → [§](#the-effective-pickup-states) · `test/issuePickup.test.ts`
- **`openPrForIssue` is handed every open pull request, unwatched ones included, and skips merged ones.** Both providers list only open PRs, so a hidden one reads as merged, and the sticky `linkedPrNumber` alone would retire an issue needing a second PR. → [§](#openprforissue) · `test/issuePickup.test.ts`
- **No rule dispatches an implementation agent at an issue as a whole; every implementing agent is a plan part.** Every gate after the work — assessor, shortfall routing, validation, close-out — reads the plan. → [§](#implementation-always-goes-through-a-plan) · _no test_
- **A `blocked` conclusion writes no conclusion; its escalation, or its question while it is with a supervisor, is the block's only record, carries no `agentId`, and answering or dismissing it releases the goal.** A block that cleared a delivery would hand delivered work back to the fleet, and one naming its agent would be swept by the very finish it reported. → [§](#blocked-parks-the-goal-for-you) · `test/blockedGoal.test.ts`
- **The harness settles a block only when its issue is absent from a fresh world with no stale source.** A partial read that dropped the issue would otherwise release a live block. → [§](#blocked-parks-the-goal-for-you) · `test/blockedGoal.test.ts`
- **A delivery verdict expires on a world transition after its `updated_at`, not `decided_at`, and has no timer arm.** Measured against the first verdict, every re-cast is born already expired; a clock would re-pick genuinely delivered work. → [§](#what-ends-it) · `test/issueDelivery.test.ts`
- **A shortfall is never a pickup gate.** An issue carrying one is eligible exactly as if it carried nothing, so its plan goes on scheduling. → [§](#the-shortfall--the-same-verdicts-other-polarity) · `test/issueShortfall.test.ts`

## One label model

`src/watchLabels.ts` is the single source. An operator configures one `labelPrefix` (default
`"lubbdubb"`), from which one label is derived:

- `${prefix}-watch` — "work this"

`watchLabelFor(prefix)` derives it. An **empty prefix yields an empty label**, which every gate reads
as "feature off": nothing is watch-gated, and everything open is worked. That is the escape hatch
tests use.

One more label is derived from the same prefix and is not a gate: `${prefix}-investigate` asks for a
bug's cause to be found before it is planned, read under `requireOwnLabel` exactly as the watch tag is.
→ [bug-investigation](bug-investigation.md#the-label)

`isWatched(labels, watchLabel)` is the whole of the gate, and it is total — it never throws. There is
one question and two answers:

| Reading     | Means                                              |
| ----------- | -------------------------------------------------- |
| `watched`   | The item carries the tag.                          |
| `unwatched` | It does not. Nobody opted it in; it is left alone. |

**Everything is opt-in, of every type.** A pull request, an issue and a story are all left alone
until something tags them, and there is no per-type default to remember. What keeps the fleet moving
under a rule that strict is that **the harness tags its own work**: a pull request opened on a branch
only a dispatch cuts is tagged by the harness itself, so the loop from a watched issue through to a
merged pull request needs exactly one human tag, at the start. → [pull-requests](pull-requests.md#watching)

**There is no ingest filter.** Every open issue is fetched and displayed. The gate decides only what
is _acted on_.

Where each gate lives:

- **PRs** — `isPrWatched(pr, watchLabel)` in `src/pr/prHealth.ts`. `Harness.runCycle` filters unwatched
  PRs out of the dispatch world.
- **Issues** — `isIssuePickupEligible` / `issuePickupStatus` in `src/dispatcher/issuePickup.ts`.

The cockpit's per-row toggles write the tag back through outbound capabilities on the `ActionSink`
seam (`POST /api/prs/:n/watch`, `POST /api/issues/:n/watch`). Each writes one label, added or taken
off. These are **label writes, not dispatcher actions**.

### One tag, two states

A gate only ever needs "act, or don't", so there is no second, "leave this alone" tag: an item
without the watch tag stays unworked. A third state would cost an operator a decision on every triage
pass — "you told me to leave this" against "nobody has looked at this yet" — and change nothing about
what happens next. The seeding above skips a pull request carrying `${prefix}-ignore` rather than
tagging the fleet back onto work somebody explicitly parked; nothing else reads that label.

### Watching a container cascades

`watchCascadeTargets(issue, issues, containerTypes)` (`src/issueRelations.ts`) is the list of items one
watch write reaches: the item itself, and — when it is a container — every descendant beneath it,
breadth-first and in issue number order.

**Watching a Feature means watching the work it stands for.** A container is never dispatched at, so
the tag on one alone changes nothing an operator can observe; what the click promises is about the
stories under it. `POST /api/issues/:n/watch` therefore writes the tag on every target, and
un-watching walks the same tree — a dropped feature that left its children tagged would go on being
worked after the operator said to stop.

One watch write therefore makes every story under a Feature eligible in the same pulse, which is
right when they are independent and wrong when they are not. **Which of them goes first** — and the
`sequenced` hold that keeps one waiting for another — is [story-sequencing](story-sequencing.md), which
proposes an order by default and is unable to withhold anything until a person accepts one.

The walk descends through a child **only when the world snapshot holds it as an issue of its own**,
so an Epic reaches its features' stories while an id the provider never returned is written as a leaf
rather than silently skipped. A `seen` set makes a cycle in the tracker's hierarchy terminate rather
than repeat. An issue the snapshot does not carry still gets its own tag written — the toggle keeps
working over an aged-out world — it simply has no hierarchy to walk.

**A partial failure is reported, never rounded up to success.** Each write is attempted, every failure
is recorded through `errors.record`, and the route answers `400` naming how many of how many landed
and which numbers kept their old tags. Whatever succeeded is left standing rather than rolled back:
an operator told "watched" while three of eight children were not is the silent version of this
failure, and it is the one worth refusing. Only when every write fails does the route answer with the
provider's own message alone. A clean cascade answers `{ok, watched, cascaded}`, `cascaded` being the
number of descendants written.

This is a **write to the tracker**, and the one place the harness's reading of the hierarchy turns
into a change to it — the tags, never the links. Nothing here re-parents, links or edits a work item's
own structure.

### A watched Feature reports the children nothing can see

The cascade is **one write, at the moment it is pressed**, and that is the whole of its reach. A
story added to the Feature the next day is outside it. So is one an operator untagged by hand, and
so is every child of a Feature whose tag was put on in the tracker rather than through the cockpit.
The result is the quiet shape this codebase spends its sharp edges on: a Feature the operator
believes they are working, with stories under it that are not behind and not in the queue, because
nothing has ever read them.

`UnwatchedChildDesk` (`src/features/unwatchedDesk.ts`) reports it. One **"Needs you"** row per
watched Feature with at least one untagged open story, filed as a human task of kind `unwatched`
([jobs-and-tickets](jobs-and-tickets.md)), naming the stories and saying what the tag's reach actually is. It
is a **reading, not a fix**: it writes no tag, holds nothing, and dispatches nothing. Re-cascading
on the harness's own initiative would be the harness deciding what the operator's scope is, which is
the one judgement the watch tag exists to leave with them.

**It reports only on a Feature that carries the watch tag itself.** It starts from
`featureGroups` ([story-sequencing](story-sequencing.md#which-features-are-asked-about)) and keeps the groups
whose `containerWatched` is set: the parent is in the world snapshot, is a container type (the same
`containerTypes` the cascade walks), and carries the tag. The sequencing set is deliberately
wider — a Feature is in it when any one story is tagged — and reporting on that set nagged the
operator who tags stories one at a time: tag one, and every untagged sibling came back as a story
"nothing can see", under a Feature they never said was theirs. A tagged story scopes that story; only
a tagged Feature says the work under it is wanted. A Feature the snapshot does not hold is not
reported either: the harness cannot read a tag it was never shown, and a row claiming the Feature is
watched would be a guess.

Four things about it are load-bearing:

- **The count is in the detail, never the title.** The title is the key `recordHumanTask` dedups on,
  and the count is the one thing about this row that moves. Fold it in and every story tagged files
  a second row beside the first, with the stale one settling for nobody. The detail is rewritten on
  every pulse, `ValidationReadyDesk`'s discipline ([jobs-and-tickets](jobs-and-tickets.md)).
- **It settles itself**, and for the reason that one does: it names something the harness refetches
  every pulse, so leaving it to a click would ask the operator to tell the harness what it can see.
  The last story tagged settles the row; so does the Feature losing its own watch tag,
  and the resolution says the harness no longer reads it as watched work rather than
  claiming anybody tagged anything.
- **An operator's dismissal covers the stories it named, and no others.** A row the desk settled
  reopens whenever the Feature goes unseen again. A row the operator answered — **Dismiss**, Done
  or Decline: "those stories are deliberately out of scope" — reopens only when an unseen story
  appears that the row did not name when they answered it. A settled row's detail is never
  rewritten, so the `#n` list in its first sentence is the set they looked at; a story tagged since
  is no reason to ask again, and a new one is. Reopening the same row rather than filing another
  keeps it one row per Feature.
- **An empty world settles nothing.** A provider that is down on a first boot returns no issues at
  all, and settling every standing row off that reading is the one way this can be wrong at scale —
  the gone-arm's rule in [jobs-and-tickets](jobs-and-tickets.md), one desk over.

In the cockpit the row opens an ask panel with the Feature and each unseen story drawn as refs,
and three buttons: **Open feature** (the Features tab on that Feature's card), **Watch all** (the
same cascade as the Feature's own Watch) and **Dismiss** (settles the row as above).

Where a story it names is a predecessor in an **accepted** order, the row says so and says what it
is holding: that is the one case where an untagged story is not merely invisible but is stopping
work, and it is the cost of the hold
[story-sequencing](story-sequencing.md#an-unwatched-predecessor-holds) chose to pay.

A tracker with no container hierarchy produces no groups, so the desk is silent on it without a flag
of its own. There is nothing to configure.

## `IssuePickupPolicy`

Assembled once in `src/system/system.ts` from config and handed to whichever dispatcher is selected:

| Field              | From config                         | Effect                                                                                                                             |
| ------------------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `watchLabel`       | derived from `labelPrefix`          | Opt-in gate. Empty = gate off.                                                                                                     |
| `requireOwnLabel`  | `userId` being set                  | Read `labelsAddedByViewer` instead of `labels` for the watch check, and for the investigate label.                                 |
| `investigateLabel` | derived from `labelPrefix`          | The label rule `issue-investigate` reads. Bare `investigate` when the prefix is empty. → [bug-investigation](bug-investigation.md) |
| `priorityLabels`   | `issuePriorityLabels`               | Label → weight.                                                                                                                    |
| `defaultPriority`  | `issueDefaultPriority`              | Weight when no label matches.                                                                                                      |
| `pickupStates`     | `issuePickupStates`                 | Allowed provider-native workflow states.                                                                                           |
| `containerTypes`   | `issueContainerTypes`               | Item types that are never worked. Unset falls back to the default pair; `[]` is off.                                               |
| `parentedTypes`    | `issueParentedTypes`                | Item types expected to hang off a container. Unset falls back to the default list; `[]` is off.                                    |
| `inReviewState`    | `issueInReviewState`                | The state rule `work-item-in-review` parks an item in.                                                                             |
| `inProgressState`  | `issueInProgressState`              | The state rule `work-item-in-progress` moves an item to. Folded into `pickupStates`.                                               |
| `pausedIssues`     | not config — the `goal_pauses` rows | The numbers held by an operator's pause, expanded through the hierarchy. Folded in per cycle, never at boot.                       |

A bare `new RuleDispatcher()` takes an empty policy, which means no gate and flat priority — the
act-on-everything behaviour unit tests rely on.

The dispatcher carries that policy **whole** — its constructor spreads it and defaults only
`priorityLabels` and `defaultPriority`, the two fields the type makes required. It does not re-list
the fields, because every other one is optional: a field the list has not learned about reads as
`undefined` inside the dispatcher rather than erroring, so the cockpit's pickup lens — which gets the
policy straight from `src/system/system.ts` — and the dispatcher would come to disagree about the same
item with nothing red.

### The effective pickup states

`effectivePickupStates(policy)` is the pickup list as every gate must actually read it: the
operator's `pickupStates`, plus `inProgressState` appended when one is set and not already listed. An
unset or empty list stays unset or empty — an in-progress state alone never switches the state gate
on — and the fold appends, so the first entry (where rule `work-item-back-to-pickup` asks the operator
to return an item) stays the operator's own "start here".

The fold is load-bearing, not tidiness. Two readers key on the pickup list: the state gate below, and
rule `work-item-in-review`, whose first guard is "the item is still in a pickup state". An item moved
to a state outside the list therefore falls into a hole — never picked up again, never advanced to
the review state when its PR opens, never returned — put there by the harness's own write, with
nothing red. Folding it in one place makes forgetting it impossible, and makes the useful behaviour
fall out: an item left in the in-progress state by an agent that died without a PR is picked up
again.

One caller must **not** read it, and does not: `deliveryHold` asks whether the item is in a pickup
state to mean _the operator moved it back, they want it worked_, and a state the harness wrote is not
that. It keeps the configured list. → [configuration](configuration.md#the-in-progress-state)

## Intrinsic eligibility

`isIssuePickupEligible(issue, policy)` returns `{eligible, reasons}` — pure over the issue and the
policy alone, and it collects _every_ blocking reason rather than short-circuiting, so the cockpit can
explain an untouched item:

1. **Type gate** — an item whose `issueType` is in `containerTypes` reports
   `<Type> is a container — work its N child items`. Asked before the state gate because it is the
   more fundamental refusal: a container in a pickup state is still a container, and no tag or state
   makes one workable. Items with no `issueType` bypass it entirely.
2. **State gate** — only when the [effective pickup states](#the-effective-pickup-states) are
   non-empty **and** the issue carries a `workItemState`. Items with no native state bypass it
   entirely. `effectivePickupStates` is the only list this reads, so an item in `inProgressState` is
   eligible without the operator having listed it. A state matching `inReviewState` reports
   `in review`; any other non-listed state reports `state "<x>" not in pickup states`.
3. **Watch gate** — the issue must carry `watchLabel`. With `requireOwnLabel` on, the check reads
   `labelsAddedByViewer`, and an item tagged by someone else reports
   `watch label "<x>" not added by you` rather than `no watch label "<x>"`, so the operator knows
   which knob to turn. A provider that does not populate authorship leaves the field unset, so the
   gate fails closed.

`issueWatchGateReason(issue, policy)` is the **label half only** — the watch tag, and
deliberately **not** the state gate. It is what plan parts inherit: the tag is evaluated once on the
parent issue. Re-applying the state gate there would be wrong, because rule `work-item-in-review` parks a decomposed item
in the review state for the life of its plan, which would stop the remaining parts ever being
scheduled.

## Hierarchy

Azure DevOps work items hang in a tree; GitHub issues do not. `src/issueRelations.ts` holds the whole
of what that tree means to the harness — pure over an issue plus policy, so the dispatcher's gate,
the cockpit's chip and the note an agent reads can never form different opinions about one item.

Two rules of the tree change what may be _done_ with an item rather than merely describing it.

**A container is never worked.** A Feature is a statement of intent its stories deliver; putting an
agent on one asks it to implement a decomposition that already exists beside it in the tracker. The
refusal is total — no watch tag, no workflow state and no operator control makes a container
workable, which is why its verdict is `container` and not `unwatched`. The chip has its own arm for
exactly that reason: `unwatched` would send an operator to the one control that cannot help.

**A leaf is meant to have a parent.** A story, bug or tech-debt item under no feature is an item
whose _why_ is recorded nowhere. `isOrphanIssue` is true only when all three of these hold — the
provider tracks hierarchy (`parent === null`, never `undefined`), the item is not itself a container,
and its type is one teams put under a feature (so a Task under a story is not nagged about a parent
it never wanted).

Both type conditions are the **operator's**: `issueContainerTypes` for the second and
`issueParentedTypes` for the third, defaulting to the Agile/Scrum/CMMI names for the things a team
works. The third is policy rather than a word list in the source for the reason `issueBugType` is its
own key — what a process template calls the thing it works is exactly what varies between projects —
and the direction it fails in is the one that costs: a type the list does not name is a type no
orphan note is written for, no candidate container is offered for, and no missing-parent question is
ever asked about, on every item of it, for ever. Nothing errors, and a board where nothing rolls up
reads exactly like a board where everything is filed.

A container being unworkable is about **dispatch**, not about the operator's intent: watching one is a
live act that cascades to its children ([above](#watching-a-container-cascades)), and the pickup gate
still refuses the container itself.

An orphan is **flagged, not blocked**. It is picked up, planned and worked exactly as any other item;
what changes is that every agent dispatched at it is told the parent is missing, told not to invent
one or widen the work to an inferred goal, and offered the open containers it might belong to —
`candidateParents`, derived from the whole world, since a Feature is usually visible only as some
other item's parent. Naming the likely feature is a **suggestion for a human**: the harness reads the
tracker's hierarchy and never writes it, so nothing here links, re-parents or edits a work item.

The same list is what the cockpit's `ParentPicker` offers, shipped on
`CockpitWorld.parentCandidates` ([cockpit](cockpit.md#a-goal-with-no-parent-feature)) — one derivation,
because the browser cannot make it: the half it could re-derive from `world.issues` is the
container-typed items in the list, and on a board narrowed by tag and assignee that half is almost
always empty. A picker built on it therefore drew no list at all on exactly the deployments that raise
the missing-parent question, leaving a warning about filing with only "not applicable" under it.

### What the agents are told

`relatedWorkNote(issue, containerTypes, candidates, parentedTypes)` is **appended** to the rendered prompt of rules
`issue-appraisal` and `issue-plan` (and its replan arm) — never interpolated.
Appending is the rule every added instruction follows (see
[dispatch](dispatch.md#prompt-templates)): templates are operator-overridable and `loadPromptTemplates`
rejects only _unknown_ placeholders, so a `{related}` token would be dropped silently by exactly the
deployments that customised most, losing the feature's goal on the installs most likely to have one.

It carries, in this order and only when there is something to say:

- the **parent** and its description — the overall goal the item serves, bounded at 4 000 characters;
- the **siblings** with their states, named as other people's scope, so a planner can see where this
  item's edges are rather than re-decomposing work someone already holds;
- the **children**, for a container;
- the **orphan** flag and its candidate features — **twelve** of them at most, capped where the note
  is written rather than in `candidateParents` itself. The cap is about what a prompt should pay for
  and what an agent is being asked (name the best fit, or say none of them are it); the picker is
  being asked for a click, and a list it cut short would put the right container out of reach with no
  way to tell.

An issue with no relations produces the empty string, so nothing is appended at all and the GitHub
path is byte-for-byte what it was.

## Priority

`issuePriority(labels, policy)` is pure: the **highest** weight among labels that match the scheme, or
`defaultPriority` when none match. `eligibleIssues` — the list rule `issue-plan` draws from — is sorted by weight
descending, tie-breaking on issue number for determinism.

## `openPrForIssue`

`openPrForIssue(issue, openPrs)` resolves whether an issue already has a PR. A PR matches when its
number equals `issue.linkedPrNumber` **or** its branch is `issue/<n>`; merged PRs are skipped.

Two things make this the correct gate:

- **`linkedPrNumber` is sticky** — it is the last PR that ever cross-referenced the issue, with no
  open/merged filter, so it stays set after that PR merges. Gating on it alone would retire an issue
  the first time any PR touched it, killing an issue that needs a second PR.
- **`openPrs` must be every open PR**, including the unwatched ones hidden from the dispatch world.
  Both real providers list only open PRs, so absence otherwise reads as "merged".

Not covered: `userId` narrows the provider's PR list, so a linked PR opened by someone else
is invisible here and reads as gone.

## The per-issue verdict

`issuePickupStatus(issue, ctx)` folds **every** gate — intrinsic and contextual — into one verdict,
checked in the same order the dispatcher applies them, so it predicts what happens next cycle rather than
guessing. `buildStateSnapshot` attaches it to each issue as `pickup`, and the cockpit renders it as a
chip.

| Status          | Meaning                                                                              |
| --------------- | ------------------------------------------------------------------------------------ |
| `done`          | Closed, and the harness holds no run at it.                                          |
| `retained`      | Closed, but its run lives until the operator dismisses it.                           |
| `abandoned`     | Open, but the operator abandoned its run — nothing is scheduled for it again.        |
| `planning`      | In the plan funnel — a plan is owed, or the issue has one and its parts are running. |
| `has_pr`        | An open PR resolves it; the PR rules own it now.                                     |
| `active`        | A task on this origin is queued / running / waiting on you or its supervisor.        |
| `container`     | A Feature/Epic — its children are the work, never it.                                |
| `unwatched`     | Not opted in, or parked by the state gate.                                           |
| `cooldown`      | Attempted recently; waiting out the re-dispatch gap.                                 |
| `escalated`     | The planner spent its attempt cap without writing a plan; parked on a human.         |
| `delivered`     | Assessed as delivered — parked until the world or the operator says otherwise.       |
| `appraisal`     | Its goal is being checked, or was found unworkable — nothing is dispatched for it.   |
| `investigation` | Held for a bug investigation: one is owed or running, or its findings wait on you.   |
| `parked`        | An agent concluded it `blocked` — parked until you release it.                       |
| `blocked`       | Eligible, but dispatch is paused or the cap is reached.                              |
| `eligible`      | Would be picked up next cycle.                                                       |

The closed arm splits on the run, not on the tracker. A close is the tracker's answer and a run
outlives it, so `done` is kept for the case it is right about — a closed ticket
the harness never had a run at, or one whose run the operator has already dismissed — and everything
else reads `retained`. Saying `done` there would be wrong twice: the harness may still dispatch
`issue-assess` and `issue-retro` off exactly those runs, and "nothing to do" hides the one thing the
operator still has to do. The reason line is taken off `completed_at`, the same evidence the
dismissal stamps its outcome from, so the chip cannot promise an outcome the row will not give.

The `parts` arm is answered **before** the open-PR gate, and it has to be: a part's PR is on
`issue/<n>/<slug>`, but `linkedPrNumber` is sticky and will point at one, so the PR gate would report
"has open PR #n" for every mid-plan issue and hide the plan behind whichever part opened last. For a
decomposed issue the reason is `"<merged>/<total> parts merged"`, or — for a `complete` plan, which
never moves again on its own — `"plan complete — all N parts merged; close the issue or replan"`.

`IssuePickupContext` carries the same inputs the dispatcher's issue rules consult: the policy, `DEFAULT_COOLDOWN`, the
world's `takenAt` as "now", tasks, the last 200 decisions, the **unfiltered** open PR list, the plan
graph, the planning policy, the standing delivery verdicts with the world transitions that may have
ended one, the standing goal appraisals with the same, the appraisal policy, the harness's runs at each goal
(so a closed ticket can be told from a closed run), and the current headroom / paused flag.

The `delivered` arm is asked **after** `has_pr` and `active`, and that order is deliberate: a
delivered issue that somehow has an open PR is honestly `has_pr` — the PR rules own it — and one
with a live agent is honestly `active`. Saying "delivered" in either case would send the operator
looking in the wrong place.

The `parked` arm is asked in the same place and for the same reason as `delivered` — after
`has_pr` and `active`, so a goal that somehow has an open PR or a live agent is reported honestly —
and off the same pure `blockedGoals` (`src/escalation/blocked.ts`) the rule gates on, so the chip
cannot promise what the next cycle refuses. Its reason line quotes the agent's own reason. Its exit is
**you** → [blocked parks the goal for you](#blocked-parks-the-goal-for-you).

The `appraisal` arm is asked **after** the intrinsic gates and **before** the plan funnel, which is
exactly where rule `issue-appraisal` sits: an unwatched or state-parked issue is never appraised, so reporting an
appraisal for one would promise something that cannot happen, while an appraisal that refused the goal is
the reason no planner is coming. It covers the standing hold (the
appraiser's own words, quoted), the pending case — `awaiting a goal appraisal`, `a goal appraisal is
running`, `goal appraisal on cooldown` — because an issue silently waiting a cycle for a verdict looks
exactly like an idle fleet.

## Implementation always goes through a plan

"Picked up" means **taken into the plan funnel**, and nothing else. No rule dispatches an
implementation agent at an issue as a whole: every code agent that implements a watched issue is a
part agent on `issue/<n>/<slug>`, scheduled by rule `plan-part` off a plan row
([planning](planning.md)). An issue enters the funnel when:

1. `issue.state === 'open'`, and
2. `openPrForIssue(issue, allOpenPrs) === null`, and
3. `isIssuePickupEligible(issue, policy).eligible`, and no standing `unclear` goal appraisal holds it
   (see below), and no block does
   ([below](#blocked-parks-the-goal-for-you) — an agent concluded `blocked`, and the goal waits for
   you to release it).

Those are the filters on `eligibleIssues`, the one list rule `issue-plan` draws from, sorted by
[priority](#priority). From there rule `issue-plan` owes the issue a planner; a planner that spends its
attempt cap without writing a plan **escalates** — `escalate_to_human` from the
`issue-plan-escalation` template, and the verdict reads `escalated`
([planning](planning.md#a-planner-that-writes-no-plan-escalates)).

No rule works an issue whole, and there is no fail-open arm that does. Every gate after the work —
the assessor, shortfall routing, validation authoring, the close-out — reads the plan, and an issue
worked with none would fail each of them in its own way. The retired rule id `issue-pickup` stays in
the registry so decisions recorded under it still read ([dispatch](dispatch.md#the-rule-book)).

## Concluding an issue

A work item parked in `inReviewState` is ambiguous: it sits there when work remains **and** when
everything is delivered and it is waiting on test. No provider field distinguishes the two, so the
harness keeps its own record of whether an issue is finished.

`resolveIssueConclusion(stored, plan, planParts, shortfall)` (`src/issueConclusion.ts`, pure) folds one verdict —
`done` | `more_work` | `undeclared` — with this precedence:

1. **The operator's toggle** (`POST /api/issues/:number/conclusion`), which wins over everything,
   including a plan roll-up.
2. **A standing shortfall** — the assessor's "worked, and the goal is not reached".
3. **A plan in flight**: `planning`, `awaiting_approval` or `active` → `more_work`.
4. **The agent's declaration**, via the `conclude_work` tool.
5. **A `complete` plan** → `done`.
6. Otherwise `undeclared`. An `abandoned` plan derives nothing — an abandoned plan
   describes the delivery's _shape_, not whether it has happened, so the issue waits on an agent's
   declaration, the arm above.

Arm 3 is read off the status alone, and the part count has no say in it
([planning](planning.md#the-status-is-the-plans-life-and-only-that)).

**Arm 3 sits above the declaration because ownership does.** The rule this module states — _the
verdict is asked of whoever owns the whole issue_ — would hold by making the two arms unreachable
together: `conclusionOrigin` refuses the part agent, the planner and the assessor, so a decomposed
issue has no declaration to rank. A **replan is the one path that breaks that**: a stored `done`
declaration, followed by an accepted shortfall flipping its plan to `planning`
([rule `issue-shortfall`](dispatch.md#issue-shortfall--routing-a-failed-assessment)), would — with
the declaration ranked first — let a spent verdict outrank the plan that had just taken the issue back. A
`complete` plan stays _below_ the declaration: an agent saying work remains on an issue whose parts
all merged is telling the roll-up something it cannot see, and `more_work` is the safe direction.

`planning` reads as in flight for the same reason. Both ways to reach it — a plan awaiting its
planner's verdict, and a replan — are unsettled decompositions, and nobody re-plans a finished goal.
An operator who did by mistake has arm 1, which outranks every derivation.

**`undeclared` is a distinct answer, not a synonym for `more_work`.** It is what a missing row
resolves to, it is never stored, and rule `work-item-back-to-pickup` acts only on an explicit `more_work` — so an issue
nobody has vouched for stays parked and raises nothing. Folding the two would put a card in front of
the operator for every merged ticket: a merged PR leaves the open list, and `openPrForIssue` cannot
tell that from "there was never a PR".

Only a **whole-issue origin** may declare (`conclusionOrigin`). `issue:<n>:part:<slug>`,
`issue:<n>:plan`, `pr:<n>:*` and `job:<id>` are refused, each with its own reason. That is
the structural half of _"done" means the issue is finished, not my slice of it_: a part agent has no
verdict to cast, because the plan roll-up already speaks for the issue.

Storage is the `issue_conclusions` table, keyed on the `issue:<n>` origin — one row per issue,
overwritten per declaration, and deliberately **not** hung off an agent row the way a `note_progress`
note is: a conclusion belongs to the issue and outlives every agent that touched it, including across
a replan. Clearing is a delete, so `undeclared` has exactly one representation.

**Nothing gates pickup on it.** `buildStateSnapshot` ships it per issue as `conclusion`, beside
`pickup`, and the cockpit draws a chip and a toggle; the only consumer that acts is rule `work-item-back-to-pickup` (see
[the dispatcher spec](dispatch.md)). Gating pickup directly would make a `done` verdict silently
veto an item the operator had deliberately moved back to a pickup state — the work-item state stays
the source of truth for pickup, which is also why moving the ticket in the tracker _is_ the override
and no signal-based expiry is needed.

A `more_work` verdict cast **by an agent** is appended to the next dispatched agent's prompt for that
issue (`outstandingWorkNote`), attributed and quoted so it does not read as the harness's own
instruction. Appended rather than filled into a template placeholder, for the reason a rejected
proposal's note is: an operator override omitting a new token would silently drop it.

An **operator's** `more_work` carries no note into that prompt, and never did — the fixed
`Set by the operator from the cockpit.` said only _that_ there was more. What the operator has to say
travels beside the verdict instead, as an **instruction**: its own append-only row, several to a goal,
appended to every dispatch on it until an agent concludes
([execution](execution.md#the-operators-own-instructions-reach-the-agent),
[store](store.md#operator-instructions-on-a-goal)). The cockpit writes the pair in one act
([http-api](http-api.md#post-apiissuesnumberinstruction)), because either half alone does nothing: an
instruction on a parked item is read by nobody, and a verdict with no instruction re-dispatches an
agent onto the ticket that already produced the thing the operator was unhappy with.

That act **restarts the goal** as well as writing the rows, and it has to: an operator presses
**More work** on a goal that looks finished, which is exactly a goal the funnel has parked. So the
route retracts a standing delivery (below) and sends a plan that has rolled up `complete` back to a
planner. Both are argued where the route is specified,
[http-api](http-api.md#post-apiissuesnumberinstruction).

Consequence worth knowing: on a provider with no work-item state machine (GitHub, the fake) a
conclusion is recorded and displayed but changes no dispatch — there is no review state to be parked
in, so there is no bounce-back to suppress.

### Blocked parks the goal for you

`conclude_work` has a third status beside `done` and `more_work`: **`blocked`**, with a required
free-text `reason` — what stopped the agent, in its own words — beside the usual `note` of what it got
as far as. It is for an agent stopped by something that is **not this goal**: a base branch somebody
else broke, a service that is down, a defect in code nobody is touching. Telling that agent to carry
on makes it spin, and sending the goal back round sends the next agent into the same wall.

**It writes no conclusion**, and that is what makes it a park rather than a failure. `done` and
`more_work` are the agent's statement about the _work_; this says the work could not be attempted, so
there is nothing to declare about whether the goal is finished — and a `more_work` row written here
would send the goal straight back to pickup. It is not a fifth member of the verdict matrix
([store](store.md#issue-verdicts-and-the-exclusion-matrix)) for the same reason: those four
answer _is the work finished_ and clear the ones they contradict, and a block that cleared a delivery
would hand delivered work back to the fleet. Standing instructions on the goal are settled, as any
conclusion settles them.

**A supervisor above the goal hears it first** and may release it, at most twice a goal
([guidance](guidance.md#a-block)). The goal is parked meanwhile. What follows is a block that reaches you.

**Its exit is then you, and only you.** The block is an **escalation**, raised by the harness rather than
by the agent: `recordBlocked` (`src/agents/agentVerdicts.ts`) emits `blocked`, and `wireBlocks`
(`src/escalation/blocked.ts`, threaded through the composition root) opens one escalation carrying the block in its context (`context.blocked`, a `GoalBlock`) and its
prompt saying what the agent said, as `raiseBlock` words it — its first paragraph a one-line headline naming the goal as on
hold, since the cockpit draws the block's reason and note from `context.blocked` rather than from the
prose ([cockpit](cockpit.md#how-an-escalation-card-is-laid-out)). That escalation is the block's **only record**: the goal is held
exactly while it is open, which `blockedGoals` reads off the open escalations and the blocks still with a supervisor for the pickup chip and
for `eligibleIssues` alike. One record means the hold and the ask cannot drift apart — there is no
block without an item in your queue, and no item whose answer leaves a block behind.

It carries **no `agentId`**, deliberately. Every escalation that names an agent is dismissed when that
agent leaves the fleet ([dispatch](dispatch.md)), and an agent that concludes `blocked` leaves it a
moment later — so an ask that named it would be swept by the very finish it reported, releasing the
goal with nothing read.

In the queue it is an ordinary `escalation` row, titled `On hold: <reason>` (backticks dropped, since the row is plain text) and pressed as
**Release** ([cockpit](cockpit.md#the-ask-queue)). **Answering releases it**, and so does
**dismissing** it: either way the item is gone, and a hold whose item had gone would be a goal parked
for ever with nothing in front of anybody. Releasing writes one **instruction** on the goal
([store](store.md#operator-instructions-on-a-goal)) carrying the agent's reason and, where you
answered, your words beside it — the existing note to the next agent, appended to its prompt and
settled when it concludes. Nothing else is written: the goal simply stops being held, and the funnel
takes it from wherever it was.

Nothing releases it on its own: a block an operator never sees is a goal that never comes back with
nothing red.

**One open block per goal, and a second one joins it.** An agent that concludes `blocked` on a goal
already holding an open block — a part's agent that was running when its sibling stopped, say —
does not open a second ask and is not dropped: `joinBlocks` appends its reason and note to the
standing block, and the escalation is **restated** in place (`EscalationInbox.restate`, prompt and
context rewritten, the item still open). The tool tells that agent the operator was asked, and it is
true — the operator reads both reasons on the one item, and releasing it carries both to the next
agent.

**A block whose issue closed is settled by the harness.** The one exception to "only you": once the
issue is no longer open there is nothing to release, and an ask left up for it is a card nobody can
usefully answer. The pulse's `closedBlocks` pass (`EscalationInbox.tidyClosedBlocks`, `afterVerdicts`,
`readWorld: true`) dismisses every open block whose issue — `issueSubtreeNumber` of its origin — is
absent from the world's open issues, the same absence the issue runs read as closed. It runs only on a
fresh read with no stale source, because a partial read that dropped the issue would settle a live
block. The dismissal is marked `by: 'harness'`, and that release writes **no instruction**: a goal
that is reopened later starts clean, rather than with a note claiming you released it. An issue the
world stops listing for another reason — its watch label taken off, where the provider reads by label —
is settled the same way, which is the right answer: taking the label off is your _no_ to the fleet
working it, so there is nothing left for the block to hold.

## The delivery park (`delivered`)

The consequence above is exactly what this closes. `delivered` is the harness's **own** park, for
the providers that have no tracker park — rule `work-item-in-review`'s review-state hold, generalised off the tracker
onto a row the harness owns. It is written by rule `issue-assess`'s agent (see
[the dispatcher spec](dispatch.md)), by rule `issue-plan`'s planner through `plan_not_needed`, or
by the operator, and unlike a conclusion **it gates pickup**.

It is deliberately weaker than the tracker's `closed` and it is reversible:

- **`delivered`** — the harness believes it has done what it can. Its only effect is to stop pickup.
  **Not terminal.**
- **`closed`** — the human agrees. Tracker status, read never computed, and the only terminal one.

The gap between them is days of testing and sign-off, and that gap is the whole reason the state
exists.

### The three authors

`DeliveryAuthor` is `assessor | planner | operator`, and the three are the same statement made from
three positions rather than three kinds of row.

The **assessor** is the one the table was built for: it judges delivered work, against a checkout of
the delivered state and the harness's own record of what was done. The **operator** is the escape
hatch, as everywhere. The **planner** is the odd one, and it is the one worth stating: it judges a goal
that nothing has started on, and the answer "this is already true of the repository" is one it reaches
often enough that the alternative was work invented to fit a shape — a plan whose one part exists so
that an agent can be dispatched to discover the same thing and conclude it.
→ [tool-channel](tool-channel.md#plan_not_needed), [planning](planning.md#when-there-is-nothing-to-plan)

The author is not decoration. `deliveryHold`'s reason string and the close-out card both name it, from
one `Record<DeliveryAuthor, …>` in `src/delivery/delivery.ts` rather than a ternary per site — a
fourth author does not compile until it has been given words, where a fallback would have called it
"the assessor" and misattributed the verdict quietly. What the author does **not** change is the
park: the row gates pickup, expires and clears identically whoever wrote it, because it is one claim
about one issue.

A planner's verdict is refused where it would contradict something better informed — a replan in
flight, or a standing shortfall — and those two refusals live at the tool's own seam
([tool-channel](tool-channel.md#plan_not_needed)). What follows it is the ordinary tail of a delivered goal:
rule `issue-retro` writes the run up, and that is wanted rather than tolerated, because "the goal was
already met, and here is what we found" is exactly the account an operator wants on the Manifest of a
goal the fleet never worked.

### What ends it

`deliveryHold(delivery, issue, ctx)` (`src/delivery/delivery.ts`, pure) is asked in **two places off
the one predicate** — the dispatcher's `eligibleIssues` filter and `issuePickupStatus` — so the chip can never
promise what the next cycle refuses. Two arms, plus a third clearer that is deliberately not an arm:

1. **The issue is observed in a pickup state again.** The operator moved the ticket, and CLAUDE.md
   already promises that is the override. It cannot be a signal: `worldDiff` emits `issue_opened`,
   `issue_closed` and `issue_linked` and **nothing for a `workItemState` transition**. Reading the
   _current_ state is also sturdier — it survives a restart and a lost baseline, where an event
   between two pulses does not. Adding an `issue_state` event was considered and refused: it would
   make the verdict depend on the harness having witnessed the moment of the move.
2. **Any world transition on `issue:<n>` strictly after the verdict.** The rejection-expiry pattern
   ([execution](execution.md#a-rejection-expires-on-signal)), which covers the providers where arm 1 can never fire. "Any" rather
   than a per-kind list, for `expiringSignal`'s reason: a filter here would be a second opinion
   about which changes matter, sitting nowhere near the rule it second-guesses.

   **"The verdict" is the one standing now, not the first one cast.** A delivery row is overwritten
   in place rather than re-created, so its `decided_at` keeps dating the moment the issue was first
   judged — which is the fact the chip and the reason string quote — while `updated_at` moves with
   each re-cast. The expiry, and the event window `deliverySignalQuery` asks for, are both measured
   against the latter. Against the former, a re-cast verdict is born already expired: the transition
   that ended the last one is still `>` the preserved timestamp and still inside the never-pruned
   window, so once an issue's verdict has been overtaken once, no later verdict on it could ever hold
   again. The re-asked proposal this pattern is inherited from has the property for free, because a
   re-ask is a **new row**.

3. **The operator clears it** (`POST /api/issues/:number/delivered` with `{delivered: false}`). A
   delete, which is why it is not an arm — the absence of a verdict keeps exactly one
   representation. Writing an instruction on the goal
   ([http-api](http-api.md#post-apiissuesnumberinstruction)) is the same clearer reached by a different
   door: the `more_work` conclusion it records retracts the delivery through the exclusion matrix,
   because an operator saying there is more to do here is the opposite answer to the question the
   verdict answered.

**There is no timer arm.** The asymmetry with `proposalHold`'s accepted settle window is the point:
an accepted act waits on the world to _reflect_ something already done, which is a duration; a
delivered issue waits on it to _become_ something else, which is an event. A clock expiry would mean
"delivered for now", and re-picking work that was genuinely delivered is the failure this exists to
stop.

Expiry lifts the hold; it does not retract the verdict. The row stays, so the assessor's summary
remains readable as the last thing said about the issue.

### Why not a third `IssueConclusionVerdict`

A conclusion is declared once by the agent that did the work and **gates nothing**; a delivery
verdict is re-read by a gate every pulse and expires on world signal. Folding them would give
`resolveIssueConclusion` an expiring member its other two do not have, and would overwrite the
working agent's note with the assessor's. So `issue_deliveries` is a separate table — the same
argument [proposals](../../CLAUDE.md) made for a fresh table over columns on `escalations`.

The two are **mutually exclusive**: writing either clears the other, enforced in the store rather
than in a caller, because a caller that remembered one and forgot the other would leave rule `work-item-back-to-pickup`
asking the operator to return an item to pickup while this gate held it. That exclusion, and every other one among the
four issue-verdict tables, is declared as data in `src/store/verdicts.ts` and applied by one internal
writer — see [store](store.md#issue-verdicts-and-the-exclusion-matrix).

## The shortfall — the same verdict's other polarity

An assessment's `more_work` writes `issue_shortfalls`, and the single most important thing about that
row is what it does to this document: **nothing**. It is not a pickup gate, it is not asked by
`issuePickupStatus`, and an issue carrying one is eligible exactly as if it carried nothing —
releasing work is the whole point of the verdict. Its one consumer is
[rule `issue-shortfall`](dispatch.md#issue-shortfall--routing-a-failed-assessment), which routes what the assessor said
fell short.

That is why it is a **separate table** rather than a polarity column on `issue_deliveries`, and the
reason is stronger than the one that split deliveries from conclusions:

|         | `issue_deliveries`                         | `issue_shortfalls`               |
| ------- | ------------------------------------------ | -------------------------------- |
| read by | a gate, every pulse                        | one rule, until it is acted on   |
| effect  | **holds** pickup                           | **releases** work                |
| ends on | world signal, tracker move, operator clear | the arm it named being performed |

One table with a `polarity` column would leave every present and future reader remembering which one
it was holding, from rows that look identical until you read a column — so the two predicates are
kept apart rather than one given a flag.
`test/issueShortfall.test.ts` asserts the split **structurally** — `src/delivery/delivery.ts` names no
shortfall type at all — as well as behaviourally, so a later polarity flag fails a test rather than
quietly holding an issue this row exists to free.

**Both polarities carry the verdict in two fields**, `summary` and `detail` — one line and an
account. The split is made at the tool boundary, where `validateAssessment` refuses a newline in
`summary` ([tool-channel](tool-channel.md#assess_issue)), and it is what lets rule `issue-shortfall` put the
assessor's words on a card as a labelled body instead of splicing them into its own sentence. `detail`
is on **both** tables because an assessment lands in exactly one of them: on only the negative one it
would be silently dropped by every `delivered` verdict. Rows written before the column existed hold
their whole blob in `summary` and null in `detail`, and are not migrated — no rewrite guesses at where
the seams were.

A shortfall and a delivery are mutually exclusive, for the reason a delivery and a conclusion are. A
shortfall and a **conclusion** are not: the conclusion is the working agent's own statement about its
own run and the assessor must never overwrite it, so both rows stand and `resolveIssueConclusion`
ranks them — operator toggle, then shortfall, then the agent, then the plan derivation. Both facts
are cells of the declared matrix in
[store](store.md#issue-verdicts-and-the-exclusion-matrix), where "clears nothing" is written
out rather than being an absent `DELETE`.

## The goal appraisal (`unclear`)

Every gate above asks about **policy**: the watch tag, the workflow state, the cooldown, the attempt
cap, headroom, `resolvePlanRoute`. None of them asks whether the ticket says anything an agent could
act on. So a vague, self-contradictory or already-obsolete issue goes straight into the funnel — the planner
decomposes the vagueness and an operator is asked to approve the decomposition of a question nobody
could answer — and the first signal that anything was wrong is an agent spending its attempt cap and escalating in a
way that reads as its own failure.

The goal appraisal (`src/intake/appraisal.ts`, **unconditional**) is
that missing gate. Rule `issue-appraisal` dispatches a code agent into a read-only checkout of the default
branch ([worktrees](worktrees.md#the-read-only-checkout)), leased under `appraisal/issue/<n>` (origin
`issue:<n>:appraisal`), for a watched open issue nothing has been started for, and the agent casts a
verdict with the `appraise_issue` tool. The checkout is the default branch because the question is
whether the goal makes sense against the repository as it stands; it is read-only because answering
that needs a repository and no branch, and a branch minted for it would never be reaped. It is the mirror of the assessor: `hasPriorWork` is the
discriminator for both, one taking each arm — nothing started means the goal is all there is to
judge, something started means the question was answered by someone acting on it. "Started" means an
origin that could have delivered something, which is the pickup root, a plan's parts, or an
assessment — never the origins where the harness is merely deliberating (`:plan`, `:appraisal`). That
distinction lives in `issueOriginRole` (`src/issueOrigins.ts`); see
[`dispatch.md`](dispatch.md#the-issue-origin-vocabulary) for what counting a planner's own task as work would cost.

| Verdict    | Effect                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `workable` | None on scheduling, unless its **profile proposal** diverges — see below. Stored so the appraisal is not asked again for this text.            |
| `unclear`  | Holds the issue out of rule `issue-plan` — and so out of all implementation — while it stands, and posts the author's checklist on the ticket. |
| _no row_   | Holds nothing. This is what a crashed, killed or capped appraiser leaves behind.                                                               |

### A bug whose cause is not known

`appraise_issue` takes an optional `investigate` flag, honoured only with `workable`: true when the
ticket reports a bug whose symptom is clear and whose cause nobody has stated. The ticket's type and
tags are not consulted — a `Bug` type is how the reporter filed it, not whether the cause is known — so
the appraiser, which has just read the ticket against the repository, is who judges it. The flag is
not stored: the tool puts the investigate label on the issue, **before** it records the verdict, and
only the first time the harness has ever labelled that issue (`issue_investigate_labels`). Nothing
re-applies it — not a sweep, not a re-appraisal of a rewritten ticket — so an operator who takes it off
has the last word. With `unclear` it is dropped: a goal nobody can start from has its questions
answered first. → [bug-investigation](bug-investigation.md)

The investigation it asks for holds rule `issue-plan` while it runs and while
its findings wait on an operator — the hold is the investigation's, owned there, and lifted by removing
the label. No resolution of the findings skips the planner: every fix is planned
([bug-investigation](bug-investigation.md#no-fix-without-a-plan)).

`issuePickupStatus` reports it as its own status, `investigation`, asked after the active and
standing-hold arms and before the plan route, so the chip says why no planner is coming rather than
promising one. Only while the label is on; its reasons, in the order they are tried:

| Reason                                                         | When                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `the investigation findings are waiting on you`                | A current record with no resolution.                                     |
| `you marked the investigation for closing`                     | Resolved _close_.                                                        |
| `you asked for more from the reporter after the investigation` | Resolved _ask_.                                                          |
| `investigation agent waiting on you` (or `its supervisor`)     | No record yet, the investigator is running and has parked on a question. |
| `being investigated before it is planned`                      | No record yet, the investigator is running.                              |
| `investigation on cooldown`                                    | No record yet, and the last investigator is inside its re-dispatch gap.  |
| `awaiting an investigation before it is planned`               | No record, no plan, no work started, and no investigator live yet.       |

The first three are `investigationHold`'s (`src/intake/investigationHold.ts`), the same strings the
dispatcher quotes on the held `superseded` rows, so the chip and the queue cannot disagree. The last
four share `preplanAgentReason` with the appraisal arm, and so share its fail-open: once the
investigator's attempt cap is spent (`escalate` or `hold`) the arm answers nothing and the issue falls
through to the plan route, as the dispatcher does. Both sides read one `InvestigationStanding` per issue
— the current record, whether the label is on, the record in force and the hold — built once by
`investigationStandings` (`src/intake/investigation.ts`), the only place the label rule is applied. `investigation` counts as in flight wherever `planning` does — the
runway ([supply](supply.md)), the Overview's goals in flight and a Feature's fleet holds — and the
cockpit's word for it is _investigating_. The `findings` ask stands on the first reason's case, read
off the snapshot's `investigationHold` rather than this status, which a higher-ranked one can hide
([cockpit](cockpit.md)).

### It is held behind a story's predecessors

The appraisal reads the ticket against the default branch, and the rubric asks it to check that the
things the ticket names exist. Those two together mean a story whose predecessor has not landed is
judged against a repository missing exactly what that predecessor was going to build — and the
schema, interface or migration the ticket names is genuinely absent, which is `unclear`'s own
wording: _names things that do not exist_.

So `issue-appraisal` reads `StageContext.sequenceWaits`, through `StageContext.issueHold`, and is held with `held: 'sequenced'` like
`issue-plan`, queued in Up next with the reason naming what it waits behind
([story-sequencing](story-sequencing.md#the-appraiser-is-held-as-well)). It is held **in front of** the verdict
rather than informed after it, because an appraisal is a record and this hold is not: `appraisalHold`
keys on the ticket's text, so an `unclear` cast for a missing predecessor survives that predecessor
landing and ends only when somebody rewrites a ticket that was never wrong. A held appraiser writes
no row, and appraises the goal on its merits once the predecessor has a branch.

Nothing is held where nobody declared the dependency, which is the ordinary state of a Feature filed
an hour ago. That case is the appraiser's prompt rather than the dispatcher's: `predecessorNote`
tells it what the Feature's siblings are, what an unaccepted order would put this story behind, and
that work which has not happened yet is not a gap in the ticket
([story-sequencing](story-sequencing.md#what-the-appraiser-is-told)).

### What the appraiser judges against

A story an agent can start on says three things, always — **the problem** (who has it, why it
matters), **what success looks like** (observable, so someone could tell done from not done), and
**its words defined** where they could mean two things — and, where the change implies it, three more:
a **design or mockup** for a UI change or an exact description of layout, states and behaviour; an
**example of the shape** for data going in or out; **links to the specs or docs** it relates to.
Implementation hints and an out-of-scope list are welcome and never required. The rubric is stated
once, `STORY_RUBRIC` in `src/mcp/goalAppraisal.ts`, and the prompt, the tool description and the
skill all render it from there.

**It is judged on substance, never on headings.** The target repository is any project on any
tracker, so no template can be assumed, and a deterministic pre-check — required sections, keyword
matches — was rejected for exactly that reason: it would pass a ticket that has the heading and fail
one that answers the question in a paragraph. The appraiser has to run anyway, and it is the only
thing that can tell whether "the export" names something the repository has. The conditional items
are conditional on the appraiser's reading of what the ticket implies, not on a flag.

An `unclear` verdict carries **`missing`** beside its summary: one entry per gap, each phrased as
the question the author has to answer, required and refused when empty (`validateGoalAppraisal`).
The summary says why the appraiser could not start; the list says what the author does about it.
A refusal with no list is a refusal with no next step, which is the report that got this built:
people found the harness hard to redirect once it was running, when the design is that they never
need to — a good ticket, a plan review, a PR review — and the missing piece was the harness telling
them what a good ticket is, on the ticket, before anything ran.

### Block or inform, and why blocking is safe

It blocks — informing is what the cockpit already does for every other verdict, and would leave the
dispatch this exists to prevent happening anyway. Three things stop that becoming the most effective
way to stop the harness working:

- **Silence holds nothing.** Only an explicit `unclear` gates. An appraiser that crashes or spends its
  attempt cap writes no row and the issue goes on to the planner, with **no escalation** —
  the assessor's fail-open, for its reason. (The planner's own fail-open is gone: a planner that
  writes no plan escalates, [planning](planning.md#a-planner-that-writes-no-plan-escalates), because
  nothing is implemented without one. The appraiser's fail-open only ever reaches the planner.) This is also
  `undeclared`-vs-`more_work` again: the harness acts on what was said, never on silence. Holding on
  a spent cap was considered and rejected: a cap is spent by an appraiser that could not _run_ —
  a crash, a kill, a bad launch — which is an operations failure and says nothing about the ticket,
  and every test downstream of the funnel reaches the planner by spending exactly this cap.
- **The hold expires on its own** when the ticket is rewritten (below).
- **The operator can clear or override it** (`POST /api/issues/:number/appraisal`), from either cockpit:
  a refused goal is raised **in Needs you** as an `intake` row, which quotes the appraiser's sentence
  whole and puts the override under it, and is marked with a lamp in the tickets list
  ([cockpit](cockpit.md#intake-is-raised-in-needs-you-and-marked-in-the-list)). Needs you rather than that
  list alone, because a hold nobody sees is a goal stopped for good, and the tickets tab is a page an
  operator opens to groom the backlog rather than to find out what is waiting on them. Only a refusal draws the affordance — a
  `workable` verdict blocks nothing — and clearing is a distinct third option rather than the same
  toggle's other end.

### What ends a hold

`appraisalHold(appraisal, issue)` (pure) is asked in **two places off the one predicate** — the dispatcher's
`eligibleIssues` filter and `issuePickupStatus` — so the chip can never promise what the next cycle
refuses. One arm, plus two operator acts that are deliberately not arms:

1. **The goal text changed.** The row stores `goal_ref`, a NUL-joined fingerprint of the title and
   body the verdict was cast against (`goalFingerprint`), taken from the _task_ rather than re-read
   from the world — so an edit made while the appraiser was running is not silently swallowed. A
   different fingerprint means the verdict describes a ticket that no longer exists: the hold ends
   and the issue is appraised again. It cannot be an event:
   `worldDiff` emits nothing at all for an edit, and adding one would make the verdict depend on the
   harness having witnessed the moment — so a ticket rewritten while it was down would stay parked
   forever.
2. **The operator clears it** (`{verdict: null}`) — a delete, which is why it is not an arm — or
   overrides it to `workable`, a write of the same row.

No world transition ends a hold. A reopen or a link does not answer "what does done look like", and
releasing on one would put the same unanswerable text straight into the funnel with no re-appraisal:
a gate the ticket can pass unchanged is not a gate. The answer has to land **in the ticket**, where
the next agent reads it, and the comment on the ticket says so in as many words — replies are not
read. No world events are read for the appraisal at all.

### The second arm: an unanswered profile proposal

The appraiser also proposes which model profile the goal's work should run on, and a proposal that
**differs from what is already standing** holds the funnel until it is answered — and from a `workable`
appraisal the harness answers it itself straight after the verdict, with an undo
([issue-pickup](issue-pickup.md#a-proposal-is-taken-without-asking-and-can-be-put-back)). Same predicate,
same two call sites, and the same safety argument as above pointed at a second question:

- **An absent proposal holds nothing**, exactly as silence does for the verdict — a crashed, killed or
  capped appraiser, an `unclear` verdict, or a deployment with no `agentModels` all leave the issue to
  the funnel it would have entered anyway.
- **Agreement holds nothing and costs no click.** Whether the proposal diverges is decided once, where
  it is written and the tag and config are both in hand, and stored as `profile_answered_at` — so this
  arm is a two-field read with no config threaded into it.
- **It expires on nothing but an answer.** Arm 1 (the text changed) and the row being cleared end
  it, and so does the operator answering — one click on either side, through
  `POST /api/issues/:number/profile`, which writes the tag and settles the question in one act.

The hold's string names the proposal — `the goal appraisal proposes running this on "deep"`. A refused goal
is reported ahead of an unpriced one: there is no point pricing work that is not going to start.

**Because it expires on nothing but the answer, it is also a row in the cockpit's queue rail**
(`profile`, [cockpit](cockpit.md#the-ask-queue)) rather than a band on the goal's own page
alone. Every other hold clears itself on something — the world moves, a window turns over, an agent is
resumed — and this one does not, so an operator who never opens that goal's page has a goal stopped
for good with nothing anywhere saying so. The queue is what the harness has for "only you can end
this".
→ [issue-pickup](issue-pickup.md#the-gate-the-appraiser-proposes-a-human-confirms)

## Pinning one goal to a profile

`byRule` prices work by **kind**, which is right as the default axis — it is the vocabulary
`Task.rule` and the decision log already share. It has no answer for the case an
operator actually hits: _this issue is harder than the rule it arrived on._ Editing config moves every
`plan-part` in the fleet, which is both too big and too slow to be the answer to one hard ticket.

The answer is a **tag on the ticket**:

```
${labelPrefix}-model-<profile>
```

written through `connector.setIssueLabel` — the same seam, and the same gesture, as the watch toggle,
so Azure DevOps needs no separate answer. Writing one clears the others.

The chain a dispatch resolves through is then three levels, in `resolveAgentProfile`:

| Level     | Where it comes from                            | `Task.profileSource` |
| --------- | ---------------------------------------------- | -------------------- |
| pin       | the plan part's `profile`, else the goal's tag | `pin`                |
| `byRule`  | the dispatch rule that proposed the run        | `rule`               |
| `default` | the fleet-wide fallback                        | `default`            |
| —         | nothing configured: pass neither flag          | (null)               |

- **The pin is keyed on the origin, never on the run.** That is what keeps `resolveAgentProfile` pure:
  a retry runs the same profile, a re-dispatch resolves the same one, and a boot-resumed agent
  re-launches on what its task row stored. Escalating on attempt count would break all three, and is a
  separate argument — see [runtime](runtime.md#launch-arguments).
- **It wins in both directions.** A pin is not an escalation; the same mechanism pins one noisy goal to
  the cheapest profile. The word is _pin_, not _bump_, for exactly that reason — you name a profile,
  not a direction.
- **It reaches every dispatch on that issue's origins, with two carve-outs.** `issue-retro` runs on its
  `byRule` entry whatever the goal is pinned to: a retrospective **gates nothing**, so inheriting a deep
  pin is real money on a write-up no dispatch reads. `issue-appraisal` runs on its own entry because it is
  the stage that _produces_ the pin. Both are carved out by origin family in `pinnedProfileFor` (`src/intake/profilePin.ts`).
  Nothing outside the `issue:<n>` subtree is pinned at all, so the CI and review rules on a pull request
  the work produced resolve on `byRule` — following a pin down that lineage is a second mechanism.
- **A tag naming no configured profile is ignored, and never parks anything.** Config is the operator's
  own file and is refused at boot by name; a label is typed on a ticket by a human the harness cannot
  refuse, so the only choices are falling back to the rule's entry or parking a watched issue over a
  typo. `resolveModelTag` falls back and reports the tag it ignored, which the cockpit draws. Two valid
  tags resolve to the **deeper** one — ranks are unique, so there is always an answer, and quietly
  taking the cheaper of two is the failure that reads as ordinary output.
- **A plan may name a profile per part**, which beats the goal's pin for that part alone. The planner
  writes it, because it is the stage that just cut the decomposition and knows which part is the hairy
  one; the cockpit can override it. Clearing a part's profile is not the same as naming the goal's:
  a cleared part _inherits_, so re-pinning the goal later moves it too.
- **Nothing needs enabling.** Pins are on wherever `labelPrefix` and `agentModels.profiles` are both
  set, and off — completely, with no control drawn — where either is missing.

### The gate: the appraiser proposes, a human confirms

`appraise_issue` asks the appraiser for a profile alongside its `workable`/`unclear` verdict, enumerating
this deployment's own profiles with their descriptions. The appraiser is the right author because it is
the only stage that reads the ticket against the repository **before** anything is spent, and it is
already dispatched in front of every fresh issue. It necessarily runs on its own `byRule` entry.

Naming the operator's profiles directly, rather than an abstract difficulty scale, deletes the
`byDifficulty` mapping table a scale would have needed — and the mapping is exactly where the meaning
would be lost, since an operator who splits `deep` into two knows what the two are for and a fixed
vocabulary cannot be told.

**A proposal that differs from what is already standing holds the funnel** until it is answered
(from a `workable` appraisal the harness answers it itself, straight after the verdict, and shows it
with an undo — [below](#a-proposal-is-taken-without-asking-and-can-be-put-back)),
as a second arm on `appraisalHold` — see [the second arm](#the-second-arm-an-unanswered-profile-proposal). Blocking rather than informing, for the
reason the `unclear` arm blocks: informing is what the cockpit already does for every verdict, and the
dispatch the gate exists to price correctly would happen anyway. What makes it safe is what makes the
first arm safe:

- **An absent proposal holds nothing.** An appraiser that crashes, is killed, spends its attempt cap or
  simply names no profile leaves the issue to the funnel it would have entered anyway, on its rule's
  own entry. So does every `unclear` verdict — a goal nobody could start from has no work to size.
- **Agreement holds nothing, and costs no click.** The divergence is decided **once**, where the
  proposal is written and the ticket's tag and the operator's config are both in hand
  (`AgentManager.recordAppraisal`), and a proposal that matched what was standing is stored already
  answered. So the gate itself is a two-field read with no config threaded into it, and no caller can
  forget a lookup and gate the whole fleet by accident.
- **The answer is recorded, not the choice.** The operator's click writes the tag _and_ stamps
  `issue_appraisals.profile_answered_at`. What was chosen is the tag; a second copy of it on the row would
  be free to drift. This is also why "keep mine" works — the tag goes on deliberately disagreeing with
  the appraiser, and a gate that re-read the disagreement would ask the same question for ever.
- **It does not expire on world signal**, unlike the `unclear` arm. A comment or a link is how a human
  answers "I could not act on this goal"; it is not how they authorise spending more than the rule
  allows. Three things end it: the operator answering, the ticket being rewritten (a new fingerprint,
  so a re-appraisal proposes against the current text), and `clearAppraisal`.

### A proposal is taken without asking, and can be put back

After a `workable` verdict is recorded, the `appraise_issue` handler awaits the `handleAppraisal`
seam (`src/handled/handled.ts`), which pins a still-divergent proposal — cheaper or deeper — through
`applyProfilePin`, the same function the operator's click uses, and records it on Handled for you
with the profile that stood before ([handled](handled.md)). The gate itself is untouched: the
proposal is divergent for the moment between the verdict and the pin, and answered after it.

- **Spend can rise without a click, and the record is what makes that acceptable.** Every pin is on
  the Handled for you page with an undo that writes the old tag back. Cheaper and deeper proposals are both
  taken and reviewed afterwards, which is the operator's choice.
- **It fails safe.** `applyProfilePin` removes the other model tags before adding the wanted one, so
  a write that fails part-way leaves no stray tag behind; the proposal stays divergent, no row is
  recorded, and it waits for the operator as before.
- **Only with `workable`.** An `unclear` verdict carries no proposal to apply.
- **Only the fleet's appraiser.** An operator appraising a goal themselves is already looking at it.

The tag therefore holds the **resolved answer**, not an operator override sitting beside an inferred
one — which is what collapses the precedence chain to one lookup at dispatch. Who decided is still
answerable: the appraisal row keeps what was proposed, and a difference between it and the tag is a human
having intervened.

## Where the goal belongs: the placement proposals

The appraiser also says **where the goal belongs on the backlog** — the container work item it should
hang off, and the area path that puts it on a team's board. Both can be missing on an item the fleet
then works perfectly, and both fail the same silent way: the work is done, the pull request merges,
and the ticket is invisible to whoever plans the backlog.

**It is not a third arm of `appraisalHold`, and it holds nothing.** That is the whole difference from the
profile proposal above, and it is a difference in kind rather than degree: a wrong profile spends real
money irreversibly before anybody sees the result, so it must be settled first; a missing parent costs
nothing at dispatch and is fixable at any point afterwards. So `appraisalHold` is untouched, and so is
`goalFingerprint` — which fingerprints goal **text** on purpose, and a metadata edit is not a goal
edit.

### The question's lifetime is derived, not stored

A question is asked while these hold, all read fresh on every snapshot
(`placementAsks`, `src/intake/placement.ts`):

1. the operator has not answered it, and
2. the **live** work item still lacks the field —
3. and, for the **area path only**, the appraiser proposed a value.

Condition 2 is what ends it in the ordinary case. An operator who sets the parent by hand in the
tracker makes the row disappear on the next world read — no timer, no world event to have missed, and
nothing to remember. It is `appraisalHold`'s fingerprint arm pointed at a different fact, and a lookup
against current state for the same reason.

**A proposed area path is applied by the harness, not asked.** After a `workable` appraisal,
`handleAppraisal` (`src/handled/handled.ts`) writes the proposed area path through `settlePlacement`
and records it on Handled for you with the old path, so the operator can put it back
([handled](handled.md)). The question below is what is left when that write fails. The parent
question is still asked: there is no undo for setting a parent.

### The parent question is the fact; the area path question is the proposal

Condition 3 does not cover the parent, because there it would make the commonest reading of a board
**silent**. The candidate containers reach an appraiser only through `relatedWorkNote`, off a world
list narrowed by tag and assignee — so on a project whose open Features are simply not in that
narrowed list, the appraiser is offered nothing to name, names nothing, and no question would be put
to anybody, while an orphan nobody was asked about looks exactly like an item that is properly filed.
The goal page's orphan warning makes the same argument
([cockpit](cockpit.md#a-goal-with-no-parent-feature)), and the rail takes the same reading.

So the parent question is asked because **the live item hangs off nothing** — whoever did or did not
suggest what to do about it. The proposal, where there is one, is what the question _offers_: the row
leads with "use #345" when the appraiser named one and with the container list when it did not, which
is a difference `ParentPicker` already drew. An appraisal fingerprinted against text the ticket no
longer carries counts as **no appraisal**, so a rewritten ticket asks again with nothing offered
rather than standing on an answer given about something else.

The area path stays gated on the proposal, and the asymmetry is the point: there is no equivalent gap
on that side. The project's tree is read whole through `AreaPathDirectory` and handed to the appraiser
as a closed enum on the tool itself, so an appraiser that can answer at all is always in a position
to. A node it did not pick is a node the harness has no opinion about, and a row offering the operator
the whole tree with no first choice is a directory rather than a question.

**Which items are expected to have a parent is `issueParentedTypes`**, and the question is asked
through `isOrphanIssue` — the same predicate the prompt note uses, so the appraiser and the cockpit
cannot form two opinions about one item. It reads the operator's type policy for the reason
`issueBugType` is its own key: what a process template calls the thing a team works is exactly what
varies between projects, and a closed word list in the source decides — silently, and only on the
projects that named their types something else — that no item on the board is expected to have a
parent at all. `[]` turns the orphan report off, as `issueContainerTypes: []` turns its own gate off.
→ [configuration](configuration.md)

A goal with **no appraisal row at all** still ships no `placement`, because the list is carried inside
`issue.appraisal` on the wire. A goal picked up before the appraiser ran is the goal page's orphan
warning's case, and it is drawn there ([cockpit](cockpit.md#a-goal-with-no-parent-feature)).

**An Azure work item is never _without_ an area path.** An item nobody has classified sits on the
project **root** node, so "missing" is equalling the root — compared on a normalised form, because
Azure echoes whatever separator and casing were written. A reader that tested for an empty string
would find nothing missing anywhere, on every project, with nothing red.

### Three answers, because nothing else ends it

The operator takes the proposal, supplies a different value, or says it does not apply. The first two
end the question by changing the work item, which condition 3 then sees; the third changes nothing out
there, so it is stored (`parent_settled_at` / `area_path_settled_at`). Without it a goal that
legitimately has no parent would sit in the needs band for ever — the profile gate gets its third
answer free by blocking, and this one does not.

All three stamp the row, not only the third: the derived read is a pulse behind the write, and a
question that came back for one refresh would read as a click that did not take. The stamp is scoped
to the row's `goal_ref`, so a **re-appraisal against rewritten goal text asks again** — the ticket having
been rewritten is the one signal that the old answer may no longer be the right one.

### What the appraiser is offered, and what it may say

The two fields are different in kind, and the tool treats them differently
(`validateGoalAppraisal`):

| Field       | How it is answered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parent`    | A work item number, **free**. The open containers the harness can see are already appended to the appraisal prompt (`relatedWorkNote`, `candidateParents`), and they are a suggestion rather than a closed set — a board is narrowed by tag and assignee, so the right container is often not in it. A hallucinated id costs nothing: a human sees the number, linked, before anything is written. Omitting it costs nothing either, and no longer costs the _question_: the missing-parent row is drawn off the item, not off this argument. |
| `area_path` | **Only from the offered set.** A path has to match a node exactly, and a plausible near-miss — the right team spelled the wrong way, a node renamed last quarter — is refused by the provider and visibly wrong to nobody before then. The harness reads the project's tree and offers it; the answer is stored in the provider's own spelling, since that is the string the write has to carry.                                                                                                                                              |

Both are **optional**, unlike the profile. A profile is required because every dispatch runs on one,
so an omission is indistinguishable from "the default is right"; most items already have a parent, the
tool cannot see whether this one does, and an argument required of every appraisal would make a proposal
for an item that needs none the common case. Both are dropped on an `unclear` verdict, for the
profile's reason: a goal nobody could start from has no work to file anywhere.

The area tree is read through `AreaPathDirectory` (`src/intake/areaPaths.ts`), refreshed from the
pulse under its own TTL because both readers — the tool's argument schema and the state snapshot — are
synchronous. A failed read **leaves the last good tree standing** and records the failure; emptying it
would silently retire the argument and make every item read as classified, neither of which is red.
The offer is capped at 40 nodes and says how many it left out, so a cut list is never read as the
complete set.

### The write is the harness's

The appraiser proposes and does nothing else. Applying a proposal is an operator's answer — a cockpit
click, or `goal_placement` on the desktop channel ([tool-channel](tool-channel.md#the-escape-hatches-a-gate-has-to-have))
— through `POST /api/issues/:number/parent` or `/area-path` → `ActionSink` → the Azure adapter, the
discipline `src/tickets/filing.ts` states, and for its reason: an instruction in a prompt is only as reliable as
one model's memory of one line. There is no `az boards work-item update` anywhere, and no shell command
handed to a model.

**Azure only.** A hierarchy parent and a classification node are things only Azure DevOps reports and
only Azure DevOps accepts, so the whole feature is absent on GitHub — the way `filingType` and
`ticketAssignee` are (`src/tickets/ticketTypes.ts`, `src/tickets/ticketAssignment.ts`). The snapshot also gates the
questions on the sink being **able** to make the write (`canPlaceWorkItem`), so a proposal nobody can
act on is never drawn.

**Tickets the harness files itself** — a brief, a deferred finding, unrecorded work, an
operator-raised bug — are out of scope: for those the value belongs on `IssueCreateInput` at creation
rather than proposed afterwards. When that lands it should call the same two sink methods, since Azure
cannot create an item already parented (`createIssue` already does that two-write dance for
`relatedTo`).

**Goals already in flight are never asked.** The appraisal runs once per goal fingerprint and only on
issues with no prior work, and that trigger is deliberately not widened here: a sweep over goals that
are already under way is a different rule with its own dispatch cost.

The hold's string names **what happened and nothing else** — `the goal appraisal could not act on this
goal`, or `you …` for an operator's own verdict. The appraiser's words and the time it decided are not
folded into it: this is one reason among several on a row that already carries the whole `IssueAppraisal`,
so a caller that wants the quote reads it there. Folding them in made the longest string the cockpit
renders — a paragraph and a raw ISO timestamp inside a chip built to be scanned. The World panel puts
the summary and a relative time in that chip's `title` instead.

**There is no timer arm**, for `deliveryHold`'s reason: a refused goal waits on the world to _become_
something else, which is an event, not a duration. A clock expiry would re-ask a question whose
answer has not changed, at the price of an agent each time.

### The comment on the ticket

An `unclear` verdict is also asked as a question **on the item itself** — one living comment,
written through `IssueCommentCapable.upsertIssueComment` and edited in place, by `AppraisalDesk` on the
pulse beside the plan reconciler. Without it a blocking gate would
refuse a ticket and tell only the cockpit, while the person who can end the hold in one edit is
usually not looking at it.

It is mechanical bookkeeping in the sense `set_work_item_state` and the plan status comment are — so
it does not go through the proposal machinery at all, and what keeps that from
being a licence to chatter is the one-comment rule. It is written only when the body changes, the
comment ref is dropped when the ticket's text changes (a genuinely new question gets a new comment
rather than overwriting the record of the old one), and a hold that has ended is **retracted** on the
thread rather than left standing. It is the appraisal's only outbound act: nothing is closed, rejected,
labelled or edited.

**The comment is the next step, not only the verdict** (`renderAppraisalComment`). Under the
appraiser's summary it renders `missing` as a checklist — `- [ ]` per entry, in the tracker's own
markdown — then says exactly what ends the hold and what does not: _edit this item so the
description answers the points above; that alone is enough, no button to press; replies here are not
read by the agents._ And it offers help with the edit: _open the project in Claude Code and run
`/lubbdubb:clarify <n>`_ — the plugin's `clarify` skill ([validation](validation.md#the-skill)), which reads
the verdict and the list through `goal_read`, works through them with the author against the
repository, and drafts the rewrite. Nothing is deep-linked from a tracker comment because a
`claude://` URL is not a link there; the command is spelled out instead, namespaced, because a plugin
skill is never reachable unqualified ([tool-channel](tool-channel.md#the-plugin)). A row from before `missing`
existed renders no checklist and still says the rest.

Because it is the harness explaining, on somebody else's ticket, why it will not act, the operator
must be able to read it without opening the tracker: `/api/state` ships it as `issue.appraisal.commentRef`
— a canonical comment ref beside the verdict, resolved through `buildRefUrls` like every other link
(see [integrations](integrations.md#comment-refs)). The cockpit draws it on the issue row **beside** the two
appraisal overrides, never among them: those change the verdict, this only opens what was already said. A
verdict whose comment has not been written yet, and a provider that cannot build a URL, both draw
nothing.

### The note it leaves on the pad

Answering the question above means finding the code the ticket is about, and that orientation is the
appraiser's by-product, not its verdict: `appraise_issue` takes a verdict, a summary and a profile
proposal, and the summary is written to justify `workable` or `unclear` rather than to be a map. So
the prompt asks for **one scratchpad note beside the verdict** — where in the repository the goal
lives, what was read to decide, and what shape the work looks like from there.

Nothing was added to carry it. The appraiser runs on origin `issue:<n>:appraisal`, `padOriginFor` already
resolves that to the goal's pad, `scratch_append` is already granted on an issue subtree, and
`priorWorkBriefing` already renders the pad to every later agent on the goal, capped, oldest-first
and attributed ([execution](execution.md#what-earlier-agents-worked-out-reaches-the-next-one)). The whole
change is the wording of `issue-appraisal`, and it is deliberately bounded by it:

- **The note is asked for on `unclear` too**, and is worth more there. That hold ends when somebody
  edits the ticket, and the agent dispatched next benefits from knowing what the appraiser went looking
  for and did not find — which is exactly what the refusal's summary does not say.
- **It does not blur the "do not implement" line.** The appraiser still writes no code, opens no pull
  request and edits no ticket; the prompt says the note is an observation and not a head start, next
  to the sentence that refuses the rest.
- **It is testimony, not instruction**, because that is how the briefing presents it — a reader is
  told to check anything it relies on. The appraisal prompt claims no more authority for the note than
  the framing it will be read under gives it.
- **A paragraph, not a transcript.** `MAX_PAD_NOTE` is 4 000 and an over-long note is _trimmed_
  rather than refused (`src/scratch/pad.ts`), so a rambling note fails by silent truncation. The
  prompt asks for the size that fits.

The appraiser writes no files, so `agent_files` records nothing for it and the touched-file briefing
renders nothing from an appraisal: the pad is the only channel out.

Prompt templates are operator-overridable, so a deployment that has already overridden `issue-appraisal`
keeps its own body and gets no note. That is the ordinary cost of an override and needs no mechanism
— it is not a bug.

### The watch gate

The appraisal applies only to issues that already pass the watch gate — it never filters an untagged
tickets tab. So it does second-guess an explicit operator signal, and is argued for on that basis: the
tag says _work this_, and the appraisal's answer is not _no_ but _with what?_. A question, asked once,
that the operator ends by rewriting the ticket or clearing the verdict.

### Cost

With `planning`, `assessment` and `appraisal` all on, one issue can spend **three agents** before a line
of its work is written. All three are on by default and each is one switch away from off; the cost is named here rather
than discovered. A bug carrying the investigate label spends a fourth, the investigator, between the appraisal
and the planner ([bug-investigation](bug-investigation.md#cost)).
