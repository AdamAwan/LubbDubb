---
summary: 'The menu the rules offer, free moves, picks, and the arbiter'
area: core
owns:
  - src/dispatcher/supervisedDispatcher.ts
  - src/dispatcher/moves.ts
  - src/dispatcher/moveSort.ts
  - src/supervisor/menus.ts
  - src/supervisor/tools/{menuPick,picks,hold}.ts
  - src/system/systemFleet.ts
  - src/plans/supervisorSignoff.ts
  - src/supervisor/tools/planSignoff.ts
---

# Moves

A move is one thing a supervisor can choose to have happen. Most are offered to it: the rule pipeline
works out what is legal for each goal and the supervisor picks. A few are its own.

## Invariants

- **Nothing with a goal is executed unless a pending pick names it**, except a plan's approval card, which [goes straight to the operator](#a-plan-goes-straight-to-the-operator), and the card for an amendment the operator wrote, which [does too](#an-operators-amendment-goes-straight-to-the-operator), and [an expired build's retry](#an-expired-build-is-retried-without-a-pick); the rest of the menu is offered and waits. → [§](#the-menu) · `test/supervisorMoves.test.ts`
- **A supervisor can pick only a move that is on its goal's menu when the pick is made**; anything else is refused. → [§](#picking) · `test/supervisorMoves.test.ts`
- **A pick stands until it is executed, rejected, skipped or leaves the menu**, so a move deferred for want of a slot is retried without waking anyone. → [§](#picks) · `test/supervisorMoves.test.ts`
- **Picked and free moves are ranked and cut to headroom together, by the harness**; no supervisor can jump the queue or exceed the fleet's cap. → [§](#the-arbiter) · `test/supervisorMoves.test.ts`
- **A note from the supervisor is appended to the worker's prompt, never interpolated**, so an operator's template override cannot drop it. → [§](#picking) · `test/supervisorMoves.test.ts`
- **Every move becomes an action in the existing vocabulary and is executed by the existing executor**, so authorization, admission and the decision log apply unchanged. → [§](#validation) · `test/supervisorMoves.test.ts`

## The menu

The dispatcher is always `SupervisedDispatcher`
(`src/dispatcher/supervisedDispatcher.ts`, constructed in `src/system/systemFleet.ts`). Each cycle it
runs the rule pipeline with a gate (`MoveSort`, `src/dispatcher/moveSort.ts`) that sees every action
and candidate the stages produced, **before** ranking and the headroom cut, and sorts them:

- An action whose subject names an issue goes on that goal's **menu**. The subject is the action's
  `originRef`, else its escalation context's `originRef`, else `pr:<n>` for an action on a pull
  request. A `pr:` subject belongs to the goal its pull request delivers: its plan part's goal, the
  issue that links it, or its `issue/<n>` branch (`goalOfAct`, `src/dispatcher/moves.ts`).
- Anything else [passes through](#pass-through).
- A candidate whose origin already has a worker in flight is neither offered nor admitted, as the
  ranking walk would skip it anyway.

A menu item (`MenuItem`) has a `key`, the rule that offered it, the action's type, a one-line
summary — the action's title, or its reason, with `(held: <why>)` where the rule queued it held —
and `held`, the hold itself, where there is one. A held move can be picked; the pick waits until the
hold lifts. One hold is the supervisor's own: a `pr-review-comment` move on a goal with two or more open
pull requests is held `review` until its review decisions cover every unhandled thread across them
([review-across-parts](review-across-parts.md#the-round)). The
key is readable and stable across cycles: type, subject and rule joined by `|`, then whichever of
`prNumber`, `commentId`, `planId`, `amendmentId`, `partId`, `number` and `escalationType` the action
carries, e.g. `dispatch_code_agent|issue:12:part:api|plan-part|partId=p1` (`moveKey`).

The current menus live on one `SupervisorMenus` board per system (`src/supervisor/menus.ts`), which
the dispatcher replaces each cycle and the supervisor's tools read as `deps.menu`.

When the set of keys offered for a goal, each with what holds it, differs from the last set offered,
a `menu_changed` event is enqueued for that goal ([supervisor](supervisor.md#events)) with the menu as its payload. A cycle that
offers the same set enqueues nothing; a goal whose menu empties is told so once. The last set is kept
in memory, empty at boot, so the first cycle after a start announces every menu again. The event's
dedupe key is the goal, the world's snapshot time and the sorted keys, so only a replay of one cycle
collapses: a menu that returns to an earlier set is announced again. A hold is part of the set, so a
move whose cooldown runs out, or whose sequence or question hold ends, wakes the supervisor: nothing
else would, and a supervisor that set a long timer would otherwise sleep past the moment its move
became runnable.

The rules therefore own everything about a move except the decision: the worker's prompt
template, its tools, its model profile, its preconditions, cooldown and attempt caps. A move a rule
would not have proposed is not on the menu.

### Lifting a cooldown

**Lift cooldown** on a goal's header, shown while any of the goal's queued moves is held `cooldown`,
lets those moves run at the next cycle. `POST /api/issues/:number/lift-cooldown { origins }` refuses
an origin the last cycle did not hold on cooldown, then records, per origin, an executed `no_op`
decision carrying `liftsCooldown: <origin>` and starts a cycle. `dispatchVerdict` ignores every attempt
at or before the latest lift for that origin when it times the cooldown; the attempts still count
toward the attempt cap, so a lift never skips the escalation. The lift changes the menu, which wakes
the supervisor ([the menu](#the-menu)); a move it had already picked is admitted at once.

## Picking

`menu_pick { key, note?, reason }`:

- The key must be on the goal's menu now. If not, the call is refused with the keys offered now.
- A key already chosen and pending is refused as already chosen.
- A pick is written ([picks](#picks)), an `action` feed row says `<summary> — <reason>`, and a local
  cycle is triggered.
- `note`, when given, is appended to the dispatched worker's prompt under the heading
  `## Guidance from the goal's supervisor`, at the cycle that admits it. A note on a pick that is not
  a dispatch is kept on the pick and goes nowhere.

`hold { reason }` picks nothing and records that this was the decision.

## Free moves

A free move is one no rule offers. It exists so a supervisor can do work that is specific to its
goal, which is what post-merge testing and watching are ([post-merge](post-merge.md)).

`run_agent { kind, title, brief, pr?, readOnly?, reason }` dispatches one worker:

- `kind` is `code` or `desk` (a scratch directory). A `code` worker works on **the pull request's
  branch**: the goal's open pull request named by `pr`, else its only open one. A planned goal's pull
  requests are its parts', on `issue/<n>/<slug>`; which pull requests are the goal's is
  `goalPullRequests` (`src/localQueue/goalPrs.ts`), the same answer `local_queue_add` uses. With
  `readOnly` it gets a detached checkout of that branch (or, with none open, of the default branch)
  labelled `run/issue/<n>/<id>`, as the assessor's is.
- **It never guesses a branch.** A `pr` that is not one of the goal's open pull requests is refused,
  naming the ones that are; with none named and more than one open it is refused the same way; `pr`
  on a `desk` worker is refused.
- **It never makes up `issue/<n>` for a goal with a plan.** With no pull request open, a writable
  `code` worker is cut on `issue/<n>` only for a goal with no plan (or an abandoned one), or one whose
  parts are all on `issue/<n>` itself (a plan from before parts had branches of their own); any other
  planned goal is refused, because its work is on its parts' branches and git cannot create `issue/<n>` while
  any `issue/<n>/<slug>` exists ([planning](planning.md), and [worktrees](worktrees.md#a-branch-name-git-cannot-create)
  for what the pool does if it is asked anyway).
- `brief` is the worker's prompt, after a short fixed preamble saying it gathers evidence for goal
  #n, reports what it checked with `evidence_record`, saves any screenshot or video under
  `<the goal's validation directory>/<run id>/` ([post-merge](post-merge.md#evidence)), gives anything it
  starts a free port rather than a fixed one, names the branch a `code` worker's checkout is of (and the pull request it belongs to), and
  ends its turn normally. It usually names a
  project skill to run.
- The action is validated by `parseActions` before it is stored, as a pick with no key.
- The worker runs under the dispatch rule `supervisor-run`, whose tools are the universal ones and
  `evidence_record`. The rule is of its own kind, `supervisor`, so it has no position in the
  pipeline and no stage proposes it (`src/dispatcher/rules.ts`).
- Its origin is `issue:<n>:run:<id>`, a family in `src/issueOrigins.ts` whose role is `evidence`, so
  the admission rule that keeps one worker per origin holds.
- Its model profile is resolved like any rule's: `agentModels.byRule["supervisor-run"]` where the
  operator set one, the default otherwise.

The other free moves act at once and are not dispatches: `ask_operator`, `open_conversation`
([reaching-the-operator](reaching-the-operator.md)), `timer_set`, `proof_plan_write`, `verdict_propose`
([post-merge](post-merge.md)), `shelve_worker` ([shelving](shelving.md#shelving)) and, while the local
queue is on, `local_queue_add` ([local-queue](local-queue.md#the-entry)), and `preview_decide`
([previews](previews.md#the-decision)).

One free pick is the harness's, not the supervisor's: answering a shelved worker's question adds a
pick that resumes it, carrying `shelf`; the resumed worker keeps its own rule
([shelving](shelving.md#resuming)).

## Picks

Table `supervisor_picks`: goal, the menu key or the free move's own action, the note, the reason, a
status (`pending`, `executed`, `dropped`) with a line of detail once closed, when it was made and when
it was closed, and the wake that made it. Every decision the executor makes for it is linked back to it
(`decision_links`), the links [the trace](feed.md#the-trace) follows.

- A pending pick is offered to [the arbiter](#the-arbiter) every cycle.
- When the executor's outcome for it is `executed`, `rejected` or `skipped`, the pick is closed
  (`executed`, or `dropped` with the outcome and its detail) and a `move_outcome` event tells the
  supervisor: its summary names the move and says `started` (a dispatch), `done` or `dropped`, and
  its payload carries the executor's detail. `deferred` leaves it pending and wakes nobody. The outcome is read when the cycle ends,
  off the decision rows the executor wrote for that cycle, matched to the pick by the action's key;
  the executor itself is unchanged. A picked move the cut leaves waiting has no row and stays
  pending.
- A pending menu pick whose key has left the menu is `dropped`, with a `move_outcome` event that says
  so. A free pick whose stored action no longer validates is dropped the same way.
- A goal may hold at most five pending picks, menu and free together. A sixth is refused.

## The arbiter

Each cycle `SupervisedDispatcher` hands the rule pipeline's own ranking the candidates that are
picked, pushed or pass through, and nothing else: manual jobs first, then pushed items, then the priorities ranking
([priorities](priorities.md#applying-the-order)), then expedited goals, then the operator's overrides, then
pipeline order, then the headroom cut. Free dispatches are added as
candidates of rule `supervisor-run` right after the `plan-part` stage runs, so in pipeline order they
rank after it. The gate is `DispatchGate` (`src/dispatcher/dispatcher.ts`): `RuleDispatcher.decide`
calls it after each stage and once before ranking.

**Up next** is that ranked list. Each goal's unpicked menu is shipped beside it as `offered` on
`UpcomingPlan` (`OfferedMove`: a menu item, its goal and `since`), added by `withOffered` where the
server sends the queue, so the cockpit can show what a supervisor has not yet chosen and for how
long. `since` is the cycle time at which the menu board first offered the item; the board keeps it
while the item stays on the goal's menu and forgets it when the item leaves or the harness restarts.

### A pushed item

A candidate the operator pushed ([dispatch](dispatch.md#pushing-one-item-through)) is still put on its
goal's menu, so the supervisor sees it, but `MoveSort` admits it **without a pick** (a pick the supervisor made for the same move is still claimed and settled with it), and a review move
is admitted without waiting on the goal's review decisions (it carries them where the round has
them). The operator's instruction is above the supervisor's, and a push that waited on a pick would
be the supervisor deciding whether to do what the operator just asked. The rank puts pushed work first
after `manual-job`, above the priorities ranking.

## Pass-through

Passed straight to the executor, with no supervisor involved:

- Any action with no goal: manual jobs, bot pull-request risk, application-error triage, repository
  lessons, local-queue runs ([local-queue](local-queue.md)), and Feature-level work. That is the rules `manual-job`,
  `local-queue-run`, `bot-pr-risk`, `app-error-triage`, `repo-lesson`, `feature-summary` and
  `feature-sequence` whatever their origin,
  and any action whose issue is of a container type (`issueContainerTypes`).
- A goal's plan approval, `propose_plan` ([below](#a-plan-goes-straight-to-the-operator)), whatever
  `supervisor.passThrough` says.
- The card for a plan amendment the operator wrote, `propose_plan_amendment` with an `operator`
  author ([below](#an-operators-amendment-goes-straight-to-the-operator)), whatever
  `supervisor.passThrough` says.
- Retrying an expired build, `requeue_ci_check`, and rule `pr-ci-gate`'s ask once its attempts are spent
  ([below](#an-expired-build-is-retried-without-a-pick)), whatever `supervisor.passThrough` says.
- Any action whose type is in `supervisor.passThrough`
  ([configuration](configuration.md#supervisor)). The default is the bookkeeping ones:
  `set_work_item_state`, `respond_to_agent` and `no_op`.

### A plan goes straight to the operator

A finished plan is approved by a person, so its supervisor cannot sit on it. When it was a move the
supervisor had to pick, a supervisor that held — believing the operator already had the card, or that
the plan needed revising first — left the operator looking at a plan with nothing to approve, and
nothing woke anyone.

So `propose_plan` is never put on a menu. `MoveSort` passes it to the executor and, where the goal has a live supervisor, adds one caveat,
`supervisor` — _#N's supervisor has not signed this plan off yet_ (`unsignedCaveat`,
`src/plans/supervisorSignoff.ts`) — which the operator ticks like any other to approve without its
view. On a plan with a [card](planning.md#what-the-operator-is-shown) that line is a note and holds nothing:
it is there on every plan the operator is quick to, and only what the supervisor finds is worth a tick. The supervisor is still asked: once the card is raised, `SupervisedDispatcher` enqueues a
`plan_proposed` event for the goal, and while the line stands the goal's wake message has a section
_Your plan, waiting on your sign-off_, with the approach, the card, the parts and
what to [check them for](planning.md#the-supervisors-check-the-card). `plan_signoff { verdict, concerns?, reason }` replaces the
proposal's caveats (`setProposalAction`): `endorse` takes the line off; `concerns` replaces it with
`supervisor-concerns`, carrying its words, to be ticked before an accept. It is refused where the goal
has no pending plan or the plan is already signed off. To have the plan redone the operator rejects it
with a reason, as before.

### An expired build is retried without a pick

`requeue_ci_check` is never put on a menu, whatever `supervisor.passThrough` says. The provider has said
no run is coming and handed over what to retry, so there is nothing to judge; as a move to be picked, a
supervisor that believed the goal was waiting on the operator held it, and the pull request sat on a
build nobody had queued. Its cooldown and attempt cap still apply, and rule `pr-ci-gate`'s
`escalate_to_human` passes through too, since a cap only the supervisor could announce would be the same
silence one step later. A waiting check that needs a worker is still a move its supervisor picks.
→ [dispatch](dispatch.md#pr-ci-gate-a-check-that-waits-rather-than-fails)

### An operator's amendment goes straight to the operator

An amendment the operator proposed with `plan_amend` is approved by the person who wrote it, so
there is nothing for the goal's supervisor to judge before the card goes up. When it was a move like any
other, a supervisor could leave it unpicked believing the card already existed, and the amendment sat
`pending` with nobody asked and nothing reporting it.

So `MoveSort` passes a `propose_plan_amendment` whose amendment (looked up by `amendmentId` in the
cycle's `planAmendments`) has author `operator` straight to the executor, and never puts it on a menu:
the card is raised on the first cycle after `plan_amend`. An amendment an **agent** proposed is still a
move its goal's supervisor picks; its wake says whether that amendment has a card
([supervisor](supervisor.md#the-wake)), and one left without a card past a wake is an ask on Needs you
([needs-you](needs-you.md#an-amendment-nobody-was-asked-about)).

## Validation

Every move ends as an action in the dispatcher's vocabulary ([dispatch](dispatch.md#the-action-vocabulary)) and goes through
`parseActions` and the executor. Nothing about authorization changes: a reply or a merge still needs
the operator's approval or a standing authority, a plan is still proposed to a person, and every
outcome is still a decision row.

## The desks

The pulse desks that record facts keep running: landings, arrivals, reconciliation, retention. A
desk that _decided_ something in v1 keeps doing so only where this specification says it does ([post-merge](post-merge.md#beside-the-proof-plan)).
