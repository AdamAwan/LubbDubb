---
summary: 'What a person does with the cockpit: the event registry, every button naming its event, surface reach, and the usage and choice digest sections'
area: cockpit
owns:
  - src/usage/**
  - src/store/surfaceReach.ts
  - src/store/schema/surfaceReach.ts
  - src/server/routes/usage.ts
  - src/insights/choiceInsights.ts
  - web/src/cockpit/usage.ts
---

# Usage metrics

Every other reading the harness keeps is about the **fleet**: what it spent, whether it worked, what it
came back for. This one is about the **operator**: _which parts of this are people actually using, and
which are ceremony nobody completes_. It is one more distance above the fleet, in the same direction
the [pool](pool.md) goes: a fleet is an engineer, so what one fleet's operator did is one person's
behaviour, and the pool is where several of them become a reading worth acting on.

**It measures what a person did to what the harness offers, and whose answer stood where a person or
an agent could decide — and nothing else.** Not productivity, not throughput, not who is fast. The
unit is always _something was put to a person, or reached for by one; what happened_. That framing is
load-bearing and is defended in [What this is not](#what-this-is-not).

## Invariants

- **Every event is either `ui` (logged at the call site) or `record` (held by its table), never both — `UiUsageEvent` excludes the `record` half.** An act logged both ways is counted twice by two readings that disagree quietly. → [§](#each-event-declares-where-it-is-seen) · `test/usageRegistry.test.ts`
- **Every `view` is emitted from the place, never from a navigation control.** A view logged at a button counts only while that button is the way in, and halves silently the day a second control opens the page. → [§](#the-helper) · _no test_
- **Every button names its usage event; a `{ counted }` press logs nothing, and an `AsyncButton` logs only once its act has resolved.** A call site that has to remember to log is one that forgets, and a refused act counted says it happened. → [§](#every-button-names-its-event) · `test/cockpitButton.test.ts`
- **A batch carrying a subject/verb pair the registry lacks is refused whole with a 400, never quietly dropped.** A dropped row is the permanent silent zero this reading exists to make impossible. → [§](#writing-it) · `test/surfaceReach.test.ts`
- **No dispatch rule, desk, ranking or prompt reads any usage data.** The moment a rule gates on a count, the measurement changes the behaviour it measures — and the breach is visible in no panel. → [§](#what-this-is-not) · _no test_
- **`surface_reach` has no identity column, and adding one is refused.** The digest cannot withhold a field, so there must be no per-operator field to leave out. → [§](#the-table) · _no test_
- **The `usage` digest section carries counts keyed on subject and verb — never money, and never a pair the registry does not have.** Both axes are vocabularies the harness owns, which is what keeps fleets comparable. → [§](#the-digest-section) · `test/poolUsageSection.test.ts`
- **Whose answer stood is counted on both sides or neither, swept from the record and never logged at a control.** One side alone is a number with no denominator. → [§](#who-decided) · `test/poolUsageSection.test.ts`

## The event registry

Everything measured here is one vocabulary, declared once in `src/usage/events.ts` and named from
both sides of the wire. It is **two dimensions and a matrix**, not a flat list of event names, for
the reason `src/remedies/remedies.ts` is `RemedyCause` × `RemedyGuard` rather than forty strings: two
closed axes can be asked questions a flat enum cannot. _How much of what this fleet does is
rejecting?_ and _what happens to plans?_ are one `group by` each, and on a flat list they are neither.

### The subject and the verb

A **subject** is a thing the product offers. A **verb** is what a person did to it, and the verbs are
shared across subjects on purpose — `plan.reject` and `validation.reject` being the same verb is what
makes the first question above answerable.

| Verb      | Means                                                           |
| --------- | --------------------------------------------------------------- |
| `view`    | The surface was reached                                         |
| `expand`  | A disclosure inside it was opened                               |
| `filter`  | The view was re-cut — a filter, an ordering, a switch of layout |
| `create`  | A new one was made                                              |
| `edit`    | Its content was changed by a person                             |
| `accept`  | Approved, passed, authorised — the affirmative settle           |
| `reject`  | Refused, failed, declined — the negative settle                 |
| `defer`   | Put off, still owed                                             |
| `waive`   | Declared not needed, no longer owed                             |
| `abandon` | Dropped: not owed, and not done                                 |
| `stop`    | A running thing was halted by a person                          |
| `undo`    | A previous settle was taken back                                |
| `send`    | Something left the harness towards a person or a tracker        |
| `copy`    | Something was copied out of the cockpit to the clipboard        |
| `refresh` | A fresh reading was asked for, with nothing changed             |
| `spend`   | Beats or budget were spent on it                                |
| `close`   | A panel, dialog or form was shut without settling anything      |
| `open`    | Taken out of the cockpit — into Claude Code, or an outside page |

Not every verb applies to every subject, and which do is declared — `VERBS_BY_SUBJECT`, exactly the
shape and exactly the purpose of `CAUSES_BY_KIND`. An empty cell is a statement that the product
offers no such control, and the day it does, the cell is where it is added.

`VERBS_BY_SUBJECT` (`src/usage/events.ts`) is that table, and its copy is `src/usage/eventCopy.ts`.

**A subject is a thing, never a screen.** `pr` is the pull request wherever it is worked, so a
control that moves to another surface keeps its row and the history stays one series. Keying on the
screen is how a redesign silently resets every number it touches.

**An empty cell is used as intended.** A `ui` cell with no call site is a **permanent silent zero**,
so a cell is added the day its control is, and not before: the pull request page draws no disclosure,
the cockpit cannot edit a tracker item's own content, the feature board offers no filter, a retro is
drawn flat and a pet's card is always whole, so `pr.expand`, `ticket.edit`, `feature.filter`,
`retro.expand` and `pet.expand` are not cells. A subject that leaves the product leaves the matrix;
rows already recorded under it stay in `surface_reach` and are read by nothing.

**A bug investigation's findings are their own subject, `investigation`**
([bug-investigation](bug-investigation.md#resolving-the-findings)), not a verb on `intake`: they are a different
thing offered — an agent's reading to answer, not the goal's own text — and a subject is a thing. _Plan it_ and _Straight to pickup_ are
`investigation.accept`; _Close_ and _Ask for info_ are `investigation.reject` — the goal stays held;
**Investigate again** is `investigation.undo`, the findings thrown away.

### Each event declares where it is seen

The registry's third field, and the one that keeps `src/pets/scan.ts`' objection structurally
unreachable rather than merely remembered:

- **`ui`** — nothing durable records it, so the call site is the only witness. Every `view`,
  `expand` and `filter` is one of these: a person opening the pull request page leaves no trace in
  any table, and if the click does not say so, nothing does.
- **`record`** — a table already holds it. Approving a plan, waiving a check, retiring a goal: the
  record is the witness, and **the call site does not log it at all**.

That split is the whole of `collectActions`' argument, applied per event instead of per module. A
settle logged where it happens counts only while that route is the one that settles it; swept from
the record, a second route is picked up for free. And an event logged **both** ways is counted twice
by two readings that disagree quietly — which is why the helper below cannot express it.

### The helper

`logUsage` and the batcher behind it are `web/src/cockpit/usage.ts`.

```ts
/** Record one thing a person did. Fire-and-forget: never awaited, never throws. */
function logUsage(event: UiUsageEvent, at?: PlaceKey): void;
```

Called as `logUsage('plan.view')`, `logUsage('validation.expand')`, `logUsage('pr.view')`.

**The place is held by the module, not passed at every call site**, and the `at` parameter is the
override rather than the ordinary form. A `logUsage('plan.expand')` inside a disclosure has no
business knowing which surface it was drawn on, and a call site that had to say would say the wrong
thing the day the control moved; the cockpit's place plumbing states it once per navigation instead
(`notePlace`).

**Every `view` is emitted from the place, never from a navigation control.** `placeReach` maps a
`Place` to its surface and the `view` event reaching it emits, and `useCockpit` fires that on every
move. That is `collectActions`' argument one layer up: a `view` written where a nav button happens to
live counts only while _that_ button is the way in, and the count silently halves the day a second
control opens the same page.

**The event is a string from a union, not a member of an object**, and that is forced rather than
preferred: `web/src/` may name only `src/wire.ts`, and `test/wireContract.test.ts` asserts that
module contributes **no runtime** — so a `Usage.plan.view` const object cannot cross the wire without
either breaking that rule or being hand-copied into the SPA, which is the drift `src/wire.ts` exists
to end. A string literal union is erased entirely, autocompletes identically at the call site, and a
typo is still a compile error. `UsageEvent` is `` `${Subject}.${Verb}` `` narrowed by the matrix, so
`plan.defer` — a cell the table above leaves empty — does not typecheck.

Four properties, none optional:

1. **The parameter list is the privacy boundary.** There is nowhere to put a ref, an id, a title or a
   note, so none can be recorded by a call site in a hurry. The `PlaceKey` is from the same closed
   vocabulary. This is the rule the digest depends on, enforced by a signature rather than by review.
2. **`UiUsageEvent` is the `ui`-sourced subset**, so passing a `record` event is a compile error and
   the double count above is unreachable.
3. **It returns `void` and cannot throw**, for `src/store/mcpCalls.ts`' second reason exactly: a
   telemetry write must never turn a working control into a broken one.
4. **It is called for its effect and batched**, never once per event over the wire.

### Every button names its event

**A call site that has to remember to log is a call site that forgets.** So the record is taken where
the press is, and naming it is not optional. `BareButton`
(`web/src/components/button.tsx`) is the only element that draws a `<button>` —
`react/forbid-elements` refuses one anywhere else in `web/` — and `Button`, `AsyncButton`,
`SubmitButton`, `ConfirmButton`, `ControlButton` and `ControlSegment` render through it. Every one
takes a **required** `usage: ControlUsage`, so a button with no event does not compile. **There is no
opt-out**: a Cancel is usage too, and an escape hatch is how the default drifts back to _not tracked_.

`ControlUsage` is one of two shapes, and the type keeps both of the helper's rules:

- **A `ui` event, as a string** — `usage="pr-description.expand"`. The press calls `logUsage` before the
  caller's own handler — except on an **`AsyncButton`**, which logs only once its act has resolved: a
  refused hand-off or a failed write changed nothing, and counting it would say the act happened. It
  logs at the place the press was made, taken before the act, so a person who moves on while the
  request is out does not file the act under the page they moved to. A `.view` is excluded, because [every `view` is emitted from the
  place](#the-helper) and a nav button logging one would double it.
- **`{ counted: event }`** — for a `record` event (`{ counted: 'plan.accept' }`), which its table
  already holds, and for a `.view` (`{ counted: 'goal.view' }`), which the place already emits. The
  press logs nothing; the button still _names_ what it does, so the reader of the source and the
  reader of the readings are looking at the same vocabulary. **It is only for a press that reaches what
  it names** — a handler that writes the record, or a move to the place. A draft step before a
  recorded save is a `ui` event of its own: a `counted` naming a write nobody makes is an opt-out
  spelled as a count.

**A press that changes nothing logs nothing.** A two-step `ConfirmButton` logs on the confirming
press, never the arming one — an arm that times out is not the act, and logging both counts one act
twice — and a segment or tab already selected logs nothing when pressed again. `BareButton`'s `logs`
is that seam, and it is set from state, never to silence a control that acts — a Send with nothing
typed, a filter or answer option already chosen, a why-mark with no reason behind it. A focus target
that only carries a tooltip is not a control at all, and is not drawn as one: the allowance timeline's lanes
are a focusable `<span role="img">`, not a button.

**Every way out of a `Modal` is its `closeUsage`** — the close button, Escape and a backdrop click —
and the panel and tab tables name each surface's subject once (`panelUsage`, `panelClose`, `tabUsage`
in `web/src/cockpit/usage.ts`), so a nav control's `view` and a panel's `close` cannot drift apart.

A handler that also calls `logUsage` for its own button's event is a double count. `logUsage` stays for what is not a button press — a `<select>` changing. A fold is a
button press: `FoldToggle` names `<subject>.expand` and `<subject>.close` itself
([cockpit](cockpit.md#the-fold)).

**A close is its own verb, never the other half of `expand`.** Shutting a panel or dismissing a
dialog is `<subject>.close`, so "how often is this opened and left without acting" is one `group by`
rather than a count folded into the opens — and a disclosure logs `expand` as it opens and `close` as it
folds, never `expand` both ways. **A pause is `stop` and its resume is `undo`**, on every
subject that has one — the fleet, a schedule, a Feature.

#### A control that is not a `<button>`

**A press is a press whatever element draws it.** A deep link into the operator's own Claude Code, an
outside page worn as a button, a node in the plan's map: each is pressed like a button, and is held to
the same rule through three more primitives in `button.tsx`:

- **`BareLink`** is the one `<a>` a person presses as a control, and **`LinkButton`** is it wearing the
  button's look. `DesktopLink` renders through them, and so does `ExtLink` given a `look` or `control`.
  Both take a required `usage: OpenUsage` — a `ui` event whose verb is `open`, never `{ counted }`,
  because **nothing in the harness records a page opened elsewhere**: the press is the only witness.
  The subject is the thing taken out, never the screen — "discuss" on a plan is `plan.open` on the
  sheet and on the inbox card alike, and the intake hold's is `intake.open`.
- **`SvgButton`** is a `<g role="button">` inside an `<svg>`, where a `<button>` cannot be drawn. It
  takes the press from the mouse and from Enter and Space, and logs `usage` on either. The plan map's
  nodes are `plan.expand`: a node opens its part, the same act as the part's row.

`no-restricted-syntax` makes skipping it a lint error in `web/`, each message pointing here:

- **`role="button"`** anywhere but `button.tsx`.
- **`onClick` on a plain element** — a `div`, `span`, `li`, `g`, `a` or any other lowercase tag. A
  handler that is not a control — a `stopPropagation`, a backdrop whose press is the modal's `dismiss` —
  says so in an `eslint-disable-next-line` beside it.
- **A `<details>`** — a fold drawn by hand, with no usage event at all. `Collapsible` or `FoldToggle`
  instead ([cockpit](cockpit.md#the-fold)).
- **A tag chosen at runtime** — `const Tag = onOpen ? 'button' : 'span'` drew a `<button>` the element
  rule could not see. The pull request marks render `BareButton` on that branch instead.
- **`buttonClass(`** outside `button.tsx`, `AsyncButton.tsx`, `ConfirmButton.tsx` and `DesktopLink.tsx`:
  anything else wearing the look is a control that logs nothing.

**A plain navigation link is not a control, and names no event.** `<Ref>`, `PrLink` and an unstyled
`ExtLink` move the place or open a reference in passing; the place already logs the `view` it reaches
([the helper](#the-helper)), so a count at the link is the second count that rule exists to prevent. A
press that moves the place — the pull request marks, a whole card that is the way into a page — names
`{ counted: '<subject>.view' }` where it is a button and nothing where it is not.

**A button that fits no cell grows the matrix** — a `ui` cell, by [Adding one is one
line](#adding-one-is-one-line). That is the cost of a typed vocabulary over a free-form name, taken
deliberately: every press lands in a `subject × verb` the readings can already group by.

### Adding one is one line

A new subject is a row in `VERBS_BY_SUBJECT` plus its label; a new verb on an existing subject is one
entry in that row. The copy registry (`src/usage/eventCopy.ts`) is a `Record` over the union, so a value with no label does not
compile — the `CAUSE_COPY` discipline. The digest section is keyed off the registry, so it is not edited: a `ui` event
added on Monday appears in the aggregate on Tuesday, with its label, once a call site logs it. A
`record` event needs its sweep as well, [and the digest carries only the first
half](#it-carries-the-ui-half-of-the-registry-by-declaration).

## Surface reach

The one signal genuinely absent from the tree: nothing records what an operator **looked at**.

It is cheap here only because the cockpit's place is already the address bar
(`web/src/cockpit/place.ts`, [cockpit](cockpit.md#the-address-bar)). A surface-reach row is a `Place`
transition — a value from a closed vocabulary the cockpit already owns — and never a URL, never a
title, never a ref. That is not a privacy nicety bolted on afterwards; it is what lets the aggregate
cross to the pool at all, and it is carried by the column's type rather than by a scrubbing pass.

Five columns and no more: the **subject** and the **verb** from
[the registry](#the-event-registry), the place key it was seen at, when, and whether the place was
reached by a link or by a direct address. A `view` row is a surface reached; every other verb is
something done there.

**The verb is a key and not a bit.** A bare "something was clicked" ranks a surface and answers
nothing about it: _did anyone amend a plan_ and _did anyone approve one_ are different questions with
different consequences, and on one boolean they are the same row.

**The fifth tells a surface nobody links to from one nobody follows a link to**: a quiet surface the
harness never routes to is a fact about its own navigation, not about the operator, and the two can
only be told apart if a visit records how it was arrived at.

A `go` inside the cockpit is `linked`; the first place of a session and every `popstate` are
`direct`. The back button is the browser's navigation rather than the product's, and counting it as a
link would report that the harness routes _to_ a surface it in fact only ever routes away from.

### Writing it

**The cockpit is the only writer, and it writes in batches.** One request per navigation, against a
harness the console already polls every couple of seconds, is a self-inflicted load with no reading
behind it. Transitions are coalesced in the client and flushed on a clock and on unload; a lost
flush costs a row and nothing else, which is the only reason coalescing is safe here. The unload flush
is a `pagehide` listener and a `keepalive` request — without the latter the last batch of every
session is lost, which is the batch that says what the operator was doing when they left.

**The batch is refused whole on a bad row, and `at` is not on the wire.** `POST /api/usage/events`
checks both keys against the registry _as a pair_ — `plan.defer` is two independently valid halves
and a combination that means nothing — because a server that quietly dropped a malformed row would
produce exactly the permanent silent zero this reading exists to make impossible. The refusal is a
returned value and a 400 ([http-api](http-api.md#request-validation)), and the client never sees it
because it never looks. The store stamps the batch as it lands, so a client clock cannot write the
future into a window fold and there is one fewer field for an identifier to hide in.

**A telemetry write must never be recorded as a fault, and never become one.** `logUsage` swallows its
own failures — the one place in the cockpit where a swallowed failure is correct, because the
alternative is a navigation that breaks over a metric. Everything behind the route is the harness's
own and routes through `errors.record` like anything else ([observability](observability.md)); what is
deliberately _not_ an error is the operator's browser failing to deliver a row.

## The digest section

`usage` — a further section on the daily digest ([pool](pool.md#the-digest-arm)), keyed
by **subject and verb**, carrying **counts and never percentages**, on the same UTC day bucket, with
the same partial-day marking and the same ninety-day retention. It is `byUsage` on
`PoolDigestDocument`, folded by `byUsage` in `src/pool/digestArm.ts`, named in `digestSections`
(`src/store/pool.ts`) so the mirror stores it; nothing sums it yet
([pool](pool.md#in-the-cockpit)).

**It carries no money, and that is not an omission.** What a person did has no dollar figure
anywhere in the harness, and deriving one here would be a new measurement invented for the pool
rather than a move of what exists — [the faults section](pool.md#the-faults-section)'s
argument, one section over. `costUsd` is null on every row and the companion draws no cost column at
all.

**It sums across projects, and needs no project argument.** `byCheck` takes one because a check name
is a provider's own; both halves of this key are enums the harness owns, so the comparability
`byCheck` has to be narrowed into is a property of this section's data. The refusal is stated rather
than parameterised.

**The registry's two axes are the digest's key, and that is why it is two axes.** Both are closed
vocabularies the harness itself owns, so two fleets on two providers produce comparable rows by
construction and nobody has to agree on anything — the standing rule for every section, cleared here
without an exception. The place key stays local: it is the cockpit's own layout, which a redesign
moves, and a cross-fleet series keyed on it would break at a release rather than at a change of
behaviour.

**"How many people" is a count of fleets, and a reader of the mirror gets it for nothing.** A fleet is an
engineer, so a fleet publishing a non-zero count for a key _is_ the evidence that that person did
that thing — and the number of fleets carrying a row for a key, against the number publishing at all
that day, is the reading. It needs no per-operator field, which is what
[the table](#the-table) refuses to have; it is the property that makes the refusal cost
nothing. **A count of events and a count of fleets are both shipped and are never confused**: one
operator amending forty plans and forty operators amending one each are the same event count and
opposite findings. A reader keeps the summed count and the number of fleets carrying the key apart,
reads the second against the fleets publishing at all in the window, and never sums the two together;
Insights' pool view is that reader ([insights](insights.md#what-are-people-using)).

### It carries the `ui` half of the registry, by declaration

The rows come from `surface_reach`, which is the one table in the tree that stamps **one act at a
time**. That is exactly [the `ui` half](#each-event-declares-where-it-is-seen) of the registry, and
the boundary is the registry's rather than a line drawn here: `EVENT_SOURCE` already declares which
events a call site witnesses and which a table holds.

A `record` event is **absent by declaration and never by omission**, which is the distinction that
matters. Its records do not map onto `subject.verb` one-to-one — the validation _bench_ and one
validation _check_ are both `validation` settled by a person — and several acts the registry marks
`record` are kept without a stamp for the act itself, so a daily fold of them would ship a handful of
honest keys beside a dozen permanent silent zeros.

**Nothing is withheld for policy, which is the rule that actually binds.** There is no per-section
opt-out and no field a fleet may drop: every fleet in the pool publishes the same key space, so a
zero is a real zero and a sum across nine fleets is a sum of nine. What is out of the key space is
out of it identically for everybody, and the registry says which and why. A `record` event joins on
the day its table can answer per day.

## Who decided

A standing rule, and a digest section of its own. Wherever the harness lets a person decide something
themselves or take what an agent decided, **whose answer stood is recorded, both ways, and it reaches
the pool**. How often an agent's answer is the one that stands is the measure of whether it is good
enough, and it is only a reading once many fleets have made the choice — which is what the pool is.

**It is not the registry, and it cannot be.** The registry counts what a _person_ did, and half of
every row here is an agent's answer that nobody overrode. So it is `byChoice` on `PoolDigestDocument`,
keyed `<choice>/<side>` where the side is `person` or `agent`, folded by `choiceSightings`
(`src/insights/choiceInsights.ts`) from records the harness already keeps, and mirrored and summed like
`byUsage`. Same shape as every other section: a day, a key from a closed vocabulary, a
count — no refs, no text, no identity.

- **Both sides, or neither.** A count of one side with no count of the other is a number with no
  denominator, and it sums across fleets into something that looks like a trend.
- **Swept from the record, never logged at a control.** Every choice below already writes who
  answered; a sweep picks up a second route to the same decision for free.
- **A new key decision is a new `DecisionChoice`**, in the change that adds the decision: its copy in
  `CHOICE_COPY`, its sweep in `SWEEPS` (both `Record`s over the union, so a choice with neither does
  not compile), the lists that sweep reads on `ChoiceInput`, and the reads that fill them in
  `byChoice` (`src/pool/digestArm.ts`).

| Choice               | A person's answer stood                           | An agent's answer stood                                  |
| -------------------- | ------------------------------------------------- | -------------------------------------------------------- |
| `pr-description`     | a part's description written by a person          | the agent's draft taken for a part nobody described      |
| `plan`               | a plan sent back or closed                        | a plan approved as the planner drew it                   |
| `validation-check`   | a pass or fail with `resultBy = 'operator'`       | a pass or fail by `agent`, `desktop`, `spec` or `script` |
| `goal-verdict`       | a conclusion, delivery or shortfall by `operator` | the same, by the assessor or an agent                    |
| `watch-check`        | a live watch `authored = 'operator'`              | a live watch the plan declared                           |
| `state-query`        | a query `authored = 'operator'`                   | a plan's or agent's query with an approval somewhere     |
| `story-order`        | a proposed order declined                         | a proposed order accepted                                |
| `recommended-answer` | a card answered other than it recommended         | a card's recommended answer taken                        |

**What it cannot see, stated rather than hidden.** A card dismissed rather than answered stamps no time, so it counts on neither side; the cards are read through `listAnsweredEscalationsSince`, never the all-time list. A goal verdict and a check reading are one row
each, overwritten, so a verdict a person later replaced counts once, as theirs. A declined watch or
query is deleted, so it counts on neither side — only what a person ended up standing behind does.
A pooled document may carry a key this build does not know, and `choiceLabel` passes an unknown key
through as written.

`pr-description.create` and `pr-description.accept` are in the registry for the press's reach, and are
not how the pool counts the choice.

## The table

`src/store/surfaceReach.ts`, built to `src/store/mcpCalls.ts`' three properties, none of them
optional:

1. **Nothing gates on it.** No dispatch rule, desk or tool reads this store. The only reader is the
   digest's fold. That is what makes recording safe to do on the path it observes.
2. **The write is called for its effect and its return is discarded.** A telemetry write that can
   turn a working navigation into a failed one is worse than no telemetry.
3. **Retention is stated and bounded** — ninety days, matching the digest's, dropped from the back.
   An unbounded table on a deployment that has been running for two years is a slow reading nobody
   sees coming.

Being a new table exempts it from `ColumnMigrations` **once**. A column added to it later needs an
additive `ALTER TABLE` like every other, and the rule that a table being new once does not keep it
exempt is stated at [store](store.md#migrations) and applies here in full.

**There is no identity column, and adding one is refused.** A fleet is an engineer
([pool](pool.md)), so the fleet id already carries whose behaviour a row describes, and
a second identifier inside the row would buy nothing while turning every row into something the
digest would then have to withhold. The digest cannot withhold: an optional field makes every
aggregate silently unreliable, which is why nothing in a digest may be withheld in the first place.
The constraint that keeps this shippable is that there is no per-operator field to leave out.

## Pool membership is the consent

**Joining the pool is the opt-in, and there is no second one.** A fleet that publishes a digest
publishes this section of it; a fleet that wants none of it does not join. A per-section opt-out is
refused for the reason the digest refuses every other one — a section some fleets withhold produces a
company-wide reading that is quietly a reading of the fleets that did not withhold it, drawn as if it
were everyone's, with nothing red.

What makes that a defensible position rather than a convenient one is
[what a row contains](#the-table): closed-vocabulary keys, counts, days. No titles, no refs,
no prose, no repository names, no operator identity. A digest row is _a day, a key from an enum the harness owns, and a number_.

## What this is not

**Not a productivity measure.** Nothing here counts what a person got done, ranks fleets by activity,
or produces a number a manager could hold an engineer to. What a person did is evidence about the
**harness**: a control nobody presses is a control nobody needs.

**Not something a rule may read.** No dispatch rule, desk, ranking or prompt reads any of this. The
moment a rule gates on a usage count, the measurement changes the behaviour it measures and the
reading stops being about anything. This is the same fence [pool](pool.md) puts around
everything arriving from the pool, held for the same reason, and it is the one line here whose breach
would be visible in no panel at all.

**Not a session recorder.** No keystrokes, no scroll, no pointer, no free text, no screenshots, and
no per-goal or per-ticket rows. A subject, a verb, a place key and how it was reached.

**Not a replacement for asking.** Three operators is a sample of three, and the reading says what
happened rather than why. It narrows where to ask; it does not answer.

## Where it sits

- **The route** — `POST /api/usage/events` (`src/server/routes/usage.ts`), registered in
  `src/server/app.ts`'s `ROUTE_MODULES` and wrapped in `checked`
  ([http-api](http-api.md#request-validation)).
- **The store** — `src/store/surfaceReach.ts`, a `StoreContext` module reached as
  `store.surfaceReach` ([store](store.md#shape)); the route prunes past ninety days on each batch.
- **The digest** — `byUsage` and `byChoice` in `src/pool/digestArm.ts`, `digestSections` in
  `src/store/pool.ts`, `poolUsageLabel` in `src/pool/aggregate.ts`, and the
  companion's `SECTIONS` entry in `src/pool/markdown.ts`. Nothing is wired into
  `src/system/system.ts`: `PoolDesk` derives the whole document on its clock and the sections ride it.
  No cockpit page draws either section ([pool](pool.md#in-the-cockpit)).
