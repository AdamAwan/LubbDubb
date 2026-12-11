---
summary: 'The order the stories under a Feature are worked in — tracker links and the sequencer, the hold that keeps a story waiting for the one it needs, and the answer an unanswered order waits on'
area: core
owns:
  - src/sequence/**
  - src/asks/orderAsks.ts
  - web/src/console/orderAsks.tsx
  - web/src/components/featureOrder.tsx
---

# Story sequencing

The order the stories under a Feature are worked in, and the hold that keeps a story waiting for the
one it needs, in `src/sequence/`.

A Feature is never dispatched at — its children are the work ([issue-pickup](issue-pickup.md#hierarchy))
— and watching one tags every descendant beneath it at once. So the click that says "work this feature"
would make eight stories eligible in the same pulse, and the fleet would start whichever the priority
labels happen to rank first. That is right when the stories are independent and wrong when they are not:
the story that reads a table starts beside the story that writes it, and the first agent invents the
schema the second was going to design.

This is the record that says which of those two goes first, and the gate that makes it so.

## Invariants

- **An order holds work once a person has accepted it, or at `issueSequencing: full` while it waits for an answer; every other uncertainty fails open.** No row, `declined`, a crashed sequencer, an edge naming an issue the world does not hold, or `issueSequencing` off — each leaves every story eligible in its unordered place, because a story that never starts shows nothing red. → [§](#fail-open) · `test/featureSequence.test.ts`
- **A predecessor is satisfied only when it is settled, never on a push or an open pull request.** A story is cut from `defaultBranch`, so releasing on the push dispatches it against a tree missing what it waits for. → [§](#readiness-and-the-hold) · `test/storySequencing.test.ts`
- **A predecessor nothing will work still holds, and the hold reason says waiting will not end it.** It is the one arm that does not fail open, so it must stay loud; folding `unworkable` into `on` loses the sentence. → [§](#an-unwatched-predecessor-holds) · `test/unwatchedChildren.test.ts`
- **The appraiser is held by the order too, and a held appraisal writes no verdict.** An `unclear` cast against a repository missing its predecessor outlives the reason for it. → [§](#the-appraiser-is-held-as-well) · `test/storySequencing.test.ts`
- **A held story is queued as `held: 'sequenced'`, never skipped, and not routed through `consider`.** A dispatch that silently never appears is invisible, and an attempt spent on it blames the planner for the hold. → [§](#a-held-story-is-queued-not-skipped) · `test/storySequencing.test.ts`
- **`featureSequenceKey` digests membership, never movement.** A key that moved on every merge would re-propose the same order and ask the operator to re-accept it eight times. → [§](#the-sequencer) · `test/featureSequence.test.ts`
- **The sequencer's edges are always stored `inferred`, and the fleet can only ever write `proposed`.** An agent that could mark its own guess as a person's statement defeats the provenance, and nothing the fleet says about its own output may hold work past the moment a person answers it. → [§](#the-record) · `test/featureSequence.test.ts`
- **A cycle, a self-edge or a story the Feature does not have is refused at ingestion and nothing is stored.** A silently linearised cycle holds work in an order no one chose. → [§](#a-cycle-is-refused-at-ingestion) · `test/featureSequence.test.ts`
- **A re-proposed order keeps its acceptance only when it is provably the old one extended; anything else asks again.** A dropped edge un-holds work the operator chose to hold, and a new edge between two stories already ruled on changes their answer. → [§](#an-extension-keeps-the-acceptance) · `test/featureSequence.test.ts`
- **The harness never writes a work-item state, a Predecessor link or a ticket comment on the strength of an order.** A written-back edge is read on the next hydration as the team's intent. → [§](#what-it-never-writes) · _no test_
- **A story an unanswered order would hold waits, exactly as if the order were accepted, until somebody answers it.** Its appraiser, investigator and planner are queued `held: 'sequenced'`, and an approved plan's parts too. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **Its plan-approval ask is not raised while it waits.** Approving would start the work the order says cannot stand yet. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **A story the order puts in its first wave is not held.** The order shapes nothing about it. → [§](#what-waits) · `test/unansweredStoryOrder.test.ts`
- **The hold reason names the Feature and says answering it moves the story.** A hold whose way out is a person's answer must say so where the held row is read. → [§](#saying-so) · `test/unansweredStoryOrder.test.ts`
- **An unanswered order that holds a story is an `order` ask on Needs you, and one that holds nothing is not.** A hold that waits on a person must be in front of them, or it is a story that never starts with nothing red; an order that holds nothing waits on nobody and is answered on the Feature card when it suits. → [§](#on-needs-you) · `test/unansweredStoryOrder.test.ts`
- **An unanswered order holds only at `issueSequencing: full`.** No row, `declined`, a crashed sequencer, `links` or `off` hold nothing. → [§](#fail-open) · `test/unansweredStoryOrder.test.ts`

## What it is not

Stated first, because each boundary is a thing the harness already does and would otherwise be
re-litigated:

| Not                       | Because                                                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A plan                    | A plan decomposes **one** issue into parts and cuts a branch per part ([planning](planning.md)). A sequence orders issues somebody else already wrote, creates nothing, and cuts no branch.                                              |
| A priority                | `issuePriorityLabels` says which of two eligible items claims scarce headroom first. This says one of them is not eligible yet. Ranking never withholds work; a sequence does. → [precedence](#precedence)                            |
| A workflow state          | `pickupStates` is the operator's statement about their board. The harness never writes a state on the strength of a sequence — the hold is harness-side and invisible to the tracker. → [what it never writes](#what-it-never-writes) |
| A verdict about a Feature | The feature board composes no sentence of its own ([17](../v1/17-cockpit.md#the-feature-summary)) and neither does this. A sequence is an ordering with a stated reason, not a reading of how the Feature is going.                         |
| A dependency graph        | Nothing here is transitive reasoning over the repo. The edges are what the tracker's links say plus what one agent read in the items' own text, and both are recorded as such. → [two sources](#where-the-order-comes-from)           |
| Automatic                 | An order holds work once a person has accepted it, or while one proposed at `full` waits for their answer. → [an unanswered order holds](#an-unanswered-order-holds)                                                                                              |

## Where the order comes from

Two sources the harness _reads_, and **which one an edge came from is recorded on the edge**. The
distinction is not presentational: one is a statement a person made on the board and the other is a
guess, and a surface that draws them the same way invites an operator to accept the second thinking
it is the first. A third value, `operator`, is written by an [amendment](#amending-it) — a judgement
a person made here rather than on their board, and marking one of those `inferred` would claim an
agent guessed at it.

### The tracker's own links

Azure DevOps work items carry `System.LinkTypes.Dependency-Forward` / `-Reverse` — Successor and
Predecessor. Azure names the link from the _other_ end, so what an item **waits on** is `-Reverse`,
the same way round as `Hierarchy`, whose `-Reverse` is the parent.

`src/integrations/azure/workItems.ts` resolves them into `Issue.dependsOn`, a list of
`IssueRelative` beside the existing `parent` / `children` / `siblings`. It rides in the hierarchy
pass's own batch rather than a round of its own: a dependency is almost always a sibling under the
same Feature, so the ids are usually already being fetched and the whole thing costs no extra
request. Providers that track no dependencies (GitHub, the fake) leave it `undefined`, which every
reader treats as "no order stated" — the flat-tracker path is byte-for-byte what it was, and is
distinct from the `[]` a board that tracks dependencies reports for an item that waits on nothing.

These edges are **authoritative and re-read every hydration**. They are not stored as part of the
sequence and they are not the sequencer's to change: a person drew them, and a proposal that
contradicted one would be the harness overruling the board it is supposed to be reading.

### The sequencer

Most boards have no dependency links at all, which is the case this feature exists for. One desk
agent per Feature — rule `feature-sequence` (`src/dispatcher/rules/featureSequence.ts`), origin
`issue:<n>:sequence` — reads the Feature's description and **every** open story under it and
proposes the rest of the order. It runs only at `issueSequencing: full`; at `links` there is nothing
for it to propose, because every edge was drawn by a person.

Two Features are never asked about: one with a **single story**, where an order is a question with
one arm, and one above `issueSequenceMaxChildren`, where the prompt would not fit and the order
would not be read. Both are refusals to spend rather than gates on correctness — the Feature keeps
the ordering it has, which is none.

What the agent is shown — the Feature's goal, each story's own text, and the Predecessor links the
board already states, **marked as the board's own** — is _appended_ to the rendered prompt
(`src/sequence/dossier.ts`), never interpolated. An override that never learned a `{stories}` token
would drop it in silence, on exactly the deployments that customised most, and leave an agent asked
to order a list it was never given ([execution](execution.md)). The links are marked because an agent
that could not tell them from its own guesses would restate them as inferences, and the provenance
would be lost a layer before an operator ever saw the card.

**The dossier is bounded, and it names what it dropped.** Each story's body is cut at 1 200 characters
and the list itself at **40 stories**, with the elision stated in the dossier's own trailer — a partial
list read as the whole one is an order over stories the sequencer was never shown. 40 is
`issueSequenceMaxChildren`'s default, so on a stock deployment the rule has already refused to ask about
a Feature the cap would bite on. It bites on the deployment that raised that number, where nothing else
bounds the prompt.

It is **`feature-summary`'s shape throughout** (`src/dispatcher/rules/featureSummary.ts`,
`src/featureSummaries/featureSummary.ts`), deliberately, because that rule already solved this rule's hard
parts: a desk agent with no branch and no worktree, triggered by a standing-key comparison rather
than an event, ranked at the bottom of the pipeline, failing open and silent. What differs is the
key and what the agent may write.

**The trigger is membership, not movement.** `featureSequenceKey` (`src/sequence/sequence.ts`)
digests **which** stories are under the Feature — settled ones counted alongside the rest — and what
the provider says about them, never how any of them is going. A story merging does not invalidate an
order; a story being _added_ does, and so does the board gaining a Predecessor link, because what was
accepted was an order over a set of statements and the statements have changed. What the rule does with
that firing — the primed arm, and when the acceptance carries — is [a story is added](#a-story-is-added).

That is the whole difference from the summary's key, which digests standings precisely because a
summary is about movement: re-proposing an order every time a child landed would ask an operator to
re-accept the same sequence eight times.

### Which Features are asked about

`featureGroups` (`src/sequence/sequence.ts`) is where that set is drawn, and the gate is the
**Feature's**, never the child's: a Feature is in when it carries the watch tag itself, or when any
one of its children does. The second arm is not a courtesy — it is the whole of what the harness
sequenced before this, on the deployments where an operator tags stories and never the container,
and a gate that dropped it would silently stop sequencing the boards most likely to need it.

Once a Feature is in, **every** story under it is a member of the order, whatever its own tag says.
An order over the watched half of a Feature is an order over a set nobody described: the operator
asked for the work under this Feature to be put in an order, and the half the tag happens to reach
is not a shape they stated. It is also the half that moves — one cascade, one story added afterwards
— so an order scoped to it would be re-proposed by a tag rather than by the tracker.

The membership digest follows from that, and is the reason it costs nothing: `featureSequenceKey`
digests the same set, so **tagging a story does not re-propose the order**. A story _added_ to the
Feature still does, because that is a change to the statements the order was written over.
→ [the record](#the-record)

A Feature the world snapshot does not hold is read off its children alone. The harness cannot read a
tag it was never shown, so an absent container is never the same as an unwatched one — the same
three-valued discipline the mirror's `parent` is held to ([17](../v1/17-cockpit.md#three-buckets-for-a-parent-link-not-two)).

**It may decline to order.** An agent that cannot support an order from the items' own text says so
and proposes them all parallel. This is `isOrphanIssue`'s discipline one tier up
([issue-pickup](issue-pickup.md#hierarchy)): the harness reports what it can see and does not invent the
structure, because a fabricated edge is the one mistake that would be invisible in the resulting
work — a story that simply never starts, with nothing red.

## The record

`src/store/sequences.ts`, two tables.

`feature_sequences` — one row per Feature: the Feature's own `issue:<n>`, `status`, the sequencer's
stated reason, what it was unsure about, the standing key it was written against, and who answered
it and when.

A rewrite keeps `createdAt` and **drops the answer**. When a Feature was first sequenced is a
different fact from when its current order was written, and the card shows both; the acceptance is
not carried forward, because an approval given for one set of edges must never end up holding work
under another.

| Status     | Meaning                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `proposed` | An agent has written an order and nobody has answered. **Holds nothing.**                                                             |
| `accepted` | A person accepted it. This is the only status the gate reads.                                                                         |
| `declined` | A person said to run them all. Holds nothing, and is remembered so the same standing is not proposed again. → [declining](#declining) |

`feature_sequence_edges` — one row per edge: the Feature, the dependent issue, the issue it depends
on, `source` (`link` | `inferred`), and the sequencer's one-line reason for that edge. A story with
no row depends on nothing and is in the first wave.

The sequencer's own submissions are **always `inferred`**, whatever it says: an agent that could
mark its own guess as a person's statement would defeat the distinction the column exists to keep.

### Waves are derived, never stored

The cockpit's "wave 2 of 4" is **depth in the edge graph**, computed on read the way `partDepth`
computes a part's depth from its `dependsOn` slugs (`src/plans/parts.ts`). Storing a wave number
would be a second answer to a question the edges already settle, and the two would part company the
first time an edge was amended.

Waves are the right vocabulary for the surface because they are honest about parallelism: everything
at one depth runs together. A numbered list would read as a chain and would quietly claim an order
between two stories nobody ordered.

### A cycle is refused at ingestion

Edges that form a cycle are rejected when the sequencer submits them, with the cycle named back to
the agent, and **nothing is stored**. `partDepth` is cycle-safe and returns a depth anyway, which is
correct for a plan whose parts are already in flight; here there is nothing in flight yet and a
sequence that silently linearised a cycle would hold work in an order no one chose.

## Readiness and the hold

`sequenceReadiness(edges, world)` in `src/sequence/readiness.ts` is pure over the edges plus the
world: for each story, the predecessors it is still waiting on. `linkEdges` beside it is where the
provider's own `Issue.dependsOn` becomes those edges — a self-edge dropped, since it would hold its
own story for good and there is nothing an operator could do about it from here.

**A predecessor is satisfied when it is settled, and at no point before.** A story whose
predecessor is still open holds, however far along that predecessor is and whatever it has pushed.

This is deliberately **not** `dependencySatisfied`'s rule (`src/plans/parts.ts`), which a part is
held by and which counts a pushed branch as satisfied. The difference is that a part is _based on_
the branch it waits for — `partBase` bases it there, so the work it depends on is in the checkout it
is handed. A **story** has no such base: `partBase` follows only the dependencies inside the story's
own plan, so a story's first part is cut from `defaultBranch`. A predecessor's unmerged branch is therefore not in the
successor's checkout, and releasing on the push would dispatch the successor against a tree missing
exactly the thing it waits for — the failure the
[appraiser's hold](#the-appraiser-is-held-as-well) exists to prevent, one stage later.

So the two rules differ because the two units differ, and the cost is paid knowingly: a sequenced
feature runs as a queue, one wave landing before the next starts. The overlap the part rule buys is
only available to something that can stack, and a story cannot. **Giving stories a base on their
predecessor's branch is the change that would earn the looser rule back**, and it is not built —
stacked branches bring their own trap, since a stacked squash commit is an ancestor of nothing and
[counts as no landing](../v1/24-environments.md#what-counts-as-a-landing).

"Settled" is `issue.state !== 'open'`, plus a predecessor the world does not hold at all, which errs
towards satisfied — the direction every uncertainty here errs in.

### An unwatched predecessor holds

An order covers every story under the Feature, so it can name a predecessor **nothing is going to
work**: one that is still open and carries no watch tag. It holds, exactly as any
other unsatisfied predecessor does.

That is a deliberate departure from [fail open](#fail-open), and the only one in this document. The
argument for it is that the operator accepted an order over a set they were shown in full, and a
harness that quietly skipped the edges it found inconvenient would be enforcing a different order
from the one on the card — which is the one failure this mechanism cannot afford, because an order
nobody can trust is one nobody accepts. The argument against it is the one fail-open exists for: a
story waiting behind a tag that is never applied waits for good.

So the hold is paid for by being **loud**, on every surface, and `sequenceReadiness` answers a
`SequenceWait` rather than a list to make that possible: `on` is everything the story waits on, and
`unworkable` is the subset that carries no tag. `sequenceHoldReason` names them and says the one
thing that distinguishes this wait from every other — that it does not end on its own — and points
at both ways out: tag the story, or amend the order. Beside it, a
["Needs you" row](issue-pickup.md#a-watched-feature-reports-the-children-nothing-can-see) is
standing for a **tagged** Feature that has an unseen story at all, and it names the ones holding work.
A Feature ordered only because a story under it is tagged files no such row, so there the hold
reason is the whole of the warning.

Fold `unworkable` back into `on` and the hold is still correct and still stated — but the sentence
stops saying that waiting will not help, and the row that would have said it is the only thing left
between the operator and a story that never starts.

A caller that states no watch reading at all gets the reading every caller had before an order could
cover an unwatched story: every predecessor workable, `unworkable` empty.

The verdict rides on `StageContext.sequenceWaits` for later stages to read, and it is computed
**once**, in the
dispatcher's context assembly, beside `routes` and `eligibleIssues`. It is not a second opinion
formed inside a rule: `issue-appraisal`, `issue-investigate` and `issue-plan` all consult it, through the one
`StageContext.issueHold` ([40](../v1/40-discussions.md#an-open-question-holds-the-story)), and must
never disagree about whether a story is ready, exactly as they must never disagree about which plan
arm it is on ([dispatch](dispatch.md#the-rule-book)).

### The appraiser is held as well

`issue-appraisal` is the third reader, and it is held for a reason the other two are not: it is the
only gate that asks about **content** ([issue-pickup](issue-pickup.md)). It reads the ticket against a
read-only checkout of the default branch and is told to check that the things it names exist — so a
story whose predecessor has not landed is read against a repository missing exactly what that
predecessor was going to build, and a schema or an interface the ticket names is simply absent. That
reads as `unclear`: _names things that do not exist_.

The cost of getting it wrong there is worse than a wasted dispatch, because **an appraisal is a
record and the hold is not**. `appraisalHold` keys on `goalFingerprint(title, body)`
(`src/intake/appraisal.ts`), so an `unclear` clears only when somebody rewrites the ticket or an
operator overrides it. The predecessor landing does not clear it. The sequence's own hold is
recomputed from the world every pulse and has nothing to clear; an `unclear` cast for a reason the
sequence already knew about outlives that reason, with a checklist posted on the author's ticket
asking them to explain things that by then exist.

So the hold runs in front of the verdict rather than after it. Held, the appraiser is not dispatched
and **no verdict is written**, which is what keeps this reversible: the story is appraised on its
merits once its predecessor has a branch, against a repository that holds what it depends on.

A held appraisal is not added to `StageContext.appraising` — nothing is running, and the stages below
read that set to know an issue is already claimed
([dispatch](dispatch.md#the-rule-book)). `issue-plan` is held by the same waits in the same pulse, so
the two do not disagree.

### A held story is queued, not skipped

`issue-appraisal` and `issue-plan` push their candidate with `held: 'sequenced'` and a reason naming
what it waits behind — `Held: waits on #593, which has not landed yet.`, appended to the
rule's own reason so the row still says what the work _is_ before it says why it is not going out
(`sequenceHoldReason`). It is a new
member of `RuleHeld` (`src/dispatcher/admission.ts`), beside `superseded` and `unapproved`.

Queued rather than skipped, for `capped`'s reason: a dispatch that silently never appears is
invisible, and an operator looking at an idle fleet and a full board has nothing to read. A held
candidate stays in Up next with its reason attached.

**It is not routed through `consider`.** The cooldown has no bearing on a dispatch that is not going
out this cycle for a different reason entirely, and spending an attempt cap on a suppressed dispatch
would blame the planner for the sequence's hold — the same argument every rule makes for
`superseded`.

## What the appraiser is told

The hold covers a predecessor somebody has **declared** — a board link, or an accepted order. It
covers nothing where the dependency is real and nobody has written it down, which is the ordinary
state of a Feature filed an hour ago: no links, no accepted order, `sequenceWaits` empty, and every
story appraised at once against a repository where none of them has been built.

`predecessorNote` (`src/sequence/dossier.ts`) is what the appraiser gets for that case, appended to
its prompt rather than interpolated ([dispatch](dispatch.md#prompt-templates)). It fires for a story
with an open sibling under the same Feature, and it says one of two things:

- where an order has been **proposed and not answered**, the predecessors it would put this story
  behind, by number, and that they have not landed. That order holds the story
  ([below](#an-unanswered-order-holds)), so this arm reaches only an appraiser the operator sent ahead
  of the order, and it says so.
- otherwise, that the story is one of several under a Feature nobody has ordered, and that something it
  names may be another story's to build.

Then, in both cases, the calibration that is the actual fix: **work that has not happened yet is not
a gap in the ticket.** `unclear` is for a ticket whose "done" cannot be told from its "not done",
one that contradicts itself, or one that contradicts something already true of the code — not one
that reads clearly and depends on a sibling. A ticket in the last case is `workable`, and the
appraiser is asked to name in its summary what it took to be arriving from elsewhere, so a wrong
reading is visible before an agent acts on it.

It narrows the verdict rather than excusing it. A ticket that does not say enough for the appraiser
to tell _what it expects the dependency to provide_ is still `unclear`, and that is the same
question the rubric already asks.

The note draws no edge and schedules nothing. Where the appraiser concludes a story does have to
wait, it is asked to say so on the scratchpad and name what — an observation for an operator to act
on, in a subsystem where **nothing the fleet says about its own output may hold work without a person
being asked** ([below](#precedence)).

## Fail open

Every one of these leaves **every story eligible, in the order it would have with no sequence**:

- no sequence row for the Feature;
- a sequence `declined`, or one `proposed` and unanswered once the level is below `full` — `full` is the
  only level that writes one;
- a sequencer that crashed, was killed, or spent its attempt cap;
- an edge naming an issue the world does not hold;
- a cycle, a self-edge, or an edge naming a story the Feature does not have — all refused at ingestion
  with nothing stored;
- `issueSequencing` off, which a deployment has to say — the default is `full`.

The one arm that does **not** fail open is a predecessor nothing will work, which holds and says so
— stated, argued and paid for [above](#an-unwatched-predecessor-holds).

A mechanism that adds ordering must never be able to park a Feature on a guess, because the failure it
would cause — a feature nobody works, with nothing red — is worse than the disorder it exists to fix.
The one guess that holds, an order proposed and not yet answered, is put in front of a person as an ask
([below](#on-needs-you)), so its park is raised, not silent.

The appraiser inherits every arm of that unchanged: with no edges `sequenceWaits` is empty, so the goal
is appraised with no hold. `predecessorNote` fails open in the same direction — it is a note, so the
worst a wrong one does is tell an agent about a sibling it did not need to know about, and a story with
no parent or no open sibling is told nothing at all.

Fails **silent**, `feature-summary`'s rule: no escalation is raised for a sequence that did not
happen. There is nothing a person can do about it that they cannot do by reading the board, and an
inbox item per unsequenced Feature would be a queue of chores generated by a feature nobody asked
for.

## An unanswered order holds

At `issueSequencing: full` a story a `proposed` order would hold waits for the answer exactly as if the
order were accepted. Otherwise a story the order puts behind an unlanded sibling would be planned
anyway, its plan-approval ask would reach Needs you, and the planner could only list the dependency as a
risk: approving it would start work that stalls.

### What waits

`sequencingView` (`src/dispatcher/ruleDispatcherStage.ts`) reads each `proposed` order's edges through
the same `sequenceReadiness` an accepted order goes through, into `StageContext.unansweredOrderWaits`. A
story already held by a tracker link or an accepted order is left to that hold.

`issueHold` answers it after the accepted-order hold and before the open-question hold, as `held:
'sequenced'`, so `issue-appraisal`, `issue-investigate`, `issue-plan` and `plan-part` all wait on it.
`plan-part` asks with `sequence: false`, which skips only the accepted-order hold
([40](../v1/40-discussions.md#an-open-question-holds-the-story)): an order proposed after a plan was
approved — a story added to the Feature re-proposes it — still stops the parts going out until it is
answered. `plan-approval` does not raise `propose_plan` for a story in the map. An ask raised before the
order was proposed is not withdrawn. A story the order puts in its first wave is not held.

The hold ends on the same terms as any sequence hold: the predecessor lands, or a person answers —
accept turns it into the accepted-order hold, decline or an empty amendment releases it. A flagged or
dragged goal goes through it, because `sequenced` is in `LIFTABLE_HOLDS`.

### Saying so

`unansweredOrderReason` (`src/sequence/readiness.ts`): _Held: the story order proposed for Feature
#500 puts this behind #11, which has not landed, and nobody has answered it yet — accept, amend or
decline that order and this story moves._

### On Needs you

`orderRows` (`src/asks/orderAsks.ts`) turns each `proposed` order on the snapshot's `featureSequences`
into one `order` ask (decisions family, `src/asks/cards/decisions.ts`) on the Feature, subject
`feature_order`, while it holds at least one open story. Both read what an order holds through one
function, `unansweredOrderHolds` (`src/sequence/readiness.ts`), which holds nothing below `full` — so
the ask and the hold cannot disagree about whether anything waits, and an order left `proposed` after
the level drops to `links` or `off` is on the Feature card but not on Needs you. The level reaches the
queue as the cockpit config's `issueSequencing`. Its title names the Feature and how many stories wait;
its `note` lists them, and the card's _waiting_ line says they cannot start until it is answered. It is
`now` urgency and `blocking`, like a plan.

It opens in the ask panel (`web/src/console/orderAsks.tsx`): the sequencer's reason, what it was least
sure about, the edges, **Accept**, **Run them all**, **Open the Feature** and the Claude Code link the
card carries. Accepting or declining there is the same `POST /api/features/:number/sequence`, which
broadcasts `world:changed` so the ask leaves the queue at once. From Claude Code, `ask_next` points at
`sequence_answer`, with `sequence_read` first and `sequence_amend` instead when the operator wants a
different order (`src/mcp/askAnswers.ts`).

An order that holds nothing yet — every story it puts later has a predecessor already settled — raises
no ask; it is still on the Feature card.

## Proposing it

A sequence reaches a person as soon as it is proposed. The proposal is drawn on the Feature's card and
carries four things, and the last two are the ones that make it answerable:

- **the order**, as waves, each edge marked `from a tracker link` or `inferred`;
- **why this order** — the sequencer's reason, in its own voice;
- **what it was unsure about** — the edge it would most like argued with, and what would change its
  mind. `openQuestions`' job on the plan document ([planning](planning.md#the-seven-narrative-fields)):
  an order with no stated doubt is one nobody can disagree with usefully;
- **what the answer decides** — how many stories wait on it, that accepting keeps them waiting until
  their predecessors land, and that running them all starts them now
  (`web/src/components/featureOrder.tsx`). Without it the operator is answering about a hold whose size
  is not on the card.

Three answers, because nothing else ends it: **accept**, **discuss**, **decline**. Accept and decline
arrive at `POST /api/features/:number/sequence` (`src/sequence/answer.ts`), or from the operator's own
session as `sequence_answer` ([below](#answering-it-from-claude-code)). Both take those two and not
`proposed` — an agent writes that status and nothing else may, and a
route that accepted it would let the cockpit put a Feature back to unanswered, which is not a thing
a person means.

### Declining

`declined` is a real answer, not a dismissal, and it is stored. "Run them all" is what an operator
says about a feature whose stories genuinely are independent, and a proposal that came back on the
next pulse would make the fleet argue with them once a Feature until they gave in.

It is scoped to the standing key it declined, so a Feature that gains three new stories is proposed
again — the thing declined was an order over a set, and the set has changed.

## Amending it

There is no drag-to-reorder. An accepted sequence is changed by **talking to Claude Code**, which is
the door a plan is already amended through ([planning](planning.md#discussing-a-plan)): the card carries
an `Open in Claude Code` deep link (`web/src/components/DesktopLink.tsx`), the operator's own session opens on
the Feature, and it writes through `sequence_read` and `sequence_amend` on the desktop channel
(`src/mcp/desktopSequence.ts`, mounted in `src/mcp/desktopTools.ts` under `DESKTOP_TOOL_NAMES` —
never `buildTools`). The session dispatches nothing.

An amendment **replaces the whole order** rather than patching it, `plan_amend`’s shape: an edge
dropped from what is sent has to disappear, and a merge would leave it behind indistinguishable from
one still meant. It lands `accepted`, because the person making it is the person who would have
accepted it, and its edges are marked `operator` — never `inferred`, which would claim an agent
guessed at a judgement a person made. An **empty** order is how the operator says the stories are
independent after all, and it releases everything the previous one held.

That is the right shape rather than the cheap one. Reordering is a judgement with a reason behind it,
and the reason is the half worth keeping: a drag records that the order changed and loses why, which
is exactly what the next person to read the Feature needs. It also removes a surface — no reorder
route, no per-wave editing state on `Place`, nothing in the cockpit that writes an order.

### Answering it from Claude Code

A proposed order is answered on the card, and the same session can answer it as well: the
operator says "accept that" or "they are independent", and the card's two answers are
`sequence_answer` on the desktop channel — `accept` or `decline`, never `proposed`, through
`store.sequences.answerFeatureSequence`, the one write `POST /api/features/:number/sequence` makes,
with the session's label as `by`. It resolves a story to its Feature through the same `featureFor`
as `sequence_read`, and it answers the order **as written**: changing an edge is an amendment, and an
answer that could carry edges would be a second `sequence_amend` with a different name.

It changes nothing about [failing open](#fail-open). A Feature with no order is refused rather than
given one, `decline` releases every story exactly as the card's does, and `accept` holds only the
edges the sequencer proposed — the same edges the operator would have accepted on the card.

The fleet's own channel gets `sequence_submit` (`src/mcp/tools/sequenceSubmit.ts`), named in
`buildTools` **and** in `MCP_TOOL_NAMES` (`src/mcp/names.ts`), authorised structurally against the
origin the caller was dispatched on — `validation_report`'s identity rule
([tool-channel](tool-channel.md#identity)). It always writes `proposed`. There is no arm that accepts: an
accepted order is a person's decision, and what the fleet proposes holds only until a person answers it.

## Precedence

Four things have an opinion about which story is worked next. In force order, strongest first:

| Rank | Statement                     | Beats a sequence because                                                                                           |
| ---- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1    | A goal's priority flag        | An operator naming one goal the priority is a standing instruction about that goal.                                |
| 2    | The operator's drag           | Dragging a **held** story to the top is the operator saying "go now" — an explicit override of the harness's hold. |
| 3    | The sequence                  | The hold — accepted, or proposed and unanswered at `full`.                                                                                                          |
| 4    | `issuePriorityLabels`, number | Ranking among what is already eligible. It never withholds anything.                         |

Rows 1 and 2 already rank ahead of the natural order (`src/dispatcher/priorityOverride.ts`,
`src/dispatcher/goalPriority.ts`). They also **clear the hold**: an origin the operator has flagged or
dragged is dispatched even when the sequence would have held it, and the sequence is not amended by that
— one story going early is not a new order.

## What it never writes

- **No work-item state.** The obvious shortcut is to promote the next story to `Ready`. It is
  refused: `pickupStates` is the operator's statement about their board, and moving items on someone
  else's project on the strength of an inferred edge is a loud, outward-facing failure. An operator
  who wants that behaviour states it with `pickupStates` themselves, which already sequences a board
  perfectly well by hand ([issue-pickup](issue-pickup.md#issuepickuppolicy)).
- **No Predecessor links.** The harness reads the tracker's hierarchy and dependencies and never
  writes them. Writing an inferred edge back would make the harness's guess indistinguishable from
  the team's intent on the next hydration — its own output folded back in as evidence, which is
  `PoolDesk`'s failure ([28](../v1/28-cross-fleet-pool.md)) in a place with no reading to catch it.
- **No comment on the ticket.** An order is a harness-side scheduling decision; the board is not
  where it belongs.

## A story is added

The trigger is already there — `featureSequenceKey` digests membership, so a story being added
changes the key and the rule fires. What this section is about is the two things that would
otherwise make that firing worse than useless.

### The sequencer is primed, never asked cold

A Feature that already has an accepted order takes the **`feature-resequence`** arm of the rule.
The distinction is `issue-replan`’s ([planning](planning.md)) — whether there is an existing answer to
work _from_ — and so is the failure it avoids: a planner asked cold re-derives a decomposition and
gives the parts new slugs, stranding the ones in flight; a sequencer asked cold re-derives an order
and gives the same decisions different answers, putting a judgement somebody already made back in
front of them.

The order that stands is **appended** to the prompt with the stories (`src/sequence/dossier.ts`),
every edge with the reason it was written under, and the stories the order has never seen are
marked `**new**`. The prompt then asks the narrow question — where do the new ones go — rather than
the broad one.

A `declined` order is deliberately not shown. It is not an order the operator holds; it is them
saying to run the stories in parallel, and quoting it as something to preserve would invite exactly
the edges they refused.

### An extension keeps the acceptance

`resequenceVerdict` decides whether a re-proposed order goes back to a person or holds work
immediately, and it is a **mechanical property, not a judgement**. The acceptance carries only when
the new order is provably the old one extended:

- every edge the operator accepted, between two stories the Feature still has, is still there — a
  dropped edge un-holds work they chose to hold;
- every edge that is new **touches a story that is new** — an edge added between two stories they
  already ruled on is a change of opinion about work they answered, whatever else it leaves alone.

Anything else is a fresh proposal, and so is every uncertainty: a previous order nobody accepted,
and one written before the harness recorded which stories it covered.

The reason this arm exists at all is the failure `declined` exists to prevent, one door over. A
Feature that gains a story every few days would otherwise put the same question to an operator once
a week until they stopped reading it, and an approval nobody reads is worse than no approval — it
is the hold standing on a click rather than on a decision. Re-asking about an order nobody changed
is not a question, it is a chore.

The direction of the risk is stated rather than assumed. Carrying wrongly holds work the operator did
not agree to; asking unnecessarily costs a click. So every arm that cannot prove the extension asks.

### What the record needed for it

`feature_sequences.members` — the stories an order was written over, settled ones included. The
edges alone cannot answer it: a story in the first wave has no row, so an order built only from
edges cannot tell a story it deliberately left unordered from one it has never seen.

It is an additive column declared in `SEQUENCE_COLUMNS` (`src/store/sequences.ts`). **Nullable, and owed
no backfill**: null means the order does not say which stories it covered, and the one reader treats
that as "cannot say" and asks. → [store](store.md#when-a-null-means-something)

## The cockpit

### The Feature page

The sequence **groups the children list that is already on the card** — it does not add a second list of
the same stories (`web/src/components/featureStories.tsx`). Two lists of the same stories in different
orders are two answers to "what is under this Feature", and a reader would have to work out which to
believe. The list keeps its columns, with a wave header row above each group and, under a held story, a
row saying what it waits behind. Within a wave the board's own ordering stands: a sequence says which
stories go together and has no opinion about which of two that can both start is the more interesting to
look at.

Only an **accepted** order groups the list. An unanswered one holds stories, but drawing the rows under
it as though it were decided would show an operator the shape of a decision they have not taken.

Above it sits the proposal itself while one is open — the order as waves, the sequencer's reason,
what it was unsure about, every edge marked `tracker link` or `inferred`, what accepting costs, and
**Accept** / **Run them all**. Answered, it collapses to one line saying which, because the answer's
whole consequence is the wave rail below it or its absence.

A Feature with no sequence at all draws none of this — the flat children list. Neither does the orphan
bucket, which is not a Feature: an order is a statement about the stories under one.

### The Goal page

A copy of the same sequence, with this goal highlighted, **folded shut by default** — `Environments`'
treatment ([17](../v1/17-cockpit.md)) — because a story's own page is read for the story, not for its
neighbours.

The folded reading is the whole point of folding it: `wave 2 of 4 · 2 waiting on this`. A goal
nothing is waiting on says so without being opened, which is the `0/3 reached` case; `2 waiting on
this` is the reason to open it. The Feature's ref sits on the shut header, so the way up does not
require expanding.

Opened, it draws the two sides of this goal and nothing else: what it waits on, and what waits on
it. Both are **direct**, never transitive — "2 waiting on this" has to be a number the card in front
of the operator adds up to, and a transitive count is one nothing on the page shows. The whole order
belongs on the Feature, and repeating it here would be a second list with no way to act on it.

The sequence reaches this page on the **state snapshot** (`featureSequences`) rather than through
`/api/features`, because the Goal page is assembled client-side from that snapshot: an order
reachable only through the feature board's own fetch could not be drawn beside the story it holds.

Waves are derived where they are drawn (`web/src/view/sequence.ts`), from the edges the wire ships.

## Configuration

| Key                        | Default | What it does                                                                                                           |
| -------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `issueSequencing`          | `full`  | `off` — no sequencer, no hold. `links` — honour the tracker's dependency links only. `full` — links and the sequencer. |
| `issueSequenceMaxChildren` | `40`    | Above this a Feature is not sequenced: the prompt would not fit and the order would not be read.                       |

`links` exists as its own level because it is the setting with no inference in it at all. A team
that already draws Predecessor links gets the whole gate, deterministically, with no agent spend and
nothing to accept — and a sequence built only from links is `accepted` on arrival, since a person
drew every edge in it.

## Persistence

Both tables are created with `CREATE TABLE IF NOT EXISTS`, and `Issue.dependsOn` is a hydration field
and not a column, so nothing on `tracker_items` carries the order. → [store](store.md#migrations)

`feature_sequence_edges` rows are deleted and rewritten as a set when a sequence is submitted or
amended, never merged: an edge dropped from an amended order must disappear, and a merge on
(dependent, dependsOn) would leave it behind indistinguishable from one still meant.

A child that is re-parented out of the Feature drops its edges with it. An edge whose endpoint the
world no longer holds is ignored on read rather than deleted, because a story invisible for a pulse
is not a story that has gone.

## Tests

`test/storySequencing.test.ts` and `test/featureSequence.test.ts`, at the `RuleDispatcher` seam —
where the queue's other held reasons are asserted (`test/dispatchPipeline.test.ts`), because a hold
is a statement about the queue and nothing about it needs a worktree or an agent:

- a held story is queued as `held: 'sequenced'` and is **not** dispatched;
- the same story is **still held** once its predecessor opens a pull request, and dispatches only
  when that predecessor closes — the one rule a part's does not share;
- every fail-open arm above dispatches everything;
- a flagged or dragged origin dispatches through a hold, and a drag clears **only** that hold;
- the planner is held by the order too, and says so rather than blaming a cooldown;
- a cycle, a self-edge and a story the Feature does not have are each refused, and nothing is stored;
- an order is rewritten as a set, and a rewrite drops the answer while keeping `createdAt`;
- a Feature with one story, and one above the cap, are not sequenced at all;
- an order extended to cover a new story keeps the acceptance; a dropped edge, an edge added between
  two stories already ruled on, an unaccepted previous order and a null `members` each ask again;
- the dossier hands the sequencer the order that stands and marks the new stories, and does not quote
  a declined one back;
- `linkEdges`, `sequenceReadiness`, `sequenceHoldReason`, `featureSequenceKey` and `resequenceVerdict`
  as pure unit tests, with no world.

`test/unwatchedChildren.test.ts` covers the set the order is drawn over and the hold that follows
from it:

- a watched Feature is ordered over every story under it, tagged or not, and a Feature tagged only
  on a child is still ordered;
- a Feature nothing watches is not ordered, and one the world does not hold is read off its
  children;
- tagging a story does not change the key;
- a story waiting on an unwatched one is held, the reason says waiting will not end it, and a
  watched predecessor's reason does not.

The readiness function and the key are pure, so the two things most likely to be wrong — which
stories are ready, and when a Feature is re-proposed — are testable without a harness.

## What is deliberately not built

- **Ordering across Features.** An epic's features are not sequenced against each other. The unit an
  operator accepts an order for is the thing they opened, and a cross-feature order is one nobody
  would be able to read.
- **Inferring edges from the code.** The sequencer reads the tracker, not the repo. An order derived
  from imports would be an argument about the code made in a place with no code review.
- **Enforcing an order the fleet has already broken.** If two stories in different waves are both in
  flight — a drag, a flag, a sequence accepted late — nothing is killed or rolled back. The hold is
  about what starts, never about what is already running.