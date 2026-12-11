---
summary: 'A supervisor frees a slot a worker holds waiting on an unanswered ask'
area: core
owns:
  - src/supervisor/shelves.ts
  - src/supervisor/tools/shelveWorker.ts
  - src/store/shelves.ts
  - src/store/schema/shelves.ts
  - src/executor/shelfResume.ts
---

# Shelving

A worker that asks the operator a question parks, and a parked worker holds its slot until it is
answered ([`docs/v1/10-agent-runtimes.md`](../v1/10-agent-runtimes.md#waiting)): that park has no
clock, on purpose, because a question that answers itself is worse than none. When the operator is
busy, one unanswered question can keep a slot idle all afternoon while other work waits for it.

**Shelving** lets the goal's supervisor take that slot back. The worker is stopped; its branch,
worktree and conversation are held; its question stays in front of the operator. When the operator
answers, the worker resumes in its own conversation with the answer.

## Invariants

- **The supervisor is told about a waiting worker only once it has waited `supervisor.shelveAfterMinutes` and other work waits for a slot**, once per question; an idle fleet loses nothing by waiting. → [§](#when-the-supervisor-hears) · `test/supervisorShelve.test.ts`
- **Only the supervisor shelves, and only a live worker on its own goal parked on a question of its own**: never a usage-limit park, an unannounced stop, a permission request or a block. → [§](#shelving) · `test/supervisorShelve.test.ts`
- **A shelf holds its origin, its branch and its worktree until it resumes or is dropped**, so no other agent lands on the work or in the directory meanwhile, and the pool grows by the open shelves. → [§](#what-a-shelf-holds) · `test/supervisorShelve.test.ts`
- **The question survives the shelving**: the worker's own card is handed to the supervisor before the worker is killed, so it stays on Needs you and nothing is dismissed. → [§](#shelving) · `test/supervisorShelve.test.ts`
- **An answered shelf resumes through a pick, ranked and cut to headroom like any other move**, in the worker's own conversation, under its own rule. → [§](#resuming) · `test/supervisorShelve.test.ts`
- **A dismissed shelf, or one whose goal closes, releases its origin to the fleet.** → [§](#dropping) · `test/supervisorShelve.test.ts`

## When the supervisor hears

At the end of every cycle (`wireWaitingWorkers`, `src/supervisor/shelves.ts`), for each goal with a
supervisor, every worker on the goal that is waiting on a question of its own
(`waitingWorkers`) and has waited at least `supervisor.shelveAfterMinutes`, counted from its
question's card, raises a `worker_waiting` event ([supervisor](supervisor.md#events)), but only while at
least one Up next item is `waiting` — ready, with no slot. The summary names the worker, how long it
has waited, how many items wait for a slot, and the start of the question. It is keyed
`waiting:<escalation id>`, so one question raises it once. `0` turns it off.

The event is news, not a decision: the supervisor weighs it like any other and may hold. The prompt
says to shelve when the wait looks long and the queued work matters, and to keep a worker that is
nearly done or whose answer is likely soon.

## Shelving

`shelve_worker { agent?, reason }` (`src/supervisor/tools/shelveWorker.ts`). The workers it may
shelve are its goal's live workers whose agent is `waiting` on an open escalation of its own — one
carrying the agent, with no `permission` or `blocked` context and no supervisor mark — and that are
neither on a usage-limit park nor counting down an unannounced stop. `agent` is needed only when more
than one is waiting; otherwise it is refused with the list. With none waiting it is refused.

`shelveWorker` (`src/supervisor/shelves.ts`) then, synchronously:

1. Writes the shelf row: the goal, origin, branch, working directory, agent, task, session id, the
   question, its escalation and the reason.
2. Hands the question to the supervisor (`EscalationInbox.reassign`): the escalation keeps its type,
   prompt and context (options, detail, questions), loses its agent, and gains
   `supervisor: { goal, kind: 'shelved' }`. It is the same card on Needs you, but no dead-agent sweep
   dismisses it any more, and it does not count toward the goal's three open cards
   ([reaching-the-operator](reaching-the-operator.md#a-card)). This comes before the kill, because the kill dismisses
   every open escalation still carrying the agent.
3. Kills the agent through `AgentManager.kill`, which reaps its process subtree and settles its task
   `interrupted` ([`docs/v1/10-agent-runtimes.md`](../v1/10-agent-runtimes.md#kill-vs-interrupt-vs-interruptall)).
   A kill that finds the agent already gone gives the question back to it, as it was, drops the shelf
   and refuses the call.
4. Records a decision under cycle `shelf:<agent id>`, and the tool writes an `action` feed row
   `shelved <title> after <n>m waiting — <reason>` and asks for a local cycle, so the freed slot is
   used at once.

## What a shelf holds

Table `shelves` (`src/store/shelves.ts`, reached as `store.shelves`); its status is `shelved`,
`answered`, `resumed` or `dropped`. A shelf is open while `shelved` or `answered`, and at most one
open shelf exists per origin (a partial unique index). An open shelf holds:

- **The origin.** A `shelved` origin is in the dispatcher's active origins, so no rule proposes it. An
  `answered` one is not, so that its resume can be ranked, but `MoveSort` does not offer a rule's fresh
  dispatch of it. The executor defers any dispatch on an open shelf's origin that is not the shelf's
  own resume.
- **The branch.** The executor's branch check defers a dispatch onto an open shelf's branch.
- **The worktree.** The pool counts an open shelf's branch as held, so its slot is never handed to
  another branch and wiped, and the pool's size grows by the open shelves that have a branch rather
  than sharing the cap's bound. Uncommitted work stays where the worker left it.

The goal's wake message lists its open shelves, each with its status and question.

## Resuming

The shelved card is a supervisor card, so answering it is `settled_by_event`: nothing is typed
anywhere, and the supervisor gets `operator_answered` with the summary
`shelved worker's question answered: <answer> — its resume is queued`. `wireShelves` marks the shelf
`answered` with the answer and adds a free pick ([moves](moves.md#free-moves)) for the goal: a
dispatch of the task's own kind, title and branch under `supervisor-run`, as every free pick is,
carrying `shelf: { id }`. The resumed task takes the worker's own rule, not the pick's.

The pick is ranked and cut to headroom with everything else, so it waits in Up next while the fleet
is full. **To have it first, the operator flags the goal** — the same priority flag that puts any of a
goal's work first ([`docs/v1/05-dispatcher.md`](../v1/05-dispatcher.md)) — which covers the resume
because it is the goal's work.

The executor resumes it (`resumeShelved`, `src/executor/shelfResume.ts`) rather than dispatching
afresh. A shelf that is not `answered` is skipped; one whose origin is somehow in flight is dropped
(see [Dropping](#dropping)), since its work has been taken up elsewhere. Otherwise the
resume passes the same admission as any dispatch — a standing job on its origin, another
task on its branch, the pause and the cap — with its own shelf's holds exempt. It takes
the worktree `ensure` returns for the branch, read-only and from the same base where the original
dispatch was; failing to get one defers it, and the pick is retried next cycle. A new task copies the
old one's rule, model profile, branch, CI checks and MCP servers, and the agent inherits the shelved
session where its directory is the one it was shelved in. The first message
(`shelfResumePrompt`) gives the question and the answer and says the worker was stopped to free its
slot; a resume that cannot inherit the session is also told its uncommitted work is not there, and
given the original task prompt. The shelf is then `resumed`, naming the new task. A failed spawn drops
the shelf, so the origin is not held for nothing.

## Dropping

Dismissing the shelved card drops the shelf: its origin, branch and worktree are released to the
fleet, and the supervisor is told `shelved worker dismissed: its work is released to the fleet`. At the
end of each cycle, a shelf whose goal's issue has closed has its card dismissed the same way, so a
closed goal does not hold a worktree for good. A
resume that finds nothing to resume, or finds its origin already in flight, drops it too. The interrupted task and the worker's conversation
stay as records.
