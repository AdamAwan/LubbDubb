---
summary: 'The planning funnel — every issue planned into parts before work, the approval gate, parts and their branches, the reconciler, discussing and amending a plan'
area: core
owns:
  - src/plans/**
  - src/types/plans.ts
  - src/wire/plans.ts
---

# Planning

Before an agent writes code for a goal, a planner reads the repository and writes a plan: what is
wrong, what will be done about it, and the parts it is cut into, each its own branch, agent and pull
request. This spec owns that funnel, in `src/plans/`. **Always on** — there is no switch, and no deployment in which an issue reaches an
implementation agent without a plan row saying how it is being worked.

Every watched open issue passes a planning agent before any implementation work. Like every rule's
action on a goal, the planner and each part are moves the goal's supervisor picks
([moves](moves.md#the-menu)); the approval card is the exception, and goes straight to the operator
([moves](moves.md#a-plan-goes-straight-to-the-operator)).

**A plan is not a sequence.** A plan decomposes _one_ issue into parts and cuts a branch per part;
an order over the stories under a Feature creates nothing and cuts no branch, and lives in
[story-sequencing](story-sequencing.md). The two meet in one place only: an order holds `issue-plan`,
because a decomposition written before the story it depends on has a branch is a decomposition of a
schema that does not exist yet.

## Invariants

- **Nothing is implemented without a plan: a planner that spends its attempt cap with no plan escalates once, never fails open.** Worked whole with no plan, every later gate — assessment, shortfall routing, validation, close-out — has nothing to read. → [§](#a-planner-that-writes-no-plan-escalates) · `test/issuePlan.test.ts`
- **A planner never ends `done` silently without a plan.** When it ends with no verdict of its own (a plan file the hook reported, or an accepted `plan_submit` or recorded `plan_not_needed`, noted in memory as each lands), a `.lubbdubb/plan.json` written since it started is read even if no hook reported it. If that yields no plan either, an error is recorded naming its last `plan_submit` rejection. Otherwise the plan is lost with nothing red and the issue is planned again from nothing. → [§](#the-two-transports) · `test/plannerEnd.test.ts`
- **Every plan, whatever its part count, is ingested as `awaiting_approval` and schedules nothing until an operator accepts it.** The gate is the plan's status, and there is no config or route that bypasses it. → [§](#the-approval-gate) · `test/planApproval.test.ts`
- **A released plan reaches its goal's supervisor as news, through `onPlanReleased`.** A supervisor that keeps a gate in its notes and never hears the release reads the parts rule `plan-part` starts as unreleased work, and asks the operator to stop what they released on purpose. → [§](#a-release-is-news) · `test/planReleaseNews.test.ts`
- **The schema refuses an atom carried by no part or by two, and an atom grouping that induces a cycle between parts.** An induced cycle is a part held `pending` for ever with nothing red, so the refusal must be loud. → [§](#what-the-schema-refuses) · `test/planAtoms.test.ts`
- **Atoms are a reading only, and a plan with no atoms behaves as a plan of parts alone.** Nothing is dispatched for, branched from or blocked on an atom; rows with no atoms, human PRs and mid-upgrade replans all pass the same code. → [§](#an-atomless-plan-is-todays-plan-on-every-arm) · `test/planAtoms.test.ts`
- **An accept is refused while any caveat on the list stored with the proposal is unticked, or any choice or gap on it has no option picked, and only the accept is gated.** The list is never re-derived at accept time, or the operator is refused for a sentence nobody showed them. → [§](#what-the-plan-raises-is-acknowledged-not-merely-rendered) · `test/planApproval.test.ts`
- **An accept whose picks go against the plan releases nothing: it is a reject carrying the picks as its note.** A plan released on answers it was not built on is the wrong direction found at the pull request again, with the operator's name on it. → [§](#picking-against-the-planner) · `test/planCard.test.ts`
- **A criterion marked as the ticket's is refused by `plan_submit` unless its words are on the ticket.** A check against criteria the planner reworded is a check against the plan, not the ticket. → [§](#what-the-operator-is-shown) · `test/planCard.test.ts`
- **A card field an amendment leaves out is kept; only a planner's own document is the whole card.** An amendment that never learned the card must not blank what the operator approved from. → [§](#what-the-operator-is-shown) · `test/planCard.test.ts`
- **Writing a plan again withdraws the ask that is open on it.** The ask holds the old plan's questions, and answers to those would release a plan they were never about. → [§](#what-the-operator-is-shown) · `test/planCard.test.ts`
- **A refusal that retires parts declines their human-task asks through the one `withdrawPartAsks`.** An open ask on a part no plan schedules is an obligation nothing will ever settle. → [§](#a-tick-can-carry-words) · `test/planApproval.test.ts`
- **A replan that re-declares a retired slug un-retires it.** Otherwise Reject-then-Replan releases a plan with nothing live in it, and the goal sits with nothing scheduled and nothing wedged. → [§](#a-tick-can-carry-words) · `test/planIngestion.test.ts`
- **Declining a step for a person leaves its part `blocked`, never concluded.** Concluding it would satisfy `partSettled` and release every dependent of work nobody did. → [§](#declining-one-blocks-the-part-rather-than-concluding-it) · `test/humanTasks.test.ts`
- **A flat `issue/<n>` branch parks every uncut code part `blocked` with one error naming the branch; human parts are outside the guard.** `issue/<n>` and `issue/<n>/<slug>` cannot coexist, so every part branch would otherwise fail to create. → [§](#the-ref-collision-guard) · `test/planReconcile.test.ts`
- **A plan document that omits `interfaces` or `prototype` leaves the stored one as it is, and the prototype is never on `Plan`.** An amendment that never learned them must not erase what a part is building to; a diff on every plan in every snapshot would be the heaviest thing in it. → [§](#the-prototype-and-the-interfaces) · `test/planInterfaces.test.ts`
- **A replan from scratch is refused where any part has started, and its planner is never shown the plan it replaces.** A cold plan over started work would orphan its branches; a planner shown the old plan amends it. → [§](#replanning-from-scratch) · `test/freshReplan.test.ts`
- **An amendment writes nothing to `plans` or `plan_parts` until an operator accepts it, and a plan holds at most one pending amendment.** A plan that rewrote itself on an agent's say-so changes what running agents were dispatched against; two pending would let the older silently undo the newer. → [§](#amending-a-running-plan) · `test/planAmendment.test.ts`

## A plan is a list of parts

**Every plan has at least one part, and a plan with one part is not a different kind of thing from a
plan with eight.** `PlanDocumentSchema` refuses a document declaring none; rule `plan-part` schedules
every plan there is; each part gets `issue/<n>/<slug>`, its own agent and its own pull request,
whether it has siblings or not.

**"One pull request" is a size, not a shape.** There is no verdict field telling a one-part plan from a
many-part one, no partless plan worked whole on the flat `issue/<n>` branch, and so no surface that has
to ask which of two kinds of plan it is holding: the approval card, the reconciler, the status comment
and the cockpit all read parts.

A document carrying a `verdict` key is not refused for carrying it (zod strips unknown keys), but one
carrying no parts is, with a sentence saying so, so an operator override that asks for no parts is
corrected on its first submission rather than quietly ingesting as something else. `plan_submit` hands
the reason back in the same turn.

### How wide a part should be

`planning.fileBudget` (8 by default, [configuration](configuration.md#planningfilebudget)) is the number
the planner is told before it cuts anything up. `budgetNote`
([pull-requests](pull-requests.md#how-wide-a-pull-request-is)) is **appended** to the planner's rendered
prompt and to every part's, so both ends of the work carry the same number: the planner declaring the
parts, and the agent building one, who is the first reader who can see the diff getting away from the
declaration.

It is a prompt to look, never an arity rule. Nothing refuses a plan for declaring a wide part, no
count is checked at ingestion, and a plan is not better for having more parts in it — the paragraph
above still holds, and a twenty-minute fix cut into three parts costs far more than it saves. What the
budget buys is that the split is considered at the moment it is cheapest: at plan time a boundary is a
line in a document, and after the fact it is an amendment, a restarted part, and a pull request
somebody has already read. Rule `pr-split` ([dispatch](dispatch.md)) is the late half of the same pair,
for the seam that is only visible once the code exists.

## Atoms — the pieces a part is made of

**An atom is the smallest piece of a change that could land, be reviewed and be rolled back on its
own without breaking the tree.** Not the smallest piece imaginable: the smallest _independently
revertable_ one. A plan declares atoms as a flat top-level list, and each part names the slugs it
carries — so the atoms are what the work _is_, and the parts are where the merge boundaries were
drawn through it.

Flat rather than nested inside their part, because regrouping is the operator's act and it has to be
cheap: nested, moving an atom between parts is a document rewrite that carries its prose with it;
flat, it is one string moving between two arrays, and an atom's slug survives the move. That is what
lets a commit name the atom the plan declared.

**The criterion is revertability, never size, and this is the whole risk in the feature.** Asked for
the smallest possible pieces a model returns `add the type` / `add the field` / `add the test` —
fourteen slices that must all land together, which is more ceremony for no decision anyone can
actually make. `atomNote` (`src/plans/atoms.ts`) is **appended** to the planner's rendered prompt
beside `budgetNote`, never interpolated as a placeholder, for the reason
[dispatch](dispatch.md#prompt-templates) gives: `loadPromptTemplates` rejects only _unknown_
placeholders, so a new `{atoms}` token would be dropped in silence by exactly the deployments that
customised most. It gives the test as a question to answer per atom — could this land on its own, be
reviewed on its own, and be rolled back on its own without breaking the tree? — and says plainly that
a plan is not better for having more atoms in it. **Nothing counts them**: no refusal reads the atom
count, for the same reason no refusal reads the part count, and a count check would put size back as
the criterion by the back door.

`rejected` is the field per atom worth the most and the one nothing else can recover: `alternatives`
is why this approach for the whole plan, `rejected` is why _this piece_ is written this way. Both
stay.

**Everything about atoms is a reading.** No atom is dispatched for, no branch is cut from one, and
nothing about them blocks a merge. `plan_parts`, `PlanReconciler`, `partBase`, `dependencySatisfied`,
branches and dispatch are untouched by them: a part is still a part.

### An atomless plan is today's plan, on every arm

A plan that declares no atoms is drawn and worked as a plan of parts alone — the sheet draws its parts
with no atom rows, the part prompt says nothing extra, and nothing downstream reads a missing list. A
human-authored pull request, a replan of a live plan and a deployment mid-upgrade all pass through the
same code. `plan_atoms` is empty and `plan_parts.atoms` is null for a plan that declared none, and null
is the right answer for it — [store](store.md#atoms) says why nothing is backfilled.

### What the schema refuses

Beside the checks on parts above, `PlanDocumentSchema`'s refinement adds:

- **Every atom is carried by exactly one part.** An atom no part names is work nobody is scheduled to
  do; an atom two parts name is two agents on one piece. Both are refused, naming the atom — and the
  double names both parts. A part naming an atom the document does not declare is refused the same
  way.
- **The part graph induced by atom dependencies has no cycle.** Atom dependencies are resolved to the
  parts that carry them, and a cycle in _that_ graph is refused naming both atoms **and** both parts.
  This is the refusal that must be loud: a grouping that induces a cycle is a part held `pending`
  forever with nothing red — the failure mode [story-sequencing](story-sequencing.md#fail-open) exists to avoid
  one layer up. A dependency between two atoms _inside_ one part is not a cycle and is not refused:
  it is inside the merge boundary, which is what grouping them was for.
- An atom slug is unique within the document, matches the same kebab-case pattern as a part's, and
  may not depend on itself or on an atom the document does not declare.

**`part.touches` derives as the union of its atoms' `touches` when the part states none**, so the
field keeps the meaning it had and `scopeDrift` keeps working unchanged. A part that states its own
`touches` keeps them: the part's claim is the one drift is measured against.

### Regrouping

**The grouping is the operator's, and changing it is an amended document — never a second write into
`plan_parts`.** `POST /api/plans/:id/regroup` takes the grouping the operator wants (which atom slugs
each part carries, plus any part they added), rebuilds the plan's **whole document** from what is
stored — the narrative off the `plans` row, the atoms off `plan_atoms` verbatim, the parts off
`plan_parts` with only their `atoms` replaced — and hands it to `ingestPlanDocument` like any other
document. `src/plans/regroup.ts` builds it; `amendPlanInPlace` (`src/plans/planAmendment.ts`) is the
one function that performs the in-place amendment, shared with `plan_amend`'s `awaiting_approval` arm
so the two cannot drift.

Because it is an ordinary document, **a regroup is refused by exactly the refinement above**. The
cycle refusal is the one that matters here, and it is what stops a bad grouping rather than any check
the surface invents: a grouping that puts two parts in a cycle is a part held `pending` forever with
nothing red. What the cockpit adds is that the operator sees it _before_ they commit —
[cockpit](cockpit.md#regrouping-the-atoms) says how.

**Only where the amendment rules already apply.** `regroupRefusal` offers it on `awaiting_approval`
and nowhere else, and each refusal names the route that does apply: an `active` plan's change is an
amendment its author proposes and the operator accepts, `planning` is already with a planner, and a
settled plan schedules nothing. It refuses a plan with **no atoms** — there is nothing to regroup —
and a plan with **work in flight on any part**, naming the part, its status and its pull request: a
part with a branch is progress, and moving the merge boundaries through work already being carried
out is not a thing an amendment may do.

Two derivations make the rebuilt document mean what the grouping says:

- **A part's `dependsOn` is recomputed** as its own declared edges (minus any part the regroup
  dropped) plus the parts carrying the atoms its atoms depend on. Without that, moving an atom into a
  new part would leave that part unstacked — dispatched in parallel with the work it waits on, off a
  base that does not have it yet.
- **A part whose `touches` were derived from its atoms goes back to deriving them.** Stored `touches`
  that exactly equal the union of the atoms the part carries were the derivation above, so they are
  omitted and re-derive from the atoms it now carries; `touches` the part actually stated are kept,
  because the part's own claim is what `scopeDrift` is measured against.

### One commit per atom

The part agent makes **one commit per atom**. `partDeclarationNote` (`src/plans/parts.ts`) carries a
third block, beside the paths the part owns and what it is done when: the atoms the part carries — each
one's title, why it exists, its paths and what it is done when — and the convention that each becomes
one commit, with the message already written by the declaration. It is **appended** to the rendered
`plan-part` prompt for `atomNote`'s reason, and it is a **reading, not a boundary** — nothing counts the
commits, nothing refuses a part whose series does not line up, and no surface draws the series as a
record. [execution](execution.md#the-atoms-of-a-part-reach-its-agent) says why, and what the note has to
say for the commits to be worth writing at all.

**The commit series is a reading for a human opening the pull request** — nothing reads it back as a
record, so [execution](execution.md#the-atoms-of-a-part-reach-its-agent)'s decision that nothing enforces
the series stands.

Nothing about atoms is a gate: no atom is dispatched for, no count is refused, and no part or merge is
blocked for one.

## The four arms

`resolvePlanRoute(input)` in `src/plans/planning.ts` is **the one place** an issue's arm is decided.
Pure over the plan row plus the plan origin's cooldown verdict. Both the dispatcher (rules `issue-plan` and `plan-part`)
and `issuePickupStatus` read it, so the cockpit's chip can never disagree with what fires.

| Verdict                                              | Meaning                                                                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{route:'parts'}`                                    | Planned; the part scheduler owns it and no planner is owed. One part or eight — the route does not count them.                                                       |
| `{route:'awaiting_approval'}`                        | Planned, and the plan is a proposal a human has not answered. No planner is owed, exactly as for `parts`; rule `plan-part` queues the parts without dispatching any. |
| `{route:'planning', planner:'dispatch'\|'cooldown'}` | A planner is owed, now or after the gap.                                                                                                                             |
| `{route:'escalated', raise}`                         | No plan, and the planner spent its attempt cap without writing one. `raise` carries the attempts while no human has been asked yet; null once one has.               |

Resolution order:

1. A plan row with status `awaiting_approval` → `awaiting_approval`.
2. A plan row with any status other than `planning` (`active`, `complete`, `abandoned`) → `parts`.
3. Otherwise (no plan, or a plan back in `planning` — a replan in flight), the plan origin's cooldown
   verdict decides: `escalate`/`hold` → `escalated` (or `parts`, below); anything else → `planning`.

The part count is not asked about: a one-part plan and an eight-part one resolve the same way.

### A planner that writes no plan escalates

**Nothing is implemented without a plan.** Once the planner's attempt cap is spent with no plan
written, the issue goes to `escalated`: rule `issue-plan` raises `escalate_to_human` once, from the
`issue-plan-escalation` template, carrying `issue-plan` as its rule and `cooldown-escalate` as its
admission, and dispatches nothing else for the issue. The pickup verdict reads `escalated` with the
planner's attempt count. It is not raised while the issue is held for another reason — an appraisal,
an investigation or a sequence wait — because the planner was not the thing that
stopped it.

**It does not fail open.** An issue worked whole with no plan would move into every later gate with
nothing to read. The assessor judges delivery against the plan's parts, and with none it finds nothing
delivered and reports a shortfall on finished work; shortfall routing, validation authoring (`covers`
names part slugs) and the close-out each lean on the plan row the same way. Parking with a question is
the honest outcome of a planner that cannot decompose a goal — usually the ticket needs rewriting, or
the work is already done, which the planner says with `plan_not_needed`
([below](#when-there-is-nothing-to-plan)). Rule `issue-pickup`, which would work an issue whole, is
retired ([dispatch](dispatch.md#the-rule-book)).

A **replan** fails back differently — to `parts`, not `escalated` — when `existingParts > 0`. An issue
that already has parts has a plan to fall back on, and the existing plan keeps scheduling.

## Origins and branches

| Function                     | Result                                                     |
| ---------------------------- | ---------------------------------------------------------- |
| `issueOrigin(n)`             | `issue:<n>` — the `plans.origin_ref` key                   |
| `planOrigin(n)`              | `issue:<n>:plan`                                           |
| `planBranch(n)`              | `plan/issue/<n>`                                           |
| `partOrigin(n, slug)`        | `issue:<n>:part:<slug>`                                    |
| `partBranch(n, slug)`        | `issue/<n>/<slug>`                                         |
| `planOriginIssue(originRef)` | The issue number behind a **planner's** origin, else null  |
| `planIssueNumber(originRef)` | The issue number behind an `issue:<n>` plan ref, else null |

The planner name is deliberately separate, and it is a **lease key rather than a ref**. Git stores refs
as files, so `refs/heads/issue/12` and `refs/heads/issue/12/plan` cannot coexist — the second needs the
first to be a directory. A planner branch under `issue/<n>/…` would collide with the parts of the very
plan it is writing.

**The planner mints nothing.** What leaves its turn is `plan_submit`, or the `plan.json` below read off
disk — and that file is gitignored in every target repository, so it is not a commit either. A
`plan/issue/<n>` ref created once per goal would never get a pull request, so would never be merged or
reaped. The prompt says not to commit through an **appended** note rather than the template body,
because a deployment that has overridden `issue-plan` would otherwise keep a planner that believes it is
on a branch ([dispatch](dispatch.md#prompt-templates)).

Being read-only is also what lets the planner be **handed the goal appraiser's conversation** instead
of reading the same ticket against the same repository a second time: both are read-only checkouts of
the default branch, so the warm arm usually gives the planner the very slot the appraiser sat in, which
is where its transcript is. → [runtime](runtime.md#handing-a-conversation-to-the-next-stage)

The planner branch namespace also has to stay clear of the part branches, which is the same fact from
the other side: `plan/issue/<n>` cannot live under `issue/<n>/…` without colliding with the very parts
the planner is writing.

`planOriginIssue` is also the fence on plan ingestion via the file path: any other agent — a part agent, say — that
writes a `plan.json` is ignored, because flipping its own issue to `parts` would strand it while
nothing schedules parts.

## `plannerVerdict`

The plan origin's cooldown verdict, with one adjustment: while a plan row sits in `planning`, attempts
made **before** `plan.updatedAt` are not this replan's attempts. Without it, "Replan" on an
already-planned issue would be met with a 15-minute cooldown from the original planner (or an
already-spent cap) and the button would appear to do nothing. `planning` is only ever reached by an
explicit replan — ingestion writes `active` or `awaiting_approval` — so the narrowed window cannot loosen the
throttle on a first-time planner.

The boundary is **strict** (`>`, not `>=`): an attempt stamped in the same millisecond as
`plan.updatedAt` is the _previous_ planner's. The two writes are ordered by construction — the
dispatch decision is recorded by a cycle that ran before the operator asked, and `/replan` moves the
plan afterwards — so only the clock's millisecond resolution makes them look simultaneous. Reading
that tie as "this replan has already had an attempt" is exactly the dead button the window exists to
prevent; the cost the other way is at most one uncooled re-dispatch when a replan's _own_ planner is
dispatched inside the same millisecond as the request, and the origin gate already stops that being a
second concurrent planner.

## Rule `issue-plan` — the planner

Dispatches a **code** agent (it needs a checkout to read the repo) into a **read-only** one
([worktrees](worktrees.md#the-read-only-checkout)) leased under `plan/issue/<n>`, origin
`issue:<n>:plan`, from the `issue-plan` template — or `issue-replan`, carrying `currentPlanSummary`,
when the plan row is back in `planning`. Skipped when an active task already holds the origin, which
is what stops one goal ever getting a second planner. There is **no escalation arm**.

Discussing a plan is a deep link into the operator's own Claude Code and dispatches nothing at all
([below](#discussing-a-plan)), so the distinction here is whether there is an existing decomposition to
plan _from_.

A planner has **two** verdicts, and only one of them is a plan. The other is
[`plan_not_needed`](#when-there-is-nothing-to-plan) — the goal is already met, so nothing is written to
the plan graph at all. It is refused on the replan arm, so this rule's two templates are not two routes
to it: only a cold planner may cast it.

Whichever of the two templates it renders, `relatedWorkNote` is **appended** to it: the parent
feature's description, the sibling stories with their states, and the orphan flag with its candidate
features (see [issue-pickup](issue-pickup.md#hierarchy)). Reading the related items is the planning step
that stops a decomposition re-cutting scope a sibling story already holds — a planner that cannot see
either side of the item it was handed will happily plan work someone else owns. Empty on a tracker
with no hierarchy, so the GitHub prompt is unchanged.

## When there is nothing to plan

A planner reads the repository before it decides what the work is, and sometimes what it finds is that
the work is done: somebody fixed it by hand, another goal's part covered it, or the ticket was filed
against a version that predates the fix. **That is a verdict, and it has a tool of its own —
`plan_not_needed`** ([tool-channel](tool-channel.md#plan_not_needed)). It takes a one-line `summary` and a
required `detail`, writes **no plan row at all**, and records the issue's delivery park
([issue-pickup](issue-pickup.md#the-delivery-park-delivered)) with `by: 'planner'`.

It exists because the refusal above is right and still cannot say this. Every plan has at least one
part, and work that is one pull request is a one-part plan — so a planner holding "there is nothing to
build" has to encode it as _something_, and each way of doing that spends an agent to rediscover what
this planner already knows:

| What it does instead         | What it costs                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Invents a part               | An agent, a branch and a worktree, to arrive at `conclude_part` with kind `determination`.                                      |
| Writes a part that redoes it | The same, plus a pull request nobody wanted, against code that already does the thing.                                          |
| Submits nothing              | Its attempts, and then an escalation asking a human why the planner could not plan it — with the planner's finding thrown away. |

All three end with a human being asked to approve, or review, work that did not need to happen. The
verdict is cast where it is known instead.

**Why a delivery row rather than a fifth thing.** `issue_deliveries` already means exactly this — "what
the issue asked for is present, schedule nothing further" — and `deliveryHold` already filters
`eligibleIssues`, which is the list rule `issue-plan` draws from. So one row stops the planner being
re-dispatched, with no new gate anywhere. It is reversible by the operator and expires on world signal,
which is the right lifetime for a claim about a goal nobody has worked: the moment the ticket moves or
something links to it, the question is open again.

**Two refusals, both at the fleet seam** (`AgentManager.recordGoalMet`), because both are store
questions and both are silent if nobody asks them:

- **A replan.** An issue that already has a plan row cannot be settled this way: the plan would go on
  owning the issue — `planInFlight` reads `planning` as more work, so the goal would read delivered
  _and_ mid-decomposition — and any part already dispatched or in review would keep running underneath
  it. A replanner that believes the goal is met amends the plan, or raises it: the operator asked for
  this replan and it is theirs to end.
- **A standing shortfall.** Writing a delivery clears one through the exclusion matrix
  ([store](store.md#issue-verdicts-and-the-exclusion-matrix)), so without this refusal a planner
  would erase an assessor's "the goal is not reached" — a verdict cast with the delivered state in
  front of it — with nothing anywhere red.

**The bar is _met_, not _unworkable_.** A goal that is half there is a plan for the other half, and a
goal nobody can make sense of is `appraise_issue`'s `unclear`, which puts the ticket back in front of
the person who wrote it. The `issue-plan` prompt says both, and says the tool takes evidence: a planner
that cannot point at what already does the thing is not sure enough to say this.

## The plan document

`src/plans/planDocument.ts`. One schema, two transports.

```json
{
  "version": 1,
  "reason": "<one sentence: why this shape>",
  "diagnosis": "<what is actually wrong>",
  "approach": "<what is going to be done about it>",
  "atoms": [
    {
      "slug": "catalog-module",
      "title": "...",
      "intent": "<why this piece exists>",
      "touches": ["src/store/plans.ts"],
      "acceptance": "...",
      "dependsOn": [],
      "rejected": [{ "route": "<what was not done>", "because": "<why not>" }]
    }
  ],
  "parts": [
    { "slug": "schema", "title": "...", "scope": "src/store/...", "atoms": ["catalog-module"], "dependsOn": [] },
    { "slug": "checkout-coverage", "title": "...", "scope": "e2e/", "coverage": "checkout with a saved card" }
  ],
  "validation": { "resources": [], "checks": [] }
}
```

Validation (`PlanDocumentSchema`, zod):

- `version` is literally `1`; `reason` is non-empty.
- **At least one part is required.** The message says what to do about it (`a plan needs at least one
part — work that is one pull request is a plan with one part`), because the deployments most likely to
  submit a partless document are the ones running an operator-overridden prompt.
- `slug` matches `^[a-z0-9][a-z0-9-]*$` and is unique within the document. It is the **merge key**: an
  amended plan merges on it, so it must survive a replan.
- `scope` (files/areas this part owns) is non-empty.
- `dependsOn` names **any number** of siblings, and arity is deliberately **not** constrained here.
  Capping it at one, as the static form of "a part may stack on at most one _open_ dependency", would
  refuse something safe: a part naming several prerequisites is a **rejoin**: it starts only once all of
  them have settled, at which point _none_ is open and its base is unambiguously the integration branch.
  The dangerous case — two dependencies still in flight, with no single branch to cut from — is still
  refused, by `PlanReconciler.readiness` rather than here, because "open" is a thing only the scheduler
  can observe. See [The arity rule](#the-arity-rule-where-it-lives) below.
- A dependency must resolve to a declared slug and must not be the part itself.
- Dependency cycles are rejected (`findDependencyCycle`). A cycle would deadlock every part in it. The
  walk is depth-first over **every** edge, not down a single chain: a part may name several
  dependencies, so a cycle reachable only through the second one (`a` → `[x, b]`, `b` → `[a]`) is one a
  chain walk cannot see.

- `coverage` is optional, non-empty, and names in **prose** the area of the end-to-end browser suite
  the part adds or amends coverage for — _checkout with a saved card_, not a file path and not a
  string copied off a runner. It is declared only on the deployments the bar is appended to, and it is
  refused only for being empty: nothing here compares it against what the deployed suite offers,
  because a part is declared before its spec exists and the area it adds is new by definition, so a
  refusal against today's listing would refuse exactly the declaration the bar asks for. The string a
  sheet's selectors are resolved against is the area a check's `suite` step names, written by the
  validation planner with the merged code in front of it.
  → [remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)
- `visible` and `flag` are optional and non-empty: what a user sees change once the part ships, and the
  feature flag that change ships behind. [What a user sees](#what-a-user-sees).
- `atoms` is optional and defaults to empty, and each part's `atoms` likewise. The refusals over them
  are in [Atoms](#atoms--the-pieces-a-part-is-made-of) above; an atom's `slug`, `title` and `intent`
  are non-empty, `touches` is capped like a part's, and `rejected` is capped at eight entries.

`validation` is the executable form of the `verification` narrative below — how anyone checks the
_goal_ was met, as steps rather than as a paragraph. Optional, read whatever the plan's size, and owned
entirely by [validation](validation.md), which states its schema, its refusals and what an amendment may do
to a check somebody has already run. Two things are worth knowing here: a check declares no actor, and
a document that gives one is refused; and a check is only ever something running the _delivered_ goal
can answer ([the bar](validation.md#the-bar)) — what the diff, the suite or a green build settles
is `acceptance`'s business, not validation's.

**`watchHint`** is what _worked_ would look like once the change is running, as `intents` (each a
`kind`, a `source`, a sentence it `says` and an optional `why`) or as `none` with a reason. It is
required wherever `watchNote` is appended, meaning wherever some environment declares a `watch` —
`watchHintRequired`, handed to `validatePlanDocument` by the planner's two submission paths — and a hint
with both shapes or neither is refused wherever one appears. It carries no query. The `watch` block,
executable post-deploy checks written at plan time, still parses but is not asked for: the queries are
written by the assessor on `delivered` with `watch_plan`, against merged code, because a design that
changes in review makes a plan-time query wrong
([post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks)). **Not yet built:**
removing the block from the schema. →
[post-merge](post-merge.md#the-planner-at-plan-time-writes-a-hint)

`parsePlanDocument(raw)` parses JSON then validates; `validatePlanDocument(value)` validates an
already-decoded object. The `plan_submit` tool enters at the second, the file path at the first —
**both reach the same schema**, so the two transports accept and reject exactly the same documents.
The difference is only that the tool can hand the reason back instead of burning an attempt to
discover it.

### What the operator is shown

People approved plans without reading them and found the wrong direction at the pull request, where
putting it right means starting again. The write-up was the reason: everything worth deciding was in
it, among everything that was not. So a plan carries a **card**, four plan fields and two part fields
(`src/plans/planCard.ts`), and the operator decides from that. The write-up is still there, one press
away ([cockpit](cockpit.md#the-plan-card)).

| Field        | Level | What it is                                                                                                                 |
| ------------ | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| `purpose`    | plan  | One plain sentence on what the goal is for, as its feature means it                                                        |
| `choices`    | plan  | At most three decisions, each with `question`, `why`, two to four `options` and the `recommended` one the plan is built on |
| `criteria`   | plan  | The ticket's acceptance criteria, quoted, each with the `parts` that meet it. One from the feature says `source: feature`  |
| `picture`    | plan  | A rough `before` and `after`: `html` for a screen, `text` for command output or a file. `before` may be left out           |
| `change`     | part  | `new`, `reuses`, `changes` or `removes`                                                                                    |
| `changeNote` | part  | What it reuses, changes or removes; for `new`, the existing thing that was looked at and why it will not do                |

- **A choice is one that would mean starting again if it were changed at the pull request**: building
  new where something could be reused, where data lives, which behaviour users get. A naming or
  shared-class question is settled at review and stays off the card. Three is a cap, and none is a
  normal answer: a card that asks about trifles is one people stop reading.
- **A criterion no part meets keeps an empty `parts`**, and is a **gap** the operator answers. The
  prompt asks for the gap rather than a part stretched to cover it. A criterion naming an unknown part
  is refused by the schema.
- **The words are the ticket's, and that is checked.** `plan_submit` refuses a criterion marked
  `ticket` whose words are not in the ticket body the planner was dispatched with
  (`misquotedCriteria`, which reads past case, punctuation and markup). The file path has no ticket to
  hand and does not check. Where the ticket lists no criteria the field is left out: nobody is asked to
  write any.
- **`purpose` is required by `plan_submit` and optional in the schema.** It is what makes a plan a carded
  one. A plan that never had one is approved exactly as before cards.
- **What an amendment leaves out is kept** (`cardAfter`): an amendment or a correction sends the card
  fields it changes, an empty list clears one, and a null `picture` takes the picture away. A planner's
  document is the exception (`wholeCard`): with a `purpose` it is the whole card, so nothing from the
  plan it replaces is left standing. One with no `purpose`, from a prompt overridden before cards, keeps
  the card there was.
- **`change` is what makes a wrong part visible in a list.** "Order filters, new" is noticeable to
  somebody who has never opened the code; the same fact in a paragraph of approach is not.

The planner is told all this by `planCardNote`, **appended** to `issue-plan` and `issue-replan` after
the other notes, never interpolated. The card is a JSON column on `plans`; the picture is a
[text file](store.md#the-files) read by its own route, and `Plan.card.picture` says only which kind there
is, so a mock-up never rides in a snapshot.

A part retired after the card was written no longer meets anything: `cardForParts` drops it from each
criterion on ingest, and one left with no part becomes a gap. A [regroup](#regrouping) carries the card,
and a criterion follows its atoms: where the part that met it is gone, the parts now carrying that
part's atoms meet it.

### The supervisors check the card

The operator reads the card and may read nothing else, so what it leaves out is what they never see. No
agent is added for this. The two supervisors that already rule on a plan are told what to look for, in
one text (`CARD_CHECK`): a decision that would be expensive to reverse and is not among the choices; a
purpose that is not what the feature means, or a plan that works against it; a part marked `new` where
something could be reused, or one following a pattern the feature is leaving behind; a criterion said to be met by a part that does not meet it.

- The **feature supervisor** reads it in its review, before the ask goes out
  ([feature-supervisor](feature-supervisor.md#the-plan)).
- The **goal's supervisor** reads it at sign-off, beside the operator
  ([moves](moves.md#a-plan-goes-straight-to-the-operator)). The wake message carries the approach, the
  card and each part's tag, because its own reading of the plan holds only the parts and their status.

What either finds is a caveat that holds the approval, except that the feature supervisor sends a plan going the
wrong way back to its planner first ([sending it back](feature-supervisor.md#sending-it-back)). Where it did, the card
says so at its foot, from the note `feature-sent-back`. Where the check is missing or late, the card says
so and is not held: `isUnchecked` picks out the two notes that mean it, `supervisor` and
`feature-unreviewed`, and the card and a small plan's line both draw them.

### The seven narrative fields

Seven **optional** fields, so a document from a planner that does not write them still validates and
neither transport changes shape:

| Field        | Level | What it is                                                   |
| ------------ | ----- | ------------------------------------------------------------ |
| `rationale`  | part  | Why this is its **own** PR rather than folded into a sibling |
| `acceptance` | part  | What makes this part done                                    |
| `diagnosis`  | plan  | What is actually wrong — the root cause, found in the code   |
| `approach`   | plan  | What is going to be done about it                            |
| `risks`      | plan  | What could go wrong with this split                          |
| `outOfScope` | plan  | What the planner deliberately left out                       |
| `document`   | plan  | The full narrative, markdown — the read-in-depth version     |

**`coverage` is a part field beside those two, and it is not a narrative one.** It says nothing about
why the part exists; it names what the part is _for_, and the harness reads it. It is appended to the
part's own prompt by `partDeclarationNote`, so the agent building it is shown the area it was asked to
cover; and it is stored on `plan_parts.coverage`. **It is prose, and nothing matches on it**: it is not
the `area` of any check, and it is not compared with the areas the deployed runner offers. A check's
area comes from a `suite` step the validation planner writes, and a `coverage` part **informs that
planner and binds nothing** — a `covers` entry is a bibliography, not a decision about what runs
([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area),
[validation](validation.md#the-test-plan)). A part carrying one is an ordinary `code` part in every
other respect: `partSettled`, `liveParts`, `planProgress`, `partBase`, rule `plan-part` and the
close-out roll-up all read it as the part it is, and it **holds the goal exactly as any other part
does**. What decides whether a planner declares one at all is the bar appended to `issue-plan` and
`issue-replan` — `testPartNote`, appended only where some environment declares a `validate.browser`
block. → [remote-validation](remote-validation.md#browser-coverage-is-a-plan-part-and-it-holds-the-goal)

### What a user sees

**`visible` marks a part that changes something a user of the product can see or do**, in a sentence —
_the checkout shows saved cards_ — and `flag` names the feature flag it ships behind, where it does. Both
are part fields, stored on `plan_parts.visible` and `plan_parts.flag`, and both are prose that nothing
matches on. They exist so the feature page can answer _when will users see a change_ without guessing
it from the paths a part touches: the first part in the order that carries `visible` is that change,
and the unfinished parts in front of it are what stands between
([cockpit](cockpit.md#where-the-feature-has-got-to)). Plumbing, refactors and back-end parts a user
never notices leave it out, and a plan where no part carries it is said so on the page rather than
read as one with nothing for users.

**The planner is told what they mean by the tool schema, not by a prompt template.** Their descriptions
are on `PLAN_DOCUMENT_SHAPE` (`src/mcp/planDocumentSchema.ts`), which every deployment's planner and
`plan_amend` read whatever their templates say, so an operator's overridden planning prompt cannot
drop them. A part from before the fields reads as `null` for both, which is the honest reading — the
planner was never asked — and wants no backfill. A replan or an amendment that changes either is a
field change on the diff like any other.

**`diagnosis` and `approach` are separate from `reason` because they answer different questions, and one
field asked all three answered whichever the planner reached for.** `reason` is the verdict's own
justification — why _this shape_, one PR or these parts — and it is what the approval card, the provider
status comment and `currentPlanSummary` quote. Asked only for that, a planner supplies a diagnosis only
when it happens to feel like one, and the plan sheet leads with a paragraph about splitting on an issue
whose reader wanted the fix. So the prompts ask for all three by name and say what each is not.

**The verdict's three fields — `diagnosis`, `approach` and `verification` — are asked for as bullets,
in plain English, with no file paths in them.** They are read side by side on the plan sheet by someone
deciding in a minute whether the work happens, and the three things that cost them that minute are all
form rather than substance: a paragraph, so the claims have to be hunted for; a lecture, when what was
wanted was an overview; and a path mid-sentence, which is a token the reader cannot click and did not
ask for. So the prompt and the `plan_submit` schema both ask for one plain point per bullet, four or
five at most, the code named in words rather than in paths. The paths already have a home — `evidence`,
which the sheet draws beside the diagnosis as links — and so does the argument: `document`, which is a
tab away for the reader who wants it. `alternatives`, `openQuestions` and `reason` stay sentences,
because each is an argument rather than a list.

Nothing renders this specially: `renderMarkdown` understands lists and `.pm-prose` styles them, so the
form is entirely what the planner is _asked_ for. Which is also why it is stated in two places that must
agree — `PLAN_DOCUMENT_SHAPE` and the `issue-plan` / `issue-replan` templates — and why a deployment
running an overridden prompt keeps whatever form its own prompt asks for.

`diagnosis` is legitimately absent on work that is not a defect — there is no root cause of a feature —
and the modal simply omits the section. `approach` is not: every plan is a plan to do something. Both
are optional in the _schema_ because an operator-overridden prompt that never learned them must keep
validating.

**The narrative lives on the plan row, not in an artifact chip.** The obvious alternative — the
planner writes `docs/plan.md` and the file-events hook promotes it to a flag chip — is broken by a
lifetime the chip mechanism does not own: `GET /artifacts/:id` serves out of the agent's worktree, and
`system.ts` removes that worktree on a `done` reap. The planner finishes, the worktree goes, and the
write-up 404s at exactly the moment the plan is ready to approve. Storing it on the plan row makes it
outlive the planner, outlive a restart, and stay joined to the row it describes.

**`document` is expected, not merely permitted.** The `issue-plan` and `issue-replan` templates ask
for it, and a plan without one renders "no write-up" in the plan sheet rather
than hiding the tab — a hidden tab would read as "this planner had nothing to add", indistinguishable
from "this planner ignored the instruction". An over-long `document` is **trimmed and stored, with the
trim reported**, never refused: refusing would reject the whole plan submission over its prose, the
`note_progress` trade-off (cheap and frequent beats strict) rather than the claim intake's
(testimony, so refuse what cannot be attributed).

`plans` carries `diagnosis`/`approach`/`risks`/`out_of_scope`/`document` and `plan_parts` carries
`rationale`/`acceptance`/`coverage`/`visible`/`flag` —
see [store](store.md). `Store.upsertPlan` **preserves each on absence** rather than clearing it,
the same discipline it already applies to `statusCommentRef`: a caller updating only what it knows
about must not erase a narrative some other write put there.

### The two transports

- **`plan_submit`** (preferred) — the MCP tool. Validated synchronously, with the rejection reason
  returned so the planner can fix and resubmit in the same turn. Nothing is written on a rejection.
- **`.lubbdubb/plan.json`** — fully wired fallback. The file-events `PostToolUse` hook reports the
  written path; `AgentChannels.ingestFileEvent` (`src/agents/agentChannels.ts`) recognises the reserved
  path, and `ingestPlan` reads, validates and persists it. The read must happen **inside the drain**,
  while `agent.cwd` still exists — `src/system/system.ts` removes a done agent's worktree on the reap, so a later
  read finds nothing. An invalid document writes no plan row and records an error: the issue stays in the
  funnel, the planner is retried, and the cap eventually fails it open.
- **The end-of-run read.** The hook matches only `Write|Edit|MultiEdit|NotebookEdit`, so a planner that
  writes the file from a shell command is never reported. `AgentChannels.settlePlanner` runs in
  `handleTerminal`, right after the last drain and before the reap removes the worktree. It reads
  `.lubbdubb/plan.json` from the agent's cwd through the same `ingestPlan` unless the planner already
  gave a verdict, which means any of these:
  - a plan file ingested through the hook during this run;
  - a `plan_submit` that was accepted;
  - a `plan_not_needed` that was recorded.

  Each of these calls `notePlanVerdict` at the moment it lands, and `AgentChannels` keeps the set of
  agents that have one in memory. The verdict is never judged from `plans.updated_at`, because status
  changes, comment refs and replans touch that row too, and on a replan the stamp would hide the very
  file this read exists for. It is never judged from `mcp_calls` either, which is a best-effort log
  that nothing gates on ([store](store.md#mcp-calls)). `plan_not_needed` wins over a draft file, so a
  planner that sketched a plan and then found the work done does not leave one behind for the operator. The file is read only
  if its mtime is no older than the agent's start (2s of slack for the kernel's coarse file clock), so
  a file an earlier planner left in the same slot is not read. The set outlives an auto-resume, which
  releases and re-binds the agent's channels, but not a harness restart. A planner that both submitted
  and wrote the file, across a restart, has the file read again at its end.

- **No plan is an error, not silence.** A planner that ends `done` with none of those verdicts, and no
  file that ingests, gets an error recorded: `Planner … for issue #n ended done without a plan`,
  followed by the reason its last `plan_submit` was rejected, if it made one. That reason is read from
  `mcp_calls`. It only words the message and decides nothing. Nothing else changes. The
  issue stays in the funnel and the cap still escalates it, but the operator can now see why each
  attempt came back empty. A `failed` planner already records its own error and gets only the disk
  read. A throw inside the settle step is itself recorded, and never stops `handleTerminal`, which
  would leave the agent `running` and never reaped.

`.lubbdubb/` is gitignored, so the plan graph lives only in the store.

## Ingestion

`ingestPlanDocument(store, {doc, originRef, title})` in `src/plans/planIngest.ts` is
the **one** place a plan document becomes plan rows, so the file path and the tool path cannot drift
into two subtly different writes. It writes `awaiting_approval` unconditionally, and takes no policy
at all: ingestion stays store-only, and neither transport (`AgentManager` for the file path,
`McpToolDeps` for the tool path) can persist a verdict the other would not.

The plan is persisted whatever its size — a one-part plan is an ordinary row with one part. Without a
row the planner would re-run on the same issue every cycle.

For an amendment:

1. `partsToRetire(existing, declaredSlugs)` — parts the new document drops are retired **only when
   nothing was started for them** (`partHasWork`: `dispatched`, `in_review` or `merged`). One with an
   agent, a branch or a PR is left exactly as it is. Retiring it would strand a PR the reconciler still
   folds reality onto, and a reviewer would have no idea the harness had written it off. Un-declaring
   in-flight work is a request to _stop_, which is a kill, not a plan edit.
2. The status is `awaiting_approval`, and **nothing is consulted** to arrive at it: no shape arithmetic
   and no policy read on the write path, for a decision that is the same one every time. An amendment
   lands the same way whatever it does to the part count.
3. `store.upsertPlan`, then retire, then `store.upsertPlanParts` (which merges on slug and never
   deletes). **A slug the document re-declares is un-retired**, back to `pending` with its
   `blocked_reason` cleared: retirement is a _declaration_ verdict, not progress, so a document that
   declares a slug again is a plan delivering it again. Every other status is progress and survives
   untouched, which is the split `upsertPlanParts` is made of. Retirement is therefore reversible by the
   planner and by nothing else — the operator's Reject retires, and only the replan that follows can
   lift it.
4. `store.ingestValidation`, on the same terms one layer down: merged on the check id, letters assigned
   once, and a check the amendment stopped declaring superseded rather than deleted. Written whenever
   the document carries a validation block, which is the only condition there is. →
   [validation](validation.md)

## The prototype and the interfaces

A plan says what each part does, and nothing about what the code looks like where parts meet: the
types, the signatures, which module a thing lives in. So each part's agent designs that meeting point
afresh, and the next part moves the methods around, adds parameters or splits them up. The churn
shows up as longer part builds, extra review rounds and failed CI runs. The fix is to settle the
interfaces once, at plan time, where changing them costs nothing. `src/plans/interfaces.ts` is the
module.

**Interfaces are discovered, not guessed, so the planner finds them by writing the code.** Before it
cuts parts, a planner that expects more than one part builds a **prototype**: a rough, working version
of the whole change, with no tests and no spec, in its own checkout. Writing the bodies is what shows
that a method needs another parameter. A list of signatures written up front would not show it.
`prototypeNote` is **appended** to the `issue-plan` and `issue-replan` prompts, never interpolated, for
the reason [dispatch](dispatch.md#prompt-templates) gives, and it is the one exception the planner is
given to "do not implement anything".

Two alternatives were rejected. A stub skeleton merged as a first part is still a guess, and knip
refuses exports that nothing uses yet. A prototype **branch** would be easiest for part agents to read,
but the planner's checkout is detached and read-only ([readOnlyNote](#rule-issue-plan--the-planner)),
and a planner that could push is a planner that could ship. So the planner hands the prototype in as a
diff, through `plan_submit`, and nothing is committed.

A plan expected to take one part skips the prototype: there is nothing for parts to meet on, so it
would only add time.

**Two optional fields on `plan_submit`, outside `PLAN_DOCUMENT_SHAPE`.** `interfaces` is a list of what
more than one part meets on, each with its `name`, `signature`, where it `lives`, the part it is
`createdBy` and the parts it is `usedBy`. `prototype` is the diff, trimmed past `MAX_PROTOTYPE_CHARS`
like `document` rather than refused. Both are optional, so a document from an overridden prompt still
validates. An interface naming a part the plan does not declare is refused by name, in the same turn.
Only the planner's tool takes them; `plan_correct` and `plan_amend` do not, and leave them as they are.

**The interfaces live on the plan row; the prototype beside it.** `plans.interfaces` is read into
`Plan.interfaces` and drawn on the plan sheet under the map, as "What the parts meet on"
([cockpit](cockpit.md#what-the-parts-meet-on)), so the operator approves them with the plan. The
prototype is **not** on `Plan`: a plan travels in every snapshot, and a diff on each would be the
heaviest thing in it. It is a [text file](store.md#the-files) keyed by plan id, read only through
`plan_prototype`. `setPlanInterfaces` writes both and **leaves each as it stands when a document omits
it**, so an amendment or a replan that never mentioned them clears neither.

**Each part's agent reads the interfaces and the prototype.** `interfacesNote` is appended to every
part's prompt when the plan declares any. It lists them, marks the ones this part creates and the ones
it uses, and names `plan_prototype`, which returns the interfaces, the prototype, and every interface
change recorded so far. The agent builds its piece properly, with tests, using the prototype as a guide
rather than code to copy.

**The interfaces are a starting point, not a rule, and changing them needs no approval.** An agent that
finds a better shape changes it. A gate would make agents leave bad code alone, which costs more than
churn. What causes the churn is change made without knowing a shape existed. So a change is made
visible, never asked for:

- The agent records it with `scratch_append`, topic `interfaces`, on the goal's
  [scratchpad](tool-channel.md#forks-on-the-pad). No new tool: the pad is already where a part records
  what its siblings will need, attributed and append-only. This is not an
  [amendment](#amending-a-running-plan): an amendment waits for an operator and changes what the parts
  are, and this changes only what they meet on.
- The part's pull request carries the same line, so the reviewer sees it without asking.
- Every later part's `plan_prototype` returns it, so the next agent builds on the interfaces as they
  stand now, not on the plan's first guess.
- **Frequent changes are a gap, not misbehaviour.** A plan whose parts keep reshaping things had a
  planner that was missing something, which the [comparison](#whether-it-pays) shows.

### Whether it pays

The prototype costs plan time to save part time. Whether it does is measured, not assumed.
`buildPrototypePays` (`src/insights/prototypePays.ts`, pure) compares plans of **more than one live
part** with a prototype against those without one, and the insights page draws it as "Does the
prototype pay?" ([insights](insights.md#does-the-prototype-pay)). One-part plans are left out of both
sides, because they skip the prototype by design and would only dilute the "without" side.

| Reading           | Per                  | From                                                                            |
| ----------------- | -------------------- | ------------------------------------------------------------------------------- |
| Plan time         | plan, median         | the planner's first dispatch to the plan's `createdAt`                          |
| Part build time   | part, median         | the part's first dispatch to its pull request first appearing in the work graph |
| Review rounds     | part with a PR, mean | `review_changes` send-backs on its pull request                                 |
| Failed CI checks  | part with a PR, mean | distinct (head, check) pairs that read `failing` on its pull request            |
| Interface changes | plan, mean           | notes on the goal's pad under topic `interfaces`                                |

"Ready for review" is not stored anywhere, so a pull request's first sighting stands in for it. Check
verdicts are read over the insights page's own window, so a failure older than that is not counted on
either side.

## Plan parts

`src/plans/parts.ts` — all pure.

| Function                                          | Answers                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `bySlug(parts)`                                   | An index for the dependency walks.                                                                          |
| `dependenciesOf(part, index)`                     | The declared dependencies, in declared order, skipping slugs the index no longer holds.                     |
| `partDepth(part, index)`                          | How deep in a stack — **longest path**, so a rejoin never sorts ahead of what it waits on. Cycle-guarded.   |
| `partSettled(part)`                               | `merged` \| `concluded` — has this part reached a terminal. The one place that says so.                     |
| `partOutcomeKind(part)`                           | `code` (derived from `merged`), the stored kind for `concluded`, else null.                                 |
| `dependencySatisfied(dep, pushed)`                | `partSettled` unconditionally; `dispatched`/`in_review` only when the branch carries commits beyond base.   |
| `stackedOn(part, index)`                          | The one unsettled dependency, or null. What `partBase` cuts from, and what a local run walks.               |
| `partBase(part, index, n, defaultBranch)`         | The one unsettled dependency's branch; the integration branch once all have settled or when there are none. |
| `liveParts(parts)`                                | Everything not `retired`. **Every** count, roll-up, prompt and rule reads this.                             |
| `planProgress(parts)`                             | `{settled, total}` over live parts.                                                                         |
| `partHasWork(part)`                               | `dispatched` \| `in_review` \| `partSettled`.                                                               |
| `partOutcomeNote(part)`                           | What a non-code part is told, appended to its rendered prompt. Empty for a code or unstated part.           |
| `partDeclarationNote(part)`                       | The part's `touches` and `acceptance`, appended to its prompt — an agent judged on a criterion is shown it. |
| `acceptanceCriteria(part)`                        | `acceptance` as the checklist the sheet draws, each criterion's tick folded in.                             |
| `partsToRetire(existing, declared)`               | Which parts an amendment retires.                                                                           |
| `currentPlanSummary(plan, parts)`                 | The current plan rendered for a replanning agent — slug, status, PR/branch, dependency, scope.              |
| `siblingContext(parts, current)`                  | `{done, remaining}` for the part prompt.                                                                    |
| `observePartPr(part, branch, openPrs, closedPrs)` | The pure core of PR observation (below).                                                                    |

`dependencySatisfied` is why `dispatched` is not enough on its own: a dispatched part's branch exists
the moment its worktree does, and basing on an empty branch gains nothing.

### The arity rule: where it lives

A part may declare any number of prerequisites, and exactly one rule governs what that means:

> Every dependency must be satisfied, **and at most one of them may still be unsettled.**

Both halves are enforced in one place, `PlanReconciler.readiness`, because both are readings of the
world rather than of the document. The second half exists because `partBase` cuts this part's branch
from the unsettled dependency, and with two in flight there are two candidate branches and no way to
choose between them.

What that buys is the **rejoin** — a part naming two prerequisites that ran in parallel lanes. It is
held `pending` while either is in flight, becomes `ready` once both have settled, and bases on the
integration branch, because by then there is nothing open to stack on. The chain is unchanged: one
dependency means the part starts as soon as that dependency has _pushed_ (not merged) and stacks on its
branch.

Two consequences worth stating:

- **A chain costs exactly the git reads it always did.** Only an unsettled dependency is worth a
  shell-out — `dependencySatisfied` answers for a settled one without asking git — and after the
  at-most-one test there is at most one such dependency, so `readiness` makes at most one
  `hasCommitsBeyond` call per part either way.
- **`partBase` is never asked to choose.** Readiness holds the part `pending` in the only case where it
  would have to. If it somehow is asked, declared order decides rather than the function throwing: a
  base that is merely the wrong one of two is a rebase, where a throw takes the pulse's whole dispatch
  down with it.

`siblingContext` splits by whether the work exists yet, because the halves mean different things to
the agent: `done` is code it may find on its branch and must not redo, `remaining` is work explicitly
not its to do.

### Statuses

`pending` → `ready` → `dispatched` → `in_review` → `merged`, plus `concluded`, `blocked` and
`retired`. Retiring is a status transition, not a disappearance: the row stays so the graph remains
readable after a replan, and nothing schedules it again.

### Terminals that are not a merge

`merged` is the terminal for a part that ends in a pull request. `concluded` is the terminal for one
that does not: it produced a **report** (a write-up, a measurement, a document) or reached a
**determination** (nothing needs building — it is already done, it duplicates other work, or the
premise was wrong). Both are terminals, and everything that means _finished_ asks `partSettled` rather
than comparing to `merged`, so those sites cannot drift into disagreeing.

Without this a plan could only contain work the planner could imagine merging, and — the expensive
half — one no-code part parked the whole issue: it stayed `dispatched`, `liveParts` never emptied, the
roll-up never reached `complete`, and rule `work-item-in-review` held the work item in the review state for the life of
the plan.

### A step for a person

`expectedKind` has a fourth value, `human`, and it is the only one no agent ever produces: the part is
work a person does by hand — flipping a setting in a console nobody gave the fleet an account for,
plugging something in, a decision that is somebody else's to make. What it is **not** for is a
rendered screen somebody has to look at: on a deployment whose fleet drives a browser that is a
`screenshot` step on a validation check, which costs a person the judgement and not the trip
([validation](validation.md#who-carries-a-step)). Declared as a part instead it is never dispatched and
everything naming it in `dependsOn` waits on somebody's day, which is a hold the plan did not need.
Ingestion backs each declared human part with a
`human_tasks` row keyed on `part_id`; the part is the scheduling node and the row is the work item.
→ [jobs-and-tickets](jobs-and-tickets.md#human-tasks)

**No new blocking machinery was needed, and that is the argument for this shape.** A part is already
the only node the harness knows how to make other work wait on, so a human step reuses every property
`dependsOn` and `PlanReconciler.readiness` already have:

- Rule `plan-part` produces no candidate for one (`partIsHuman`), so it is never dispatched.
- The reconciler folds no pull request onto one, stalls it on no agent, and **does not read it
  against the ref-collision guard** — three skips, one reason: there is no branch and no agent.
- It has no branch, so `dependencySatisfied` is false for anything naming it until it is
  `partSettled` — its dependents stay `pending` with no code added anywhere.
- The operator marking its task **done** writes `concluded` with `outcomeKind: 'human'`
  (`Store.concludeHumanPart`), and readiness releases the dependents on the next pulse.

`concludeHumanPart` is its own write rather than a widened `concludePlanPart`, and the guards are
opposites: that one insists the part was `dispatched` or `in_review`, which is exactly right for a
part an agent worked and exactly wrong here, since a human part is never dispatched at all and
settles from `pending`, `ready` or `blocked`. Widening the other guard would have let an agent
conclude a part nobody had started.

`conclude_part` refuses `human` for the reason it refuses `code`: only the operator settles a step a
person owns, and an agent handed `{ok: true}` would believe it had closed something.

A human part may itself declare `dependsOn` — "do this by hand once the schema part merges" — and
readiness then decides when the ask becomes actionable, exactly as it does for a code part.

#### Declining one blocks the part rather than concluding it

`PlanReconciler` reads the backing rows once per plan and writes a part whose task is `declined` to
`blocked`, with `declinedStepReason` on the row. **Not `concluded`**: concluding it would make
`partSettled` answer true and release every dependent waiting on the thing that was refused — a plan
completing on work nobody did. The dependents stay `pending`, the goal page draws the part under
**Held** with the reason on it, and the way out is Replan, on the plan sheet. Nothing escalates for the
decline itself: the operator is the one who declined, and the button is in front of them. What _does_
ask is a decline that leaves other work stranded behind it — see [the wedge](#the-ref-collision-guard)
below, which is a question about the plan rather than about the refusal.

That makes a declined step the **second** thing that can block a part, beside the ref collision. The
readiness pass is still not one of them — it answers `pending` or `ready` and never `blocked` — and
each blocking reading states its own reason from its own pure function, so a part is never left
claiming a collision that has been resolved or a refusal that was withdrawn.

**Which of the two blocked a part is carried on the row**, as `plan_parts.blocked_by`
(`collision | declined`), written by the reconciler beside the reason and cleared with it. It is on the
row rather than re-derived because the two blockers now have different consequences and the reconciler
is the only thing that knows which it wrote: a reader sniffing `blocked_reason`'s prose to tell them
apart would be one rewording away from escalating the operator's own refusal back at them. Null is
_unattributed_ — every blocked row on a database from before the column — and counts toward the wedge
the way it did when there was nothing to count.

`concluded` is **not** a kind of retirement. `retired` means "dropped by an amendment before anything
was started", which `partHasWork` enforces; a concluded part did its work and found there was nothing
to build, and collapsing the two would discard the provenance of what it found.

`partOutcomeKindOf` (`src/store/rows/plans.ts`) is the row mapper's narrowing of those columns, and **a new
kind must be added to it**. It is not a type guard the compiler checks against the union, so a kind
missing from it is written to SQLite, read back as `null`, and reads as `code` everywhere downstream
— which for `human` means a step for a person handed to an agent, silently.

Four columns carry it on `plan_parts`, each with an `ensureColumns` entry (`CREATE TABLE IF NOT
EXISTS` never alters an existing table, so a column without one is invisible on every older database):
`expected_kind` (the planner's declaration; null means unstated, which reads as `code`),
`outcome_kind`, `outcome_ref` (optional, `flag:<id>` or `finding:<id>`) and `outcome_summary`.

A merged part's actual kind is **derived, never stored** — `partOutcomeKind` returns `code` for
`merged`. Storing it too would put a second answer inside `observePartPr`'s path, one more thing the
PR fold could get wrong for no gain.

**The agent declares it; the reconciler does not derive it.** Deriving a terminal from an artifact or
a finding recorded against the part's origin would infer a positive terminal from incidental output —
the thing the harness refuses everywhere else (`undeclared` kept distinct from `more_work`, the DONE
sentinel from the `result` event). A code part that wrote a design note and died before opening its PR
would close as a report, silently completing a plan on work that never happened. Declaration's failure
mode is far cheaper: `foldStalled` returns a `dispatched` part whose agent is gone to `ready`, it is
re-dispatched, and the attempt cap escalates — a visible loop ending at a human.

**Stacking degrades, with one guard.** `partBase` returns the default branch for a `concluded`
dependency, because such a part may never have pushed a branch at all and basing on it would hand
`WorktreeManager.ensure` an unresolvable ref. `basePrOf` and `isStackedPr` are reached only through a
`pr_number`, so they degrade with no guard.

**Dispatch is unchanged.** A part expected to produce a report still gets a code agent, a worktree and
a branch — it has to read the repository. The branch simply never carries a PR, so origin and branch
stay 1:1 and no new dispatch arm exists. `partOutcomeNote` is **appended** to the rendered `plan-part`
prompt rather than filled into it: templates are operator-overridable and `loadPromptTemplates` rejects
only _unknown_ placeholders, so a `{kind}` token would be silently dropped by exactly the deployments
that customised most — and this is the instruction without which the part cannot finish.

The `conclude_part` tool is where an agent casts it; see [tool-channel](tool-channel.md).

## Rule `plan-part` — scheduling parts

For each plan with status `active` — or `awaiting_approval`, which dispatches nothing (below) —
whose issue is open and passes `issueWatchGateReason`:

- Parts are read from `ctx.plans`/`ctx.planParts` **directly, not from `eligibleIssues`**. That list
  gates on the issue having no open PR, and a part's PR is exactly what makes the parent look taken.
- Only the **watch tag** is applied, evaluated once on the parent. Not the workflow-state gate
  — rule `work-item-in-review` parks a decomposed item in the review state for the life of the plan.
- `inFlight` counts **live tasks** on part origins, not the `dispatched` status, so a part whose agent
  died is not occupying a slot. `room = maxConcurrentPartsPerIssue - inFlight`.
- Ready, unstaffed parts are ordered by dependency depth, then `seq`.
- Per part: a `hold` verdict is skipped entirely (it must not eat a slot a sibling could use — that is
  how one stuck part would stall a whole plan); an `escalate` verdict emits `escalate_to_human` from
  `plan-part-escalation`; beyond `room` the part is queued as **`capped`** rather than skipped, so the
  limit is visible instead of looking like nothing happened; a `cooldown` verdict is the same—it must
  not eat a slot, so the part stays queued as held without spending one.
- For an `awaiting_approval` plan every ready part is queued **`unapproved`** and nothing else: the
  cooldown and attempt-cap arms are skipped, because they would answer "why did this part not get an
  agent" with the wrong reason. Skipping the plan outright would make an unapproved plan
  look exactly like an idle fleet — the invisibility `capped` is named to fix.
- Candidates from all plans are then sorted by depth, issue number, `seq` and appended to the ranked
  list.

The emitted `dispatch_code_agent` carries `base` (from `partBase`) and `partId`. The executor passes
`base` to `WorktreeManager.ensure` and calls `Store.markPartDispatched` **only after** the agent
actually spawns, so a held dispatch leaves the part `ready`.

## The approval gate

A plan is a **proposal** before it is work, on every deployment, and there is no switch that turns the
acceptance step off: it is the one decision in the funnel that is a human's, and turning it off would
ask for N branches and N agents to start themselves off a verdict nobody read. The undo for a plan is a
replan, which is strictly worse than not starting.

**Every plan, whatever its size.** A planner deciding an issue is one pull request has decided something
an operator may well disagree with, and "nothing is scheduled until you approve" is the whole promise of
the gate: what is being approved is _this work, described this way_, and the number of parts it is cut
into is not what makes it worth asking about. Nothing overrules a plan, so nothing bypasses the gate.

**There is one landing.** `test/planApproval.test.ts` asserts that ingestion writes a proposal, that one
part is asked about on an eight-part plan's terms, and that accepting releases the plan. A test
downstream of the gate starts from a released plan — `active` written straight to the store, or an
accepted proposal — because there is no config that turns the gate off and an operator has no such route
either.

**The gate is the plan's status.** Ingestion persists the plan as `awaiting_approval` instead of
`active`; releasing writes `active`, and that is the whole effect, because `awaiting_approval` is the
released status with the gate closed. Rule `plan-part`'s question — "is this plan released" — is
therefore the status check it already had, and a superseded plan structurally cannot release a new
one, because a replan resets the row.

### A release is news

The gate is the plan's status, but a supervisor may also write one into its notes — "only the bottom
part is released" — and a note is not a status: nothing rewrites it when the operator releases the
rest from the cockpit. Left alone the two drift, and the supervisor reads the workers rule `plan-part`
starts as unreleased, asks the operator to stop them, and asks again: a card that, answered on its
word, throws away work the operator wanted.

So `releasePlan` tells its listeners (`onPlanReleased`), and `wireOperatorAnswers` turns each release
into an `operator_answered` event of kind `plan_released` on the goal: who released it, when, the parts
now schedulable, and in its `text` that those workers are released work and any gate the notes hold on
them is lifted. Carrying `text`, it is something the operator said — the wake asks the supervisor to
write it into its notes ([supervisor](supervisor.md#keeping-what-the-operator-said)), and it travels up
to the goal's live feature as a `goal_decision` ([feature-supervisor](feature-supervisor.md#decisions-travel-up)),
so goals waiting on this one hear it too.

The record answers "who released this?" without the news, and keeps answering it after the news is
read. The goal brief's plan line, in every goal wake, adds `released by <who> at <when>`, read off the
accepted `plan` proposal for that plan, and says a gate the notes still hold on it is stale. A feature
wake carries the same for each of its goals (`goalPlanState`) beside the goal's title, with one line
saying a released plan's workers are never to be stopped. Only an `active` or `complete` plan reads as
released: one sent back to a planner after its release is gated again, and says so.

### The status is the plan's life, and only that

`PlanStatus` carries `planning`, `awaiting_approval`, `active`, `complete` and `abandoned` — where the
plan is in its life, and nothing about its shape.

Shape and life are independent, and a status cannot hold both. `PlanReconciler` lists `active`,
`complete` and `awaiting_approval`, and every plan has parts, so no consumer — `resolvePlanRoute`,
`PlanReconciler.reconcilePlan`, `planInFlightVerdict`, the cockpit's plan cards — asks what shape a plan
is.

Two boot migrations keep stored rows to that shape, and they run in this order because the second reads
what the first writes (`src/store/store.ts`):

- `absorbSinglePlanStatus` — the retired `single` **status** becomes `active`.
- `backfillWholePlanParts` — every plan with **no part rows** gets the one part it always was, slug
  `whole`. Without it those rows are scheduled by nothing at all: rule `plan-part` finds no part, so a
  live goal parks itself silently. The part carries `branch = issue/<n>` when the plan was already being
  delivered (`active`/`complete`), so the flat branch's open PR, pushed commits and running agent land
  on it through the ordinary `part.branch ?? partBranch(…)` resolution and `foldPr` picks the PR up on
  the next pulse; `null` before anything was scheduled, so the part is cut in the normal namespace.
  `abandoned` plans are skipped — nothing schedules them, so there is no silence to fix, and inventing a
  part for work somebody stopped would put a row in the graph claiming the opposite.

| Step                 | What happens                                                                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The plan lands       | Ingestion writes `awaiting_approval`. Parts are written normally: the gate holds scheduling, not the record of the plan.                                                                                                                           |
| Rule `plan-approval` | Emits `propose_plan` for an `awaiting_approval` plan whose issue is open and watched, unless `planProposalHold` finds a pending one. Read off `ctx.plans`, not `eligibleIssues` — a replan of a live plan is re-approved while its parts have PRs. |
| The executor         | Creates an `approve_change` escalation plus a `plan` proposal with ref `issue:<n>:plan`, and re-asks the same hold (every path that reaches the executor is covered, not just the one that checks first).                                          |
| Accept               | `ProposalDesk.accept` → `ActionExecutor.runAuthorized` → `releasePlan`: the plan becomes `active`, audited under `human:<proposal id>` as `authorized by you`.                                                                                     |
| Reject               | `ProposalDesk.reject` → `refusePlan`, carrying the operator's note.                                                                                                                                                                                |
| Close the ticket     | `ProposalDesk.backOut(id, 'close')` → `backOutOfPlan` → `declinePlan`: comment, close, un-watch, conclude, abandon. Below.                                                                                                                         |
| Hold the ticket      | `ProposalDesk.backOut(id, 'hold')` → the watch tag comes off and the plan is refused, so watching it again gets a new one. Below.                                                                                                                  |
| Replan               | `POST /api/plans/:id/replan` withdraws a pending proposal (below).                                                                                                                                                                                 |

`propose_plan` is never a move on the goal's menu: it reaches the executor whatever the supervisor does,
and where the goal has a live supervisor the card carries a `supervisor` caveat until it signs the plan
off with `plan_signoff` ([moves](moves.md#a-plan-goes-straight-to-the-operator)).

**What the ask says** is one template, a quoted block, and two appended paragraphs.

The **body of the card is `planApprovalDetail(plan)`** — the plan's `diagnosis` and its `approach`,
labelled _What's wrong_ and _What we'll do_ — carried as the escalation's `context.detail` with
`context.detailFrom` of `What the plan says`, never spliced into the prompt. Same discipline as a
shortfall's assessor quote and for the same two reasons: it is the planner's prose, and the cockpit can
label a block whose edges it can see ([cockpit](cockpit.md#how-an-escalation-card-is-laid-out)). It falls
back to `reason` when the planner filled in neither, and is absent when it said nothing at all.

**The split is not in the ask's words.** How the work is cut up is a question you reach _after_ agreeing the
work is right, and the parts are one click away in the plan panel, drawn as waves. A plan with a
[card](#what-the-operator-is-shown) lists its parts there, a title and a tag each, because what a part
builds on is a question of direction rather than of size; the cockpit then draws the card in place of
this quoted block. The card's **Read the
full plan** control is the route to it, and the built-in template says so.

`plan-approval` is rendered with `{parts}` — how many parts the plan has — and with `{list}`,
`describeProposedParts`, every part in dispatch order with every prerequisite. The built-in template
does not interpolate `{list}`; it is rendered anyway, so an operator override that puts the split in the
body keeps working. What approving and rejecting do is then **appended** by `planApprovalNote`, never
interpolated: the template is operator-overridable and `loadPromptTemplates` rejects only _unknown_
placeholders, so a `{settlement}` token would be silently dropped by exactly the deployments that
customised most.

`planApprovalNote` names **four** answers, and two of them are not about the plan — see _Backing out of
a plan_ below. Stating them is not decoration: if the only "no" on the card re-planned the goal, an
operator who had decided the _ticket_ was wrong would press it and the harness would answer by
re-deriving a plan for work nobody wanted.

`planApprovalNote` is **one list**, a line per answer under a lead-in, each answer its own bullet named
by the control that gives it, and the one fact common to all four ("nothing is scheduled either way
until a plan is approved") sits in the lead-in rather than mid-sentence: four answers run together in
one block is where a reader stops at the first sentence and presses the primary button. `caveatNotice`
appends after that — see below.

### What holds an approval

Every caveat has a `kind` (`PlanCaveatKind`), and only three of them hold. The rules are one module,
`src/plans/caveatRules.ts`, which the desk's gate and the cockpit's held button both read:

| Kind     | What it is                                                                                                        | Holds until         |
| -------- | ----------------------------------------------------------------------------------------------------------------- | ------------------- |
| `tick`   | A real problem: a blocked part, an unclaimed pull request, a conflict with the ticket, a supervisor's concerns    | ticked              |
| `choice` | One of the card's choices, id `choice:<slug>`                                                                     | an option is picked |
| `gap`    | A criterion no part covers, id `gap:<n>`. _Add it to the plan_ or _Leave it out_                                  | an option is picked |
| `note`   | Worth knowing: the planner's open questions and risks, how we'll know it worked, a supervisor that has not looked | never               |

**A plan with no card has no notes.** Its risks, open questions and watch hint are ticks, as they were
before cards: the operator has nowhere else on the ask to meet them. A caveat stored with no `kind` is a
tick, which is what every proposal raised before kinds means.

With a card those three stop holding, because they fired on nearly every plan and a gate that does is one
people tick blind. What was worth asking in an open question is a choice now, with its options; the rest
is on the plan page.

### Picking against the planner

The plan in front of the operator is built on the planner's own answers. A pick that agrees with every
one of them, with each gap left out, releases it: `recommended` on a gap is _Leave it out_. **Any other pick sends it back**:
`ProposalDesk.accept` asks `replanNote`, and where that is not null the accept becomes a `reject` whose
note is the picks, so the planner writes the plan again on them. They are **not** recorded in
`plan_caveat_answers`: builders are told those rows are what the operator said on approving the plan and
outrank it, and this plan was never approved. The note is kept whole on `plan.reason`; where the two do
not fit, the older reason is what is cut (`appendPlanReason`). It says the picks are settled, and the planner's prompt says not to ask them again.

It is a reject and not a new state because everything after it is what a reject already does: parts with
no work retired, the plan back in `planning`, a new ask when it lands. The button says which of the two
it will do before it is pressed ([cockpit](cockpit.md#the-plan-card)).

### What the plan raises is acknowledged, not merely rendered

This is how a `tick` works, and on a plan with no card it is every caveat there is.

A plan approval starts every agent, branch and pull request the plan declares. A paragraph of warnings
above a primary button is the most skippable thing on a card, and nothing would record whether it had
been read — the careful approval and the blind one would write identical rows.

`src/plans/planCaveats.ts` turns what the operator should know into a list of things the operator
**ticks**, and the accept is refused while any of them is unticked.

`planCaveats(plan, issue, parts, openPrs)` builds it from four sources, which are two kinds of thing:
the planner's own `openQuestions` and `risks` — written for this moment and read at it — and two facts
about the world the plan lands in, a part that is already blocked and a pull request open on the issue
that belongs to no part of the plan (`wedgeReasons` and `unclaimedIssuePrs`, exported from
`planWedge.ts` so the wedge escalation and the approval ask keep quoting one sentence).

**A caveat is a short label and the words behind it.** `label` names the thing in a few words — "Risks
the planner named", "PR #31231 is open on this issue and unclaimed" — and `detail` carries what it is
about: the stored blocked reason, what approving that pull request does not do, or the planner's own
field. Four whole cases stacked above a primary button would be a paragraph again in checkbox form, with
nothing scannable to tick against. The cockpit draws the label as the line being ticked and the detail
quietly under it ([cockpit](cockpit.md#how-an-escalation-card-is-laid-out)); `caveatNotice` renders
the same two parts as a bullet and an indented block.

**`caveatNotice`'s closing instructions are a list too, for the same reason the caveats are.** What to
do about the boxes — tick them here or send them with the accept, that a tick may carry words, that
those words ride to whoever works the plan rather than back to a planner, that only the accept is gated
— is each its own bullet under `Approving is held until each of these is acknowledged:`.

**A planner field rides whole, and brevity is asked of the planner.** Nothing here truncates: the
detail _is_ the thing being acknowledged, and half of it under an ellipsis is worse than either the
whole of it or none — an operator ticking a box cannot see what they cut off. Keeping `risks` and
`openQuestions` short enough to read at a verdict is stated where they are specified instead — the
`issue-plan` template's field guide and `planDocumentSchema.ts` both say a sentence or two. The write-up is where the long version goes.

**Both are optional, and the prompt says leaving them out is a real answer.** Planners asked for a field
fill it, so every plan arrived with an open question and a risk whether or not it had one — and a gate
that fires on every plan is one operators learn to tick blind. The field guide and the schema both say
to omit either when there is nothing genuine to raise; `planCaveats` already draws no box for an empty
field.

**The watch hint is a caveat on every plan that carries one**, a tick on a plan with no card and a note on one with, id `watch`, labelled _How we'll know it
worked_, with the intents or the `none` and its reason as its detail. That departs on purpose from the
paragraph above. This box is not a warning being acknowledged. It is the operator agreeing, before
anything is built, what the goal's [outcome](post-merge.md#the-outcome) will be measured
against, and its detail is different on every plan. `planCaveats` raises it from the stored
`plan.watchHint`, so it raises nothing for a plan from before hints, nor — since no hint is asked for
there — on a deployment where no environment declares a `watch`. The words an operator writes on the
tick reach the watch's author, appended beneath the hint as input.
→ [post-merge](post-merge.md#the-operator-ticks-the-hint)

`outOfScope` and `alternatives` are deliberately **not** caveats. Both are the planner being explicit
about the shape it chose, which is what the plan sheet is for; neither goes wrong if unread, and a gate
that fires on every plan ever written is one operators learn to tick blind. A plan whose planner
declared no uncertainty and whose issue is clear raises none, and approving it is the click it always
was.

**The list is stored on the action, never re-derived at accept time.** Rule `plan-approval` resolves it
once and carries it on `propose_plan`, so `caveatNotice` renders the ask's prose from the same list the
gate compares the operator's ticks against. Re-deriving it on the accept would ask a world that has
moved since the card was drawn: a blocker cleared in that window would drop a caveat they ticked
(harmless), and a pull request opened in it would add one they were never shown and refuse their accept
for a sentence nobody put in front of them. The verdict is on what was proposed — the same principle as
`Proposal.action` being kept verbatim.

**The gate is on the desk, not on the route.** `ProposalDesk.accept(id, note, acknowledged)` asks
`unacknowledgedCaveats` **before** the compare-and-set and returns what is still unticked, so a refused
accept leaves the proposal `pending` and its inbox item open — the operator ticks the boxes and clicks
again, rather than finding a verdict spent on a 400. `POST /api/proposals/:id/accept` turns that into a
400 naming the outstanding caveats
([http-api](http-api.md#post-apiproposalsidaccept)); the cockpit holds the button a step earlier
([cockpit](cockpit.md#how-an-escalation-card-is-laid-out)), which is the same answer given sooner and not
the enforcement.

**Only the accept is gated.** Reject, Hold and Close the ticket are all ways of _not_ releasing the
work, and putting a reading list in front of them would be friction on the safe verdict.

A tick is not proof of reading, and is not meant to be. What it does is make the skip **deliberate**,
and give the harness a row that says the operator met the caveat rather than that the card rendered it.

### A tick can carry words

Half of what a plan raises is not a warning but a **question**: the planner's `openQuestions` is the
assumption it would most like argued with, and it is often written as a choice between two things. The
box beside it asked the operator to confirm they had read the question, and the only place on the card
to answer it was _Change something first_ — which sends the whole plan back to a planner for a rewrite.
So the operator who knew the answer had two moves: approve and say nothing, or pay for a replan to say
one sentence. The first is what everybody did, and the answer was lost.

Every caveat therefore takes an **optional line of words** beside its tick. They ride with the accept as
`answers` — a caveat id and the operator's words — and `answeredCaveats` (`src/plans/planCaveats.ts`)
keeps the ones that name a caveat this proposal actually raised and are not blank. `ProposalDesk.accept`
writes them to `plan_caveat_answers` against the plan the proposal names, immediately after the
compare-and-set and before the act runs, so an agent dispatched by the release already reads them.

**Answering is not a verdict of its own.** The accept is still an approval and the plan is still
released: nothing here re-opens the plan, sends it back to a planner, or holds the release for the words
to be read. A change the operator wants _made_ is still _Change something first_ or a plan amendment;
this is for the answer that does not change the plan's shape — which option, why the risk is acceptable,
what to watch out for.

**The words do not gate.** A blank answer on every box still approves; a written answer on an unticked
box still refuses. The tick says the caveat was read, and only the tick does.

**They are read as testimony, not as instruction.** `priorWorkBriefing` renders them to every later
agent on the goal under _What the operator said when they approved this plan_
([execution](execution.md#what-earlier-agents-worked-out-reaches-the-next-one)) — the newest thing anybody said about the work,
and the one that was said last where it and the plan disagree. Nothing rewrites the plan's own fields
with them: `plan.reason` is what the planner wrote and what a replan reads, and an operator's answer
folded into it would come back to the planner as its own reasoning.

`planProposalHold(ref, proposals)` in `src/proposals/proposals.ts` holds on **`pending` only**, unlike
`proposalHold`. A merge is proposed off world state that persists, so it needs a durable "no" and a
settle window; a plan proposal is made once per **plan**, and both settlements rewrite the row the gate
reads. A holding `rejected` would let one refusal veto every future plan (only an operator's
replan can bring the question back); an expiring `accepted` would re-propose a plan whose
agents are already running.

It follows that **phase 4's signal expiry stops here**, and could not have been inherited: it ends a
rejected hold, and this predicate never applies one — the signature says so, since it takes no signals
at all. It would also read the wrong thing if it did. The transitions on `issue:<n>` are its comments
and its links, none of which say anything about whether the plan is the right one, while the
row that **is** the plan is rewritten by both settlements. `test/planApproval.test.ts` asserts the
polarity in both predicates rather than trusting the two to stay apart.

**Rejection has an effect of its own**, because a bare "no" would park the issue: once the funnel is
on, a plan is the only thing that schedules work for a planned issue (rule `work-item-in-review` parks the work item in
the review state for the life of the plan, and `resolvePlanRoute` fails a spent replan back to `parts`).
`refusePlan` (`src/plans/planApproval.ts`) therefore leaves the issue a **route**, and it is the same
route every time: the plan goes to **`planning`** with the operator's note appended to `plan.reason`,
which is the same one status write `POST /api/plans/:id/replan` makes, and rule `issue-plan` dispatches
a replan from it on the next pulse. The note is not decoration: a planner shown only "declined" has no
reason to decide differently to the way it just decided. It cannot loop — the planner's attempt cap
ends it, and a spent cap fails the issue open and gets it worked, which is the funnel's existing answer
to a planner that cannot settle.

**The parts a refusal retires take their asks with them.** A retired human part's `human_tasks` row is
`declined` with a resolution saying why, through the one `withdrawPartAsks` both refusal and ingestion
reach — an open ask pointing at a part no plan schedules is an obligation on the operator that nothing
will ever settle, and the bench is their own to-do list, so a row on it nothing can settle is what makes
the bench stop being read. Retiring the node and withdrawing the item are one act, in one place, for the
reason `IssueVerdictStore.recordVerdict` is one place: a second retirer that settled its own asks would
compile, pass, and leave a row an operator cannot tell from one they still owe.

**Rejecting does not fork on the part count.** A refused plan goes back to a planner whatever its size,
because the one thing the button means is _this plan is wrong, write a better one_.

**What is still keyed on the parts is work that has left the harness**, which is not a question about
shape. Every part `partHasWork` says nothing was started for is retired, so the graph says what
happened instead of leaving `ready` rows nothing schedules; parts with a branch or a PR are left
exactly as they are, because they are not the refusal's to withdraw. A refusal that finds work in
flight is a _replan_ being refused, and the work already running carries on while the planner rewrites
around it.

**The retirement lifts when the replan re-declares the slug**, and that is what makes the route a route
rather than a dead end. A replan _must_ reuse slugs — the slug is the merge key and has to survive one —
so a retirement that outlived a re-declaration would merge every part of the new plan onto a retired
row and release a plan with nothing live in it: rule `plan-part` schedules nothing, `rollUpPlanStatus`
returns early on no parts, `planIsWedged` is false because nothing is `blocked`, and the goal sits
`active` and idle for good. `upsertPlanParts` therefore un-retires (see Ingestion above), and
`releasePlan` **refuses a plan with no live parts** as the backstop: any future route to that shape is
a visible no on the approval card rather than a silent park.

### The four answers

A plan is answered four ways, and the cockpit draws the same four wherever it is decided — the inbox
card and the plan sheet, through one component (`web/src/components/PlanAnswers.tsx`,
[cockpit](cockpit.md#the-four-answers-to-a-plan)).

| The question an operator arrives with | The answer                                    | What it reaches               |
| ------------------------------------- | --------------------------------------------- | ----------------------------- |
| Yes                                   | **Approve**                                   | `releasePlan`                 |
| Not like this                         | **Change something first**                    | `refusePlan` → `issue-replan` |
| I have a question                     | **Open in Claude Code**                       | `plan_amend`                  |
| Not this goal at all                  | **Close the ticket** / **Just stop watching** | `ProposalDesk.backOut`        |

**Replan is not drawn beside a verdict.** On a decidable plan it is `Change something first` with an
empty note — the same route and the same outcome, reached by the operator who has nothing to say, which
is exactly the replan this spec warns produces nothing. It is drawn on `active` and `complete` plans,
where no verdict is on offer and it is the only way to ask a planner again.

**The note is asked for by the act that consumes it, and is required.** A refusal's note is the whole
instruction the next planner gets, and a close's is posted on the tracker as the reason the ticket shut.
Each of those two answers opens its own drawer, captioned with where the words go, and **held until
there are some** — the refusal especially, because the route would otherwise accept it and hand a
planner "an operator declined this plan." against the plan it just wrote.

**Approve carries no note at all.** `ProposalDesk.accept` stores one on the proposal row and
`releasePlan` takes none, so a box beside Approve would offer a tweak that no writer downstream could
apply. What the accept carries is the ticked caveats, which the route does read.

### Backing out of a plan

Approve and Reject are the two answers to _is this the right plan_ — and both of them agree the work is
worth doing. Neither says the thing an operator most often concludes while reading a plan: **the ticket
is the problem**. A rejection sends the goal straight back to a planner, which re-derives a plan for
work nobody wants and puts the same card up again, until the planner's attempt cap ends it.

So there are two more settlements, and both are deliberately about the **ticket** rather than the
plan. They live in `src/plans/planBackOut.ts` and are applied by `ProposalDesk.backOut`, which
settles the proposal exactly as `reject` does — the one-way transition, the inbox item answered, the
decision row under `human:<proposal id>` — and then does something else entirely with the goal.
`refusePlan` is not reached at all.

**`close` — this is not really an issue.** Four writes, in this order and for this reason:

1. `declinePlan` — the plan goes **`abandoned`** with the operator's words appended to its reason.
   `abandoned` rather than `complete` because rule `plan-part` schedules from neither and the work
   graph reads both as terminal, but only one of them is honest about a plan whose parts were never
   done. It compare-and-sets against `awaiting_approval` like the other two settlements, retires the
   parts nothing was started for and withdraws their asks through the same `withdrawPartAsks`; parts
   carrying a branch or a pull request are left exactly as they are, because work that has left the
   harness is not this verdict's to withdraw (**End the run** is).
2. The **conclusion** — `done`, `by: 'operator'`, carrying the note. This is the write that actually
   stops the re-pickup, and it is done before anything that can fail on somebody else's network.
3. The **watch tag** comes off, through the same `watchCascadeTargets` walk the cockpit's own toggle
   uses, and both mirrors are patched (`patchWorldLabels`, `patchTicketLabels`) for the reason
   [http-api](http-api.md#why-both-watch-routes-patch-the-baseline) gives. A closed ticket that kept the
   tag would come back the day somebody reopens it.
4. The **comment**, then the **close** — `IssueCloseCapable`, `state_reason: not_planned`. The
   operator's words are a comment beside the close rather than anything smuggled into it: a close
   reason is the provider's own two-word vocabulary, and the words are the whole point.

Every step is best effort and **each one is reported in the audit line**. The function makes up to
four writes across two systems, and a partial failure is the normal case: a tracker that refuses the
close still took the comment. An operator told "closed" over a ticket that is still open has been
lied to about the thing they were deciding, so the detail says which of the four happened and every
failure also goes through `errors.record`.

**Where the provider has no close, that is said rather than approximated.** GitHub closes an issue;
Azure has a dozen workflow states and no generic close, and which of them means _we are not doing
this_ belongs to the project's process template. So `canCloseIssue()` is false there **until the
deployment names the word** — `issueNotPlannedState` ([configuration](configuration.md#closing-an-item)) is
the state a backed-out work item moves to. Without it the back-out says the ticket was left open, and
the goal is still concluded and un-watched — the fleet is stopped either way, and the card on the
board stays a human's to move ([integrations](integrations.md#capabilities-and-providers)).

**A close requires the comment.** `POST /api/proposals/:id/back-out` refuses `close` with no note: the
words go on somebody else's tracker as the reason the item closed and outlive this harness. Nothing
drafts them: a harness-composed sentence is not the account of why the work was declined that the gate
exists to require.

**`hold` — this needs more thought.** Two writes: the watch tag comes off, and the plan is
**refused** — `refusePlan`, the same settlement Reject makes, so it goes to `planning` with the
operator's words on its reason and its unstarted parts retired. Nothing is concluded and nothing is
commented: a hold is not a verdict about the work, and the goal is not finished.

The two halves are what make each other safe. A refusal alone would have rule `issue-plan` start a
replan on the next pulse, which is the opposite of a hold; the tag being off is what stops it, since
that rule dispatches for an **eligible** issue. So the refusal sits there costing nothing, and
watching the ticket again is what starts a planner — and what comes back is a **new plan**, written
in the light of why it was held.

Parking the plan at `awaiting_approval` instead would be wrong: a hold says the thinking is not
finished, so re-proposing the _same_ decomposition weeks later would ask the operator to approve a plan
written before whatever they were waiting on happened. The plan they get back should be one that knows
about it.

Neither verdict widens `ProposalStatus`. Both settle the row as `rejected`, because that is what
happened to the _act_ — the plan was not authorized — and what distinguishes them lives where it can
be read: the decision detail, the plan's reason, and the conclusion.

An operator who wants a _different_ plan without refusing this one can press Replan, on the same panel.

**Both settlements are compare-and-set against `awaiting_approval`**, the same discipline as
`Store.decideProposal`'s against `pending`: a verdict arriving after the plan moved on — an operator
who hit Replan with the card still open — releases and refuses nothing, and is audited as such.

Two consequences elsewhere:

- Reconciliation **runs** for an `awaiting_approval` plan (readiness is what makes the held parts
  visible in the queue, and a replan's in-flight parts must keep being folded) but does **not** write
  the tracker status comment for one: an unapproved decomposition announces nothing, and a refusal
  would otherwise leave that announcement standing.
- `QueueItem.status` gained **`unapproved`**, for the reason `capped` exists.

## Scope drift

`src/plans/scopeDrift.ts`, pure. `planScopeDrift(issueNumber, parts, tasks, files)` returns, per part,
the paths its agents wrote that its `touches` did not declare.

The plan has always carried the claim and nothing has ever compared it to anything, which made a
decomposition a promise rather than a check: two parts declared to own disjoint directories could
quietly both edit the same file, and the only surface that would ever say so is `detectFileOverlaps`,
which needs them to be **concurrent** to notice. This needs nothing but a merged part and its writes.

- **It reports and blocks nothing.** Writing outside a declared scope is often right — a type has to
  move, an import has to be updated. What is wrong is doing it invisibly.
- **A declaration is a prefix**, tested on a path segment, so `src/store/` covers `src/store/plans.ts`
  and not a sibling directory whose name merely starts the same way. Prefix rather than glob because that is the form the prompt asks for, and
  a glob dialect would be a syntax the planner has to get right for the check to mean anything.
- **`.`, `./`, `/` and the empty string all declare the repository**, and are the same declaration. A
  sweep, a tree-wide rename or a lint-fix part is entitled to say so in whichever of those spellings its
  planner reaches for, and a part that declared the widest possible scope cannot have left it — so the
  one spelling that read as an ordinary prefix drew a drift line under every file the part touched,
  which is exactly the noise that stops the badge being read.
- **It reads every agent a part had**, joined by part origin rather than by `part.taskId` — that holds
  only the last dispatch, and a part that stalled and was re-dispatched has writes from both on its
  branch.
- **A part that declared no `touches` is absent from the result**, not empty: it has not been
  contradicted by anything, and a `0 outside scope` badge would read as a check that had passed.

## Acceptance, ticked

`acceptanceCriteria(part)` splits `acceptance` on lines, strips list markers and folds in
`plan_parts.acceptance_met`. `POST /api/plans/:id/acceptance` writes a tick.

**The tick is a reviewer's, never the harness's.** Nothing derives whether a criterion holds — the
same refusal `conclude_part` makes, for the same reason: inferring a positive terminal from incidental
evidence is what the harness declines everywhere.

**The plan sheet draws the criteria but does not tick them.** They are read there while a plan is being
judged, which is before there is any work to judge against, so a checkbox there would ask for a reading
nobody was in a position to give ([cockpit](cockpit.md#the-parts)). The route and the column serve
the other surfaces.

**Keyed on the criterion's text, not its index**, so a re-worded criterion loses its tick. That is the
behaviour worth having: an amendment that changes what "done" means has withdrawn the thing that was
confirmed. An index would silently carry it onto a criterion nobody looked at.

## Reconciliation

`src/plans/planReconciler.ts` runs each pulse, next to `worldDiff` and **before** `decide`. The store
holds intent; the outside world stays the source of truth. Tracking that only records what LubbDubb
meant to do goes fictional within a day — a human merges a part by hand, or closes its PR, and the
store still says `dispatched`.

Two sources, good at different things:

- **Git** (`GitObserver`) for branch reality. It is the only source that sees a branch before a PR
  exists, and `hasCommitsBeyond` _is_ "has the dependency actually pushed". It cannot see a merge:
  `merge_pr` squashes, and a squash-merged branch has no ancestry link to its base.
- **The provider**, from the world snapshot, for PR and merge state.

It returns immediately when planning is disabled (including for a stale database) or when no plan is
`active`/`complete` — so it never pays for a fetch it does not need.

### `git fetch`

`fetchRemote(repoRoot)` (`git fetch --prune origin`) runs on the pulse, floored by
`planning.gitFetchIntervalMs`. It is wired **only for the real observer**: the `GitObserver` seam is
fetch-free by design, so refreshing the remote is the caller's half of the split. Tests injecting
`FakeGitObserver` via `buildSystem`'s `gitObserver` option get no fetch at all. A fetch failure is
recorded **once per distinct message**, so a repo with no `origin` does not fill the Errors panel with
the same line every pulse. The pass waits for it **at most `CYCLE_FETCH_WAIT_MS`** and then reconciles
against what the clone already holds, leaving the fetch to finish behind the cycle
([git](git.md#a-fetch-the-cycle-does-not-wait-for)).

### The folds

Per part, in order, first non-null wins:

1. **`foldPr`** → `observePartPr`, which orders its readings deliberately:
   - An **open PR on the branch** → `in_review` (or `merged` if the row says so).
   - A **merged PR** in the closed window, matched by branch _or_ number. Merged is terminal and
     idempotent, so the looser match is safe and catches a part whose PR opened and merged between two
     pulses.
   - A **closed-unmerged PR**, matched by **`prNumber` only**, and only when the part was tracking
     that number → back to `ready` with `prNumber` cleared. Matching by branch here would be a trap: a
     dead PR sits in the retention window for hours, so the part would be yanked back to `ready` every
     pulse, including after it was re-dispatched. Clearing the number is what makes the transition
     fire exactly once.
   - **Absence** — the pre-existing inference, and still the fallback: a part that _was_ `in_review`
     whose PR is in neither list merged, out of sight. It has to stay, or a PR that merged before the
     retention window would read as un-merged and reopen days of finished work. The observed signals
     replace the inference only _inside_ the window.
2. **`foldStalled`** — a `dispatched` part whose task is no longer active goes back to `ready`, and is
   re-dispatched through the per-part origin's cooldown and attempt cap. The task is read by id
   (`getTask`), never by scanning `listTasks`, which grows with every task the deployment ever ran.

Then readiness: for parts in `pending`/`ready`/`blocked`, `ready` once every dependency has pushed a
branch worth stacking on **and at most one of them is still unsettled**, else `pending` — see
[The arity rule](#the-arity-rule-where-it-lives), which lives here and nowhere else. Readiness is
computed against a **working copy** with this pulse's observations already applied, so a dependency that
merged this cycle unblocks its dependent in the same cycle — which is also what releases a rejoin the
moment its last prerequisite merges.

Retired parts are skipped entirely — there is no reality to fold on, and nothing should quietly bring
them back.

**Concluded parts are skipped too, for the opposite reason, and this is where the fold genuinely
differs by kind.** The reconciler is built on "the store holds intent, the outside world is the source
of truth" — but a report and a determination have no outside world: the record was durable in the
store the moment the agent wrote it. The only thing the fold could do to such a part is undo it, which
is exactly what a stray push or a PR opened on its branch would otherwise achieve.

### The ref-collision guard

`refs/heads/issue/12` and `refs/heads/issue/12/<slug>` cannot coexist. An issue that already has a flat
`issue/<n>` branch — worked by hand, or by a rule that worked issues whole — and is planned afterwards
has exactly that branch, and every part branch would fail to create with a git error nobody can act on.
The reconciler checks `git presence(issue/<n>)` — **only when some part of the plan awaits a gate**
(`pending`/`ready`/`blocked`), because those are the only parts the guard can park. A `complete` plan,
or one whose parts are all cut, spawns no git at all; probing every plan ever completed on every pulse
was what made the pass grow with history. If the flat branch exists locally or remotely, every uncut
**code** part is parked `blocked` and **one** clear error is recorded naming the branch to delete or
rename.

**A human part is outside the guard, because it is outside the branch namespace entirely.** It is
never cut, so the flat branch is not in its way — the same reason the fold loop skips it, and the
reason a plan of nothing but human steps records no collision at all and is not `planIsWedged` for
one. Parked by it, such a part carries a reason that reads correctly and is _false about that part_:
the person is not waiting on git, and their step starts no sooner for the branch going away (it is
settled by `Store.concludeHumanPart`, not by readiness).

**A part whose branch _is_ the flat one does not collide with it** — it is what is on it. That is the
shape a plan backfilled onto an issue the funnel had already worked has (`backfillWholePlanParts`),
and blocking it against its own branch would wedge exactly the plans the backfill exists to keep
moving.

The wording is `refCollisionReason(issueNumber, presence)` (`src/plans/planReconciler.ts`, pure) and
it is written in **two places from that one function**: the error above, and
`plan_parts.blocked_reason` on each part it parks.

**It takes the `BranchPresence`, not the boolean the reconciler acts on**, because _where_ the branch
is decides which action works and the two are not interchangeable:

- **Local only** — delete or rename the local ref, and the parts start on the next pulse.
- **Remote, with or without a local ref** — it has to be deleted on the remote. The reason says that,
  and says that a local delete does nothing here, because `maybeFetch` runs `git fetch --prune` every
  pulse (floored by `planning.gitFetchIntervalMs`, which may be `0`) and restores the remote-tracking
  ref straight away. A remote-only collision is therefore untouchable by any local command — and that
  sentence is the whole reason the presence is threaded through. Told only "delete or rename the
  branch", an operator deletes the local ref, watches nothing change, and repeats it: a reason that
  reads correctly and is useless is the failure mode a standing explanation exists to avoid.

Still **one function with one rendering** — the goal page quotes the stored string verbatim, so a
second rendering anywhere would be the drift this shape prevents. The stored reason is compared for
`differs`, so a branch moving from local-only to remote rewrites the row (and posts the news) on that
pulse, which is wanted: the operator stops being told to do the local thing the moment it stops being
the answer. This is the only thing that blocks a part — the readiness pass answers `pending`
or `ready` and never `blocked` — so the stored string is a complete account of the status, and it is
cleared with the status when the branch goes away, so a part never claims a collision that has been
resolved.

**Why both.** The error is recorded only on the pulse a part _flips_, which is the honest shape for a
feed — a feed carries news, and a line per pulse for a standing condition is how a feed stops being
read. But it means a plan blocked yesterday explains itself to nobody today, and to nobody at all across
a restart. So the feed keeps the news and the reason moves onto the row beside the status it explains,
where the [goal page](cockpit.md#the-plan) quotes it verbatim on the held part. A blocked part
is never queued, so the queue's held-reason plate cannot speak for it, and it has no pull request to be
read for one.

### When the collision arrives after approval

An issue with a flat branch that is planned and **approved** onto it is the bad case: the parts block
instantly. `refusePlan` compare-and-sets against `awaiting_approval` — correctly, since refusing is a
verdict on a question you have not yet answered — so it is gone the moment the plan is released; and
`resolvePlanRoute` fails a spent replan back to `parts`. The plan sits there, nothing is dispatched, and
nothing says so. Two things close it, kept separate because they are two different jobs
(`src/plans/planWedge.ts`), and the way _out_ is Replan — which is the way out of every plan that is
wrong for any other reason too:

- **Noticing** — `planIsWedged(parts)`: something blocked, and **nothing moving**. It judges movement
  rather than blocked-ness, and the reason is that the two blockers behave differently. Reading "every
  live part blocked" would break in both directions, because a decline can block one part alone: it
  would escalate a one-part plan whose only part was a step the operator had just refused, and _miss_ a
  real wedge as soon as one sibling had settled, since a merged part is not a blocked one. `[merged,
blocked, pending]` is the ordinary shape of that, and unnoticed it stalls the goal permanently with
  nothing in "Needs you": `plan-part` finds no `ready` part, `rollUpPlanStatus` keeps the plan `active`
  so `issue-assess` skips it, and the route stays `parts` so no planner is owed either. A `ready` part
  counts as moving even when it is a **human** part, since the bench is where that one is visible
  ([dispatch](dispatch.md)). And a plan blocked **only** by declines asks nothing, matching the
  paragraph above: what makes it a question is an **unfinished** part nobody refused waiting behind one
  somebody did — `liveParts` keeps merged and concluded rows, so "live" and "still to do" are not the
  same set, and a finished part is not counted among the stuck ones. [Rule
  `plan-blocked`](dispatch.md#the-rules-in-evaluation-order) escalates it once, deduped on an open
  escalation for `issue:<n>:plan` **and** a recent executed one, exactly as rule `pr-ci-blocked` is. No
  agent is dispatched, because none could help. Only `active` plans: an unapproved one is already in
  front of a human, with the same fact in the ask. `wedgedPlanPrompt(issueNumber, issue, parts,
openPrs)` quotes the blocked parts' stored reasons — all of them, since two declines name two
  different steps — and words its way out for the blocker that is actually there: "clear what is
  blocking the parts" is offered only when something clearable is blocking them, because a decline is
  not a branch and clearing reaches nothing. It **names any open PR for the issue that no part claims**
  — its number, title and branch, and that it must be merged or abandoned before the branch can go. It
  is the same `unclaimedIssuePrs` the approval caveats use — exported from the module for that one
  reader, because approval can be days behind the moment the operator is standing in front of the wedge,
  and "clear what is blocking the parts" is unfollowable while a PR holds the branch open.
- **Warning first** — both readings feed `planCaveats`, whose prose (`caveatNotice`) is **appended** to
  rule `plan-approval`'s ask (never interpolated, for `ciFailureNote`'s reason) and names both the
  blocked parts and any open PR for the issue that no part claims. It **holds the accept until they are
  acknowledged and refuses nothing else** — see _What the plan raises is acknowledged_ above. It does
  not refuse the approval outright: that would put a git fact in front of a judgement about the _work_,
  the branch is one command from being gone, and the operator's only exit would become the opposite
  verdict to the one they were giving.

**Nothing attaches the existing pull request to a part.** A PR on the flat branch claims to resolve
the whole issue, so nothing knows which part, if any, it satisfies. Deriving it would infer a positive terminal from incidental evidence, refused everywhere
else in the harness. It is named to the operator and left alone.

### The status comment

Each plan owns exactly **one** living comment on its issue, via
`IssueCommentCapable.upsertIssueComment` and `plans.status_comment_ref`, edited in place. It is written
when there is news: the plan appearing (no comment yet), a part moving, or the plan rolling up. Because
it is one comment rather than a stream, it is mechanical bookkeeping rather than authored prose, which
is why it goes through no proposal. A failure to write it is recorded and the pulse continues —
progress reporting never takes the pulse down with it.

**It carries the planner's reasoning as well as its progress.** The diagnosis, the approach, what was
rejected, how anyone will know it worked, the citations and the write-up are the product of an agent
that read the whole repository, and someone looking at the issue on the tracker deserves them as well as
a progress table, on work a plan has been approved for. They are folded into `<details>` after the part
rows, because the progress list is what a reader of the thread comes back to several times and the
reasoning is what they read once.

The validation checklist rides in the same comment, and **open rather than folded** — the reasoning
is what a reader reads once, but whether the goal was actually checked is what a reader of the thread
next month is trying to find out, and that reader is not on the operator's machine.
→ [validation](validation.md)

Two fields are deliberately **not** carried: `risks` and `openQuestions`. Both are caveats _on the
verdict_, addressed to whoever is deciding whether the work happens — and by the time anything is
written here that decision is made, because nothing is written while a plan is `awaiting_approval`.
That gate is also what keeps this honest: what lands on the tracker is a commitment the operator has
made, the pulse after they make it.

It is also the one act the plan path performs against the world without asking anyone, so the operator
has to be able to read it: `/api/state` ships `plan.statusCommentRef` as a **canonical comment ref**
(see [integrations](integrations.md#comment-refs)) rather than the store's provider id, resolved through
`buildRefUrls` like every other link. Keeping it off the proposal path and to one comment are both
right, and both rest on it being visible. Absent (no comment written yet) and unresolvable (a provider
that builds no URLs) both reach the cockpit as silence rather than as a link to nowhere.

**Every plan renders the same body**: the part rows and a progress count, pluralised honestly (`0/1 part
done`). There is no second rendering: a goal delivered as one pull request is a one-part plan, and the
comment says so in the same rows, rather than telling a reader of the thread about the harness's
internal taxonomy.

`writeStatusComment` memoises the last body sent per plan and sends only on a difference — a second
guard behind the caller's own news check, which is what makes a re-render free. Memoised rather than
stored: a restart costs one idempotent edit, and a column would be a copy of the comment there is
already a ref to. Nothing is written while a plan is `awaiting_approval`: an unapproved plan has no
progress to report, and posting one would announce a commitment on the tracker that the operator has
not made.

`Store.rollUpPlanStatus` moves a plan to `complete` when every live part is `merged`.

## Replan

`POST /api/plans/:id/replan` flips the plan row to `planning`, withdraws any pending plan proposal,
and kicks a cycle. That is all it does. Asked `fresh`, it is a [replan from scratch](#replanning-from-scratch).

The withdrawal is not optional: a pending verdict holds rule `plan-approval` off the plan,
so the amended plan would never be put to anyone — and the stale card, if accepted, would
release a plan its reader never saw. It routes through the ordinary `ProposalDesk.reject`,
which is safe precisely because the status write above already moved the plan, so `refusePlan` finds
nothing to settle and the withdrawal is only the inbox item closing.

**Nothing is torn down.** Every part row is left exactly as it is: agents keep running, branches stay,
open PRs stay open. What an amended plan does to them is decided at ingestion, where the planner's new
declaration is actually known. Until that lands, the existing plan keeps scheduling — a replan that
fails or is never picked up leaves the issue exactly where it was, not parked.

Three things make replan work rather than merely fire:

1. `plannerVerdict` narrows the cooldown window to decisions since `plan.updatedAt`.
2. `resolvePlanRoute` fails a spent replan back to `parts`, not to `escalated`.
3. Ingestion does the amendment, and asks again — an amended plan is a new proposal: `partsToRetire` respects started work, so an amendment cannot withdraw a part that has
   a branch or a PR behind it.

### Replanning from scratch

Replan amends: the `issue-replan` prompt carries `currentPlanSummary` and says _do not start from
scratch_, which is right for a plan with work under it, whose slugs must survive. It is wrong for a plan
nobody has started that the code has since moved past: a planner shown the old plan tweaks it, and the
stale assumptions come back. **A replan from scratch** plans the goal again as though no plan had been
written.

`replanPlan` (`src/plans/replan.ts`) is the one act behind Replan, both kinds — the route above and a
feature supervisor's `replan_goal` ([feature-supervisor](feature-supervisor.md#a-plan-the-code-has-moved-past))
call it. Asked fresh, it makes the same status write and withdrawals as any replan, and writes
`plans.fresh_replan` — `{at, by, why, pending: true}` — after the status write.

- **Only where nothing has started.** `freshReplanRefusal` (`src/plans/freshReplan.ts`) refuses a plan
  already `planning`, a `complete` or `abandoned` one, and one with any live part that `partHasWork`.
  Every part of an allowed plan is unstarted, so the parts the new plan does not declare are all retired
  by `partsToRetire` at ingestion, and a coincidentally reused slug is only a refreshed declaration.
- **The planner is not shown the old plan.** Rule `issue-plan` renders the cold `issue-plan` template for
  a `planning` plan whose `freshReplan.pending` is set, with `freshReplanNote` **appended** — who asked,
  why, and that the old plan is withheld on purpose. It is not a new template: a new prompt id an
  operator's override never learned would be dropped, and the cold prompt is exactly what is wanted.
- **Any status write or ingestion settles it.** `setPlanStatus` writes `pending: false` on every status
  change, and `replanPlan` writes the request only _after_ its own status write; the next
  `ingestPlanDocument` settles it too. `at`, `by` and `why` stay as the record the feature's limits count
  from. So no other door into `planning` — a refusal, a shortfall, an ordinary Replan — can inherit a
  fresh request that failed back to `parts` and plan cold by accident.

A failed replan from scratch fails back to `parts` like any other: the old plan keeps scheduling. The
new plan is a new proposal, reviewed by the feature and approved by the operator.

On the plan sheet it is **Replan from scratch**, offered where `freshReplanRefusal` allows it — the
snapshot ships its answer on each plan as `freshReplanRefusal` — on
an `awaiting_approval` plan beside the four answers as well as on a running one beside Replan.
→ [cockpit](cockpit.md#the-plan-sheet)

### The other three doors into `planning`

The status write is the whole mechanism, so anything that wants a replan makes it and stops. Besides
this route there are three, and each is specified where it belongs:

- **A refused plan** — `refusePlan` writes `planning` with the operator's note appended to the reason
  (above).
- **An accepted shortfall with cause `plan`** — `shortfallArm`'s arm A, the assessor saying the
  decomposition itself was wrong ([dispatch](dispatch.md#issue-shortfall--routing-a-failed-assessment)).
- **An instruction written on a goal whose plan has rolled up `complete`** — the cockpit's **More work**
  control, the operator saying it there ([http-api](http-api.md#post-apiissuesnumberinstruction)). Only a
  settled plan is rewound; one still in flight already has a next dispatch or a decision the operator
  owes.

## Discussing a plan

**Discuss is a link, not a dispatch.** It opens the operator's own Claude Code on the goal's checkout
with a prompt already in the box, and the conversation happens there — with the repository open, in a
client built for talking, costing no fleet slot and no worktree for as long as the operator takes to
reply.

Nothing on the harness side happens when you click it. **No status write, no flag, no agent.** The plan
stays `awaiting_approval`, which is a status rule `issue-plan` does not dispatch from, rule `plan-part`
queues as `unapproved` and rule `plan-approval` has already proposed for — so nothing is scheduled while
you talk without anything having to be parked to achieve it. Closing the window changes nothing and
needs no escape hatch.

### The link

`desktopDeepLink(folder, prompt)` (`web/src/cockpit/desktopLink.ts`) builds

```
claude://code/new?q=%2Flubbdubb%3Aplan+284&folder=<config.desktopFolder>
```

`q` is prefilled rather than sent, so the operator reads the command before it goes; the client caps
it at 14336 characters, which nothing here approaches. `folder` is `config.repoRoot`, shipped on the
state snapshot as `config.desktopFolder` — without it the session opens wherever that client was last,
which is a Claude that cannot read the plan it was sent to argue about.

**The host is `code`, not `claude.ai`.** The client routes the two differently, and only this one
lands on its Claude Code surface, which has the repository and
[the LubbDubb plugin](tool-channel.md#the-plugin) — its skills and its MCP server. A plain chat has none of the three. (`claude-cli://open` reaches the same engine and
spawns a _terminal_, which is not what a cockpit button should do to somebody.)

A deep link only fires on the machine the browser is on. That is the same limit the desktop
validation control has always had, and there is no reading of it the cockpit could act on — so the
command is in the `title` as well, for an operator who has to type it.

### What the session does

The `/lubbdubb:plan` skill (`plugin/skills/plan/SKILL.md`, one of the plugin's eleven,
[validation](validation.md#the-skill)) says: read the plan, argue with it against the code, amend it,
then stop and send them back to the cockpit. It explicitly does **not** do the work — a session that
starts implementing has answered a question nobody asked.

Two tools on the desktop channel do the rest (→ [tool-channel](tool-channel.md#the-desktop-channel)):

- **`plan_read(issue, includePicture?)`** — the verdict fields, the [card](#what-the-operator-is-shown) (its picture
  only when asked for, since it is long), `openQuestions` (the planner's own nomination of what to
  argue about, which is the agenda unless the operator brings one), the parts through
  `currentPlanSummary` so every slug is in front of the session, the acceptance criteria, the live
  validation checks and the revision count.
  Where some environment declares a `validate.browser` block it also carries **`testPart`**: the same
  test-part bar the planning prompts are appended, `testPartNote(environments)` computed from the
  deployment's own environments at the moment of the read. What the bar asks for is prose, so the
  environments are the whole of what it needs — there is no listing behind it and nothing to go stale
  between the read and the amendment. Without it the discussion has the capability and not the
  invitation, which is the worst of the three states: `plan_amend` accepts `coverage` — it spreads
  `PLAN_DOCUMENT_SHAPE` — but nothing has told the session a suite exists at all, so a well-behaved
  session leaves the field out, and a goal whose coverage was missed could only be corrected by a
  replan, which is a much bigger hammer than adding one part. The note is omitted entirely where no
  environment declares a suite, for the reason it is omitted from the prompts.
  → [remote-validation](remote-validation.md#the-prompts)
- **`plan_amend(issue, note?, …plan document)`** — the same document as `plan_submit`, validated by
  `validatePlanDocument`. The schema is one export (`src/mcp/planDocumentSchema.ts`) shared by both
  tools rather than two literals, and the object handed to `validatePlanDocument` is built by the one
  `planDocumentFromArgs` that `plan_submit` and `plan_correct` also use, so no two paths can differ
  by a field.

**Which amendment `plan_amend` makes turns on the plan's status**, because the same conversation
reaches both. On `awaiting_approval` it is a rewrite in place, specified here; on `active` it is a
proposal, specified in [Amending a running plan](#amending-a-running-plan) below. Anything else is
refused, naming the status — a `planning` plan is already with a planner whose document will replace
this one, and a `complete` or `abandoned` one schedules nothing an amendment could keep running.
`plan_read` says which of the two the session is about to do, in its `next`, because by the time the
tool's own reply is read the write has happened.

The rewrite gets three things right, and each of them is silent when wrong:

1. **It is reached only on `awaiting_approval`**, the gate kept next to the write. A released plan's
   parts schedule off a decision an operator already took; writing `awaiting_approval` back over it
   reopens a gate rule `plan-part` had cleared and stops the rest of the work, which is why the released
   plan gets a proposal instead of this. `PlanModal.tsx` offers **Discuss…** on exactly the two statuses
   `plan_amend` settles — `awaiting_approval` and `active` — so the control never sends a session to
   argue about a plan it cannot then change, and the sentence on the control says which of the two it is
   opening.
2. **It withdraws the superseded proposal**, and **writes the status first**. A pending proposal holds
   rule `plan-approval` off the plan (`planProposalHold`), so an amendment that left the card up would
   send the operator back to approve the _pre-discussion_ decomposition. The order matters exactly as it
   does in `/replan`: `refusePlan` settles a plan that is still `awaiting_approval` — retiring every
   unstarted part and sending it back to a planner — so the plan is moved to `planning` first, which
   makes the rejection a no-op that only closes the inbox item. Ingestion writes `awaiting_approval`
   back a moment later, and store writes are synchronous, so no pulse observes the gap.
3. **It says where to go next.** The reply carries the hand-back wording rather than a bare ok, the way
   `validation_report` states what it recorded: the plan is amended, nothing is scheduled, approve it in
   the cockpit — where "What changed" now draws the amendment against the version they were reading.

**A planner that submits again while its ask is open** has the same trouble, and no route of its own to
handle it. So ingestion withdraws the plan's pending ask (`withdrawPlanAsk`) on any document that is not
an accepted amendment, and rule `plan-approval` asks again off the new one. It is a withdrawal and not a
reject, so nothing is retired or sent back.

Validation happens before any of that, so a rejected document leaves the plan graph exactly as it was
and the retry is against an unchanged plan.

**If they decide the plan was right after all**, the session amends nothing and the plan is approvable
exactly as it was — there is no state to unwind, because none was written.

## Amending a running plan

A replan is the right answer to exactly one question: the _shape_ of the work was wrong. For everything
else — a part whose scope drifted, a dependency that turns out to run the other way, a step the code
already does — it is far too big a hammer. It parks the whole goal on a planner, re-derives a
decomposition that was mostly right, and puts every part of it back through the approval gate. And the
reader most likely to find one of those faults is an agent halfway through a part.

An **amendment** is the other route: a proposal against a plan that is already `active`. The amended
document waits in `plan_amendments` while the plan keeps scheduling; an operator accepts, and it is
ingested over the running plan. `src/plans/planAmendment.ts` is the module, and the three properties
that make it worth having are all properties of _not_ writing:

- **The plan keeps scheduling while the question is open.** Nothing in the proposal touches `plans` or
  `plan_parts`. The parts that were dispatchable stay dispatchable, agents already running are not
  paused, stopped or re-dispatched, and the acceptance criteria a part is being judged on are still
  the ones it was given. A replan's cost is the whole goal waiting; an amendment's cost is one card.
- **Nobody but an operator applies it.** Both authors reach the same pending row — an agent through
  the fleet's `plan_correct`, an operator's own Claude Code through `plan_amend` on an `active` plan.
  A live plan that rewrote itself on an agent's say-so would change what other agents were dispatched
  against mid-flight, which is precisely what the approval gate exists to stop happening once.
  The card for an operator's own amendment goes up on the next cycle without waiting on the goal's
  supervisor; an agent's is a move the supervisor picks, and one left with no card is an ask on Needs
  you ([moves](moves.md#an-operators-amendment-goes-straight-to-the-operator),
  [needs-you](needs-you.md#an-amendment-nobody-was-asked-about)).
- **Applying it is the ordinary ingestion.** `ingestPlanDocument` with `approved: true` — the plan
  stays `active` and `rollUpPlanStatus` is asked, and that flag is the whole of the difference.
  Without it the ingestion writes `awaiting_approval` back over a running plan and stops every part of
  it. There is no second write path here that could disagree with the one every other plan takes.

### The gates on proposing one

`proposePlanAmendment` refuses outside `active`, and **each refusal names the route that does apply** —
a caller told only "no" writes its correction into a comment nobody reads. `awaiting_approval` is
amended in place (above), `planning` is already with a planner, and `complete` / `abandoned` have no
schedule left for an amendment to keep running, which is the whole thing this holds open; more work on
a delivered goal is an instruction on the goal ([http-api](http-api.md)).

**One pending amendment per plan.** A second would put two cards in front of one operator, each
describing the plan as if the other did not exist, and accepting both would apply the older
document over the newer one — the plan the second author corrected would silently come back. The
refusal quotes the standing one so the author can fold their change into it. The bar is one
_pending_: once it is settled, the next is accepted.

An amendment also **needs a reason**. The note is the whole of what an operator reads beside the diff,
and a change to a plan agents are working with no reason on it is one they cannot answer. The document
is validated before anything is written, so a rejection — a bad document, an empty note, the wrong
status — leaves the plan graph and the table exactly as they were and the retry is against an
unchanged plan.

### What applying merges, and what it leaves running

Ingestion merges on **slug**, so a part with a branch, a pull request or an outcome keeps all three
and only its declaration is refreshed. A part the amendment no longer declares is retired only if
nothing was started for it (`partsToRetire`). A part it adds is schedulable on the next pulse.

That merge is what makes an amendment safe, and it is also the source of the three things the card
warns about (`amendmentWarnings`) — the half of the reading a diff cannot give, because it is about
the plan's _rows_ rather than its declarations:

- **A dropped part that work has started on keeps running.** `partsToRetire` spares it, so the
  amendment does not stop it; only the operator can end that run.
- **A re-declared part that has already settled has its declaration rewritten while what it delivered
  stays as it was** — so the plan would then describe delivered work in terms nobody delivered it
  under.
- **A re-declared part still in flight has its declaration rewritten under work that is neither
  stopped nor re-dispatched.** The merge refreshes the row, rule `plan-part` produces no candidate for
  a part that is already `dispatched`, and the agent — or the reviewer of the pull request open
  against it — carries on to the declaration it was dispatched under. The warning names the part, its
  status, its pull request if it has one, and which fields moved.

**An amendment can also change the card, and accepting it asks nothing about that.** So `amendmentNotes`
puts those changes first (`cardChanges`): a new purpose, a choice now built on a different answer, and a
criterion no part covers any more. A gap the plan already had is not news and is left out.

Each part draws **at most one** of the three, and a settled part draws the second rather than the
third: "neither stopped nor re-dispatched" is nonsense about a part that has finished.

The in-flight warning is the one the surface was silent about while the warnings turned on
`partSettled` alone, and the silence was observed rather than theoretical — an operator approved an
amendment that rewrote the scope and acceptance of two parts that each had an open pull request built
to the previous declaration, and nothing on the card said so. It is also the warning an operator is
least able to reconstruct from the diff, which says what the plan _will_ say and not that somebody is
already building the other thing.

**"Materially changed" is what the work in flight was built to**, not everything the diff can name.
The fields compared are the ones that reach the running work: `title`, `scope` and `acceptance` are
rendered into the part's prompt (and `acceptance` is the checklist a reviewer is shown), `touches` is
the path claim the agent is handed and a merged part's writes are checked against, `dependsOn` chose
the branch the work was cut from, and `expectedKind` says what the part is meant to produce at all.
`seq` (it moves whenever anything is inserted above a part), `rationale` (why this is its own pull
request, never shown to the agent), `size` (a review estimate) and `profile` (read once, at dispatch,
and a dispatched part keeps the agent it got) are not material. Prose is compared with runs of
whitespace collapsed and a null `expectedKind` as `code`, so a re-wrapped paragraph or a spelled-out
default is not a change. The narrowing is the point: a warning that fires on every amendment is one an
operator learns to click past, and then the amendment that reverses an open PR's design reads exactly
like the four before it that renamed a part.

Applying compares-and-sets twice, against the amendment row _and_ the plan's status, for
`releasePlan`'s reason: a verdict that arrives after the world moved must not write a document nobody
was shown over a plan that is no longer the one it amends. A plan that has left `active` settles the
row `superseded` rather than leaving it pending, because a row nothing can ever apply is one an
operator is asked about for good. The stored document is re-validated rather than trusted — it may
have been written by an older build, and a document the schema has since moved past is refused whole
rather than ingested in halves.

### Restarting a part

An amendment that rewrites a part's scope does not stop the pull request already open against the old
one. That is the design — "the plan keeps scheduling while the question is open" cuts both ways, and the
merge on slug is what makes an amendment safe — but it leaves an operator holding a pull request built
to a declaration nobody stands behind. Restarting the part ends that run without closing the pull
request and deleting the branch by hand.

`POST /api/plans/:id/restart-part` ([http-api](http-api.md#post-apiplansidrestart-part)) is the
affordance, and `src/plans/partRestart.ts` is the module. It makes three writes, and each one is load
bearing:

- **The pull request is closed** through `ActionSink.closePr`. Reset the row alone and the reconciler
  puts it straight back: `observePartPr`'s first reading is "an open PR on the branch → `in_review`".
- **The branch is dropped**, locally through `Worktrees.deleteBranch` — the lease and the ref together
  — and then on the remote. `WorktreeManager.ensure` is reuse-first
  ([worktrees](worktrees.md#worktrees)), so a branch left standing is handed back to the re-dispatched
  agent with the superseded commits on it, as its own starting point.
- **The row goes back to `ready` with `prNumber` and `branch` cleared**, which is what makes rule
  `plan-part` schedule it again — against the amended declaration, because the declaration is
  whatever the plan holds when the prompt is rendered.

**It is never automatic.** Applying an amendment reaches none of this. Closing a reviewable pull
request on the strength of a diff in a scope field is outward-facing and effectively irreversible —
somebody may be halfway through reviewing it — so the harness offers the act and an operator makes it.
That is the same line the amendment itself draws: a live plan that rewrote itself on an agent's say-so
would change what other agents were dispatched against mid-flight.

It refuses four states, each naming its reason rather than the rule: a part that has already settled
(amend the plan for a new part instead of redoing delivered work), a part with no pull request open, a
part with a live agent on it (the restart would delete the worktree that agent is sitting in), and a
deployment whose provider is not `PrCloseCapable` — where the whole control is absent from the plan
sheet rather than drawn and refused, the way the board draws no drag where `canSetWorkItemState` is
false ([integrations](integrations.md#outbound-is-many-small-interfaces-not-one-fat-one)).

On the sheet it is a two-step confirm on a part in review, in the part's heading: `in_review` is exactly
the state that means an open pull request and no agent running, so the control is offered only where it
applies. → [cockpit](cockpit.md#the-plan-sheet)

### What a rejection deliberately does not do

**Nothing at all.** It is the one settlement in the funnel with no effect on the goal, and that is the
design rather than an omission. A refused _plan_ has to leave the issue a route, because a plan is the
only thing that schedules work for a planned issue; a refused amendment leaves the plan that was
already scheduling it, which _is_ the route. Saying no to a correction is saying "carry on as
planned" — the plan is not sent back to a planner, no part is retired, nothing is paused, and the
agent that proposed it is not re-dispatched.

The refusal still needs a write: `declinePlanAmendment` settles the row, because a row left pending
would be re-proposed on the next pulse. It reaches `plan_amendments` even though it reaches nothing
else.

### When the world overtakes one

A replan, a refusal or a back-out replaces the document the amendment was written against, so the
question it puts to an operator is about a plan that no longer exists. `supersedePlanAmendments`
settles every pending row for the plan, and the route withdraws its card. Leaving it standing would
either sit in the inbox for good (applying refuses outside `active`) or be answered "yes" to no
effect — and an operator who approved a change and saw nothing happen learns not to trust the card.

**The rows are settled before the cards are withdrawn.** Rejecting a `plan_amendment` proposal runs
`declinePlanAmendment`, so a card closed over a still-pending row writes `declined` — the terminal
that means _an operator said no_, against a question nobody was asked. Settled first, the rejection
finds the row already `superseded` and changes nothing about it, and the card closing is only the
inbox item going away.

### On the plan sheet

`GET /api/plans/:id/history` carries the pending amendment beside the revision history: the note, the
author, and `proposedPlanDiff` against the plan's latest revision — deliberately the same reading
`latestPlanDiff` gives for an amendment already applied, so a change does not look like a different
kind of thing either side of the decision that applies it. The sheet draws it above "What changed",
and offers the control on a plan with a single revision, which a pending amendment is the one reason
to. It carries no verdict: accepting or declining is the proposal's, on its card, and a second pair of
buttons over one decision is two places for it to be answered differently.
→ [cockpit](cockpit.md#the-plan-sheet)

## What the prompts spend their words on

`issue-plan` spends little of its length on JSON shape and split mechanics: `plan_submit` validates on
the spot and hands back its own reason, so the schema block can be terse and a rejection is cheaper than
a paragraph explaining how to avoid one. What that buys is room for the part that actually moves plan
quality — a worked example of a diagnosis against a restated ticket, what makes an `alternatives` worth
reading, and the instruction to cite what was read.

The same holds for `issue-replan`. Two things are said only in the amendment prompt: that the whole
narrative is **replaced rather than merged** (an amendment that omits `alternatives` leaves the previous
one standing, reading as though the old reasoning still applies), and that the amendment is shown to the
operator **as a diff** — so the write-up should open with what changed the planner's mind, which is the
one thing the diff cannot show.

**Both of them carry the test-part bar, appended rather than interpolated** — as does `plan_read` on
the desktop channel, so the surface an operator argues from can amend coverage too
([the discussion](#discussing-a-plan)). `testPartNote`
(`src/plans/planning.ts`) is computed once in `src/system/system.ts`, threaded through `StageContext`, and
concatenated after the rendered `issue-plan` / `issue-replan` text — `watchNote`'s arrangement exactly,
and for its reason: `loadPromptTemplates` rejects only _unknown_ placeholders, so a `{token}` for it
would be dropped in silence by every override that never learned the token. It returns the empty
string where no environment declares a `validate.browser` block, because a planner told to declare a
part nobody can build parks the goal behind it forever, with nothing red.
→ [remote-validation](remote-validation.md#the-prompts)

## Tests

`test/issuePlan.test.ts`, `test/planIngestion.test.ts`, `test/planPart.test.ts`,
`test/planApproval.test.ts`, `test/planReconcile.test.ts`, `test/planDiscussion.test.ts`,
`test/planNarrative.test.ts`, `test/planAmendment.test.ts`, `test/planTestPart.test.ts`,
`test/stackedPrs.test.ts`, `test/closedPrs.test.ts`.
