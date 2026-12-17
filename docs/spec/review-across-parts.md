---
summary: 'The supervisor decides each review point once across its parts before any worker answers'
area: core
owns:
  - src/supervisor/tools/reviewDecide.ts
  - src/types/reviewDecisions.ts
  - src/store/schema/reviewDecisions.ts
---

# Review across parts

A goal planned in parts ships as several pull requests at once. Reviewers comment on each, and often
on the same thing: a name, an approach, an interface between two parts. Rule `pr-review-comment`
([pull-requests](pull-requests.md#the-pr-rules-end-to-end)) answers each pull request's review with
one worker per pull request, each seeing only its own threads. Two workers answering the same point in parallel
decide it twice, and not always the same way, so the parts stop fitting together.

The goal's supervisor already sees every part, and nothing on its goal runs unless it picks it
([moves](moves.md#the-menu)). So it owns the review across its pull requests: it reads every open
thread on all of them first, decides the points once, and only then lets workers answer. Workers
carry out its decisions; they do not make their own on a point that spans parts.

## Invariants

- **While a goal has two or more open pull requests and any of them has an unhandled review thread, every `pr-review-comment` move on the goal is held `review` until the supervisor's newest review decisions cover every one of those threads.** A pick of a held move waits; nothing is dispatched. → [§](#the-round) · `test/reviewAcrossParts.test.ts`
- **A thread is covered by the message it was decided on, not by the thread alone**: a reply on a covered thread, or a new thread, opens a new round and holds the moves again. → [§](#the-round) · `test/reviewAcrossParts.test.ts`
- **A worker dispatched in a round is given the decisions, appended to its prompt, never interpolated**, and told to leave a thread that arrived after them for the next round. → [§](#the-worker) · `test/reviewAcrossParts.test.ts`
- **`review_decide` is refused where there is no round**: a goal with one open pull request, or none with an unhandled thread. A goal with one open pull request has each pull request's review answered on its own. → [§](#deciding) · `test/reviewAcrossParts.test.ts`
- **The round is worked out once, by the dispatcher, and read by everything else**: the gate, the wake message, `goal_read` and `review_decide` all read the same round off the menu board. → [§](#the-round) · `test/reviewAcrossParts.test.ts`

## The round

Each cycle, `MoveSort` (`src/dispatcher/moveSort.ts`) groups the open pull requests in the world by
the goal each delivers (`goalOfAct`, [moves](moves.md#the-menu)). A goal with **two or more** open
pull requests, at least one carrying an unhandled thread, has a **review round**: the goal's open
pull requests and, for each unhandled thread on them, its signal ref — the thread plus the id of its
newest message (`prCommentSignalRef`, [pull-requests](pull-requests.md#the-thread-is-the-conversation)).
The round is published on the menu board beside the menus (`SupervisorMenus.roundFor`,
`src/supervisor/menus.ts`), so the wake, `goal_read` and the tool read the dispatcher's own answer
rather than working it out again from a different index.

The round is **covered** when every one of its thread refs is in the newest review decision's
`covers` ([deciding](#deciding)). Keyed on the newest message, a reviewer's reply on a thread the
supervisor already decided is a new question and opens a new round, as it should: the reviewer may
have disagreed.

While the round is not covered, each `pr-review-comment` move on the goal goes on the menu held
`review`. A held move can be picked ([moves](moves.md#picking)); the pick stays pending and is
admitted at the first cycle the round is covered. Any change to the round changes the menu's holds,
which wakes the supervisor (`menu_changed`).

A goal with one open pull request has no round: there is nothing to keep in step, and its review runs
as before.

## Deciding

`review_decide { decisions, reason }` (`src/supervisor/tools/reviewDecide.ts`) records the goal's
review decisions for the current round: one row in `review_decisions`
(`ReviewDecisionStore`, `src/store/reviewDecisions.ts`) with the decisions text and `covers`, the round's thread refs when
the call was made. The newest row is the goal's decisions. It writes a feed row and starts a cycle.

`decisions` is the whole standing set, not a change to the last one: what was decided on each point
that spans more than one pull request, which pull request makes which change, and anything a thread
asked for that the supervisor has decided against, with why. It is read by workers that never saw
the earlier rows. Before calling it the supervisor reads every thread on every one of the goal's
pull requests (`goal_read` carries them, with the previous decisions).

Where a point needs the operator, the supervisor asks ([reaching-the-operator](reaching-the-operator.md)) and decides
once it has the answer. Nothing forces an answer: the moves stay held, and the wake says so.

### A ruling that waits on a card

Decisions often say a point waits on the operator ("fixes wait for card `esc_…`"). The harness reads
the card ids (`esc_…`) named in the decisions text, and once any of them has been answered after the
decisions were recorded, those decisions no longer stand (`standingReviewDecision`,
`src/dispatcher/reviewRounds.ts`): the round reads as not covered, the moves are held again, and the
wake asks for `review_decide`. Otherwise a worker is handed a ruling that tells it to wait on an
answer the operator has already given, and obeys it. A card answered before the decisions were
written does not count, so decisions that cite an answer are not set aside forever. The ids are
found by pattern in the free text: a card named only for context also sets the decisions aside
once answered, which costs one more `review_decide`; `goal_read` still shows the newest row, so the supervisor can rewrite it whole.

## The wake

While a round is open, the wake message's goal section says so: how many unhandled threads across
which pull requests, and whether the newest decisions cover them. Uncovered, it asks for
`review_decide`. `goal_read` carries `reviewRound` (the round, or null) and `reviewDecisions` (the
newest row, or null — null too once it no longer stands, below).

## The worker

A `pr-review-comment` worker admitted in a round gets, appended after its rendered prompt and after
any note of the supervisor's, a section `## The goal's review decisions`: the goal's other open
pull requests, the decisions, and two instructions:

- follow them, and on a thread a decision settles make the change it says and reply with it, rather
  than deciding that point another way on this pull request;
- a thread that is not covered — one that arrived after the decisions — is not this worker's, whatever
  the re-check note says: it goes to the supervisor in the next round.

Parallel or one at a time is the supervisor's call, as with any pick. With the points decided first,
the workers can run side by side.

## Not yet built

- **A decision that changes a pull request with no thread of its own** reaches it only when that pull
  request is next dispatched for. The supervisor can say so in its decisions; nothing yet dispatches
  for it.
