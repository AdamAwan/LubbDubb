# 03 — Moves

A move is one thing a supervisor can choose to have happen. Most are offered to it: the rule pipeline
works out what is legal for each goal and the supervisor picks. A few are its own.

> **Not yet built:** everything in this document except the `supervisor_picks` table, the dispatch
> rule `supervisor-run` and the origin family `run`, which exist and are not yet used. Paths in
> italics do not exist yet.

## Invariants

- **A supervisor can pick only a move that is on its goal's menu when the pick is made**; anything else is refused. → [§](#picking) · _no test_
- **A pick stands until it is executed, rejected, skipped or leaves the menu**, so a move deferred for want of a slot is retried without waking anyone. → [§](#picks) · _no test_
- **Picked and free moves are ranked and cut to headroom together, by the harness**; no supervisor can jump the queue or exceed the fleet's cap. → [§](#the-arbiter) · _no test_
- **A note from the supervisor is appended to the worker's prompt, never interpolated**, so an operator's template override cannot drop it. → [§](#picking) · _no test_
- **Every move becomes an action in the existing vocabulary and is executed by the existing executor**, so authorization, admission and the decision log apply unchanged. → [§](#validation) · _no test_

## The menu

In `decider: "supervisor"` the dispatcher is `SupervisedDispatcher`
(_src/dispatcher/supervisedDispatcher.ts_). Each cycle it asks the rule pipeline for every action it
would take, **before** ranking and the headroom cut, and sorts them:

- An action whose origin names an issue, or whose pull request delivers one, goes on that goal's
  **menu**.
- Anything else [passes through](#pass-through).

A menu item has a `key` (stable across cycles: the action's type, origin and rule, and the pull
request or comment where there is one), the rule that offered it, a one-line summary, and the action.

When the set of keys offered for a goal differs from the last set offered, a `menu_changed` event is
enqueued for that goal ([02](02-supervisor.md#events)). A cycle that offers the same set enqueues
nothing.

The rules therefore still own what they owned in v1 except the decision: the worker's prompt
template, its tools, its model profile, its preconditions, cooldown and attempt caps. A move a rule
would not have proposed is not on the menu.

## Picking

`menu_pick { key, note?, reason }`:

- The key must be on the goal's menu now. If not, the call is refused with the current menu.
- A pick is written ([picks](#picks)) and a local cycle is triggered.
- `note`, when given, is appended to the dispatched worker's prompt under a heading that names it as
  the supervisor's guidance.

`hold { reason }` picks nothing and records that this was the decision.

## Free moves

A free move is one no rule offers. It exists so a supervisor can do work that is specific to its
goal, which is what post-merge testing and watching are ([04](04-post-merge.md)).

`run_agent { kind, title, brief, readOnly?, reason }` dispatches one worker:

- `kind` is `code` (a worktree on the goal's branch, or read-only when `readOnly`) or `desk` (a
  scratch directory).
- `brief` is the worker's prompt. It usually names a project skill to run.
- The worker runs under the dispatch rule `supervisor-run`, whose tools are the universal ones and
  `evidence_record`. The rule is of its own kind, `supervisor`, so it has no position in the
  pipeline and no stage proposes it (`src/dispatcher/rules.ts`).
- Its origin is `issue:<n>:run:<id>`, a family in `src/issueOrigins.ts` whose role is `evidence`, so
  the admission rule that keeps one worker per origin holds.

The other free moves act at once and are not dispatches: `ask_operator`, `open_conversation`
([05](05-reaching-the-operator.md)), `timer_set`, `proof_plan_write`, `verdict_propose`
([04](04-post-merge.md)).

## Picks

Table `supervisor_picks`: goal, the menu key or the free move's own action, the note, the reason, a
status (`pending`, `executed`, `dropped`) with a line of detail once closed, when it was made and when
it was closed.

- A pending pick is offered to [the arbiter](#the-arbiter) every cycle.
- When the executor's outcome for it is `executed`, `rejected` or `skipped`, the pick is closed and a
  `move_outcome` event tells the supervisor. `deferred` leaves it pending.
- A pending menu pick whose key has left the menu is `dropped`, with a `move_outcome` event that says
  so.
- A goal may hold at most five pending picks. A sixth is refused.

## The arbiter

Each cycle `SupervisedDispatcher` hands the rule pipeline's own ranking the candidates that are
picked and nothing else: manual jobs first, then expedited goals, then the operator's overrides, then
pipeline order, then the headroom cut. Free dispatches rank after `plan-part`.

**Up next** is that ranked list. Each goal's unpicked menu is shipped beside it as _offered_, so the
cockpit can show what a supervisor has not yet chosen.

## Pass-through

Passed straight to the executor, with no supervisor involved:

- Any action with no goal: manual jobs, bot pull-request risk, application-error triage, repository
  lessons, and Feature-level work.
- Any action whose type is in `supervisor.passThrough`
  ([09](09-configuration.md#supervisor)). The default is the bookkeeping ones:
  `set_work_item_state`, `respond_to_agent` and `no_op`.

## Validation

Every move ends as an action in the v1 vocabulary (`src/dispatcher/actions.ts`) and goes through
`parseActions` and the executor. Nothing about authorization changes: a reply or a merge still needs
the operator's approval or a standing authority, a plan is still proposed to a person, and every
outcome is still a decision row.

## The desks

The pulse desks that record facts keep running in both modes: landings, arrivals, reconciliation,
retention. In `supervisor` mode a desk that _decided_ something in v1 keeps doing so only where this
specification says it does ([04](04-post-merge.md#beside-the-v1-machinery)).
