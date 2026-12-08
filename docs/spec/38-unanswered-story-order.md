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
