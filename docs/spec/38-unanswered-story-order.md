---
summary: 'A story a proposed order would hold waits for the answer: no planning, plan ask or dispatch'
owns:
  - src/sequence/readiness.ts
  - src/asks/orderAsks.ts
  - web/src/console/orderAsks.tsx
  - web/src/components/featureOrder.tsx
---

# 38 — An unanswered story order holds what it would shape

v1's story sequencing ([v1 33](../v1/33-story-sequencing.md)) let a `proposed` order hold nothing: the
fleet worked every story as though no order had been written until a person accepted one. In practice
that meant a story the order put behind an unlanded sibling was planned anyway, its plan-approval ask
reached Needs you, and the planner could only list the dependency as a risk. Approving it started
work that stalled. This changes [v1 33's fail open](../v1/33-story-sequencing.md#fail-open) for the
`proposed` arm only; the rest of v1 33 stands.

## Invariants

- **A story an unanswered order would hold waits, exactly as if the order were accepted, until somebody answers it.** Its appraiser, investigator and planner are queued `held: 'sequenced'`, and an approved plan's parts too. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **Its plan-approval ask is not raised while it waits.** Approving would start the work the order says cannot stand yet. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **A story the order puts in its first wave is not held.** The order shapes nothing about it. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **The hold reason names the Feature and says answering it moves the story.** A hold whose way out is a person's answer must say so where the held row is read. → [§](#saying-so) · `test/unansweredStoryOrder.test.ts`
- **An unanswered order that holds a story is an `order` ask on Needs you, and one that holds nothing is not.** A hold that waits on a person must be in front of them, or it is a story that never starts with nothing red; an order that holds nothing waits on nobody and is answered on the Feature card when it suits. → [§](#on-needs-you) · `test/unansweredStoryOrder.test.ts`
- **Only at `issueSequencing: full`, and every other fail-open arm is unchanged.** No row, `declined`, a crashed sequencer, `links` or `off` hold nothing. → [§](#what-does-not-change) · `test/unansweredStoryOrder.test.ts`

## What waits

`sequencingView` (`src/dispatcher/ruleDispatcherStage.ts`) reads each `proposed` order's edges through
the same `sequenceReadiness` an accepted order goes through, into `StageContext.unansweredOrderWaits`.
A story already held by a tracker link or an accepted order is left to that hold.

`issueHold` answers it after the accepted-order hold and before the open-question hold, as
`held: 'sequenced'`, so `issue-appraisal`, `issue-investigate`, `issue-plan` and `plan-part` all wait
on it. `plan-part` asks with `sequence: false`, which skips only the accepted-order hold
([v1 40](../v1/40-discussions.md#an-open-question-holds-the-story)): an order proposed after a plan was
approved — a story added to the Feature re-proposes it — still stops the parts going out until it is
answered. `plan-approval` does not raise `propose_plan` for a story in the map. An ask raised before
the order was proposed is not withdrawn.

The hold ends on the same terms as any sequence hold: the predecessor lands, or a person answers —
accept turns it into the accepted-order hold, decline or an empty amendment releases it. A flagged or
dragged goal goes through it, because `sequenced` is in `LIFTABLE_HOLDS`.

## Saying so

`unansweredOrderReason` (`src/sequence/readiness.ts`): _Held: the story order proposed for Feature
#500 puts this behind #11, which has not landed, and nobody has answered it yet — accept, amend or
decline that order and this story moves._

The appraiser's `predecessorNote` keeps its `proposed` arm, now read only by an agent the operator sent
ahead of the order, and says so.

## What does not change

- An order holds only at `full`, the only level that writes one.
- No row, `declined`, a sequencer that crashed or spent its cap, a refused submission, and edges
  naming issues the world does not hold all still hold nothing.
- The cockpit still groups the Feature's stories only under an accepted order.

## The card

The proposal's cost line (`web/src/components/featureOrder.tsx`) no longer says what _accepting_ would
hold, because the proposal already holds it: it says how many stories wait on the answer, that accepting
keeps them waiting until their predecessors land, and that running them all starts them now.

## On Needs you

`orderRows` (`src/asks/orderAsks.ts`) turns each `proposed` order on the snapshot's `featureSequences`
into one `order` ask (decisions family, `src/asks/cards/decisions.ts`) on the Feature, subject
`feature_order`, while it holds at least one open story. Both read what an order holds through one
function, `unansweredOrderHolds` (`src/sequence/readiness.ts`), which holds nothing below `full` — so
the ask and the hold cannot disagree about whether anything waits, and an order left `proposed` after
the level drops to `links` or `off` is on the Feature card but not on Needs you. The level reaches the
queue as the cockpit config's `issueSequencing`. Its title
names the Feature and how many stories wait; its `note` lists them, and the card's _waiting_ line says
they cannot start until it is answered. It is `now` urgency and `blocking`, like a plan.

It opens in the ask panel (`web/src/console/orderAsks.tsx`): the sequencer's reason, what it was least
sure about, the edges, **Accept**, **Run them all**, **Open the Feature** and the Claude Code link the
card carries. Accepting or declining there is the same `POST /api/features/:number/sequence`, which
now broadcasts `world:changed` so the ask leaves the queue at once. From Claude Code, `ask_next` points
at `sequence_answer`, with `sequence_read` first and `sequence_amend` instead when the operator wants a
different order (`src/mcp/askAnswers.ts`).

An order that holds nothing yet — every story it puts later has a predecessor already settled — raises
no ask; it is still on the Feature card.
