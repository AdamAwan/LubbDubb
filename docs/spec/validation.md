---
summary: 'Check sets and how they are written, accepted and run: the test plan, proof, the bench, the hand-over, the desktop channel and local validation'
area: core
owns:
  - src/validation/**
  - src/types/validation.ts
  - src/store/validation.ts
  - src/store/schema/validation.ts
  - src/store/localValidations.ts
  - src/store/schema/localValidations.ts
  - src/server/routes/validation.ts
  - src/server/routes/localValidation.ts
  - src/mcp/tools/{validationAmend,validationPlan,validationReport,localValidationPlan,localValidationReport,localRunRead}.ts
  - src/dispatcher/rules/{validateCheck,validationFailed,validationPlan,validationPlanApproval,localValidation,localValidationFix}.ts
---

# Validation

`src/validation/`. **Always on** — there is no switch on the subsystem. It spends no agent and gates
nothing, so a switch would buy a branch at every call site and nothing to weigh. A config file still
setting `validation.enabled` boots, and nothing reads it ([configuration](configuration.md#old-keys)).
What _is_ behind a flag is the half that **writes**: whether
the fleet authors a check set for a goal it has delivered and puts it to an operator to accept.
→ [The authoring gate](#the-authoring-gate)

A plan says what is wrong, what will be done, and what makes each part done. It does not say **how
anyone checks the goal was met**. `verification` — one optional narrative field, "how anyone will
know the whole thing worked" ([planning](planning.md)) — is read once while deciding whether to approve,
and nothing ever runs it. This is that field's executable form: an ordered set of **checks**, each a
**test plan** — a sequence of steps, each step assigned to a person or to the fleet — that ends in a
reading somebody records.

**The check set is written after the work is delivered, not at plan time.** The plan carries an
**intent hint** and nothing executable; the check set is authored by a validation planner dispatched
once the assessor says `delivered`. → [When the check set is written](#when-the-check-set-is-written)

## Invariants

- **A check's letter is assigned at ingestion, stored, and never reused or reassigned** — a positional letter silently misaddresses a check named in yesterday's note. → [§](#the-letter-is-assigned-never-positional) · `test/validation.test.ts`
- **A step the fleet cannot carry comes back to a person naming the block that would have carried it, and with nothing declared every step is a person's** — a step wrongly given to the fleet is dispatched, held, and blocking nothing. → [§](#who-carries-a-step) · `test/validationSteps.test.ts`
- **`fleetCanStart` is three-valued, and `null` (no steps) is never folded into `false` (a person's first step)** or every prose check stops being dispatchable. → [§](#who-carries-a-step) · `test/validationSteps.test.ts`
- **A check that declares `proof` is refused a pass that names no capture, on the tool channel and in the run alike** — a rule on one channel is one the operator's own Claude walks around. → [§](#a-check-that-declares-it-is-refused-a-pass-without-a-capture) · `test/validationProof.test.ts`
- **A failed check is never recorded as a shortfall; its diagnosis dispatch clears no verdict and the goal stays delivered and parked** — a shortfall clears the delivery, un-parking the goal and deleting the rows the reading was reported into. → [§](#when-a-check-fails) · `test/validationFailed.test.ts`
- **The agent sent to diagnose a failed check cannot record a reading on it** — refused structurally by the tool, since the reading belongs to whoever took it. → [§](#when-a-check-fails) · `test/validationFailed.test.ts`
- **`deferred` and `unrun` count as not clear; only `passed` and `waived` clear a goal** so deferral can never be the quiet exit to a clear goal. → [§](#deferral-and-waiving) · `test/validationFlag.test.ts`
- **A flagged goal blocks nothing** — no dispatch held, no merge gated, `conclude_work` untouched. → [§](#where-it-lands) · `test/validationFlag.test.ts`
- **On a flagged goal, marking a close-out done, closing the ticket from it, and ending the run each refuse without a note** — there must be no way out that costs nothing to say. → [§](#where-it-lands) · `test/validationFlag.test.ts`
- **Handing a settled check to the fleet is refused with a 400 pointing at `reset`** rather than accepted and never run, which would also let an agent overwrite a person's reading. → [§](#routes) · `test/validationFleet.test.ts`
- **A check-set record that kept the planner's `note` but lost its stamps — an operator's reject — reads as not accepted.** → [§](#a-sent-back-check-set-is-not-accepted) · `test/validationPlanApproval.test.ts`
- **`validationRunStale` is the one staleness predicate — asked by the rule, by `local_validation_report` and by the desk's sweep — and a moved commit, or one never recorded, is a different environment.** A report accepted against a checkout that has moved is a reading of code nobody asked about. → [§](#the-pin) · `test/localValidation.test.ts`
- **The rule never dispatches against an environment the pin no longer holds, and one agent per row is the store's `WHERE status = 'pending'` flip.** It fires on `starting` as well as `running`, and on nothing stopped, swapped, restarted or refreshed. → [§](#the-dispatch--rule-local-validation) · `test/localValidation.test.ts`
- **A failed local validation writes the row and never a shortfall or a delivery.** A shortfall clears the delivery that parks the goal, handing delivered work back to the fleet on the strength of an exploratory run. → [§](#when-it-fails) · `test/localValidation.test.ts`
- **One fix per reading, latched on `fix_task_id`, and none for a validation run from the integration branch.** A crashed fix is not retried behind the operator, and there is no goal branch to put one on. → [§](#when-it-fails) · `test/localValidation.test.ts`
- **A `failed` report with no findings is refused and pointed at `blocked`.** A fix agent cannot act on a verdict with nothing in it. → [§](#the-three-tools) · `test/localValidation.test.ts`
- **Which validation a report is about comes off the dispatch origin: `localValidationOriginParts` parses `:validate-local:` alone.** The fix agent is refused a reading by the parse, not by a sentence in a prompt. → [§](#the-three-tools) · `test/localValidation.test.ts`
- **The agent owns the running environment's state and none of its code.** It may change flags, configuration and data by any means the project offers, and reports every change; the checkout stays read-only and the session stays the operator's. → [§](#setting-the-environment-up) · `test/localValidation.test.ts`
- **A browser that will not start is `blocked`, never `failed`, and the prompt offers a configured browser as a claim to check.** A `failed` dispatches a fix for a defect that is not in the goal. → [§](#the-browser) · `test/localValidation.test.ts`
- **Only an automatic validation may report `skipped`.** A person who pressed the button asked for the run. → [§](#nothing-to-see) · `test/localValidationAuto.test.ts`
- **The automatic press never takes an environment it did not start, and presses each goal commit once.** It acts only when nothing is live or the live run is the settled run of its own last press, and skips a goal whose latest row is on the commit it would run — whatever that row's status, so a run the operator called off stays called off. → [§](#the-automatic-press) · `test/localValidationAuto.test.ts`
- **The swap and refresh consents are given before the runner is called, with the route's 409 as the backstop.** Once `start` is reached the previous environment is already coming down. → [§](#the-press) · `test/localValidation.test.ts`
- **`tasks.mcp_servers` is in the `tasks` table's `CREATE TABLE`, and a launch's servers are read off the task row rather than re-derived at spawn.** Without it every resumed validation comes back without its browser. → [§](#what-a-local-row-stores) · _no test_
- **The screenshot route refuses a name that is a path before the join, and re-confines the join after.** The directory comes from the stored row and the name from the request. → [§](#local-validation-in-the-cockpit) · `test/localValidation.test.ts`

## What it is not

Stated first, because each boundary is a thing the harness already does and would otherwise be
re-litigated:

| Not                  | Because                                                                                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A test suite         | `npm run check` runs on every branch. This is the layer above: checks needing a running harness, a real environment, a browser, or a person.                                                                                                                                                         |
| Acceptance criteria  | Those are per **part**, ticked by a reviewer reading a diff ([planning](planning.md)). A check is executed against the delivered goal.                                                                                                                                                               |
| CI                   | Nothing here gates a merge, and **no result is ever inferred from a build**.                                                                                                                                                                                                                         |
| A credential store   | `validationRoot` holds fixtures and reference material. Which account a check needs is a line in its `do`; the account stays where it is.                                                                                                                                                            |
| A blocker            | Nothing a check says holds a dispatch, a merge, a conclusion or a close. It changes what closing a goal _looks like_, and nothing else.                                                                                                                                                              |
| A run somewhere real | A check is a procedure and a reading. Assembling checks against an environment the work has **arrived** in, running the project's own specs against them and reading the result is [remote-validation](remote-validation.md), which writes its readings onto these rows and authors none of its own. |

## The bar

**A check is something that can only be found out by running the delivered goal.** Whatever the diff,
the test suite, the type checker or a green build settles is settled already — on every branch, before
anybody opens the sheet — so "the unit tests pass", "CI is green" or "the new module is wired into the
composition root" sends a person out to redo work that is done. Per-part `acceptance` is where a claim
a reviewer ticks off from the diff belongs ([planning](planning.md)); a check is executed against the
goal.

The same bar holds for a goal's proof plan items ([post-merge](post-merge.md#the-proof-plan)), whether or
not the project supplies a proof plan skill: rerunning the project's test suite, or a test the pull
request adds, is not a proof item, because the pull request's build runs it on every push and a new
test is a part's `acceptance`, checked in review. A `local` item that only reruns tests takes the
machine's one local environment ([local-queue](local-queue.md)) to show what the build already showed.
A plan left with no `local` item says so in its `doneWhen` rather than inventing one. The supervisor is
told this in its prompt (`proof_plan_write` and step 8); nothing in `proofPlanProblems` reads an item's
`how` for it, because whether an item only reruns tests is the planner's judgement.

The cost is not the wasted trip. The sheet is read as the list of things somebody still has to do, so
filler crowds out the one check that genuinely had to be carried out by hand, and an operator who
finds the first three trivial does not read the fourth. That is the same silence the rest of this
document is built against: the rows render, the counts are right, and the goal closes on a reading
nobody took.

What clears the bar is what a running system, a real environment or somebody's eyes answers and
nothing else does — _somebody's_, not necessarily a person's trip: where the deployment drives a
browser, the fleet makes the trip and a person judges what came back
([Who carries a step](#who-carries-a-step)):

- the built thing driven end to end somewhere real, and watched;
- the state it left behind — database rows, what a migration did to a database that existed _before_
  the change, files on disk, refs in a repository, a queued job;
- the logs, the error records and the metrics, for what is in them and what is not;
- a screen: what renders against real data, what survives a reload, where the back button goes;
- conditions no test stages — a restart mid-run, two at once, a slow or missing dependency, a real
  credential, real volume;
- the judgement call, where the answer is somebody's reading of the wording or of whether a number is
  believable beside the source it came from.

**Declaring no checks is a legitimate answer**, and the right one for a goal with nothing to run: a
refactor whose whole claim is that behaviour did not change has nothing left once the suite is green.
Its per-goal reading is null — nothing was declared — which is a third fact and not a synonym for
clear ([The flag](#the-flag)). Nothing counts checks and nothing rewards a longer list.

### One run is one check

Those six are ways of looking, not six checks. Everything a **single run of the delivered goal**
settles belongs to the one check that performs it — the screen it drew, the rows it wrote, the line in
the log, the file it left behind — and `expect` carries the list. "The new page renders" and "the row
is written" are one check, because the setup is the expensive part of both: split, it is written twice
and **performed** twice, to look at one run from two angles. A second check earns its place only when
the second look needs a genuinely different run: another environment, a fresh database, a restart, a
second person.

This is the same cost the bar is about, arriving by a different route. A check that fails the bar
wastes a trip; a journey cut into six checks wastes five setups and reads, on the sheet, as six
obligations — and the sheet is read as the list of what somebody still has to do. So most goals get
one check, two is ordinary, and three wants a reason.

### A precondition is not an ask

**What a check needs in order to be runnable is stated in its `do`, in the words that let the reader
go and get it** — "you need read access to the staging database (connection string in the team
vault)". It is read by the person running the check, at the moment they need it.

The alternative is what a resource declared `provided: false` does: it files a `human_tasks` row
([Resources](#resources)), which is a different person, a different queue and a different day. That is
right for a **file** somebody has to produce and hand over, and wrong for everything else — a login,
an environment, an account, a flag someone has to turn on. Filed as asks, a delivered goal opens by
asking four people for four things before anybody has looked at it, and none of those rows can be
settled by putting anything in the goal's validation directory, which is what the ask tells its reader
to do.

**Nothing enforces any of the three.** They are stated where the writing happens — the `issue-plan`
and `issue-replan` prompts, and the `validation_amend` tool's description — and not in
`ValidationSchema`, because a schema that recognised a test-suite check by its words would refuse the
legitimate one that runs a suite _inside a fixture repository_ — the shape of the example in
[The document block](#the-document-block). A grouping rule is less parseable still: no schema can see
that two checks share a setup. The bar is about what is worth writing, and worth is not a thing zod can
parse. The one half the harness does enforce is the one it can name: an `access` resource files no ask,
whatever `provided` says.

## When the check set is written

**Not at plan time.** A planner writes against code that does not exist yet, so every check it writes
is a guess about a screen, a command or a table that the second part may move.
[Amendment](#amendment) is the apparatus that survives such a guess — rewordings, withdrawn readings,
the band, a line on the close-out and a note on the ticket — and it is needed only where a check set
arrives before the code is settled.

So it arrives late. **The check set is authored once, by the assessor, in the turn it answers
`delivered`** — against merged code, with every part settled and every pull request closed. What the
planner contributes is a **hint**: prose saying what it thinks needs checking and
why, carried on the plan document, read by an operator at the approval gate and handed to the
validation planner as input. It is not executable, it declares no checks, and nothing runs it.

|            | **The hint** (plan time)                | **The check set** (after `delivered`)      |
| ---------- | --------------------------------------- | ------------------------------------------ |
| Written by | The planner, in the plan document       | The validation planner, its own dispatch   |
| Against    | Code that does not exist yet            | Merged code                                |
| Shape      | Prose intent                            | Test plans — ordered, assigned, executable |
| Read by    | An operator deciding whether to approve | The validation planner, then the bench     |
| Binds      | Nothing                                 | The sheet, once an operator accepts it     |

### One agent, two outputs

The assessor and a validation planner would be two dispatches asking one question of one checkout:
both code agents in a read-only checkout of the default branch, both firing on a goal with nothing in
flight, the second one's trigger the first having written `delivered`. So the assessor writes both:
the verdict, and — on `delivered` — the check set.

**The order is the whole of the safety, and it is stated to the agent as such.** The verdict is cast
first, with `assess_issue`; `validation_plan` comes after it. That makes every way the turn can end
survivable:

| The turn ends                     | What stands                 | What happens next                                                                          |
| --------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| Before the verdict                | Nothing decided             | The goal comes back round to an assessor, on the attempt cap it has always had — unchanged |
| After the verdict, before the set | Goal parked, check set owed | Rule `validation-plan` fires on the next pulse, exactly as it always did                   |
| After both                        | Parked and authored         | Nothing further; `validation-plan` sees an authored set and stands down                    |

**A third output.** After `validation_plan`, the assessor writes the goal's post-deploy watch with
`watch_plan`, on the same ordering argument and with its own catch-up rule, `watch-plan`, ranked
directly below `validation-plan`. Its machinery mirrors the six pieces below one for one —
`watchAuthoringIssue` (`src/validation/watchAuthoring.ts`), rule `watch-plan`, the origin
`issue:<n>:watch-plan`, the `watch-plan` prompt, the `watch_plan` tool and the `watch_plans` row —
and so do its send-back and its arrival deferral, which holds an arrival unstamped the way
`sheetableArrivals` does, keyed on the goal's own record before the staleness cut. One thing differs:
the watch's row is written _owed_ by the `delivered` verdict, so a missing row means never asked
rather than owed. → [post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks)

So **rule `validation-plan`** is the catch-up rather than the ordinary path. Without it the set would
sit the check set behind a turn that has to reach its end, which is the one thing a crashed,
killed or capped agent cannot promise. It costs nothing when the fold works: its gate is already
_parked, has a plan, not authored_, and an authored set answers it.

**On `more_work` the assessor writes nothing.** The goal goes back to the fleet, more pull requests
land, and the code any check would have been written against moves underneath it — which is the
argument for late authoring, enforced one layer lower: `validation_plan`
refuses a goal with **no standing delivery**, so an assessor cannot author a set it has not just
delivered, and the ordering above is a fence rather than an instruction.

The machinery is six pieces and each one is named here so a later change cannot quietly drop one:
`checkSetAuthoringIssue` (`src/validation/authoring.ts`), which declares in **one place** which two
dispatches may speak for a check set; rule `validation-plan`
(`src/dispatcher/rules/validationPlan.ts`, a `DISPATCH_PIPELINE` entry registered in `STAGES`); the
origin `issue:<n>:validate-plan` classified in `src/issueOrigins.ts`; the `validation-plan` prompt;
the `validation_plan` tool; and the `validation_plans` row that records the answer. The rule
dispatches a **code** agent into a read-only checkout of the default branch — the delivered state is
what a check is written against — and it is gated on three things: the goal is parked as delivered, it
has a plan, and its check set has not been authored. It ranks directly above `validate-check`, on that
rule's own argument one step earlier: it produces the input every other validation rule reads, and
validation blocks nothing, so it sits below every rule that makes product work.

**What the assessor is handed is appended, never interpolated**, and it is the pair of gates
`validation-plan` carries: `assessAuthoringNote` and `authoringBriefing` are added to the rendered
`issue-assess` prompt only for a goal that **has a plan** and **has no check set**, so the prompt never
asks for something the tool would refuse. `loadPromptTemplates` rejects only _unknown_ placeholders, so
an interpolated `{token}` would be dropped silently by exactly the deployments that customised most —
and because an override carries its own body regardless, **`assess_issue`'s own answer repeats the
ask** on a `delivered` verdict that leaves a set owed. An agent hears it either way.

**A goal already carrying checks is left alone, whoever wrote them.** A plan document may have
ingested a set an operator may be halfway through, and a validation planner speaks for
the whole set — dispatching one over those rows would supersede work in progress. So the rule's gate
is _authored **or** already has live checks_, and only the first is a stamp. A set an operator sent back
is the one exception, and it is read off the record rather than the rows —
[When an operator sends a check set back](#when-an-operator-sends-a-check-set-back).

**Why on `delivered` and not at the last merged pull request.** "No open PR" is the assessor's own
trigger, and the assessor may answer `more_work` — which sends the goal back round, lands more pull
requests, and moves the code the check set was just written against. `delivered` is the first moment
nothing further is coming, which is why the set is written on that verdict and by the agent that casts
it. → [issue-pickup](issue-pickup.md)

**Sheet assembly waits for it, and for the accept.** What it reads is `checkSetReleased`
rather than the authoring stamp ([The check set is proposed before it is work](#the-check-set-is-proposed-before-it-is-work));
everything below holds unchanged, with "authored" standing for "authored and accepted". An arrival assembles a sheet from the check set
([remote-validation](remote-validation.md)), and a deployment fast enough to arrive before the validation planner
has finished would assemble one with no `check` rows on it — an operator meeting a bench that offers
only the watch-derived rows, which reads as a misconfiguration and is not one. It is the same shape as
a null `area`, one subsystem over, and the same remedy: the gate is explicit rather than a race
nobody lost yet. `sheetableArrivals` defers such an arrival unstamped, and **cuts the staleness guard
first** — which is the half the implementation forced. Authoring routinely takes longer than the two
probe intervals that guard allows, so an arrival held for the planner and then aged out would lose
its sheet for good; cutting staleness first means the arrivals that would flood in on the pulse an
operator turns this on are stamped and not assembled before authoring is consulted at all, and only
an arrival that entered fresh waits — for as long as the planner takes.
→ [remote-validation](remote-validation.md#when-a-sheet-is-assembled-and-what-runs-without-asking)

**The hint is an input, and departures are stated.** A validation planner that does not read the hint
makes it theatre, and the operator who read it at the approval gate learned nothing. So it is appended
to the validation-planning prompt, and the planner says where it went a different way and why. An
operator who approved a goal on the strength of an intent is entitled to see what became of it.

**An input is not an instruction, and the briefing says so in as many words.** The failure in the
other direction is quieter and costs more: a planner that reads the hint as the set it is to write
transcribes it into checks, and the set is then authored by the one agent in the sequence that could
see least — the hint was written against a repository from before any of this existed, by an agent
that could not know what shipped, what the parts turned into, or what the merged code now makes worth
running. The authoring agent is standing in that code. So `authoringBriefing` asks it to check what
the hint names where the delivered code says it still matters, to drop what the code no longer does or
the permanent suite now settles, and to add what the hint could not have known to ask for — and to
put every one of those departures in its `note`. What is refused is departing **silently**, never
departing.

**Declaring no checks stays a legitimate answer, and it carries a reason.** A goal whose permanent
suite coverage already settles the question gets an empty check set — which is correct, and
indistinguishable from a validation planner that did nothing. The per-goal reading is null, "a third
fact and not a synonym for clear" ([The flag](#the-flag)), and the validation planner's note is what
tells the difference: _considered; area `Checkout Tests` now asserts the confirmation step and nothing
else needs a run_. Null with no account of itself is the failure this document keeps meeting.

Both are refusals rather than conventions: `validation_plan` requires `note` on every call, and
requires `emptyReason` on a call declaring no checks. A refused call authors nothing — the stamp is
not written, so the sheet keeps waiting rather than assembling off a set nobody wrote.

### How the note and the `expect` are written

Everything else on the approval card is structure the harness assembled: the rows, the steps, who each
step falls to, the flags. The planner's `note` and each check's `expect` are the two things on it that
stay an agent's own words — and left alone they arrive as one dense paragraph each, a full screen of
prose above rows that exist precisely because prose could not be compared. An operator reads them while
deciding whether to release the set, standing at a card rather than sitting with a document, so a
paragraph is read by skimming and a set gets accepted on a second half nobody took in.

So both are asked for as **grouped bullets**: one fact per bullet, short bold headings where there is
more than a handful, plain sentences, and the numbers and log lines in the bullets rather than around
them — they are what the check is falsifiable on. For a `note`, the first group is where the set came
from and what was deliberately left out of it is its own group; anything an operator has to weigh
before accepting goes last, under its own heading. The ask is `WRITING_NOTE` in
`src/validation/authoring.ts`, **appended** to the rendered prompt for the reason everything an agent
must read is ([execution](execution.md)), so it reaches the `validation-plan` template and the
`issue-assess` fold alike; `expect`'s own `describe` in `src/validation/checkDocument.ts` says the
same thing on the tool schema, for an agent that reads the shape rather than the prompt.

**It is a request about form and binds nothing.** No refusal enforces it — a planner that writes a
paragraph is not refused, and nothing reformats what arrives. What makes the request worth making is
the other half: `CheckSetAsk` draws both fields through `renderMarkdown` rather than as raw strings.
Drawn as a string, an agent that took the ask writes markers an operator reads literally, which is
worse than the prose it replaced. The two halves ship together or neither does.

### The authoring gate

`validation.checkSets` — a boolean, **off by default** — is the one switch in this document.
It gates **authoring and nothing else**: whether a delivered goal grows a check set the fleet wrote,
and whether that set is put to an operator. Everything that _reads_ a set is outside it, which is what
makes leaving it off safe.

Off, three things do not happen and nothing else changes:

| On the flag                                              | Off the flag (unchanged)                                       |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| Rule `validation-plan` dispatches a planner              | The bench, and every check already on it                       |
| Rule `validation-plan-approval` proposes an authored set | The hand-over, and rule `validate-check` running one           |
| The assessor's `issue-assess` fold asking for a set      | `validation_amend`, correcting a check that exists             |
| `validation_plan`, which refuses with the flag named     | The desktop channel, a claim, a reading, a sheet               |
| `assess_issue`'s own answer asking for the set           | A **plan-time** set a plan document declared, ingested as ever |

The last column is the point. The flag withholds no reading and deletes no row: a goal that already
has a set keeps it, an operator who hands a check to the fleet still gets an agent on it, and a plan
document's own `validation` block is ingested exactly as it always was
([the check set](#the-check-set)). Turning the flag off on a running deployment stops the fleet
_proposing_ and stops nothing else.

**The tool is fenced as well as the rules.** With the flag off no prompt asks for a set, but
`validation_plan` stays in the assessor's `tools/list` — so it refuses, naming the flag, rather than
writing a set that rule `validation-plan-approval` is not there to put to anybody. A set written and
never proposed is inert with nothing red, which is the failure this document is built against; and
`assess_issue`'s own answer, the fold an override cannot drop
([dispatch](dispatch.md#issue-assess--the-assessor)), falls silent for the same reason.

**A set authored before the flag went off is proposed by nobody.** Its rows are still there and
`released_at` is still null, so nothing reads it as work — and turning the flag back on puts it up on
the next pulse, which is the behaviour a flag somebody is fiddling with should have.

Why a flag at all, on a feature that gates nothing: the set is the first thing in the harness an
operator is asked to _accept_ without a way to say "not for this goal" — reject sends it back to be
rewritten rather than declining it — and until that shape is settled, a deployment should be able to
run every other part of validation without meeting the card.

### The check set is proposed before it is work

**A set is released the moment it is authored.** The `validation_plan` tool calls
`releaseValidationPlan` straight after `recordValidationAuthoring`, so nobody is asked to OK the set —
the card ("Use these checks") added nothing an operator acted on. Rule `validation-plan-approval`
therefore fires only for a set that is authored and still unreleased by some other path, and the
machinery below stands for that and for a reject on a standing card. Rows can still be declined one by
one at the bench.

What the gate is for: a check set is a claim about what running the delivered goal would settle —
written by an agent, against code an operator has not read since they approved the plan — and the
person who read the hint at the plan's approval gate is the one entitled to say whether the set that
came back from it is the right one. Where an authored set is put to them as a proposal, nothing in the
harness reads it as work until they answer.

The machinery is the plan gate's, one subsystem over: rule `validation-plan-approval`
(`src/dispatcher/rules/validationPlanApproval.ts`, a `DISPATCH_PIPELINE` entry registered in `STAGES`)
emits `propose_validation_plan`; the executor raises an `approve_change` escalation and a proposal of
kind `validation_plan` on ref `issue:<n>:validate-plan` — the planner's own dispatch origin, because
`issue:<n>:plan` is the code plan's and two proposals on one ref would hold each other; `ProposalDesk.accept`
→ `ActionExecutor.runAuthorized` → `releaseValidationPlan` writes `validation_plans.released_at`,
audited under `human:<proposal id>`. It ranks directly below `validation-plan`, which produces its
input, and directly above `validate-check`, which reads what it releases.

**`released_at` is the gate, and `authored_at` stays what it always was.** Authoring is still the
stamp that says a planner ran and a set exists; the release is the stamp that says somebody agreed to
it. Keeping them apart is what lets a rejected set be re-authored without pretending the first one
never happened, and what lets the cockpit tell _not written yet_ from _written and waiting on you_ —
two different things to meet on a goal page, and only one of them is yours to act on.

**What the gate holds:**

| Holds                                                                                                                                                                                                | Does not hold                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| The press — `RemoteRunDesk` refuses `409` on a set authored and not released; the page is drawn once the set is authored, so the OK can accept it ([remote-validation](remote-validation.md#the-ok)) | Authoring. The planner still runs on `delivered` and still writes the set                                       |
| Rule `validate-check` — a check handed to the fleet on an unreleased set dispatches nothing                                                                                                          | An operator's own reading. The rows draw on the goal page, marked as proposed, and a person may run one by hand |
| The `validate` bench row — `ValidationReadyDesk` files none on an unreleased set, and retracts a standing one ([below](#saying-so-on-the-bench))                                                     |                                                                                                                 |

**A set no press ever released reads as released.** `checkSetReleased` (`src/validation/planApproval.ts`)
answers on the stamp only where the validation planner wrote one: a goal carrying checks a plan document
ingested, or a record holding nothing but a `hint`, is a set an operator may be halfway through and no
gate of theirs ever stood in front of. Folding those into "not accepted" would stop every sheet and
every dispatch on every goal planned before this existed, with nothing red — which is also why the
column's arrival carries a backfill ([store](store.md#when-a-null-means-something)).

**An empty set is proposed as readily as a full one.** A planner declaring nothing worth running is
exactly the verdict a second pair of eyes is for, and the alternative is worse than redundant: an
unreleased set is a sheet that waits, so a set nobody is asked about is a goal whose arrivals defer for
ever. The ask carries `emptyReason` as its whole body.

**The ask is drawn as structure, never as prose.** The set rides on the action as one entry per check
— its journey, who carries each step, the planner's nomination, and whether it reads the store — and
the cockpit draws rows from that (`CheckSetAsk`, `web/src/components/CheckSetAsk.tsx`). As markdown a
set of any size reads as one column of text: no way to compare two checks, find the one a person has
to carry, or see which one reads the store. A verdict is being asked for on
the **set**, so the set has to be scannable. What rides on the action is also what is drawn, for
`planCaveats`' reason one subsystem over: an amendment landing between the ask and the answer must not
change what the operator is agreeing to.

**A release authorizes no query.** A check carrying a `state` step reads the deployed store with
agent-authored SQL, and that consent is keyed on `(query digest, environment)` and answered on its own
dry run ([remote-validation](remote-validation.md#a-query-is-approved-by-a-person-before-it-is-ever-run)). Folding
it into this accept would spend a per-place consent on a per-goal press — the same query arriving
pre-approved against production because somebody accepted a plan. So the ask **names** the checks that
carry one and says the accept does not cover them; leaving them off the card is the other failure, where
an operator accepts four checks and meets a `blocked` row they thought they had cleared.

### Declining a single row

An operator who agrees with four rows out of five means _this one, no; the rest, yes_. Accepting
or sending back only **whole** would leave two bad options: accept all five and meet a row they had
already judged not worth running — on the sheet, dispatched for, and waivable only at close, after it
had cost everything it was going to cost — or send the whole set back, discarding four rows they were
happy with and spending another planner dispatch to get most of them again.

**A row can be declined on its own, in the same press that accepts the rest.** The decline is the
operator's verdict on that row and not a refusal of the set: it does not clear `authored_at`, does not
withdraw the release, and does not go back to the planner. The other rows release as they would.

**It is the brake on an expensive row, and that is why it exists.** Once a validation planner can
nominate an agent driving a browser — the least reproducible and most expensive instrument on the
table ([remote-validation](remote-validation.md)) — the only thing standing between a planner that reaches for it
by default and a fleet that burns a browser run on every goal is a person able to strike that row
without torching the four good ones beside it. Whole-set reject is too blunt to be that brake, because
using it costs the operator the rows they wanted, so the row gets accepted instead of struck.

**A declined row is settled, and settled is not passed.** `declined` is a value on `state`, written
through `recordValidationResult` like every other reading, attributed to `operator` and carrying the
operator's words as `result_note`. A person looked at it and answered, so it is never an open row: it
is not assembled onto a sheet ([remote-validation](remote-validation.md#a-declined-row-is-not-on-the-sheet)), rule
`validate-check` never dispatches for it — it cuts on `unrun` — and `owedToAPerson`
does not count it, so the bench does not ask for it back on the next pulse. It is equally not a pass:
`validationVerdict` counts it apart from `waived` and against `clear`, exactly as `deferred` is
counted, and `closeOutDetail` names it with the reason. A set whose only interesting row was declined
must not read clear.

**Kept apart from a waiver on purpose**, the same discipline `deferred` and `waived` are kept apart
by. A waiver is _this does not need running_, written at close about a row that was in the set; a
decline is _I am not accepting this row into the set_, written at the gate. Folding them lets the
word said at the gate do the expensive word's job at close-out, and lets a reader a month later see
neither act for what it was. They are drawn distinctly and counted distinctly.

**A decline is not permanent.** `reset` is its undo, as it is for every other reading: a row the
operator later wants comes back to `unrun` through the route that already exists, and the arrival
looking worse than expected is exactly the case it is there for. Nothing else undoes one — the accept
is pressed once.

**A reason is required, and the route refuses without one.** `validation_plan` requires `note` on
every call and `emptyReason` on an empty set, on the principle that a null with no account of itself
is the failure this document keeps meeting; a decline is the same shape of null and carries the same
obligation. The card holds the accept while a struck row has nothing typed against it, because a
control that let the click through would put the route's refusal in front of somebody who had no way
to see it coming ([cockpit](cockpit.md#saying-the-sentence-a-refusal-asks-for)).

**Declining every row is still sending the set back.** `ProposalDesk.accept` reads the declines
against the goal's live rows before it decides anything, and where they cover all of them it lands on
`reject` — the existing machinery, `withdrawValidationAuthoring` and all — with the operator's
row-by-row reasons gathered into the rejection's note so they reach the next planner through
`rejectionGuidance`. Otherwise an operator declining row by row arrives at a **released set of
nothing**, which reads identically to a planner that legitimately declared no checks with an
`emptyReason` ([above](#saying-nothing-was-worth-running)) — and those two must stay distinguishable,
because one is a set somebody refused and the other is a verdict somebody wrote.

**The declines are resolved by letter, and a letter naming nothing is dropped.** The letter is the
handle the ask drew and the one thing about a check that is assigned once and never reused or
reassigned ([above](#the-letter-is-assigned-never-positional)), which is what makes an amendment
landing between the ask and the answer harmless — `C` is still the check the operator read. A letter
naming no live row is ignored rather than refused: an accept that failed whole because one row was
superseded while the card was open would cost the operator the four rows they were happy with, which
is the exact thing this exists to stop. The audit line says which letters were struck and which were
ignored.

**The control goes on the row the ask already draws.** The set rides on the action as one entry per
check and `CheckSetAsk` draws it as rows for exactly this reason: a verdict is being asked for on the
set, so the set has to be scannable. What rides on the action stays what is drawn — an amendment
landing between the ask and the answer must not change what the operator is agreeing to — so the
control adds a verdict to each drawn row and changes nothing about what was proposed.

### When an operator sends a check set back

Rejecting is not a refusal of validation; it is a refusal of _this_ set. `withdrawValidationAuthoring`
takes `authored_at` off and leaves every row the planner wrote exactly where it is, because the rows are
the account of what was refused and the next planner's starting point — `ingestValidation` merges on
`id`, so a re-authored set amends them rather than doubling them. Nothing was ever released, so nobody
is halfway through the set whose stamp this clears.

**A record carrying the planner's own `note` with no stamp is a set that was sent back**, and
`checkSetAuthored` reads it as authoring still wanted. Without that arm rule `validation-plan` would see
live rows, leave the goal alone, and the refused set would sit there for ever with no planner coming
back for it — the quietest of the failures in this document, because the cockpit would draw a full check
set and nothing would say it was refused. The operator's words ride to the next planner through
`rejectionGuidance`, which is why a rejected `validation_plan` is excluded from `rejectionSignalQuery`
alongside a rejected `plan`: both are settled by the harness re-asking its own author, not by the world
moving on the goal.

### A sent-back check set is not accepted

`checkSetStanding` (`src/validation/planApproval.ts`) answers "is this set released" off two stamps,
`authoredAt` and `releasedAt`, and falls back to "accepted iff it has rows" only when both are null —
the reading a check set ingested from a plan document needs, since it never gets either stamp.

An operator's reject (`withdrawValidationAuthoring`) clears both stamps but leaves the planner's `note`
and the check rows in place, so the next planner amends rather than re-authors from scratch. A
sent-back set therefore has no stamp and real rows — the plan-document shape — and read through the
rows-only fallback it would read as accepted: filed on the bench as work (`ValidationReadyDesk`'s
`releasedOf`), dispatched for by rule `validate-check`, and let through by a sheet press. So
`checkSetStanding` reads a `note` with no stamp as not accepted, before the rows-only fallback — the
same distinction `checkSetAuthored` draws for "is this set someone's work in progress". The rows-only
arm applies only where there is **neither** a stamp **nor** a `note`: a plan-document set.

`CheckSetStanding` carries that reading out as its own field, `awaitingAccept`, true whenever
`accepted` is false _because_ a live record — authored, or sent back and still carrying its `note` —
stands against it, and false where `accepted` is false only because no check-set record exists for
this goal at all. A caller refusing on "not accepted" reads `awaitingAccept`, never `authoredAt`
alone and never the raw `ValidationPlanRecord` — `authoredAt` alone would miss a rejected set, and a
goal that never authored a check set has `accepted` false too (no rows, no stamp, no note) but must
keep pressing. The sheet-press refusal in `src/validation/remote/run.ts` reads
`!checks.accepted && checks.awaitingAccept`, so a rejected set gets the same 409 an
authored-and-unreleased one does, and a goal that never used the check-set planner is untouched.

### A plan-time check set that nobody has run

A goal carrying checks from its plan document is not, by that fact alone, a goal whose check set has
been authored — and reading it as one would keep the whole authoring half of this subsystem from ever
running.

The rows a plan document writes are written before the code exists, so they carry no
[`steps`](#the-test-plan) and therefore no area, and an area is the only thing that lets the browser
half run at all ([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)). Counted as an
authored set, such a goal is skipped by rule `validation-plan` for ever: it never sees a planner, no
check on it ever gains a step, and every one of them falls to a person on a deployment configured to
automate them. Nothing is red, because a bench of manual rows is exactly what a bench of manual rows
looks like — which is how the state survives weeks of somebody looking straight at it.

So `checkSetAuthored`'s second arm protects **the reading, never the row**. A set carrying any
operator verdict — passed, failed, waived, deferred — or any check somebody has claimed, or handed to
the fleet, is work in progress and is left exactly where it is: re-authoring supersedes checks and withdraws readings, and
handing a person back an afternoon they already spent is worse than leaving the set manual. A set
whose live checks are every one of them `unrun`, unclaimed and still a person's, has no reading to lose, so the planner is
dispatched and writes a better set against the merged code. The old rows are superseded rather than
deleted, greyed on the record with their letters retired, and the new set goes to the
[approval gate](#the-check-set-is-proposed-before-it-is-work) before anything reads it as work.

A superseded row is not work in progress: it is already off the bench, kept as the account of what a
replan dropped.

**There is no backfill, and deliberately so.** Nothing sweeps historical goals: the rule is evaluated
on the ordinary pulse, against whatever the goal holds when the pulse reaches it, so a deployment that
has been ingesting plan-time sets un-sticks exactly the goals where nothing is lost and keeps the rest.
A goal an operator worked through stays theirs, permanently, and the cockpit says which one it is
looking at rather than leaving a manual set indistinguishable from an authored one
([The cockpit](#the-cockpit)).

### Saying nothing was worth running

A required `emptyReason` an operator cannot read is a refusal that bought nothing, and _No validation
plan. Nothing checks that this goal actually works_ is one of the three things an empty section can
mean, asserted over the other two. So `ValidationPlanRecord` is on the wire (`CockpitState.validationPlans`) and the empty section draws
what the record actually says:

- **`emptyReason` set** — the planner read the delivered goal and declared no checks, in its own
  words. That is a verdict, and the section says so.
- **Not authored yet** — the set is written after delivery, so before then there is nothing to run
  and nothing is wrong. The plan's **hint** is drawn here, because it is the only thing anybody has
  said about validating this goal yet and it is exactly what an operator is looking for.
- **Authored, and still nothing** — _No validation plan. Nothing checks that this goal actually
  works_: no account of the absence exists, and closing the goal is a judgement call.

Beside a set that **does** exist, the same record's `note` is drawn above the rows. Without it the
hint is theatre in the other direction: an operator read the intent at the approval gate, and the set
in front of them was written days later against code that hint could not see.

**What a `coverage` part built is not drawn beside an empty set, and that is settled.** The bench
could name the area a permanent test part added and put it beside the absence — the fact is in the
harness. It stays with the planner's sentence, for
the reason `sheetFoldLine` is folded on the server
([remote-validation](remote-validation.md#the-cockpit)): the planner **read** that part, weighed it against
the delivered code and wrote what it concluded, and an area drawn beside that sentence is a second
opinion about the same fact, assembled by a surface that read neither. Where the two agree it is
noise; where they disagree — a part that built an area the planner judged irrelevant — the surface is
contradicting the only reader that looked. The empty state is one sentence with a reason under it,
and the reason is the agent's.

### A permanent test influences and never dictates

A goal may build or amend a spec in the project's own browser suite. That is buildable work: a
`coverage` plan part, declared at plan time because post-merge is too late to build anything, reviewed
and merged like any other part, holding the goal exactly as any other part does
([remote-validation](remote-validation.md#browser-coverage-is-a-plan-part-and-it-holds-the-goal)).

**It is a separate mechanism, and the validation planner is told about it rather than bound by it.**
What the part produced — the area it covers, what it now asserts — is handed over as input. From there
the validation planner may decide the permanent test settles the question and declare nothing; may
declare a check whose one step runs that area; or may run it and look at more besides, taking
screenshots and reading the database after it.

**A coverage part must never emit a check of its own.** The temptation is obvious — the part knows its
area, the check wants one — and it reinstates precisely what this design removes: a row on the sheet
that no one chose, coloured by a run nobody asked for. A permanent test earns its keep by running in
the deployment pipeline on every change, not by appearing on one goal's bench.

## The check

One row per check, keyed on `(goal, id)` — the goal's `origin_ref` (`issue:<n>`), `src/store/validation.ts`.

**Keyed on the goal, not the plan**, which is what this document says validation _is_. A check
outlives any one plan of the work, and nothing about it is a property of the decomposition. A
database keyed on the plan is rebuilt onto the goal at boot, `id` and `letter` untouched
([store](store.md#rebuilding-a-table-whose-key-changed)).

| Field            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | Author-chosen kebab-case slug. **The merge key** — an amendment merges on it, so it must survive.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `letter`         | `A`, `B`, `C`… — the human-typeable handle. Assigned at ingestion. See below.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `title`          | One line, the headline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `do`             | The procedure, markdown. Prose form, still accepted and still what a human-only check usually carries.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `steps`          | The procedure in executable form: an ordered list, each step assigned. Optional — a check has `do`, or `steps`, or both. It is also where the **area** a remote run selects the check by lives, and the spec names that area is expected to run: both are read off a `suite` step (`stepArea`, `stepExpects`) and the check carries no field for either, because one fact with two homes drifts. → [The test plan](#the-test-plan), [remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area) |
| `expect`         | What a pass looks like, markdown. Where `steps` carries per-step expectations, this is what the run as a whole has to satisfy. Asked for as grouped bullets and drawn as markdown — [How the note and the `expect` are written](#how-the-note-and-the-expect-are-written).                                                                                                                                                                                                                                      |
| `proof`          | What a pass must hand **back**, markdown. Null is _none demanded_. A check that declares it is refused a pass that names no capture, on every channel that can record one. → [Proof](#proof)                                                                                                                                                                                                                                                                                                                    |
| `uses`           | Resource **names**, not paths.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `covers`         | Part slugs this check exercises. Optional, any number.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `fleetCandidate` | The planner's nomination that an agent could run this, with `candidateWhy`. **Dispatches nothing.**                                                                                                                                                                                                                                                                                                                                                                                                             |
| `actor`          | `human` or `fleet` — who is expected to run it. **The operator's decision and only theirs.**                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `handbackNote`   | Why the fleet gave it back. Null until it does, and cleared by the next reading.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `state`          | Below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### States

`unrun` → `passed` | `failed`, plus `waived`, `deferred` and `captured`, and one way back to `unrun`
from any of them.

| State      | What it means                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unrun`    | Nobody has got to it. It is also what a row from before any later state was added reads as — `checkStateOf` narrows anything unrecognised here.                                                                                                                                                                                                                                                       |
| `passed`   | Somebody ran the procedure and saw what it expects.                                                                                                                                                                                                                                                                                                                                                   |
| `failed`   | Somebody ran it and did not. Rule `validation-failed` is the consumer.                                                                                                                                                                                                                                                                                                                                |
| `waived`   | An operator decided it does not need running.                                                                                                                                                                                                                                                                                                                                                         |
| `deferred` | It is waiting on something named, with `deferUntil` where the deferral said when.                                                                                                                                                                                                                                                                                                                     |
| `captured` | A `screenshot` step took the picture and it is on the row, waiting to be looked at. It asserts nothing, and a person's reading is what makes it passed or failed. Written by either channel that can take one — the goal's own validation sheet, and the `validate-check` dispatch where the fleet can reach the screen. → [remote-validation](remote-validation.md#a-screen-from-the-sheets-own-run) |
| `declined` | The operator struck this row out of the set at the accept gate, with their reason. Settled: never assembled, never dispatched for, owed to nobody — and never clear. → [Declining a single row](#declining-a-single-row)                                                                                                                                                                              |

**`captured` and `declined` are values on the existing column and need no `ALTER TABLE`**, exactly as
`result_by` gained `agent`, `desktop` and `spec`. `checkStateOf` narrows anything it does not
recognise to `unrun`, which is the direction that makes adding one safe: a row from a database before
the value existed lands on _nobody has got to it_ rather than on a settlement nobody wrote. It is counted apart from `unrun` on `ValidationVerdict`: the
two ask different things of whoever reads them — _nobody has started_ against _the only thing left
is your eyes_.

Every transition carries a **required note**, and the note is the check's one current reading:
`recordValidationResult` writes the whole set together and clears what the last reading left behind,
so a check cannot render "passed — the test environment is rebuilt on Thursday". A result is
recorded on the row rather than appended to a table for `note_progress`'s reason — the audit trail
already exists in the record beside it, and exactly one current reading is what anything asks for.

**One exception:** a result posted by an operator through `POST .../result`, `passed` or `failed`,
may carry no note, and so may a waive. A reading is one press. The note was once compulsory on a
`failed`, on the argument that a bare result means nothing in a month; but a field nobody fills is
not a record, it is a toll, and in practice the reasons went untyped or unread. What makes a reading
safe is that it is _reversible_: the row says who recorded it, and `reset` puts it back. A note stays
accepted, because an agent and the desktop channel both still write one worth having. Only a
deferral still requires its reason, since a wait nobody named is one nobody can end. A noteless
reading still writes `resultBy: 'operator'` —
that attribution is passed explicitly by the route rather than derived from whether a note was
given, so it is not confused with a `reset`, the one transition that means "nothing to attribute" and
is the only caller that still writes `note: null` on purpose.

**Every `failed` reading is also a send-back.** `noteFailedReading` (`src/validation/sendBack.ts`) records
one from each place a reading lands — the result route, the desktop channel, `validation_report` and a
remote reading — so Insights can count the work that came back ([insights](insights.md#send-backs)).

**A result is declared, never derived** — by whoever declares it. A dispatched agent is held to the
same rule and told so in as many words, because it is the caller most able to break it: it can see a
green build and a merged PR, and neither is the check. Nothing infers a pass from a green build, a merged pull
request or an absence of errors — the refusal `conclude_part` makes about `code`, for the same
reason: a positive terminal inferred from incidental evidence is a check nobody ran, recorded as one
that passed.

### The letter is assigned, never positional

Letters are handed out at ingestion in declaration order (`nextCheckLetter`), **stored**, and never
reused or reassigned. A check added by an amendment takes the next free letter; a check an amendment
drops keeps its row, so its letter stays taken.

Deriving the letter from position instead compiles, passes and silently misaddresses: a check named
in a note yesterday would be a different check today. It is the same failure the slug-as-merge-key
rule exists to prevent, one layer up, and the same reason `acceptanceCriteria` keys on a criterion's
text rather than its index ([planning](planning.md)).

## The test plan

A check's `steps` are one journey through the delivered goal, in order, and each step
says who carries it out.

**A step names an instrument and what to find out with it, and not a route.** A planner writing click-by-click is describing a screen it read the source of rather than looking at,
and the agent carrying the step is the one looking. So a `browser` step's `do` says where to go and
what to find out there, and how to get there is the carrier's. What the planner owes instead is
[`proof`](#proof) — the evidence that makes the answer checkable by somebody who was not there. Their shapes are `ValidationStepSchema` (`src/validation/checkDocument.ts`),
resolved by `src/validation/steps.ts` and stored on `validation_checks.steps`. The vocabulary itself
is `STEP_KINDS` (`src/validation/steps.ts`) and every schema over it reads from that list rather than
restating it: the ingestion schema, and `validationStepsSchema` — the **tool-facing** test plan, the
one described shape both `validation_plan` and `validation_amend` advertise
([tool-channel](tool-channel.md)). Those two tools differ deliberately in the prose on every other field, one
speaking for a whole set and the other for the checks it names, but a step kind means the same thing
in both, and a kind added to one copy and not the other would leave half the surface on the old
vocabulary with nothing red. A `browser` step may
carry a **one-off script**, which is the only step field that is a body of code and the only one that
acts ([remote-validation](remote-validation.md#the-one-off-script)); a `screenshot` step reaches the `captured`
state and asserts nothing ([remote-validation](remote-validation.md#handing-a-screen-back-to-look-at)). The
ordering is the point: a database or log reading whose subject is _what
the browser steps just did_ is meaningless taken before them, and prose in a `do` cannot express that
to anything but a reader.

| Step kind    | What it does                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| `browser`    | The application, driven. Where to go and what to find out there — the route is the carrier's.                       |
| `suite`      | Runs a named area of the project's own browser suite. **This step is the check's area**, and carries its `expects`. |
| `screenshot` | Captures the screen and attaches it to the row. Asserts nothing; reaches `captured`.                                |
| `state`      | Reads the deployed store through the environment's `state.run`.                                                     |
| `signal`     | Reads logs and error records.                                                                                       |
| `measure`    | Reads a metric.                                                                                                     |
| `manual`     | A person does something the fleet cannot.                                                                           |

**A `suite` step is the exception rather than the default, and the note says so.** An area is matched
**exactly** against the deployed commit's own listing, one press later, and a name that does not resolve
**blocks the row** — so the instrument is worth that risk only where the journey is one the product
will keep having, the suite already covers it, and the planner read the name off the listing it was
given the command for. Everything else is a plain `browser` step, which answers _does this goal work_
directly and can never be blocked by a string. The note the planner is handed is explicit that a
listing that would not run, or a name for coverage this goal has only just added, is a reason to write
`browser` rather than a reason to guess: a guessed area costs a row nobody can press. →
[remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)

**A `suite` step's `area` is named as the runner selects on it — the identifier its own listing
prints**, which is often not what a test-framework config file calls the project or the group and never
a spec file path. It is resolved against the deployed commit's own listing when the run happens: a name
that does not resolve blocks the row with both lists side by side. The note the planner is handed names
each environment's `listSelectors` command for it to invoke in the checkout it is standing in, as
vocabulary and never as an answer — nothing pre-resolves the string at plan time, and a listing that
cannot be taken leaves the planner writing prose
([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)).

**A `suite` step also carries `expects`: the concrete spec names the planner expects that area to
run**, named the same way the area is, and optional on it. It is the only
thing that can see a spec **deleted or renamed** since the check was written — the area goes on
running whatever it now holds, the count of what it holds moves down with the deletion, and a name
nobody wrote down goes missing with a green row over it. A name the runner does not offer blocks the
row rather than reporting on what remains, and a check that named none is untouched: null is _no
expectation was named_, never _expected nothing_
([remote-validation](remote-validation.md#an-expected-spec-the-runner-does-not-offer)). `expects` belongs to a
`suite` step and is refused on every other kind, as `area` is; the step is the only home either has,
and the tool-facing schema says all of that in the field's own description — **the same sentence the
note carries**, so that `validation_plan` and `validation_amend` advertise one shape and an agent read
by either is told the same thing.

Everything one journey settles belongs to one check, on the rule
[One run is one check](#one-run-is-one-check) states: the setup is the expensive part, and a journey
cut into six checks reads on the sheet as six obligations. So the ordered step list settles the
argument about whether "the screen renders" and "the row is written" are one check or two — they
are two steps of one.

**This is why `state`, `signal` and `measure` readings can be sequenced at all.** Taken as sheet rows
they are read at assembly and again synchronously at the press, both before the agent's browser half
runs ([remote-validation](remote-validation.md#the-press)) — which is correct for a row asking whether anything is
screaming, and wrong for one asking whether the order the browser steps just placed exists. As a step
it is read where it sits. Rows that belong to no check — the goal's own `state` queries — keep the
assembly behaviour they have; the goal's watch checks are not sheet rows at all
([remote-validation](remote-validation.md#the-watch-is-not-on-the-sheet)).

### An inline person and a deferred one are not the same step

A step assigned to a person comes in two shapes, and only one of them can sit in the middle of an
otherwise automated run:

- **Deferred.** _Take a screenshot for the operator to view._ The run completes; the person looks
  afterwards. It costs the sequence nothing.
- **Inline.** _Somebody approves the payment in the finance system, then continue._ The run stops
  there. No agent can hold a browser session across a person's day, so the check is really two runs
  with a wait between them.

`segmentBoundary` (`src/validation/steps.ts`) is the first step that is a person's _and_
inline; `checkBriefing` draws the plan and names the step to stop after, and rule `validate-check`
declines a check whose **first** step is a person's rather than sending an agent to sit in front of
somebody's day. A deferred step is not a boundary and never becomes one.

They read identically in a step list and they are not the same thing. A validation planner that
writes an inline human step into a run it has otherwise assigned to the fleet has written a check
that can never execute — dispatched, held, and blocking nothing, which is the quietest way for a
check to be lost. So a step's assignment carries **when**, not only **who**: an inline person's step
**segments** the check, and a check with a segment boundary is dispatched only as far as the boundary
and then hands back with what it has, exactly as [a hand-over](#the-hand-over) already does.

### Who carries a step

The rule at [Who runs a check](#who-runs-a-check) says `actor` is the operator's decision and only
theirs, because a planner reading a repository cannot know whether the deployment has a browser, a
login or an account — and a wrong guess is a check sitting dispatched against a login the fleet does
not have.

`stepCapabilities` folds what every configured environment declares, once, and `resolveSteps`
answers each step off it: `browser`, `suite` and `screenshot` need a `validate.browser` block, `state`
needs `validate.state.run`, `signal` and `measure` need a watch source the harness runs — `watch.observe`, or a `harness` source in
`watch.sources` ([post-merge](post-merge.md#sources)) — and `manual` is a person's by
definition. A `browser` step needs a **tenant** as well, because unlike the others it acts, and the
harness never generates or infers a tenant identifier
([remote-validation](remote-validation.md#tenants)). A step the fleet cannot carry comes back to a person **naming
the block that would have carried it**, never as "unsupported" — an operator meeting a check every step
of which came back to them is entitled to read which line they have not written.

Nothing declared at all is the fail-open arm and it fails **towards the person**: every step is theirs.
That is the only safe direction here, because the two mistakes are not symmetrical — a step wrongly
given to a person sits on the sheet where somebody sees it, and a step wrongly given to a fleet that
cannot carry it is dispatched, held, and blocking nothing.

**A screen is a `screenshot` step, and a `manual` one only where nothing can reach it.** The two kinds
look interchangeable for a check that ends in _and look at whether that is right_, and they are not: a
`screenshot` step the fleet carries makes the trip — navigate, wait, capture — and leaves the operator
the judgement on the image, which is the half that genuinely needed a person. A `manual` step leaves
them the whole journey. On a deployment whose runner captures screens for a living, the difference is
a bench row that did not have to exist, and the cost is the one [the bar](#the-bar) names: filler
crowds out the check that really had to be done by hand, and the operator who finds the first three
trivial does not reach the fourth. So `TEST_PLAN_NOTE` names the distinction, and `manual` is
described by what it is for — a console nobody gave the fleet an account for, something physically
plugged in, a decision that is somebody else's to make.

**The same correction is made one layer earlier, at plan time.** The planning templates are rendered
on every deployment, so they cannot themselves claim a screen is reachable; left at that, they name a
person's eyes as the thing only running the finished work answers, and the planner writes _somebody
will have to look at this by hand_ into the hint an operator then approves. `screenCheckNote`
(`src/plans/planning.ts`) is **appended** to both planning prompts where an environment declares a
browser runner, and asks for a hint that names the screen and what would be wrong with it rather than
who looks — because who carries a step is read off the configuration by the authoring agent, and a
hint that nominates a person pre-empts that read with the one fact the planner does not have.
It carries the corresponding correction for `expectedKind: "human"`
([planning](planning.md#a-step-for-a-person)), which is the same mistake with a plan part's cost.

**Reading it off the configuration is not a guess.** By the time the validation planner runs, what the
deployment can drive is declared: an environment's `validate.browser` block, its `state.run`, its
`observe` command, its tenant. A step whose kind the environment does not permit is a step the fleet
cannot carry, and that is a fact rather than a nomination. So the validation planner assigns steps
from the configuration, and the two things that stay the operator's are unchanged: **the hand-over**
— nothing is dispatched until they press — and the ability to take any step back by hand.

**Which channel carries a fleet `browser` step is the sheet's run and not `validate-check`.** A
`browser` step the fleet carries is the one the run's own agent drives at the browser its launch
carries, because a browser and a tenant are what the sheet's run has and the `validate-check` dispatch
has neither ([remote-validation](remote-validation.md#a-check-the-agent-drives-itself)). A reading it produces is
`agent` — the fleet, unattended — and never `spec`.

`fleetCandidate` keeps its meaning for a check with no `steps`, where there is still nothing but a
planner's suggestion to go on. `fleetCanStart` answers **null** there for that reason, which is a
different fact from "the fleet cannot start this" and must not be folded into it: null is the
operator's press deciding, false is a plan that can never execute.

## Proof

`proof` is what a check's author says has to come **back** for a pass to count: the screen,
and what has to be visible on it. It is prose, it is optional, and null means _no evidence was
demanded_ — which is every check written before the field, and every check whose assertion is the whole
of its evidence.

**It is not a second `expect`.** `expect` is what has to be **true**; `proof` is what has to be handed
back to show it. _The batch page shows 412 rows_ is an `expect`. _A screen of the batch page with the
row count visible_ is the `proof`. One is the claim and the other is what makes the claim checkable by
somebody who was not there.

### What it is for

A check the fleet drives goes green **on an agent's word**. Nothing reviewed it and nobody watched it,
and `resultBy` says so: such a reading is `agent`, the weakest attribution on the sheet
([remote-validation](remote-validation.md#the-reading-an-agent-produced)). That is tolerable for an
exception and not for the default, and [the test plan](#the-test-plan) makes it the default
deliberately — a planner that writes a `browser` step rather than a guessed suite area writes more of
them, not fewer.

So `proof` is the counterweight, and the trade it makes is the whole point: **freedom in _how_, an
obligation on _what comes back_.** The agent picks its own route through the application, and cannot
settle the check without the evidence its author named in advance.

### A check that declares it is refused a pass without a capture

Two channels can record a reading on a check, and both carry the rule, because a rule on one of them
is a rule an operator's own Claude walks around without noticing:

- **The tool channel.** `validateReport` (`src/validation/report.ts`) takes the **check** as well as
  the report, and `demandsProof` is the one predicate. A `passed` naming no `capture` is refused with
  a message that offers the honest alternatives — `failed` if it was wrong, `blocked` if it could not
  be reached — rather than a schema error. Both `validation_report` and the desktop channel's copy go
  through that one funnel, which is why it is a parameter there and not a guard at each call site.
- **The run.** `RemoteReadingDesk.withScreen` refuses a pass that names no screen, for a
  `screenshot` step; a driven check that demands proof enters the same fold and comes back `blocked`
  for the same reason.

**It tightens an instrument that already ran, and never creates a row of its own.** A check with no
instrument the run can carry is untouched by `proof` — the row is a person's, it says which
declaration would have carried it, and the harness forms no second opinion about that.

### Why a capture may ride a pass here, and nowhere else

The report schema refuses a `capture` on any result but `captured`, for this reason: _an image beside
a pass reads as the evidence for it, and nobody looked_. That is about an
agent **volunteering** a picture it chose, beside a green row it awarded itself.

`proof` runs the other way. The demand is written by the check's author, before anybody ran anything,
and the effect of declaring it is that the pass is **refused** without the image. So the narrowing is
exact: a capture rides a `passed` on a check that declares `proof`, and on nothing else. The cross-field
rule lives in `captureFault` rather than in `ReportSchema`'s `superRefine` — a pure schema sees the
report and never the check, so it could refuse `passed + capture` but could never refuse a `passed`
**without** one, which is the half that has teeth.

### What it does not do

**It does not put a person back in front of the goal.** A `screenshot` step asserts nothing and reaches
`captured`, waiting for somebody's judgement; a `proof` rides a check that **did** assert, and the row
reaches whatever the instrument reached, with the image beside it. Folding the two would hand every
driven check back to an operator, which is the thing a driven check exists to remove
([remote-validation](remote-validation.md#the-one-off-script)).

**It does not make an `agent` reading worth a `spec` one.** Nothing reviewed it either way, and the
attribution is unchanged. What the evidence buys is that an operator counting green rows can look at
one, cheaply, instead of taking it on trust.

## The document block

`src/validation/checkDocument.ts`. Additive and **optional** on the plan document, so that an older
plan, and an operator override that never learned it, keeps validating. Read on both verdicts — a goal delivered as one pull request needs validating exactly as
much as a decomposed one.

**What the plan document carries is the hint**, and the example below is the check set the validation
planner writes from it, through its own transport. The two shapes are kept apart deliberately: a plan
document that could declare an executable check set would be a second author for the thing
[Amendment](#amendment) exists to keep single. A plan document carrying a full `checks` array is
ingested as written — the rows are real and an operator may be
halfway through them, and re-reading them as a hint would delete a check set somebody is using. What it is **not** is an
authored check set: once nobody is part-way through it the validation planner writes one against the
delivered code and these rows are superseded
([A plan-time check set that nobody has run](#a-plan-time-check-set-that-nobody-has-run)).

**An omitted array is not an empty one.** `checks` and `resources` are optional rather than
`.default([])`, which would make a hint-only block indistinguishable after parsing from
`"checks": []` — and that reading supersedes every check on the goal. `declaresCheckSet` is what
`ingestPlanDocument` asks before it writes anything at all. Withdrawing
every check is still `"checks": []`, said out loud.

The hint lands on `validation_plans.hint`, beside the authoring the validation planner writes later
([Persistence](#persistence)). It is deliberately not a column on `plans`: the two halves are one
record about the goal's validation, they are written by different agents at different times, and the
plan row is 1:1 with a plan where this is 1:1 with a goal, which is what validation is keyed on
everywhere else.

```json
{
  "validation": {
    "hint": "Worth checking end to end: a file uploaded through the new importer should show on the batch page with its row count, and the importer's audit rows should exist. The parser is covered by unit tests; what nothing covers is the upload path against a real store."
  }
}
```

### The check set

The validation planner declares the whole set through its own transport,
`validation_plan` (`src/mcp/tools/validationPlan.ts`), on the same `ValidationCheckSchema` and
`ValidationResourceSchema` the plan document reaches — a second copy of those shapes would drift the
first time either learned a field. It speaks for the **whole** set, on `ingestValidation`'s terms:
omission is withdrawal, and a check may carry [`steps`](#the-test-plan):

```json
{
  "validation": {
    "resources": [
      { "name": "fixture-repo.tar.gz", "kind": "fixture", "note": "seeded repo, one PR by another author" }
    ],
    "checks": [
      {
        "id": "reap-merged-branch",
        "title": "A squash-merged part branch is reaped, everywhere it shows",
        "do": "Needs git and a checkout — no login and no browser. Unpack the fixture repo, point a local harness at it, merge the seeded PR, and let one pulse run.",
        "expect": "No issue/284/reap ref locally or on the remote; the part reads merged on the goal page; one \"reaped\" line in the log and no error record.",
        "uses": ["fixture-repo.tar.gz"],
        "covers": ["reap-writer", "reap-desk"],
        "steps": [
          { "kind": "manual", "do": "Unpack the fixture repo and point a local harness at it", "when": "deferred" },
          { "kind": "state", "do": "Read the part back off the goal page — it should say merged" },
          { "kind": "signal", "do": "One \"reaped\" line in the log, and no error record" }
        ],
        "fleetCandidate": true,
        "why": "reads the repo and runs git; needs no login and no browser"
      }
    ]
  }
}
```

One run, and `expect` lists everything that run has to satisfy — the ref, the screen and the log, one
check by the rule in [One run is one check](#one-run-is-one-check). What the check needs
in order to be runnable opens `do`, rather than being declared as an `access` resource that would file an
ask against it.

`ValidationSchema` is reached by **both** transports exactly as `PlanDocumentSchema` is — the
`plan.json` drain and the `plan_submit` tool must accept and reject the same documents.

- `id` matches `^[a-z0-9][a-z0-9-]*$` and is unique within the document.
- `title`, `do` and `expect` are non-empty. A check that cannot say what a pass looks like is not a
  check. `proof` is optional and, where present, non-empty: absent and `""` are the same fact, which
  is that no evidence was demanded.
- `uses` names declared resources and `covers` names live part slugs; an unknown entry is **dropped**
  at ingestion, not refused — a check's prose is worth more than its bibliography, the `MAX_EVIDENCE`
  trade-off, and refusing would sink the whole plan document with it.
- `why` is kept only with the nomination it explains. A reason standing beside
  `fleetCandidate: false` reads as a nomination the sheet is failing to draw.
- `resources[].name` is unique and is **a file name**: a separator or a `..` is refused rather than
  sanitised, because this is the string joined onto the goal's directory. A quiet `basename` would
  silently rename the thing the check asks for.
- A check is parsed **strictly**, where the rest of the plan document is tolerant. `actor` is the
  reason: whether an agent can run a check is a property of the deployment, and a field this schema
  quietly dropped would let a planner believe it had assigned work.

### Who runs a check

**Where a check carries `steps`, assignment is per step and read off the configuration** —
[Who carries a step](#who-carries-a-step). What follows is the rule for a check that carries only
prose, and the argument the step rule had to answer.

**A person, unless a person says otherwise.** `actor` is `human` on every check as written, and
exactly one thing sets it to `fleet`: an operator pressing a button. The planner cannot,
an amendment cannot, and an agent cannot.

The reason is not caution about agents, it is what the planner can know. The fleet runs in `stream`
mode: no terminal, no browser, no interactive login, and no account on whatever environment this
deployment tests against. A planner reading the repository can know none of that, and a wrong guess
is a check sitting dispatched against a login the fleet does not have. So `fleetCandidate` stays a
**nomination** — it draws a chip, carries `candidateWhy` as its argument, and dispatches nothing —
and the deciding stays with the person who has the information.

The hand-over is what that person does with the nomination, and it is offered on **every** unrun
check rather than only on a nominated one: an operator who knows their own deployment does not need
the planner's permission to use it.

There is a **fourth**, and it is not a runner at all in the sense the other three are: a **reviewed
spec** in the project's own browser suite, selected by the check's `area` and run against an
environment the goal's work has arrived in ([remote-validation](remote-validation.md)). No model reads anything —
the suite's machine-readable report is the only source of the outcome — so what it writes is a
`spec` reading, which is a fourth thing again and says so wherever it is drawn. It is not an `actor`
either: nothing dispatches it, an operator presses go, and a check whose plan names no area is untouched by it.

There is a **third** runner, and it is the answer to the same problem from the other side: the
operator's own Claude Code, on the operator's own machine, which has the browser and the login the
fleet does not. See [the desktop channel](#the-desktop-channel). It is not an `actor` — nobody
dispatches it and it runs whatever it is pointed at — so what it writes on the row is a **claim**
while it runs and a `desktop` attribution on the reading afterwards.

### `covers`, and what one optional field buys

Validation is **goal-level**, not per part — a check usually spans parts, and the question it answers
is whether the goal works. `covers` does not change that; it only lets a check say which parts it
exercises, which is what lets a reader see which parts nothing checks. An absent check looks exactly
like a check that passed until someone counts.

### Rationale

A check's `rationale` says **why it is the right proof** of what it checks — one line, in the author's
words, about what in the change makes this the test that would catch it: _the retry is the whole
change_, _the old bug was a silent hang_. Without it the operator is handed a list of checks and has to
work out for themselves why each one is there, which is the question they are least placed to answer
at the moment they are asked to OK the page ([remote-validation](remote-validation.md#the-ok)).

It is optional and, where present, non-empty — a blank one is refused rather than stored as a line that
says nothing — and a check written before the field shows none. The plan document's `validation`
block, `validation_plan` and `validation_amend` all carry it through `ValidationCheckSchema`; the
authoring briefing asks for one per check in a line **appended** after the coverage it lists
(`authoringBriefing`). A re-declaration that omits it keeps the line it had. It is
commentary, not the check: it is **not** part of a rewording, so editing it never resets a passed
check. The column is `validation_checks.rationale`, and null reads as none written, true of every row
before it. The accept card, the goal's check rows and the check digest draw it first, as _Why_.

## Saying so on the bench

A goal parked as delivered is the one moment a check becomes runnable, and that moment has to
announce itself where an operator is already looking. The sheet's chip and the close-out obligation's
count are read by somebody who has already decided to go and look — so the realistic failure is not a
check that failed, it is the set nobody knew had arrived. That
is the reading `unrun` exists to weigh like a failure, one layer out: a verdict nobody was asked for
is not a verdict.

`ValidationReadyDesk` (`src/validation/ready.ts`, `readyDesk.ts`) files a `validate` human task on
every delivered goal with a check a **person** still has to run, once a pulse, beside the resource
asks and against the same gate ([jobs-and-tickets](jobs-and-tickets.md#the-other-step-after-the-launch-the-validation)).
It states what is outstanding through the same `outstandingChecks` the close-out reads, refreshed
every pulse, so the bench row and the obligation beneath it cannot disagree about what a goal owes.

Where a goal has arrived somewhere with a `validate` block configured, the row's detail also carries
one line per environment saying that environment's **sheet** is assembled, how many rows it has, and
how many are waiting on a query approval — folded on the server off the sheet's own rows, refreshed on
the same pulse and for the same reason the counts are. It is deliberately that short: an operator has
to be told a sheet exists on the pulse sheets start existing, and what the sheet says is the sheet's
own surface to say. What the browser half adds to the line — the selectors the pre-flight could not
find, the tenant's age — lands with the pre-flight. The press is a person's act, so the row is filed
for one even where every remaining check is automatable, and **no second bench kind is added**: a
sheet waiting to be run is this row's business. → [remote-validation](remote-validation.md#the-desk)

**A page awaiting its OK holds the row as a check owed to a person does.** A goal's environment whose
page reads _needs you_ — at least one row to OK (one a press would read or hand an agent, or a query
still waiting for its approval there) and no OK standing: none given, one withdrawn or lapsed, or a run
it started that was abandoned — counts in the file, settle and reopen arms alike, and the detail says
which environments are waiting. It is the same `okStanding` the cockpit draws, so the bench and the
page never disagree about whether you are owed. A row the desk settled **done** comes back when a page needs the OK again — a
run the pin abandoned, an OK the page outgrew — and for nothing else: its settle-done resolution
carries `DESK_SETTLED`, and an unmarked settle-done is read as its too. A
row the operator closed or declined stays as they left it. Only
environments that still declare a `validate` block are asked about. That is what keeps the close-out from
being asked for before anybody has seen the page. A sheet with nothing to OK holds nothing, and
_Not validating here_ answers it. → [remote-validation](remote-validation.md#the-ok)

**The cockpit draws the row as the checks themselves**, not as the sentence naming them: the goal's own
check rows, with the ones still owed already open, under the goal's run strip — the OK a waiting page
needs is a control there rather than a sentence. The detail is still what this desk writes and still
refreshed every pulse — it is what the row says on every surface that has no check rows to draw. → [cockpit](cockpit.md#an-ask-that-asks-for-work-draws-the-work)

**It waits for the check set's accept.** A set still proposed is not work yet
([The check set is proposed before it is work](#the-check-set-is-proposed-before-it-is-work)), so the
desk reads `checkSetReleased` and files nothing on one — otherwise the bench carries the accept card
and a "run these checks" row for the same set at once, the second asking for work the first has not
agreed to. A row already standing when the set goes back to proposed (re-authored after an accept) is
settled with the `DESK_SETTLED` marker, so the accept that releases the set reopens it. The hold is
the pulse's alone: `settleAnswered` does not consult it, so a check a person runs by hand on a
proposed set still settles what it answers.

**It blocks nothing**, which is the table at the top of this document holding: the row gates no
dispatch, no merge, no conclusion and no close, and no rule reads it. What changes is that running
the checks is an obligation with a place to sit rather than a thing somebody remembers.

What can hold the row is an **environment gate**, where a deployment configured one: with
`arrival.opens` naming `validate`, the row waits until the goal's work has reached the environment
that opens it. The delivery is when a check becomes _meaningful_; with a gate it is not yet when one
becomes **runnable**, and a check against a build nobody can open is the row-asking-for-impossible-work
this desk exists to end, one step earlier. Nothing gates it on a deployment that configured no
environment, which is the default — and the gate holds the file arm only, so results recorded against
an already-filed row still settle it. → [environments](environments.md#what-an-arrival-means)

A second hold reads the same way and is **off**: `watch.holds: ["validate"]` on an environment waits
until its post-deploy watch on that goal has settled rather than until the goal arrives. Nullable,
satisfied by whichever declaring environment settles first, cleared by an operator's release, and
holding the file arm only. → [post-merge](post-merge.md#it-holds-nothing-unless-asked)

The close-out is the step **after** this one: the `close_out` row is not filed while this one is open.
→ [environments](environments.md#the-bench-asks-for-one-thing-at-a-time)

A check handed to the fleet is **not** on it — rule `validate-check` is about to dispatch that one —
and a hand-back puts it straight back, carrying the agent's reason. **A fleet check the fleet can never
start is on it.** Where `fleetCanStart` answers `false` — the first step is a person's — rule
`validate-check` skips it, so leaving it off the row would mean nobody owns it: no row, no hold on
the close-out, and the bench asking to close a goal whose check nobody can run. Only `false` puts it
on; `null` stays with the fleet ([who carries a step](#who-carries-a-step)). It files a row and never
reopens one: a row the desk already settled as "with the fleet" stays settled, so a goal once
settled to the fleet is not handed back to the bench. The row settles itself the moment
nothing is left for a person, on the close-out's asymmetry: these are rows the harness reads every
pulse, so asking the operator to tick off a second copy of what they have just recorded is asking
them to tell it something it can see.

**It settles at the press, not at the next pulse.** The reading that answers the last check owed to a
person is recorded by an operator looking straight at this row — on the ask panel the checks are
drawn inside — so a row that outlives its own answers by a tick reads as an alert nothing is
watching, and at a long pulse interval reads as one that is simply stuck. The write routes therefore
call `ValidationReadyDesk.settleAnswered(originRef)` before they broadcast, and it runs the same
`validationReadyPass` over that one goal and applies **only its `settle` arm**: filing and reopening
stay with the pulse, which is the arm that has the world to word a row from. It is the pulse's rule
read a moment earlier, never a second copy of it — a settlement written out by hand here would be
free to disagree with the one the next pulse computes, which is the bench row and the obligation
beneath it contradicting each other, with nothing red.

**Clearing the delivery retracts the row, and re-delivering brings it back.** The second half is what
makes the first honest, and it does not happen by itself: `recordHumanTask` dedups on the title
regardless of status and `validateTitle` is stable, so a re-file would fold onto the declined row and
leave it declined. The desk therefore settles its retraction with the `DESK_SETTLED` marker
([jobs-and-tickets](jobs-and-tickets.md#the-seven-arms-that-file-one)) and **reopens** the row it recognises when
the goal is delivered again. Without that, delivered → shortfall → replan → delivered — which is what
`issue-assess` and `issue-shortfall` do for a living — leaves the goal's one announcement surface gone
permanently, while the chip, the sheet and the checks all still read `unrun` correctly. An operator's
own `done` or `declined` is untouched by this and stands forever.

## Resources

`validationRoot`, default `.lubbdubb/validation`, one directory per goal (`<root>/issue-284/`,
`validationResourcePath`). `uses` names a resource; the path is resolved at read time and shipped to
the cockpit with a present/missing fact beside it, so a missing fixture is a stated fact rather than
a check that fails for a reason nobody can see.

**Names, not paths.** The path an agent sees, the path the cockpit serves and the path an operator
opens are three different strings, and a stored absolute path is wrong for two of them the moment the
root moves.

The storage rule is `attachmentRoot`'s, argument for argument ([configuration](configuration.md)), because it
is the same problem:

- **Outside every worktree**, so a fixture can never be committed onto a branch and outlives the
  worktree reap that removes the agent that used it.
- **Canonical rather than copied per dispatch**, so the planner, each agent and the operator read one
  file.
- **A config key**, so a deployment wanting a tmpfs or a per-tenant path can say so.

Every launched agent is granted read access to the whole root via `permissions.additionalDirectories`
for the life of the launch, because a grant that came and went with a policy flag would make an
agent's readable set depend on config it cannot see. That is a real widening, and it is the same one
attachments already make.

**A resource is a file**, which is what makes the rest of this section coherent: a name resolved under
a directory, present or missing, servable to the cockpit and readable by an agent. A resource declared
`"provided": false` is the planner saying it needs a file it cannot produce — a reference screenshot,
a dump of real data, a sample from a colleague. A `human_tasks` row asks for it
([jobs-and-tickets](jobs-and-tickets.md)), so a missing fixture is an ask rather than a check that mysteriously
never runs.

**`kind: 'access'` is the exception, and files nothing.** It names a login or an environment, which is
a precondition and belongs in the check's `do` ([A precondition is not an ask](#a-precondition-is-not-an-ask));
`fileResourceAsks` skips it whatever `provided` says. An ask filed for it would tell its reader to
"put it where the harness keeps validation resources for this goal" about an account — a row nobody
could settle by handing anything over, and one the operator could not get rid of. The word stays
**parseable** in the enum, so that an older plan, and an operator override, keeps validating rather
than having the whole document refused over one chip. The cockpit draws it as a plain chip too — `present` is a file fact, and
warning "missing" about a file that was never going to exist is a warning that means nothing on every
draw for the life of the goal.

**The ask is filed against the delivery, not against the plan.** `ValidationAskDesk`
(`src/validation/askDesk.ts`) files it once a pulse for every goal parked as delivered, beside the
close-out sweep and gated on the same fact. A resource exists to make a check runnable, and a check is
executed against the delivered goal — `validate-check` will not dispatch one before then and the
cockpit offers nothing either. Filed at **ingestion**, the ask would land the moment a planner
submitted: on a plan still `awaiting_approval`, weeks before there was anything to validate, asking a
person for a fixture against work that might never be built. That is a row an operator cannot
act on and cannot get rid of, sitting in the queue beside the ones they can — and the ask is not more
useful for being older. It is the same argument `closeOutDetail`'s placement makes from the other end:
an obligation is worth what the moment it is put in front of somebody is worth.

`recordHumanTask` refreshes on a repeat rather than inserting and the task id is carried across by
name, which is what makes a per-pulse sweep free: a pulse over a goal it has already asked about
writes nothing new, and a replan re-declaring the same resource does not file it twice.

**And the plan withdraws it**, `withdrawResourceAsks` in `src/validation/ask.ts`, called by both
writers before the resources are rewritten — the ask is reached through the row that is about to be
replaced. A resource the new declaration dropped, or now says is `provided` after all, has its ask
settled `declined`, the settlement a retired part's ask already gets and for its reason: the ingest
writer replaces the resource list wholesale, so an ask nothing withdraws points at something no plan
asks for, with nothing left that could ever settle it and no honest answer available to the operator.
Only an **open** ask is withdrawn — an answered row is the operator's record of what they did, and
overwriting their resolution with the harness's is the one thing a withdrawal must not do. The two
writers compute what is still needed for themselves rather than sharing one answer, because they
disagree about what an omission means: a document speaks for the whole resource list, an amendment
only for what it names, so the only thing that withdraws an ask through `validation_amend` is the
amendment saying `provided: true` out loud.

## Amendment

A check written at planning time, by the one agent that has not done the work yet, describes by the
second part a screen that moved or a command that was renamed. Authoring the set after `delivered`
([When the check set is written](#when-the-check-set-is-written)) removes that whole class, and with
it the churn of an amendment on every part.

What remains is the narrower case, and it is real enough to keep every mechanism below. A check set
written against merged code can still be wrong about the **deployed** one; the bench gate exists
partly to reread checks with the delivered thing in front of you
([remote-validation](remote-validation.md)); a failed check gets diagnosed and the diagnosis sometimes says the
check was mistaken. A check set that cannot change is still worse than none: a stale check that fails
reads as a broken goal.

Two writers fold a change onto the rows, and the difference between them is load-bearing:

|            | `ingestValidation` (a plan document)     | `amendValidation` (`validation_amend`) |
| ---------- | ---------------------------------------- | -------------------------------------- |
| Speaks for | The **whole** check set                  | Only the checks it names               |
| Omission   | A withdrawal                             | Nothing at all                         |
| Written by | The validation planner, its own dispatch | Any agent working the goal             |
| Withdrawal | By silence                               | Said out loud, with a reason           |

Collapsing them would mean an agent sending a correct two-check correction silently supersedes the
other six — a validation plan an agent can delete by being terse. That is why `validation_amend` is a
separate tool rather than a second way into `plan_submit`, the same split `note_progress` makes
against `conclude_work`: a narrow, frequent, additive act kept apart from the one that speaks for
everything.

Both writers merge on the check id, on the same terms `upsertPlanParts` folds the parts:

| Operation      | Effect                                                                                           | Why                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Add**        | Lands `unrun`, next free letter.                                                                 | More validation is never the dangerous direction.                                                                                                                                  |
| **Re-declare** | Merged onto the row. A result survives.                                                          | The check is the same check, and an amendment that fixed a mistyped reference has not changed what running it involves.                                                            |
| **Reword**     | The result is **withdrawn** and the check returns to `unrun`.                                    | `acceptanceCriteria`'s rule exactly: an amendment that changes what a pass means has withdrawn the thing that was confirmed. Rewording is also how a check quietly becomes easier. |
| **Drop**       | **Superseded, not deleted** — the row stays, greyed, outside the verdict, with the reason on it. | The same settlement an amended plan gives a part it dropped, and what keeps the letter taken. An agent that cannot pass a check must not be able to make it disappear.             |

A rewording is judged on `title`, `do`, `expect` and `proof` alone. `uses`, `covers` and
`fleetCandidate` are references and a suggestion, and `rationale` is commentary — a result is not about
them.

**`proof` is on that list rather than off it**, and it is the one entry that is not obviously wording.
It is there because it is part of the terms the reading was taken under: a pass earned by handing back
one screen is not a pass under a demand for another, and a check that gains a `proof` it did not have
was passed by an agent that was never asked for evidence at all. Left off the list, the cheapest way to
make a check easier would be to withdraw what it has to prove — which is [the rule above](#amendment)'s
own worry arriving through the one field written to guard against it.

**An omitted `validation` block leaves the checks exactly as they are**, and that is the only honest
reading: an operator override that never learned the block produces plans without one, and treating
that as "the planner withdrew every check" would supersede a validation plan somebody is halfway
through. Withdrawing every check is `"validation": {"checks": []}`, said explicitly.

### `validation_amend`

`src/validation/amend.ts` (pure) and `src/mcp/tools/validationAmend.ts`. Takes a required `note`,
`checks` to add or amend, `withdraw` entries each with their own reason, and `resources` merged by
name. `checks` and `resources` are parsed by **the plan document's own schemas**
(`ValidationCheckSchema`, `ValidationResourceSchema`), so the two transports refuse the same things —
including `actor`, which both refuse rather than drop. A second copy of those shapes would drift
the first time either learned a field.

Three refusals are the tool's own:

- **No note, no amendment.** `conclude_work`'s rule: the note is the whole of what an operator sees
  when a check they read yesterday says something else today.
- **An amendment that changes nothing** is refused rather than accepted quietly — the caller believes
  it corrected something and would go on believing it.
- **An id both declared and withdrawn** is refused rather than resolved. Both readings are
  defensible and the caller means one of them; the store's withdrawal arm relies on this, and may
  then assume a declared id is never also a withdrawn one.

The origin fence is deliberately **wider than the others**. `conclusionOrigin` and
`partConclusionOrigin` refuse every caller but one because a conclusion is a verdict only one party
is entitled to cast. A check is not a verdict — it is a note about how the goal gets checked, and the
agent best placed to notice one is wrong is whoever is looking at the code. So the whole-issue agent,
a part agent and the assessor all qualify. The fence that matters is unchanged and structural: the
origin comes off the credential, so an agent working goal A cannot amend goal B by asking.

**The validation planner is the one refusal, and by name**: it already has a transport that declares
the entire check set, and two ways to say one thing that disagree about what an omission means is the
drift the split exists to prevent. `validationAmendIssue` refuses the validation planner's own
origin. An ordinary planner has no check-writing transport to be held to, so it is
not a caller this tool has to think about.

One shape is refused for a reason that is not the caller's fault, and says so plainly: a goal with
**no plan** — `covers` names live part slugs, which is a property of the plan, and a goal whose
planner has not written one has no check set to amend either.

### The band

An amendment leaves the check carrying `amendedAt`, the amender's `amendNote`, and — when it
reworded rather than added — a `revision` holding what the check used to say and the reading that was
withdrawn with it. That is the executable form of "you are told when the plan changes", and it is
the half that makes correctability safe: a check quietly rewritten under an operator who already ran
it is worse than one that cannot change at all, because they would go on believing they had checked
something the plan no longer asks for.

| Case                                    | `amendedAt`            | `revision`                            |
| --------------------------------------- | ---------------------- | ------------------------------------- |
| A plan's **first** check set            | unset                  | null                                  |
| Added by an amendment                   | set                    | null                                  |
| Reworded, check was `unrun`             | set                    | `state: null`                         |
| Reworded over a recorded reading        | set                    | the wording and the withdrawn reading |
| Reworded again before any reading since | set to the latest      | carried                               |
| Re-declared word for word               | carried, never cleared | carried                               |

A plan's opening declaration bands nothing: every check in it is new, and banding all of them would
fire the one signal that means "this is not the check you read" on a plan nobody has read yet. A
re-declaration with identical wording carries the previous band forward rather than clearing it —
an operator who has not yet seen the last amendment must not have it wiped by the next replan that
happens to restate the same words.

A **second rewording** of a check whose band still holds a withdrawn reading carries that revision
forward rather than capturing the row it replaces. Between two amendments the check reads `unrun`
while still owing the operator the reading the first one took; capturing that `unrun` would write
`state: null` and erase the withdrawn pass without anybody having recorded anything. The carried
revision keeps the wording the operator actually ran, not the intermediate wording nobody read —
the band is about what they checked, not a diff of the last edit. `amendedAt` and `amendNote` still
advance to the latest amendment. A reading recorded between the two answers the first band, so the
second captures that reading instead (`mergeCheck` in `src/validation/checkMerge.ts`).

**The band clears when the operator records a reading against the new wording**, in
`recordValidationResult`, and by nothing else. That is the only acknowledgement worth having: a
dismiss button would clear it for somebody who had merely seen it. A reset counts, because it is
still an operator act on the check as it now reads.

Because the amendment reaches people who are not at the cockpit, it is stated in two more places:
`outstandingChecks` appends what the change cost to the close-out line, and the ticket comment marks
the check `_(amended after it was passed — needs running again)_`. Both only when a reading was
actually withdrawn — an amendment to a check nobody ran took nothing away. Without them a check
somebody passed and an amendment then rewrote renders as a plain `unrun`, indistinguishable from one
they never got to, which is the single most misleading line either could carry.

## The hand-over

The operator hands one check to the fleet; the harness runs it and reports back, or gives it up and
says why. `POST …/handover` writes `actor`, rule `validate-check` dispatches, `validation_report`
answers.

### `validate-check`

`src/dispatcher/rules/validateCheck.ts`, a `DISPATCH_PIPELINE` entry and a `STAGES` module like any
other rule ([dispatch](dispatch.md#the-rule-book)). A **code** agent — a check runs things — in a
**read-only checkout** of `defaultBranch` ([worktrees](worktrees.md#the-read-only-checkout)), leased under
`validate/issue/<n>/<checkId>`, origin `issue:<n>:validate:<checkId>`. The namespace is
`assess/issue/<n>`'s: git stores refs as files, so nothing bare is ever cut, and the check id is on
both the name and the origin so two handed-over checks get two worktrees. That name is a lease key
and no ref is minted — the agent is told this is not a place to build on, and a branch cut for it
would outlive every check ever run.

Five conditions, and each is somebody's decision rather than the harness's:

- The issue passes the watch gate.
- **The goal is parked as delivered.** A check is executed against the delivered goal; run mid-flight
  it reports a failure about something that does not exist yet — a finding about the calendar rather
  than about the code. A **retained run** counts, `issue-retro`'s reason exactly: this is a rule that
  runs after the work is over, which is when a delivering PR has already closed the ticket.
- `actor` is `fleet`.
- `state` is `unrun`. A settled check carries somebody's answer, and re-running one behind the person
  who settled it would overwrite their reading with an agent's.
- **No live claim.** A desktop session takes a check before it runs it; dispatching underneath one
  would put two things in the same environment against the same procedure, with the second reading
  overwriting the first and neither knowing the other existed. Read through `claimIsLive`, never off
  `claimed_by`, so a claim whose session died means the same thing here as it does to a person trying
  to take one — otherwise a killed session blocks a check from the fleet forever.

**One origin per check, not one per goal.** The origin is what the cooldown and the three-attempt cap
are keyed on, so a shared one would let a check that can never be run spend the attempts of the four
beside it — `pr-ci-gate`'s split against `pr-ci`, argument for argument.

**It is last of every rule that produces work**, below the plan parts — only `validation-failed`,
which is a second opinion on work somebody has already done, and the two Feature desks
(`feature-summary`, `feature-sequence`), which produce no work at all, sit below it. That is
load-bearing rather than tidy. Validation's standing promise is that it blocks nothing; a rule that
could take the final slot from a blocked part or a red build would make the one feature that gates
nothing the reason something else did not run. Ranked there, a handed-over check gets the headroom
nothing else wanted and queues as `waiting` when there is none.

**It fails open and silent**, `issue-retro`'s rule and more cheaply: a crashed or capped agent leaves
the check exactly as it was, `unrun` and still flagged, with no escalation. The flag is already the
ask — a second inbox item would put the same question to the same person twice.

### `validation_report`

`src/validation/report.ts` (pure) and `src/mcp/tools/validationReport.ts`. Takes a `result` and a
required `note`. **The check is not an argument**: it is on the origin, one check per dispatch, so
which check a report concerns is decided by what the agent was sent to do.

A `passed` or `failed` report is refused when the check's `amendedAt` is after the dispatch began. The
desktop channel compares it with the claim's `claimedAt`; the fleet compares it with the task's
dispatch timestamp. The refusal clears the desktop session's held check, quotes the amendment note,
and tells the caller to re-read and claim the current wording. A `blocked` report is still accepted: it
is an account of not reaching the environment, not a reading against either version of the procedure.

The origin fence is the **narrow** kind, and deliberately unlike `validation_amend`'s. An amendment
is a note about how a goal gets tested and the agent best placed to write one is whoever is looking
at the code; a result is a reading, cast about a procedure somebody was asked to carry out, and it is
the one thing on the row an operator will later act on without repeating the work. So only the agent
dispatched for that check may report, and every other caller is refused **by name** and pointed at
`validation_amend`. The refusal matters most for the caller it is most tempting for — the agent that
just built the thing, which has every reason to believe the goal works and no way to have run a check
nobody sent it to run.

| `result`  | Writes                                              | Because                                                    |
| --------- | --------------------------------------------------- | ---------------------------------------------------------- |
| `passed`  | The reading, `resultBy: 'agent'`                    | Attributed, and drawn wherever the reading is — see below. |
| `failed`  | The reading, `resultBy: 'agent'`                    | A real finding about the goal, and worth having.           |
| `blocked` | `actor` back to `human`, the reason, **no reading** | The third answer, and the reason there are three.          |

**The verdict is `blocked`; the record it writes is a hand-back.** Two facts wear one word easily here
and they are not one. `blocked` is what an agent _says_ — it could not carry this check out — and it is
the same word the local ([validation](#local-validation)) and remote ([remote-validation](remote-validation.md)) paths
take for the same fact. The hand-back is what the harness _writes_: `handback_note` on the row and
`actor` back to `human`, through `recordValidationHandback`. That is a check returning to a person's
queue rather than a verdict, so it keeps its name — and the column keeps it for a second reason, that a
renamed column is invisible on every database from before the rename ([store](store.md#migrations)).

The word `handback` as a verdict is **refused by name** rather than quietly accepted: `validateReport`
answers a `result` of `handback` with a refusal that names `blocked`, `RETIRED_TOOL_NAMES`' rule one
layer down ([tool-channel](tool-channel.md#retired-tools)). The templates that carry the word are
operator-overridable, so the deployments that customised most are exactly the ones still saying it, and
a bare enum rejection listing four words leaves an agent guessing at which of them it wanted. Accepting
both is not an option: an alias nothing ever retires is two vocabularies for one fact.

**Why there is a third answer.** An agent that could not reach the environment has learned nothing
about the goal. With only `passed` and `failed` available its options are a lie and silence, and both
are worse than the truth: `failed` flags the goal for a reason that has nothing to do with the code,
and silence leaves an `unrun` check with no account of itself. A hand-back leaves the state exactly
as it was and carries the agent's reason to the operator, where it is usually the one sentence saying
what a person can do that an agent could not. The next dispatch is handed that reason too, so a
re-hand-over does not rediscover the same wall and spend an attempt saying so.

**`resultBy` is drawn wherever the reading is** — the cockpit row, and `_(recorded by an agent)_` on
the ticket comment. All five are drawn apart, `spec` and `script` most of all: a reviewed spec is
repository code a pull request's reviewer read and a one-off script is a throwaway nobody read, and
an operator counting green rows must never be told they are the same evidence. **`agent` is one word
for two channels** — the `validate-check` dispatch, and a sheet's run driving the browser itself — and
that is right rather than lossy: both are the fleet unattended and neither was reviewed, which is the
fact a reader is owed. Where it happened is on the reading, beside the transcript of the agent that
produced it ([remote-validation](remote-validation.md#the-reading-an-agent-produced)). "An agent says this passed" and "I ran it and it passed" are different facts, and
the whole feature exists to stop the second being assumed from evidence that only supports the first.
The ticket says it only for the agent: a validation checklist already means a person checked it, and
the exception is what a reader deciding how much a tick is worth is entitled to know.

### What withdraws a hand-over

**Exactly what withdraws the result**, and that is one rule rather than two. A reworded check loses
its reading _and_ its `actor`; one re-declared word for word keeps both. Both were decisions an
operator made about wording that no longer exists — a check reworded to say "log into the test
environment" and still assigned to the fleet would be run by an agent nobody handed it to — and the
amendment band is already in front of the operator saying what changed, which is where the decision
to hand it over again belongs.

A hand-back is cleared by the next reading, on the band's terms and for the band's reason: it says
why the last dispatch came to nothing, and somebody who has since recorded a reading has moved past
it. Handing the check over again does **not** clear it — the next dispatch is briefed with it, and
clearing it here would be destroying the only copy of the thing that stops the re-hand-over
rediscovering the same wall. What stops the old reason being drawn beside a check now in flight is
the reader: `whoOwesIt` answers on the `actor` first, so a check with the fleet renders
`(handed to the fleet)` whatever the row still carries.

Off the cockpit, `outstandingChecks` says which of the two a check is in — `(handed to the fleet)` or
`(handed back — …)`. Without them both render as a bare `unrun`, which is the same word for "nobody
has got to it", "an agent is about to" and "an agent tried and could not". The note is not prefixed
with who gave it up, because `handbackReason` has already opened it with "An agent" or "A desktop
session" — and the `by` on that sentence exists precisely because the two mean different things to
the person reading the row.

## When a check fails

A `failed` reading writes its note, flips the goal's verdict to `flagged` and puts a row on the bench.
It is the one verdict in the harness that says the delivered thing does not work, and like every other
negative verdict it has a consumer — as an assessment that says the goal was not reached reaches
`issue-shortfall` and a red build reaches `pr-ci-failing`. Somebody ran the procedure, watched it fail
and wrote down what they saw, and the fleet looks.

Rule `validation-failed` ([dispatch](dispatch.md#validation-failed--looking-into-a-failed-check)) is
what looks. One **read-only** code agent on the default branch — where the delivered work is —
briefed with the procedure, what a pass looks like, and the reading with its note and who took it.

**It is deliberately not wired through a shortfall**, which is the obvious shape and the one that
must not be built: `VERDICT_EXCLUSIONS` has a shortfall clear the goal's **delivery**
([store](store.md#issue-verdicts-and-the-exclusion-matrix)), and the delivery is what parks the
goal. Recording a failed check as one would un-park it, settle its close-out obligation and decline
the validation bench row as "the goal went back into production" — the reading deleting the rows it
was reported into, and delivered work handed back to the fleet. The two verdicts answer different
questions: a shortfall says the work is not finished, and a failed check says the finished work does
not do what somebody checked it for.

**The diagnosis is the deliverable, and it fixes nothing.** What a failed check needs first is an
account of why, and the endings an agent can honestly reach already have doors: `escalate` for
a real defect, which is a decision about delivered work and a person's to take, and `validation_amend`
for a check that describes something that no longer exists. A failure that is real and not about this
goal — the fixture, the environment, a service that was down — is said plainly in what the agent hands
back. Nothing here opens a pull request, files a ticket or schedules work —
validation's standing promise is that it blocks nothing, and a rule that answered a failed check by
putting a change into the world on its own authority would be the same overreach in the other
direction.

**It cannot record a reading, and that is structural.** `validation_report` resolves which check it
is reporting on from the dispatch origin, and `issue:<n>:validate-failure:<checkId>` is not a shape
it parses — so an agent that could not reproduce the failure and concludes the check "actually
passes" is refused by the tool rather than by a sentence in a prompt. The reading belongs to whoever
took it: they ran the procedure and this agent did not.

**Each reading gets its own attempt budget.** A failed check stands until somebody records something
else against it, so a cooldown window over the check's whole life would give it one budget for ever:
a goal that failed, was fixed, was re-run and failed again would meet a spent attempt cap and get no
second look, exactly where a repeat failure is worth most. The window is narrowed to decisions after
`resultAt` — `plannerVerdict`'s adjustment, against the same failure ([planning](planning.md)).

## The desktop channel

A check that needs a browser, a login and a real environment is a check the fleet cannot run — and
`blocked` is the honest answer to it, not a fix. The fix is that the operator's **own** Claude Code
can run it, on the machine that has all three, and report the reading onto the same row.

So the harness listens on a second MCP socket (`src/mcp/desktop.ts`,
[tool-channel](tool-channel.md#the-desktop-channel)) that the operator's Claude Code reaches through
[the LubbDubb plugin](tool-channel.md#the-plugin), installed **once**.

**Unconditional**, although unlike everything else in this document it has a footprint outside the
harness: every start binds the stable socket, writes a `0600` credential at
`validation.desktopCredentialPath` and rewrites the plugin bundle beside it, all in the operator's home
directory. Nothing downstream of the socket could honour a switch — the cockpit offers the desktop
hand-off on every unrun check, and the dispatcher honours a desktop claim whatever the config says — so
a switched-off channel would hand an operator a `/lubbdubb:check 284:C` that reached nothing, with no
error, no marker and no boot line to say why. A channel advertised unconditionally and delivered
conditionally is a dead end you find by walking into it; the footprint is the price of the offer being
real.

Two consequences worth stating plainly. A hand-edited `SKILL.md` in the bundle is overwritten on the
next start, and one in the installed copy on the next plugin update; there is no setting that stops
either, and each file says so in its own body. And the second harness on a machine is a case every
developer with two checkouts hits: the stable socket is
exclusive, so the one that boots second refuses it, records the conflict and prints an
`unavailable` boot line rather than stealing a running harness's registration. Point it at a
different `validation.desktopSocketPath` (and credential path) to run both.

### The tools

`validation_read` a goal's plan, `validation_claim` the one check you are going to run,
`validation_report` what you saw — plus `plan_read` and `plan_amend` for a discussion
([planning](planning.md)), and `local_run` for [getting the application up](#getting-the-application-up).
Six and no more, and narrowed by construction rather than by a
filter over the fleet's set — this credential is long-lived and lives in a home directory, so the
guarantee has to be that there is no code path from a desktop connection to `conclude_work` at all,
not that a list is currently short.

`validation_report` exists in both channels and is two tools sharing one schema, one set of store
writes, one hand-back wording and one refusal of a result against wording amended since the run began.
What differs is where the check comes from: the fleet's from the origin it was dispatched on, the
desktop's from what the session claimed. Both are the same rule — **which check a report is about is
settled before the report rather than by it.**

**A check against a deployed environment's tenant is not claimed here at all.** Remote validation
([remote-validation](remote-validation.md)) is run by the harness under its `(environment, tenant)` lock, so the
desktop channel's tools for it — `remote_validation_read` and `remote_validation_run` — only ask:
they are the sheet's controls, never a way to take the reading from this machine.
→ [tool-channel](tool-channel.md#remote-validation-from-the-desktop)

### The claim

**One check at a time, across the whole harness.** Not one lock per check, and that is the operator's
own constraint rather than a limit invented here: there is one working copy, and two things reaching
for it is the failure. A per-check lock would happily let two sessions take two checks and fight over
the same checkout.
A second claim is refused by name, pointing at the check that holds it.

A claim is released three ways, and needs all three:

- **The report lands.** The reading is in, so the run is over — including a hand-back.
- **The session's socket closes.** Closing the terminal is how a desktop run normally ends. The
  release is per **connection**, not per credential: two terminals share one token, and a claim that
  belonged to the credential would let the second release the first one's check.
- **It expires**, after `validation.desktopClaimMinutes`. The case neither of the others can cover is
  a harness killed between the claim and the release, and without an expiry that leaves a check
  blocked from the fleet forever with no way back short of editing the database.

An **amendment that rewords a claimed check releases the claim**, by exactly the predicate that drops
the result and the hand-over. Somebody is running that check right now against wording that no longer
exists, and the amber band is in front of the operator saying so. A result from that run is refused
by `validation_report` rather than clearing the band: the caller must read and claim the new wording
before reporting `passed` or `failed`. A `blocked` report remains valid, because it records only that the
environment could not be reached and no reading was taken.

### What a desktop reading is worth

`result_by` is `desktop`, which is neither of the other three and says so wherever the reading is
drawn. `operator` means a person carried the steps out — what a validation checklist already means,
which is why it is the one that draws no marker. `agent` means the fleet ran it unattended. `desktop`
means the operator's own Claude ran it at their keyboard: stronger than the fleet's, because it
reached the real environment, and weaker than a person's, because no person did the steps. A reader
deciding whether to re-run a check before closing a goal is deciding on exactly that difference.

**`spec` is the fourth**, and it is stronger than `agent` for the reason `desktop` is: a reviewed
spec ran against a real environment and a report said what happened, with no model between the run
and the reading. It is still not `operator`, because nobody watched. A `spec` reading may only be
written over `unrun` or over another `spec` reading — a reading a person, an agent or a desktop
session took is theirs, and overwriting it is the harness deciding it knows better than whoever
watched the thing happen. → [remote-validation](remote-validation.md#what-a-spec-reading-is-worth)

### The skill

The plugin's job skills ([tool-channel](tool-channel.md#the-plugin) has the full list), one per job,
each a static `plugin/skills/<name>/SKILL.md`: `/lubbdubb:check 284:C`, `/lubbdubb:plan 284`,
`/lubbdubb:run 284`, `/lubbdubb:ask 284 …`, `/lubbdubb:fleet`, `/lubbdubb:next`,
`/lubbdubb:order 500`, `/lubbdubb:file`, `/lubbdubb:clarify 284`, `/lubbdubb:describe 390:validate`,
`/lubbdubb:feature 500` among them. **The `lubbdubb:` prefix is not optional**: a plugin skill is never
reachable unqualified, so a command written without it reaches nothing.

`feature` is [owned by tool-channel](tool-channel.md#talking-about-a-feature): a conversation about a Feature
rather than one goal, read through `feature_read` and handed to `order`, `file` or `plan` for
anything it would change. `fleet` is about the harness rather than about a goal and is
[owned by tool-channel](tool-channel.md#watching-and-steering-the-fleet); what matters here is only that a
question with no goal number in it is that job. **Filing is the one job that starts from nothing**,
and it is the reason a wish with no number in it — "we should fix the export" — is a job here at all
rather than a conversation: nothing in LubbDubb works from a sentence said at this keyboard, and the
ticket is what starts it. The `file` skill reads `ticket_target` before it drafts, states the rubric
in its own words, drafts the ticket, then goes over the acceptance criteria with the operator
as a step of its own — taking their loose words ("consistency", "use the component library") and,
against the open repository, turning each into a criterion that names what it must match — because
whatever the criteria leave unsaid the building agent decides alone. In the same step it asks how the operator would
judge the change once live, adds what it would look at itself, and writes both under _How we'll know
it worked_: not a check against the proof plan the planner writes later, but the operator's view put
where the planner reads it, so each side can add what the other missed. It shows the whole ticket and
waits, and files through `job_create` — never a `gh` or
`az` command, which is the one mistake a session with a shell and a repository open is most likely
to make and the one that cannot be seen afterwards
([jobs-and-tickets](jobs-and-tickets.md#filing-one-from-the-desktop-channel)). The rubric — _What a ticket has
to say_ — is one bar whether a ticket is being drafted or rewritten, so `clarify` carries a copy of
the `file` skill's subsection word for word: a skill cannot include another's text, and the two must
be edited together.

`clarify` is where the ticket comment a refused goal carries sends its author
([issue-pickup](issue-pickup.md#the-comment-on-the-ticket)): the skill reads the verdict and its `missing`
list through `goal_read`, measures the ticket against that same rubric, works through the list with
the author against the open repository, goes over the acceptance criteria and how they would know it
worked the same way the `file` skill does, drafts the whole rewrite — title and body, because the hold
ends on the description changing and the next agent reads the description — and gets it onto the
ticket through the tracker's CLI where one is signed in, or hands it over to paste. It says plainly
that a reply does not restart the goal, and it treats `goal_gate`'s `workable` as the override rather
than the fix. `ask` settles nothing: [`goal_read`](tool-channel.md#answering-a-question-about-a-goal)
hands back the harness's record of a goal and the skill says what to do with it. Its longest section
is about the one way a session with the repository open gets a question about a run wrong —
reconstructing a plausible history from the code, which is the one answer an operator cannot tell
from the real one — and about `unknown` on an environment not being `absent`.

They are static `.md` files: `writePluginBundle` reads `plugin/` beside `src/` at boot and copies
it out ([tool-channel](tool-channel.md#the-bundle)), and a compiled build copies the folder as written
(`scripts/testBuild.ts`) rather than hoping an asset rule catches it. There is no second copy under
`docs/`: one of them would be the stale one.

The skills are the interface, not a convenience. Without them the operator types the same six
sentences at their Claude every time — which is the friction the whole channel exists to remove.
`check` says what the three answers mean, that `blocked` is
a right answer, and the two things a session with the repository open is most able to do wrong:
report `passed` from evidence it did not gather, and change code to make a check pass. `ask` carries
the same shape of warning for the same reason — a question is answerable wrongly and confidently —
plus the one line that keeps the read a read: change nothing, and offer `plan` if the answer turns out
to be that the plan is wrong. Everything about _how_ to run a given check comes back from the tools,
which read the live plan; a skill that restated any of it would be a second copy of the procedure,
drifting.

**One section is appended to every skill rather than written into its body**: where LubbDubb's
_own_ checkout is, when `installRoot()` resolves one (`writePluginBundle`, handed the root by
`publishPlugin` in `src/server/main.ts`). The session a skill is written for opens on `repoRoot` —
the repository the fleet **works on** — and the cockpit's
[Claude Code hand-off](cockpit.md#the-top-bar-and-the-panels) collects plenty of questions that
are about the harness instead: why nothing picked a goal up, why a rule did not fire. Answered from
the harness's output those get the shape of confident wrong answer `ask` already warns about. The
note says to read the record first and the source second, and to change nothing in that checkout — it
is the running harness, and the fleet cuts its worktrees from it. Appended and not spliced in, the
prompt templates' rule: a path interpolated into the body is a second thing to keep in step. A
deployment running from a tarball resolves no root and gets the bodies unchanged, because a section
naming a directory that is not there is worse than no section.

The bundle is always rewritten, and each skill says so in its own body — telling an operator's edits
from a stale copy has no honest implementation, and a skill that silently stopped being refreshed
would describe a channel that had since changed. Its version is a digest of what it carries, so a
build that changed a skill reads as `stale` and the cockpit asks for the update
([cockpit](cockpit.md#the-plugin)). There is no key to stop it: the skills are the channel's interface,
so a channel running without them is the channel failing at the job it was turned on for.

### Starting a run from the cockpit

Every other runner of a check is started from the check's own row: a reading is recorded there, and
the hand-over puts an agent on it. A desktop session is not, and cannot be — the claim is taken from
the operator's own Claude Code over a socket a browser has no reach into, so the cockpit has no way
to begin one. Left at that, the third runner is the only one with no trace on the surface that
manages the other two, and an operator reads a validation plan that offers a hand-over to the fleet
and says nothing about the machine in front of them.

So an unrun check draws **Open in Claude Code ↗** beside the fleet hand-over: an `<a>` carrying
`claude://code/new?q=/lubbdubb:check <issue>:<letter>&folder=<config.desktopFolder>`, built by
`DesktopLink` (`web/src/components/DesktopLink.tsx`) over `checkPrompt`
(`web/src/cockpit/desktopLink.ts`). It records nothing, claims nothing and reaches no
socket of the cockpit's own; it opens that client on the goal's checkout with the command already in
the box, and the run begins when the operator sends it, rather than leaving them holding a line to
paste somewhere they still have to go and find.

Three properties, all asserted in `test/validationDesktopPrompt.test.ts`:

- **The address is the goal's number and the check's stored letter**, which is the pair the skill
  resolves a check by. Derived from a row's position it would render correctly and address a
  different check after the next amendment — the failure [the letter](#the-letter-is-assigned-never-positional)
  exists to prevent, one layer up.
- **The link carries the folder.** Without it the session opens wherever that client was last, which
  is a Claude with no sight of the goal it was sent to check.
- **The command is in the control's title as well as in the link.** A deep link reaches only the
  machine the browser is on, and a client that is not installed answers nothing at all — so a command
  living only in the `href` leaves an operator with a control that did nothing and nothing to type
  instead.

It is offered on every unrun check rather than only a nominated one, the hand-over's rule for the
hand-over's reason: `fleetCandidate` is an argument about the fleet and says nothing about the
machine the operator is sitting at.

### Getting the application up

A check that says "open the page and click the thing" is unrunnable until somebody knows how to get
the page up. The procedure is written by a planner reading the repository, which is the one thing in
the deployment that cannot know the answer.

The fleet can be sent to drive it — [local validation](#local-validation), an operator pressing a
button on a goal still in flight. It is **not a check and records no reading on
one**: a check is a procedure somebody declared and a reading somebody took against the _delivered_
goal, and its agent has no reachable code path to `validation_report` at all. What it does have is a
test plan of its own, written against the diff, and the goal's checks are handed to it as input.

That is [local runs](local-runs.md), and it is a subsystem rather than a paragraph here
because the harness **owns the environment**: one dev environment on the machine, one goal's code in
it at a time, started and stopped from the cockpit or from a session, with a record of which. What
this document needs from it is two sentences.

`local_run` on the desktop channel reports what is running and, given a goal, starts it — so a session
carrying out a check asks for the application rather than starting one itself, and the thing it asks
is the same thing the cockpit's own control asks. And **`running` is not a reading**: it means the
session that brought the environment up did not fail, not that anything answered on the port. The
tool's reply says so in as many words, because a check reported `passed` on the strength of a status
is precisely the outcome this whole channel exists to prevent.

## Local validation

`src/validation/local/`. The fleet driving the machine's **one** dev environment and saying whether a
goal's changes work: an operator presses a button — or, under `localValidation.auto`, the harness
presses it for a delivered goal with green CI ([the automatic press](#the-automatic-press)) — the harness brings the goal's code up
([local-runs](local-runs.md)), and one agent writes a test plan for the change, waits for the environment,
sets up the state the plan needs, drives the running application through the plan, and reports.

Everything else in the harness reads the work. This is the one thing that **runs** it.

While [the local queue](local-queue.md) is on, the automatic press and rule `local-validation` are
not run, and the queue's own entries take the press's place ([local-queue](local-queue.md#what-it-replaces)).

### What local validation is not

Stated first, because each boundary is a thing the harness already does and would otherwise be
re-litigated:

| Not                              | Because                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A validation check               | A check is a procedure somebody declared and a reading somebody took against the **delivered** goal ([validation](#)). This is an exploratory run against work still in flight, and it writes no reading on any check.                                                                                                                                           |
| A test suite                     | `npm run check` runs on every branch, and had already passed on every goal this is ever pressed on.                                                                                                                                                                                                                                                              |
| A code review                    | `pr-review` reads the diff. This opens the thing and uses it.                                                                                                                                                                                                                                                                                                    |
| A shortfall                      | A shortfall says the work is not finished and clears the goal's **delivery**. A failed validation says the finished work does not behave. → [when it fails](#when-it-fails)                                                                                                                                                                                      |
| A gate                           | Nothing here holds a dispatch, a merge, a conclusion or a close. A `failed` reading schedules a fix and changes no verdict.                                                                                                                                                                                                                                      |
| A run against a real environment | This drives the **machine's own** dev environment, exploratively, against work still in flight. Running the project's reviewed specs against an environment somebody deployed to, after the goal's work has arrived there, is [remote-validation](remote-validation.md) — and that one writes `spec` readings onto the goal's checks where this one writes none. |
| Automatic                        | Opt-in, and the operator's environment is never the price. `localValidation.auto` presses for a delivered goal with green CI only when the machine's one environment is free or was started by its own last press. → [the automatic press](#the-automatic-press)                                                                                                 |

### The local row

`local_validations`, one row per press, `src/store/localValidations.ts`. Kept after it ends —
`local_runs`' rule: a validation abandoned because somebody swapped the environment is the case an
operator actually hits, and its reason has to be readable afterwards.

`pending` → `dispatched` → `passed` | `failed` | `blocked` | `skipped` | `abandoned`.

- **`skipped`** is an automatic validation's answer that the change has nothing a user could see — [nothing to see](#nothing-to-see).

- **`blocked`** is the third answer and the reason there are three, and it is the **one word every
  validation path takes** for the fact: an agent that could not reach or confirm the environment has
  learned nothing about the goal, and with only `passed` and `failed` available its options are a lie
  and silence. It dispatches no fix, because it carries no finding about the code. The catalogue path
  answers the word `handback` with a refusal naming this one ([`validation_report`](#validation_report));
  `handback` there is the _record_ a check has gone back to a person, which is a different fact from a
  verdict.
- **`abandoned`** is the harness's answer rather than the agent's: the environment went away, the
  agent ended without reporting, or the operator called it off. The note says which.

**One column carries both the lifecycle and the verdict, and that is the shape the row wants.** A
local validation _is_ a run: it is opened by one press, ends exactly once, and never runs again, so
`pending`/`dispatched` and `passed`/`failed`/`blocked` are values of one state machine and no pair of
them can be true together. `remote_runs.status` is the same shape for the same reason
([remote-validation](remote-validation.md#a-runs-status-vocabulary)). What `validation_checks` separates is
separate because its unit of account differs: a check is a **catalogue row** that outlives any number
of readings, so its `state` is the current reading and its claim and hand-over columns are about the
attempt in flight. Splitting this column would buy no expressible state, and would cost a nullable
verdict column whose null means _not ended yet_ — a meaning-bearing null, so a migration with a
backfill ([store](store.md#when-a-null-means-something)) — plus every query, the wire type and
the cockpit's word and tone maps rewritten around it.

#### The pin

`run_id` and `commit_sha` record **which environment the plan was written against**, and that pin is
the whole correctness of the feature.

`validationRunStale` (`src/validation/local/stale.ts`) is the one predicate, asked by the rule before
it dispatches, by `local_validation_report` before it records, and by the desk's sweep before it
abandons. Three copies would be free to disagree, and the disagreement that matters is quiet: a
report accepted against a checkout that has moved is a reading of code nobody asked about, filed
under the goal as though somebody had run the plan.

Four things count as a different environment, and each of them is one:

| Reading                | What happened                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| Nothing live           | The run was stopped, or it failed.                                                        |
| A different run id     | A swap, or a restart of the same goal — a different environment either way.               |
| **A different commit** | A refresh moved the checkout under a running server. The id stands and the code does not. |
| `stopping`             | A teardown in flight is an environment on its way out.                                    |

The third is the arm a plain "is anything live" check would miss, and the one that produces the most
confident wrong answer. A row or a run from before the commit was recorded reads as **unknown and is
refused**, because a validation is the one reading that must not be about a checkout it cannot
identify.

### The press

`POST /api/issues/:number/validate-locally`, `{swap?, refresh?}`. In order: refuse if a row is
already open on this goal; refuse **409** if a different goal's run is live and `swap` is not set,
naming what is running; start (or swap, which is the same call —
[local-runs](local-runs.md#one-at-a-time)); refresh first where the operator asked and the checkout would
actually move; record the row against the run that is now up; broadcast; run a cycle.

**Two consents, and both can only be given before the runner is called.** By the time `start` is
reached the previous environment is already coming down, and a refresh is a `reset --hard` under a
running server. So the cockpit asks, the modal is the asking, and the route's 409 is the backstop for
the race between the draw and the click.

**This route runs a cycle**, unlike every route in [local-runs](local-runs.md). A validation is work: the
rule below dispatches into the _beginning_ of the bring-up, and waiting for the next heartbeat would
spend those minutes on nothing.

`POST …/validate-locally/cancel` settles an open row `abandoned`. It is required rather than a
convenience: an operator who kills the validator from its drawer otherwise leaves a `dispatched` row
nobody will ever report against, and the control on the goal stays absent for good.

### The automatic press

`LocalValidationAutoPress` (`src/validation/local/auto.ts`), the `localValidationAuto` pass in the
`afterReviews` phase, directly below the desk's sweep. `readWorld`: it only runs on a cycle that read
the world, because what it acts on — a delivery, CI, a pull request's head — moves there. **The pass
only chooses; it never waits on the environment.** Bringing one up means stopping what is there, which
is a whole agent turn under `localRun.stopInstruction`, and the walk awaits every pass
([pulse](pulse.md)) — so the start runs in the background, one at a time, and once the row is
written it requests a cycle through the same retrying `CycleTrigger` an agent's end does, which
dispatches the validator. Off unless `localValidation.auto` is on **and** `localRun.instruction`
is set; with nothing configured to start there is nothing to press.

**What it presses for.** An open goal (`issue:<n>`) with a **delivery** verdict — the work is
finished — whose run target (the same `localRunChoices` the runner would pick) has an open pull
request (`prState` open) with `ciStatus` `passing` and a `headSha`. The target is read through the
runner's own `choicesFor`, off the stored baseline, so it is the ref `start` will accept. The local clone must already have that commit at
the target (`previewCommit`); a checkout that has not fetched it yet waits for a later pulse rather
than validating code CI never saw.

**And for what has already merged.** A goal whose work merged before anything pressed for it — a pull
request that merged inside a pulse, or a goal whose CI was never green while it was open — is pressed
from `goal_landings` ([environments](environments.md#recording-a-landing)) rather than from the world, because
`closedPullRequests` is a window and a landing is not. A goal qualifies when it has a landing **confirmed** on the integration branch
(`on_integration = yes` — an unasked one may not be in the clone yet, and the press checks no tip for
a merged goal), its run target is now `null` (no open pull request of its own and every part
merged or settled — the goal is all in), and nothing has read it: its latest row is absent, or is
`blocked` or `abandoned` (neither says anything about the code) and was requested before the newest
landing. A `passed`, `failed` or `skipped` row from before the merge already read the goal's head. It runs on the **integration branch**, so a
failure dispatches no fix ([when it fails](#when-it-fails)) and what fails may not be this goal's.

**Only merges after it was switched on.** A landing counts only from the instant the press first saw
`localValidation.auto` on, kept in `connector_state` under `localValidation.autoSince` and cleared when
that key — and nothing else — is turned off — so turning it on validates what merges next rather than queueing every goal ever
merged, a restart does not move the line, and turning it off and on again draws a new one.

Both kinds together, ready-time first (a delivery's `decided_at`, a landing's `merged_at`), **one press
per pulse**.

#### Nothing to see

A press is made for every ready goal, and some goals change nothing a person could see — a refactor,
tests, tooling. The **validator** decides, not the press: an `auto` row's briefing **appends** a
section ([dispatch](dispatch.md#prompt-templates)) telling it to read the diff first and, if nothing
reaches a user, report `skipped` with one sentence why and drive nothing. `skipped` is a settled
status like `blocked`: no reading about the goal, no fix, no notification, and it counts as the
commit's run, so the press does not come back for it. **Only an `auto` row may be skipped** — a
validation a person asked for is refused `skipped` by the desk, pointed at running the plan or
`blocked`, because a person who pressed the button wanted it driven.

**What it never does.**

- **Take the operator's environment.** It acts only when nothing is live, or the live run is the one
  its own last press brought up (`requested_by = 'auto'`, same `run_id`, settled) and is not stopping —
  asked again immediately before `start`, after the tip reads, so a run the operator started meanwhile
  is never superseded.
  An environment the operator started, or one with a validation still open, is left alone — the
  route's swap and refresh consents exist so a person's session is not torn down under them, and a
  pass has no one to ask.
- **Run a commit twice.** A goal whose latest row is on the commit it would run is skipped whatever
  that row's status: a pass stands, a failure has dispatched its fix (whose push is a new commit, and
  validated in turn), and a run the operator called off stays called off.
- **Press for a goal the rule cannot dispatch.** Both kinds are drawn from the dispatcher's world —
  live issues and retained runs, not an abandoned one — so the row it writes is one the rule can find.
  What the press cannot see is the watch gate; an `auto` row the rule still never takes (a goal paused
  meanwhile) would keep the environment from ever being the press's again, so the desk's sweep
  abandons one still `pending` fifteen minutes after it was requested.
- **Retry a refused start.** A `start` that fails is recorded through `errors.record` once and the
  goal-commit pair is not tried again by this process.

**What it does not try to read.** An operator who stops the environment a press left up has freed the
machine, and the next delivered goal takes it; turning `localValidation.auto` off is what keeps it free.
A row on a commit is final even when the bring-up died under it (`abandoned`); the button re-runs it.

What follows a press is the operator's path exactly: the same row (marked `requested_by = 'auto'`),
rule, agent, recording and fix. The environment it brought up is left running when the run settles,
as the button leaves it; the next press swaps it, or the operator stops it.

### The dispatch — rule `local-validation`

`src/dispatcher/rules/localValidation.ts`, a `DISPATCH_PIPELINE` entry and a `STAGES` module like any
other rule ([dispatch](dispatch.md#the-rule-book)).

- A **code** agent — a validation runs things — in a **read-only checkout**
  ([worktrees](worktrees.md#the-read-only-checkout)) leased under `validate-local/issue/<n>/<id>`, origin
  `issue:<n>:validate-local:<id>`. The name is a lease key and no ref is minted.
- **Pinned to the commit, not the branch.** The branch moves — an agent may push to it while this is
  running — and a plan written against a different tree from the one being driven is the quiet form
  of the failure the pin exists to prevent.
- **It fires while the environment is still `starting`.** A bring-up is minutes inside one turn, and
  the most useful thing an agent can do in that window is read the diff and write the plan. Waiting
  for `running` would spend the wait on nothing.
- **Directly behind `manual-job`, where `validate-check` is last.** That rule is a standing
  obligation and must never take the last slot from real work; this is a person at a screen waiting
  for something they asked for, with an environment already burning on their machine.
- **A row on the integration branch dispatches on a retained run.** A merge usually closes the issue,
  and the world snapshots open issues only, so the goal of a [merged press](#the-automatic-press) is
  often there only as a retained run; the rule takes it, and nothing else — an issue in neither (an
  abandoned run, say) is not dispatched for. A live issue still answers to the watch gate. The
  briefing carries the goal's merge commits (`DispatchContext.goalLandings`), because on the
  integration branch there is no branch diff to read.
- **No cooldown budget and no escalation.** A row is one press rather than a standing signal: it is
  re-proposed each pulse until it dispatches, the operator calls it off, or the environment goes
  away. One agent per row is the store's `WHERE status = 'pending'` on the dispatched flip, which is
  what makes it true across a restart.

Everything the agent cannot act without is **appended** to the rendered `local-validation` prompt,
never interpolated ([dispatch](dispatch.md#prompt-templates)): the goal, the plan, the goal's
validation checks as **input**, the environment's URL, directory and commit, the operator's
`localValidation.instruction` and `localValidation.setup` verbatim, whether it has a browser, and the rules of the run. Ports and
the session's output tail are deliberately **not** appended — they are live, and a copy frozen at
dispatch would be minutes stale. `local_run_read` answers those.

#### Setting the environment up

A local snapshot rarely holds what a change needs: a flag left off, a module not enabled for the
tenant, no records of the right shape. Forbidden to touch the environment, the agent could only
report `blocked` — no step run and no evidence either way, on the **normal** case for any feature
behind a flag. And the environment is the machine's own dev stack, typically restored from a
snapshot on every bring-up. The briefing does **not** tell the agent its writes are undone — that is
the operator's fact to state, in `localValidation.setup`, since a stack that keeps its database
would make the claim false.

So the line is drawn between **state** and **code**:

- **The state is the agent's.** Once `running`, it may change the environment's flags,
  configuration and data by any means the project offers — the application's UI and APIs, reads and
  writes straight against the local store, the project's own scripts and skills, fixture files it
  writes and uploads.
- **The code is fixed.** The checkout stays read-only, nothing is committed or pushed, and set-up
  scripts and fixtures go in the output directory's `setup/` subdirectory, never the repository — and
  never loose in the output directory itself, whose top-level media files the desk reads as the run's
  screenshots and recording. A workaround that skips the
  broken behaviour is still the test not being run.
- **The session is the operator's.** The agent never starts, stops or restarts the environment, nor
  types into the session bringing it up; state changes go through the running application or its
  store.
- **It is planned and reported.** `local_validation_plan` takes a `setup` section (what the plan
  needs and how it will be created), recorded under a `## Set-up` heading in the row's `plan`;
  `local_validation_report` takes `setup`, the list of every change made — and of any state the plan
  relied on that was already there — stored on the row (`NOT NULL DEFAULT '[]'`), drawn on the card
  and handed to the fix agent; a pass is judged against the setup that produced it.
- **A set-up step that fails because of the change under test is a finding** — `failed`, not
  `blocked`.

[Remote validation](remote-validation.md) is untouched: it stays read-only against shared
environments.

#### The browser

`localValidation.browser` is **one configuration block read by two dispatches**: this one, and a
remote validation sheet's own run ([remote-validation](remote-validation.md#the-browser-the-run-drives)). What a
browser is and how it is launched is the same question in both places, and a second key beside it
would be a second answer to it. What stays local is everything below about _this_ run — the one dev
environment, the window the operator is watching, and the profile; what the remote run substitutes is
its own artefact directory and a profile of its **own**, per environment, because a persistent profile
may be held by one browser at a time and the account that reaches an acceptance deployment is not the
one that reaches this machine.

There is no browser inside a headless `claude -p`: Claude in Chrome and computer use both require an
interactive session and refuse print mode. So the launch carries a **second MCP server**,
`localValidation.browser`, beside the harness's own — one `--mcp-config` document either way, with
the grant derived in `src/mcp/names.ts` like every other
([tool-channel](tool-channel.md#launch-flags)).

It is **server-level** (`mcp__browser`), unlike the fleet's enumerated grants, and that difference is
the argument: our tool set is ours and a name with no module is a compile error, where an extra
server's tool set belongs to whoever wrote it. Enumerating theirs would be this repo keeping a copy
of somebody else's API — stale the first time they add a tool, and stale in the silent direction.

`{outputDir}` and `{profileDir}` are substituted into its `command` and arguments at dispatch, beside
`{node}` and `{playwrightMcp}` (below); any other `{name}` is left as written. The profile is one
directory for the deployment, not one per run: a login the operator completes once in a visible
window is one every later validation inherits, and a persistent profile may only be used by one
browser at a time — which is safe here, because there is one environment and therefore one
validation, and because the remote run's profile is its environment's own and never this one.

**The prompt offers it as a claim, not a fact.** Whether the server actually
connected is not something config can know: it is fetched and launched at the same
moment the agent is, so it can be missing because the machine is offline, because
the package is blocked, or because there is no browser installed for it to drive —
and the last of those does not surface until the first page. Nothing here reads the
init event's `mcp_servers` list, so the agent is told to check before planning
around it and told which answer a missing browser is: `blocked`, never `failed`. A
failure dispatches a fix agent, and a browser that would not start is not a defect
in the goal.

**`null` is a real configuration.** An API-only project validates through the API and the logs
perfectly well; the prompt says there is no browser and the agent reports `blocked` for any step that
needs a screen rather than describing one it did not see.

**A block that uses the bundled server, where the bundle does not resolve, never reaches an agent.**
`substituteBrowserArgs` (`src/validation/local/policy.ts`) never returns a server whose `command` or
`args` still carry `{playwrightMcp}`: for a block that uses the bundle (`usesBundledServer`) it answers
`{ refused }` instead, with the same message the boot preflight records (`brokenBundle`: "The browser
cannot start: the bundled @playwright/mcp is not usable — _reason_. Run `npm ci`."). A half-filled
server would launch as `node {playwrightMcp}`, exit at once with `MODULE_NOT_FOUND`, and reach the
agent as `CONNECTION_CLOSED` — a `blocked` that names neither the cause nor the fix, on every
validation, while the one boot error sat unread. So the refusal is **settled at dispatch** rather than
reported by an agent: `LocalValidationDesk` settles the row `blocked` with that message as its note
when it is requested, and again on its sweep for any row still `pending` (the block is read live, so
one configured after the press counts), recording an error each time; and rule `local-validation`
proposes nothing for a row whose browser is refused. No agent is spent, and the fix is on the row the
operator is looking at. A repaired install is picked up by the next press without a restart, because
`bundledPlaywright()` keeps only a success. A block that names its own package is never refused for
the bundle — it does not use it.

#### The recording

The run is **recorded as a video**, because the operator judges it by watching it: a video of the
steps is evidence nobody has to reproduce to believe, where a summary is the agent's own account. The
default browser is launched with `--caps devtools`, which gives it `browser_start_video`,
`browser_video_show_actions`, `browser_video_chapter` and `browser_stop_video`. The briefing asks the
agent to start recording once the application is open, label every action on screen, open a chapter
before each step of its plan — named by the check's letter where it serves one — and stop the
recording before it reports, since a video that is never stopped is never written. Chapter cards are
burned into the video itself, so the cockpit needs no chapter list of its own.

**No `filename` is passed**, so the video lands in `{outputDir}` under the browser's own name — the one
directory the desk lists and the file route serves. **A missing video tool is not a finding and not
`blocked`**: an operator whose own `localValidation.browser` does not enable the capability gets an
unrecorded run. The remote run drives the same server, so the tools are
on offer there too, and its briefing asks for one in the same words — `recordingInstructions`
(`src/validation/recording.ts`) is the one copy ([remote-validation](remote-validation.md#the-runs-recording)).

**The browser is bundled, and its ffmpeg revision is derived, never kept by hand.** `@playwright/mcp`
is an exact-pinned dependency in `package.json`, so `npm ci` installs it with the `playwright-core` it
wants and the lockfile holds the version. The default launches its entry point from `node_modules` with
the harness's own `node` (`{node}`, which is `process.execPath`) — no `npx`, no fetch at spawn, and no `@latest` possible.
Playwright writes video with its own ffmpeg build, installed per revision under the Playwright cache
(`ffmpeg-<revision>`), and every `@playwright/mcp` release can bundle a Playwright that wants a new one;
`bundledPlaywright()` (`src/validation/local/policy.ts`) reads that revision off the installed
`playwright-core`'s `browsers.json` — the copy `playwright` itself resolves, reached through
`@playwright/mcp`, because that is the one that records. So bumping the one dependency moves the server, its Playwright and the revision together, with nothing to keep in step.

**`npm ci` installs the matching ffmpeg.** The `postinstall` script (`scripts/installFfmpeg.ts`) runs the
bundled `playwright-core`'s `install ffmpeg`, which can only fetch its own revision. A failed download —
a proxy blocking the Playwright CDN — warns and lets the install succeed; `npm ci --ignore-scripts`
skips it. Both are caught by the boot preflight below, which stays as the backstop.

**`{playwrightMcp}` names the bundled server in an operator's own block.** It is substituted, beside
`{outputDir}` and `{profileDir}`, with the bundled entry point's absolute path, and `{node}` — substituted
in `command` as well as `args` — with the harness's own `node`; so a project that needs its own flags
writes `"command": "{node}", "args": ["{playwrightMcp}", "--timeout-navigation", "15000", …]`
and names no package version — the version is the harness's, and moves with it. A block that names a
package itself (`npx -y @playwright/mcp@…`) still works, but its ffmpeg is the operator's to keep.

**Without that ffmpeg the recorder fails quietly.** `browser_start_video` errors, but
`browser_stop_video` still answers with a `.webm` name and no file is written. So the agent is told a
start error means carry on, and that the stop answer's file name is no proof — and it is not asked to
explain a missing video, because the harness reads that for itself:

- **At boot, and again on a live change to `localValidation.browser`**, `ffmpegPreflight`
  (`src/validation/local/ffmpeg.ts`, through `browserPreflight` from `main.ts` and the live config arm)
  checks any block that uses the bundled server — `usesBundledServer`, `{playwrightMcp}` anywhere
  `substituteBrowserArgs` would fill it, the default among them; a block naming its own package names a
  revision this harness cannot know. Each finding is **one** recorded error (`boot`, or `runtime` for a
  live change):
  - **The bundled package cannot be read** (no `bin`), recorder or not: the error names `npm ci`.
    `bundledPlaywright()` never throws — it answers the failure as a message and keeps only a success, so
    dispatch picks up a repaired install without a restart (the recorded error stays until the next boot
    or browser change). Dispatch itself refuses the run with the same message rather than launching a
    browser that cannot start ([the browser](#the-browser)), where a throw at dispatch would abort the whole pass.
  - **A recorder is offered and the bundled Playwright names no ffmpeg build**: the browser still
    launches; only the recording is lost, and the error says so.
  - **A recorder is offered and `ffmpeg-<revision>` is missing** from the Playwright cache (a non-empty
    `PLAYWRIGHT_BROWSERS_PATH`, else the platform's default, with an empty `XDG_CACHE_HOME` or
    `LOCALAPPDATA` read as unset): the error names `node <playwright-core>/cli.js install ffmpeg`, with the full path of the
    `playwright-core` that `playwright` resolves, which need not be the top-level one. Under
    `PLAYWRIGHT_BROWSERS_PATH=0` Playwright installs inside its own package, which this harness does not
    locate, so it says nothing there rather than guess.

  A remote validation run drives the same block ([remote-validation](remote-validation.md#the-browser-the-run-drives)),
  so this check covers it too.

- **On each settled run**, a `recordingStatus` is written beside the report — `kept` where a video is
  there, `missing` where the agent was launched with the recorder (a server whose `--caps` include
  `devtools`) and none was written, `not_offered` otherwise (`recordingStatus`, `recorderOffered` in
  `src/validation/recording.ts`). The offer is read off the **task row's** `mcp_servers`, never the
  live `localValidation.browser`: an operator who edits the browser block mid-run must not change what
  that run is judged to have been offered. Here it is `local_validations.recording_status`;
  the remote run's is its own ([remote-validation](remote-validation.md#the-runs-recording)). Null is _not known_ —
  every row before the column, every row not yet reported, a run reported `blocked` with no video (it may
  never have got as far as recording; one that did record is `kept`), a directory that could not be
  read, and an agent whose task row is gone — so nothing is backfilled. The offer is the reporting
  task's own.
  **`missing` never changes an outcome**: a run with no video is still the pass, failure or block it
  reported. The cockpit draws "not recorded" under the report where it is `missing`.

The servers are recorded on the **task row** (`tasks.mcp_servers`) rather than re-derived at spawn,
`model`'s reason: `AgentManager.resume` rebuilds a launch from the row, and an agent re-attached
without the server it was launched with comes back holding a conversation full of tool calls it can
no longer make.

### The three tools

One module each under `src/mcp/tools/`, named in `MCP_TOOL_NAMES`, all classified `point-of-use` and
named only in the `local-validation` prompt's own tool section
([tool-channel](tool-channel.md#where-a-tool-is-named-to-the-agent)). An addendum entry would advertise them to
every planner and part agent in the fleet, and a `local_run_read` reached for by an agent on somebody
else's branch is a reading of a machine running code that is not theirs.

| Tool                      | Does                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local_validation_plan`   | Record the test plan and its `setup` section. Once, up front — it lands on the goal's page while the environment is still coming up.                                         |
| `local_run_read`          | What the environment is doing now: status, URL, ports, freshness, the session's tail, and the caveat. Reports only.                                                          |
| `local_validation_report` | `passed`, `failed`, `blocked` or — on an `auto` row only — `skipped`, with a summary, every state change it made (`setup`) and — for a failure — the findings. Ends the run. |

`local_run_read` is `describeLocalRun` (`src/localRun/describe.ts`), the **same function** the
desktop channel's `local_run` answers with ([tool-channel](tool-channel.md#the-desktop-channel)). Two names,
because the tools are not the same tool — the desktop one can start the environment and this may only
look at it — but one answer, because the caveat is the point and a second copy of it is a second
thing to get wrong.

**A failure with nothing found is refused**, and that is the schema's one judgement rather than a
field check: a `failed` report dispatches an agent to fix what it lists, and it cannot act on a
verdict with nothing in it. An agent that ran the plan and could not say what was wrong is describing
a run it could not complete, which is what `blocked` is for — and the refusal says so.

**Which validation a report is about is settled before the report rather than by it**, `validation_report`'s
rule. It comes off the dispatch origin, and `localValidationOriginParts` parses `:validate-local:`
alone — so the fix agent below is refused a reading **structurally**, by the parse rather than by a
sentence in a prompt.

Screenshots are read off the row's own directory at report time rather than taken from the agent's
list: a name it invented draws a broken image, and a file it saved and forgot to mention is one the
operator would never see.

### When it fails

Rule `local-validation-fix` (`src/dispatcher/rules/localValidationFix.ts`) puts one **writable** code
agent on the branch that was validated, origin `issue:<n>:validate-local-fix:<id>`, briefed with the
findings and the plan that produced them.

**It is deliberately not wired through a shortfall**, which is the obvious shape and the one that
must not be built: `VERDICT_EXCLUSIONS` has a shortfall clear the goal's **delivery**
([store](store.md#issue-verdicts-and-the-exclusion-matrix)), and the delivery is what parks a
goal. Recording a failed validation that way would un-park a delivered goal and hand its work back to
the fleet on the strength of an exploratory run against a branch — the same overreach
[validation](#when-a-check-fails) refuses one layer over, arriving by a different route.

- **On the branch, not a new one.** That is where the change being validated lives. The executor's
  branch gate defers it while a part agent holds that branch, which is right: two agents on one
  branch is exactly what that gate exists for, and a fix that waits a pulse is the correct outcome.
- **One dispatch per reading**, latched on `fix_task_id`. A fix that crashed is not retried behind
  the operator: pressing the button again is the same decision they made the first time.
- **It opens no pull request.** A push reaches the branch's own PR where there is one, and opening
  one belongs to the work the branch is part of. The branch's own rules — `pr-ci-failing`,
  `pr-review-comment` — pick the push up.
- **A validation that ran from the integration branch gets a ticket instead of a fix**, because there
  is no branch of the goal's to put one on — and the goal's work is still the goal's, so it is filed
  against it. `LocalValidationTicketDesk` (`src/validation/local/ticket.ts`, the
  `localValidationTickets` pass below the executor) files one **bug** through `ticketFiler`
  ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)) per failed reading with findings: related to the
  goal, carrying the **watch label** so the fleet picks it up, its body rendered from the
  `local-validation-ticket-body` template. Type, label and relation are arguments, never sentences
  in the body, which is the one place an override could drop them. **Claimed before it is filed**:
  `fix_ticket_ref` goes from null to `''` first and to the ticket's ref after, so a harness that dies
  mid-filing leaves a claim, never a second bug; a filing that throws releases the claim and that row
  waits thirty minutes before it is tried again, rather than filing — or logging — once a pulse. The
  search key `local-validation:<id>` rides the item, so a duplicate the tracker made anyway can be
  found. A row with no plain goal number is claimed and left. Nothing is filed where
  `trackerCoordinates` names no tracker — the findings stand on the page for a person.
- **A finding may be wrong**, and the prompt says so: it is one agent's reading of a running
  application, taken without being able to ask anybody what was intended. Changing working code to
  satisfy a mistaken finding is the one outcome here worse than doing nothing.

### The desk

`LocalValidationDesk` (`src/validation/local/desk.ts`) is the one owner of every row write and of the
staleness question every writer has to ask. Four things end a row and three of them are not in the
caller's hands, so collecting them is what lets the sweep and the report ask one predicate — and the
store's `WHERE status IN ('pending','dispatched')` guards settle the race between them, so the first
writer is the only writer.

`sweep()` runs **once a pulse above the dispatch** — so the rule never proposes an agent for a row
this beat is about to abandon — **and on every `changed` from the runner**, so a stop or a swap
settles the row at the moment it happens rather than a heartbeat later. The operator who just swapped
the environment is looking at the page.

Its second arm is the one nothing else covers: a `dispatched` row whose task is no longer active. An
agent that crashed, was killed or spent its stall park leaves a row nobody will ever report against.

Its third is the [automatic press](#the-automatic-press)'s backstop: an `auto` row still `pending`
fifteen minutes after it was requested is one the rule will not take, and holding it would hold the
environment from every later press.

### Configuration

Four live keys, deep-merged, project-layerable ([configuration](configuration.md)):

| Key                           | Default                                                                   | What it is                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `localValidation.auto`        | `false`                                                                   | Press without the button for a delivered goal with green CI. → [the automatic press](#the-automatic-press)                                                                                           |
| `localValidation.instruction` | `''`                                                                      | What a validating agent is told about reaching **this** environment: which URL is which, how to sign in, what to leave alone.                                                                        |
| `localValidation.setup`       | `''`                                                                      | How a validating agent reaches the local store and seeds what its plan needs: connection details, seed commands, flag scripts. Appended beside the instruction, so it is not rediscovered every run. |
| `localValidation.browser`     | `{node} {playwrightMcp} --output-dir … --user-data-dir … --caps devtools` | The MCP server that gives it a browser, or `null` for none. A remote validation run drives it too.                                                                                                   |

**The split with the prompt is the whole design.** The `local-validation` template says how to build
a test plan and how to run one, which is the same job on every deployment; the instruction says how
to reach _your_ environment, which is the same job nowhere. Put the URLs and the sign-in quirk in the
prompt and every deployment overriding the template inherits somebody else's; put the method in
config and an operator is maintaining a prompt in a text box.

`localRun.instruction` is its sibling one step earlier: that one says how the environment is
_started_, this one how it is _used_.

**Never a secret.** It is config, it is readable in the cockpit, and a project layer commits it to
the repository. A password here is a password in git; the environments worth validating against are
the ones with a throwaway local login.

Live for the reason `localRun`'s fields are: the instruction is what an operator corrects between one
validation and the next, and a run that came back `blocked` because it could not sign in should be
answerable by editing a text box and pressing the button again.

### Local validation in the cockpit

**A control, a chip and a card**, all on the goal page ([cockpit](cockpit.md)).

The control is **Run it here**, on the **run strip** at the top of the goal's Validate pane, on the
`your machine` line beside every environment that could take a check
([cockpit](cockpit.md#the-validate-pane)). The strip is where a run is started, and the panel
below is where it is read.
Where there is nothing to press the line says which of the three reasons it is — nothing configured to
start the project, no branch of its own, or one already running — **in place of** the control rather
than beside it. Nothing is ever drawn disabled, [local-runs](local-runs.md#the-cockpit)'s rule.

Beside the press, the strip says what the run is and is not: an exploratory run against work in
flight, which answers no check. That sentence belongs at the press because that is where the
expectation is formed — a run started from a pane headed by a check set is started by somebody who may
think it answers one — and the panel's own subtitle says it again where the report is read.

The chip sits beside the plan's validation verdict and inside neither: one is a checklist somebody
keeps, the other is a run somebody asked for. While one is in flight it replaces the control and says
which minute of it we are in — `waiting for a slot`, `writing the test plan`, `waiting for the
environment`, `running the plan`. Those words come off a `phase` **folded on the server**, because it
is a fold of three facts in three places and a cockpit that worked it out would be a second opinion
drawn beside the row it describes.

The card is `localValidation` in `GOAL_SECTIONS` — the fold id is the store's word; what a person
reads is **Runs on your machine**, on the Validate pane, below the check set and beside the other
runners ([cockpit](cockpit.md#the-validate-pane)). Its own card rather than a band inside the check
set, which is the cheaper shape and the wrong one: that card is a checklist against the _delivered_
goal and folds until the work ships, and a report an operator asked for two minutes ago would be
hidden on exactly the unshipped goal they asked about. It opens when there is a row and folds when
there is not.

It draws the status and its lamp, the ref and short commit, doors to the validator and the fix agent,
Call it off while one is in flight, the summary, the findings with their severities and pages, the
recording as a player above the screenshots, the pages visited, and the plan under a fold. A `passed` run reads a step back, the way
a settled check does one card over.

**The screenshots and the recording are served like attachments** — `GET /local-validations/:id/files/:name`, outside
`/api`, on a per-file capability minted into the snapshot
([http-api](http-api.md)). An `<img src>` or `<video src>` carries no `Authorization` header, so a path the browser
assembled would 401 on every authenticated deployment while working perfectly on an open one. The
directory comes from the stored row and the name from the request, so the name is refused as a path
before it is joined and the join is re-confined afterwards.

What is listed is every image (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`) and video (`.webm`, `.mp4`)
in the output directory, read by the desk into the row's `screenshots` column at report time. The
one table of which extension is which is `mediaKind` (`src/validation/media.ts`): the desk
lists by it, and the view tags each file with its `kind`, so the cockpit draws a `<video>` or an
`<img>` without an extension list of its own. The route streams the file and answers a byte range
([http-api](http-api.md#byte-ranges)), so a long recording seeks before it has loaded. A video is deleted
`recordingRetentionDays` after the run ended, and its name taken off the row; the screenshots stay
([store](store.md#recording-retention)).

The **local run panel** carries the same control as `Validate #N`, while the environment is running
and idle. The swap question cannot arise there — the run in front of it is the goal — so the only
question left is the stale one, and an in-flight validation draws its stage in the same line the
run's own turns use.

### What a local row stores

`local_validations`: `id`, `origin_ref`, `run_id`, `ref`, `commit_sha` (named for `local_runs`'
reason — `COMMIT` is a keyword), `status`, `requested_by` (`operator` | `auto`), `requested_at`, `dispatched_at`, `ended_at`, `task_id`,
`fix_task_id`, `plan`, `summary`, `findings`, `visited`, `setup`, `screenshots`, `note`, `recording_status`.
`findings`, `visited`, `setup` and `screenshots` are JSON. `recording_status`, `setup` and
`requested_by` each have their `ALTER TABLE` in `LOCAL_VALIDATION_COLUMNS` — a table being new **once**
does not keep it exempt ([store](store.md)); `recording_status` null is _not known_ and nothing is
backfilled ([the recording](#the-recording)). `requested_by` defaults to `operator`.
`fix_ticket_ref` null means _not yet filed_, so its column comes with a backfill gated on
`ensureColumns` adding it ([store](store.md#when-a-null-means-something)): every `failed` row
already there is set to `''`, or the first boot after the upgrade would file a bug for every
integration-branch failure ever recorded.

`tasks.mcp_servers` is in the `tasks` table's `CREATE TABLE` (`src/store/schema/tasks.ts`). An older
database gets it from the one-time rebuild that kept a task's brief apart from its row
(`TASK_REBUILDS`, `src/store/tasks.ts`), which copies every column the two tables share into a table
that already has it. Without it an older database would read it as absent and every resumed
validation would come back without its browser.

### Local validation tests

`test/localValidation.test.ts`: the pin in all five of its arms, and that unknown is refused rather
than assumed equal; a failure with no findings refused and pointed at `blocked`; the two origins told
apart, with the fix's refused by the validation's parser; the browser's directories substituted; the
extra grant appended to the fleet's rather than replacing them, one `--mcp-config`, no
`--strict-mcp-config`; the rule firing on `starting` and on `running` and on neither of a stopped,
swapped, restarted or refreshed environment; one agent per row; the checkout read-only and pinned to
the commit; the instruction, the URL and the three tool names appended; the setup string appended, the set-up rules in place of "change nothing", a plan's `setup` recorded under its heading and a report's `setup` stored and handed to the fix; the no-browser prompt saying
so; the fix writable on the validated branch, once per reading, and never on the integration branch;
a report against the same run recorded and one against a moved environment refused while `blocked` is
still accepted; a failed reading writing the row and neither a shortfall nor a delivery; every other
agent refused by name; the caveat riding `local_run_read`; the desk abandoning on a stopped
environment and on a dead agent; the route's two 409s with their whole sentences, the 400 naming
`localRun.instruction`, and cancel settling a row and then 404ing; and a screenshot served from the
row's own directory with a traversal refused.

`test/localValidationAuto.test.ts`: the automatic press on a delivered goal with green CI; nothing
while off, undelivered, CI not green, or the checkout behind; an operator's environment never taken;
one goal at a time, a settled auto run handing its environment on, a commit never run twice and a new
one run; a press requesting the cycle that dispatches the validator; a goal merged since auto came on
validated once on the integration branch and dispatched with its issue closed; a merge from before it
came on, and a goal already validated, left alone; `skipped` accepted on an `auto` row and refused on
an operator's; and a failure on the integration branch filing one related, watched bug, once, where a
failure on a goal's branch files none.

`test/localValidationView.test.ts` covers the cockpit's pure half: every status has a word and a
tone, each phase its words, the offer's three arms with the sentence each names, and the two
questions raised exactly when they cannot be answered afterwards. `test/console.test.ts` draws it:
the control offered and absent in each arm, the chip's phases, the card's findings, links and plan
fold, a passed run reading settled, and the panel's button only while the environment is idle.
`test/goalPage.test.ts` covers the fold default; `test/cockpitAuth.test.ts` that the screenshot route
refuses a request carrying no capability.

## Deferral and waiving

Two operator acts with opposite effects on the flag, kept apart because collapsing them would make
one of them dishonest. "The test environment is rebuilt on Thursday" is not "I am not going to check
this".

|              | `deferred`                                      | `waived`                    | `declined`                                      |
| ------------ | ----------------------------------------------- | --------------------------- | ----------------------------------------------- |
| Means        | Not yet, and here is what I am waiting for      | Deliberately not doing this | Not accepting this row into the set             |
| Written      | Any time, on the goal                           | Any time, on the goal       | Once, at the accept gate                        |
| Reason       | Required, with an optional `until`              | Required                    | Required                                        |
| At close-out | **Counts as not clear**, listed with its reason | Counts as clear             | **Counts as not clear**, listed with its reason |

**Deferral cannot be used to reach a clear goal.** That is the whole guard: it takes a check out of
today's work and does not take it out of the count. Otherwise it becomes the quiet exit that `unrun`
is loud about.

**Waiving is also how a check the product has moved past is retired**, and it is the only way
([remote-validation](remote-validation.md#the-sheet-records-intent-and-a-person-retires-it)). Nothing infers that
a check has stopped applying, because nothing can tell that from a check that is failing — and the
guess would be made in whichever direction was cheapest to implement, silently. So the retirement is
an act somebody signs, with a reason, listed at close-out. That it cannot be reached by deferral is
the same guard read forwards: the two are kept apart precisely so the cheap word cannot do the
expensive word's job.

## The flag

`validationVerdict(checks)` (`src/validation/verdict.ts`, pure) answers `clear` — every live check
`passed` or `waived` — or `flagged`, with counts. It is the one answer: the plan sheet, the goal row,
the close-out obligation and the ticket comment all read it, so none of them can have an opinion of
its own about what "clear" means.

**`unrun` is weighted like `failed`, and that is the point.** A failed check is loud already. With
every check the operator's, the realistic failure is the set nobody got to — so the verdict counts
silence as a finding rather than as an absence. It is the same refusal `undeclared` makes: a verdict
nobody cast is not a verdict.

A plan with no checks is `clear` with a total of zero, and the per-goal reading shipped to the cockpit
is **null** rather than clear. Those are three different facts and the chip draws only two of them:
nothing was declared, so nothing is outstanding, and a goal nobody wrote a plan for has no chip at
all.

### Where it lands

Flagged blocks nothing. `conclude_work` is untouched, no dispatch is held, no merge is gated. It
changes five readings:

- **The close-out obligation** (`closeOutDetail`) states the counts and lists what is outstanding
  with its reasons. That is the moment: the row that says "close this ticket" is where an operator is
  about to close a goal and move on, and `recordHumanTask` refreshes the detail every pulse, so it
  states what is outstanding now rather than when it was filed.
- **`POST /api/human-tasks/:id/done` on a `close_out` task refuses without a note**, and the note goes
  on the row. Only that kind, only while open, only when flagged — asking a note of somebody ticking
  off "plug the cable in" is the friction that gets the whole flag ignored. The harness's own
  settlement, when it observes the ticket closed, is unaffected: that is not an operator deciding to
  move on, and a guard in the store would either stop the sweep or make its resolution the excuse.
  **`POST /api/human-tasks/:id/close-ticket` refuses on the same condition**, because the flag is
  about the goal rather than about which verb settles the row — a button that closed the item in
  silence would be the way around the rule.
  → [jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out)
- **`POST /api/issues/:number/dismiss-run` refuses without a note**, kept on the run as
  `dismissNote`. The sharper of the two, because this is the button that ends the harness's run at a
  goal and it is one-way.
- **All three controls ask for the sentence before they post**, which is what makes the two refusals above
  something other than a control that does nothing — a rule stated as "it costs a sentence" must not
  arrive as a button that swallows clicks. The bench's Done reads `Done…` and opens the same box Decline uses — and so does Close the
  ticket…, one box for all three; End the run
  opens `EndRunModal` — on **every** goal, because ending a run also kills the goal's agents and
  cancels its queued work ([http-api](http-api.md#post-apiissuesnumberdismiss-run)), so it confirms
  whether or not a plan is flagged. What the flag still decides is what happens _inside_ that modal:
  the note is required and the confirm disabled until it is filled. Both mirror the route in its
  **condition only** — `close_out` on a goal whose
  `validation` is `flagged` — and never in its counts, which stay the server's fold; and the route
  stays the authority, so a plan flagged between the draw and the click refuses there and the refusal
  is drawn where it lands. → [cockpit](cockpit.md#saying-the-sentence-a-refusal-asks-for)
- **The bench row** that says the goal is ready to be validated lists the same outstanding checks,
  from the moment of the delivery rather than at the point of closing —
  [above](#saying-so-on-the-bench).
- **The plan's status comment** carries the checklist, open rather than folded — a reader of the
  ticket next month is trying to find out whether it was checked, and that reader is not on the
  operator's machine.

The discipline the two notes borrow is `/api/human-tasks/:id/decline`'s, for its reason: there must
be no way out that costs nothing to say.

## Routes

`src/server/routes/validation.ts`, a module and a `ROUTE_MODULES` entry — `app.ts` stays wiring only
([http-api](http-api.md)). Every handler is wrapped in `checked(schemas, handler)`; a refusal is a
returned value, never a throw.

| Route                                                   | Does                                               |
| ------------------------------------------------------- | -------------------------------------------------- |
| `POST /api/issues/:number/validation/:checkId/result`   | `{result: passed｜failed, note?}`.                 |
| `POST /api/issues/:number/validation/:checkId/defer`    | `{reason, until?}`.                                |
| `POST /api/issues/:number/validation/:checkId/waive`    | `{reason?}`.                                       |
| `POST /api/issues/:number/validation/:checkId/reset`    | Back to `unrun`; the undo for all three.           |
| `POST /api/issues/:number/validation/:checkId/handover` | `{to: fleet｜human}` — the only writer of `actor`. |

The account is called `note` on `result` and `reason` on `defer` and `waive` — required only on
`defer` — and each route's 400 says the name **its own** body takes. The 400 body joins the schema's messages and drops
their field paths ([http-api](http-api.md#request-validation)), so the message is the caller's only
statement of which field is wrong — and zod strips the unknown key, so a refusal naming the wrong one
asks for a field that is then discarded, refused again, forever.

Handing a **settled** check to the fleet is refused with a 400 pointing at `reset`, rather than
accepted and silently doing nothing: the rule only ever runs an `unrun` check, so it would otherwise
look like it took and then never move — and refusing also protects the reading, since an agent
re-running a check behind the person who settled it would overwrite their answer. Taking one back is
always allowed; it stops something from happening.

`:number` is the goal and `:checkId` is the check's id, never its letter — the letter is what a person types, the id is what
the store is keyed on. A check whose plan has superseded it answers **409**, not 404: the commonest
cause is not a typo but an amendment landing between the sheet being drawn and the click.

A decline is **not** one of these routes. It is not a reading somebody records on a goal they are
working; it is part of the answer to an ask, so it rides on `POST /api/proposals/:id/accept` as
`declined: [{letter, reason}]` and is written by the press that releases the rest of the set
([http-api](http-api.md), [Declining a single row](#declining-a-single-row)). A reasonless entry is a 400. `reset` above is its undo, like every other reading's.

**No route here runs a cycle.** Nothing schedules work, so a pulse per checkbox would be the cost of
saying nothing.

## Persistence

`src/store/validation.ts`, the only module touching these tables, taking a `StoreContext` and
delegated to under the same method names ([store](store.md#shape)).

- **`validation_checks`** — `origin_ref`, `id`, `letter`, `seq`, `title`, `check_do`, `check_expect`,
  `proof`, `uses`, `covers`, `fleet_candidate`, `candidate_why`, `actor`, `handback_note`, `claimed_by`,
  `claimed_at`, `state`, `result_note`, `result_by`,
  `result_at`, `defer_until`, `superseded_reason`, `created_at`, `updated_at`, `revision`,
  `amended_at`, `amend_note`, `steps`, `capture`, `rationale`. `check_do` rather than
  `do` because DO is a SQLite keyword; `check_expect` follows it so the pair reads as a pair.
  `revision` is JSON — the wording an amendment replaced and the reading it withdrew, kept as one
  record because it is read as one.
- **`validation_resources`** — `origin_ref`, `name`, `kind`, `note`, `provided`, `human_task_id`.
- **`validation_plans`** — `origin_ref`, `hint`, `note`, `empty_reason`, `authored_at`, `released_at`,
  `updated_at`.
  The goal's validation plan in both halves: the plan document writes `hint`, the validation planner
  writes the rest. `authored_at` null is _the check set has not been written yet_, which is what
  sheet assembly and rule `validation-plan` both read — never a check count, because an empty set is
  an answer. Declared with a `ColumnMigrations` entry like every table: a table being new once does
  not keep it exempt.

Every column added after a table's `CREATE TABLE` has a real `ColumnMigrations` entry
([store](store.md)), and each fails silently without one: without `revision`, `amended_at` and
`amend_note` an older database reads `undefined` for all three and draws no band at all; a missing
`actor` or `handback_note` reads as `human`, so the hand-over control would simply never take; and a
missing `claimed_by` and `claimed_at` reads as "nothing is claimed" for ever, so the fleet would keep
dispatching checks a person was in the middle of running, on precisely the deployments that upgraded
rather than started fresh. `issue_runs.dismiss_note` is declared the same way.

A row carrying one half of a claim without the other reads as claimed by nobody, which is the safe
direction here for `actor`'s reason inverted: an unreadable claim becoming live would block the fleet
from a check forever.

`result_by`'s values (`operator`, `agent`, `desktop`, `spec`, `script`) need no migration — a status
is a column value. There is no `area` or `expects` column: the `suite` step holds both, an older
database has them taken off by a rebuild ([store](store.md#retiring-a-column)), and nothing re-derives
an area into a column, because a boot pass recomputing one would overwrite what a `suite` step named,
every boot, with nothing red ([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)).
`steps` null is a check with no test plan, so null reads as `[]` and stays that way. `parseSteps`
answers `[]` for anything it cannot read back, which is the reading rule this column shares with
`revision` — a half-written test plan the fleet acts on would be worse than none.

`rowToCheck`
narrows it, `checkStateOf`'s sharp edge: a reading attributed to something this does not recognise
reads as attributed to nobody, and `actor` narrows the same way, to `human`, because an unreadable
column becoming a hand-over would dispatch an agent nobody asked for.

## The cockpit

**The plan defines the checks; the goal manages them.** Those are two jobs, and they are drawn on two
surfaces.

The **goal page** carries the `ValidationSection`
(`web/src/components/ValidationSection.tsx`) — a full-width card above the plan, and the only place a
reading is recorded. That is where a check is keyed anyway: a verdict hangs off the goal, not off the
plan that proposed it, and running one is work against the delivered goal, done days after the plan
was approved and usually by somebody with no reason to open it. A control reachable only from inside
the document that proposed it is a control nobody finds. Each row draws its letter in the gutter where
a part's sequence number sits, because it is the same kind of handle, and collapses to its head — with
the amendment band, the hand-back band and the result note staying visible on a closed row, because
those are what a reader must not scroll past. → [cockpit](cockpit.md#validation-on-the-goal)

A **settled** head — passed or waived — is drawn a step back from one still to run, so the card reads
as the work that is left rather than as the whole list. Scoped to the head, lifted when the row is
opened, and lighter than the treatment a withdrawn check gets: withdrawn and done are not the same
news. → [cockpit](cockpit.md#validation-on-the-goal)

A set the plan document wrote draws a band of its own saying so: **written at plan time**, no test
plan on any row, nothing here the fleet can run, and superseded once the planner writes a set against
the delivered code. Without it a plan-time set is indistinguishable from an authored one — identical
rows, all of them a person's — a state that can go unnoticed for weeks on a deployment configured to
automate them. The band reads off `authoredAt` being null, which is the same fact the
rule cuts on. → [A plan-time check set that nobody has run](#a-plan-time-check-set-that-nobody-has-run)

Both surfaces draw the **empty** case off the goal's `ValidationPlanRecord` rather than off the
absence of rows, and they draw it identically — the digest and the section describe one check set,
and the failure worth designing against is the two describing one goal differently.
→ [Saying nothing was worth running](#saying-nothing-was-worth-running)

The **plan sheet** keeps a read-only `ValidationDigest` between the parts and the caveats, with a rail
entry carrying the settled count — the reading order is answer, then work, then how anyone knows it
worked. A plan under review has to show what it proposes to check; it just offers no verb, and points
at the goal instead. → [cockpit](cockpit.md#the-validation-digest)

Three markers say who, and each exists because its absence would be read as something else: **with
the fleet** on a handed-over check, **running at ‹label›** while a desktop session holds a **live**
claim (the timestamp on the hover; an expired claim is not shipped at all, so the chip and the fleet
list's keyboard entry go together), and beside a reading, who took it. A reading by a person draws
nothing, because that is what a checklist already means; every other `resultBy` draws its own words,
and the two machine ones are **never one word**: _recorded by the project's own browser suite_ is
reviewed repository code, and _recorded by a one-off script — unreviewed_ is a throwaway written for
this check alone.

An open row draws the **test plan**: each step in order, its kind, who carries it and — where it is a
person's — why, off `ValidationStep.why`, which names the block that would have made it the fleet's.
A one-off script's **source** is drawn there beside the step that carries it, because it is small
and goal-scoped and reading it is cheaper than trusting it; where the grace sweep has taken it, the
step says so rather than reading as a `browser` step a person always drove.
→ [remote-validation](remote-validation.md#the-one-off-script)

A **capture** is drawn inline, on the closed row beside the reading, and links out to the full image.
A `captured` check asks for exactly one thing — somebody's eyes — and a state chip that only said the
word would make an operator go and find the image before they could answer it. It carries its own
hue, `--cn-captured` and the `captured` tone: not amber, which would say _nobody has started_, and
not green, which would say it passed. The four reading buttons are offered on a `captured` row as
they are on an `unrun` one, because a person's reading is the only thing that settles it.
→ [remote-validation](remote-validation.md#handing-a-screen-back-to-look-at)

Every control writes an operator's reading and derives nothing: no state is inferred from a merged
part or a green build. Superseded checks are drawn folded, as the record of
what a plan withdrew — a surface that filtered them would leave a reader unable to tell a check that
was dropped from one that was never written. They stay on the **sheet**: what an amendment dropped is
a fact about that plan, while the goal's card lists what is still to be checked.

#### Marking them all passed

**_Mark all passed_ is one press for checks a person has already confirmed by hand**, offered above
the list wherever it is drawn and only where two or more qualify. It is asked twice — the press, then
_Mark N passed_ naming the count, the cockpit's ordinary armed double-press — and then records an
ordinary operator `passed` on each check, so nothing about it is a new kind of reading. It is **one**
write, `POST /api/issues/:number/validation/pass` ([http-api](http-api.md)), so the bench row is settled
and the cockpit refreshed once rather than once per check. Which checks qualify is decided twice, on
purpose: `markableAsPassed` (`web/src/view/validationChecks.ts`) chooses what the button offers, and
the route skips any id that does not qualify, so a stale page cannot pass the wrong one. A check
qualifies while it is still owed and its actor is `human` — **never one that `failed`**, because
overturning a failure is a reading about that one check, and never one with the fleet, whose answer
is the run's to give. Nothing is inferred: it exists so an operator who validates by hand does not
press _Passed_ row by row on checks they have just finished.

The goal page also carries the verdict as a chip beside the appraisal and the conclusion, inside neither —
and that chip is a button, because the checks are on the same page and a verdict you can act on
should not be the one reading that goes nowhere.

## Tests

`test/validationScriptCapture.test.ts` (the two readings: that a one-off script rides a `browser`
step and nothing else, that its source reaches the check briefing marked as not that dispatch's to
run, that a script check with no tenant blocks naming the command or variable that would provide one,
that its reading is attributed `script` and that a script and a spec never overwrite each other, that
a script reporting nothing under its own id is blocked rather than passed, that a run whose only
confirmed check carries a script still owes an agent and briefs it with the source, that the grace
sweep removes a script past its window and stamps where it was while leaving a fresh goal alone, and
that a `captured` report attaches the screen without going green while a row from before the state
reads `unrun`, and — on the sheet's own run — that a `screenshot` check's screen is kept with the goal
rather than the run, that a check which came back without one is `blocked` and never passed, that a
capture named as a path or a URL is refused and nothing is moved on the strength of it, that a screen
beside a suite assertion keeps the `spec` attribution while a red is never withheld for it, and that
a run whose only confirmed check hands a screen back still owes an agent), `test/validationAuthoring.test.ts` (the authoring move: that a legacy plan document's full check set
still ingests and is not an authoring, that a hint-only block withdraws nothing where an explicit
`[]` withdraws everything, when the rule dispatches and the three gates that stop it, that the
dispatch goes through the candidate list rather than an inline `raw.push`, that the hint, the
coverage part and the environments reach the agent, the origin's classification and its spend phase,
the tool's two refusals and what a refused call does not stamp, that `validation_amend` is refused at
the planner's own origin, that sheet assembly waits — with the staleness guard cut first — and that
the record reaches the cockpit before and after authoring, which is what makes a required
`emptyReason` worth requiring),
`test/validation.test.ts` (the schema's refusals, letters, what an amendment may do to a check
somebody has run, and the resource ask: that it waits for the delivery, that a replan which stops
needing the resource withdraws it, and that a withdrawal never overwrites the operator's own answer), `test/validationFlag.test.ts` (the verdict, the close-out obligation, the two
notes, and that a flagged goal still blocks nothing), `test/validationNote.test.ts` (the cockpit's
half of those two notes: that both controls ask for the sentence on a flagged goal and neither does
on a clear one, that the note reaches each route as the route reads it, and that a refusal arrives at
the caller in the server's own words), `test/validationAmend.test.ts` (the
tool: who may amend, that an amendment withdraws nothing by omission, what a rewording costs, and
the band), `test/validationFleet.test.ts` (the hand-over: the rule's gates and its position in
the pipeline, who may report, what a hand-back does not write, and what withdraws a hand-over),
`test/validationFailed.test.ts` (the diagnosis: that only a `failed`
check gets one, that it is read-only on the default branch in its own namespace, that the dispatch
clears no verdict — the goal stays delivered and parked — that each reading gets its own attempt
budget, and that the agent it sends is refused a reading), `test/validationReady.test.ts` (the bench row: what files it, that a check with the fleet does not and
a hand-back does, that a settled row is never written over, and that the results settle it), and
`test/validationDesktop.test.ts` (the desktop channel: that no fleet tool is reachable from it, the
credential's mode, that a second harness cannot take the stable socket, one claim at a time, the
three ways a claim is released, that a reading is attributed to `desktop`, and `local_run` — the
rendered instruction, an operator's override reaching the session, the caution surviving that
override, and an answer for a goal with no plan where `validation_read` refuses).

The verdict tests assert **both** directions, `planApproval.test.ts`'s discipline: a verdict that
counts `deferred` as clear and one that does not are one edit apart, and only one of them is honest.
The amendment tests do the same with the rewording rule, which has the same shape: a check whose
wording changed loses the result, and one re-declared word for word keeps it. The hand-over tests
assert three pairs on the same principle — a nominated check that nobody handed over dispatches
nothing while a handed-over check that nobody nominated dispatches; a hand-back writes no reading
where a result writes one; a rewording withdraws the hand-over where a word-for-word re-declaration
keeps it.
