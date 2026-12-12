---
summary: 'Finding why a bug happens before anything is planned for it — the investigate label, the read-only investigator, its findings and the four ways an operator answers them'
area: core
owns:
  - src/intake/investigation*.ts
  - src/dispatcher/rules/issueInvestigate.ts
  - src/store/investigations.ts
  - src/store/schema/investigations.ts
  - src/mcp/tools/reportInvestigation.ts
---

# Bug investigation

Finding why a bug happens before anything is planned for it, and the hold that keeps the planner off
it until a person has read the answer, in `src/intake/investigation.ts` and
`src/dispatcher/rules/issueInvestigate.ts`.

A planner handed a bug report with a clear symptom and no cause plans the symptom. It decomposes "the
export crashes on an empty selection" into parts that guard the export, the selection and the button,
an operator approves three pull requests, and the cause — one `reduce()` with no initial value, two
files away — is fixed by none of them or by the third by accident. The fleet's whole funnel assumes
the ticket says what to build; a bug whose cause nobody knows says only what is wrong.

This is one read-only agent that finds the cause first, the record it writes, and the four ways an
operator answers it.

## Invariants

- **The investigate label is read through `pickupLabels` exactly as the watch tag is — under `requireOwnLabel`, from `labelsAddedByViewer`.** A label somebody else put on must not send the fleet to investigate. → [§](#the-label) · `test/issueInvestigation.test.ts`
- **An appraisal that asks for investigation has the label in the world before its verdict is recorded.** A verdict first opens a window in which the planner is dispatched, its plan row retires the rule, and the investigation never happens. → [§](#the-label) · `test/issueInvestigation.test.ts`
- **The harness applies the investigate label once per issue, ever, and never by a sweep; only a write that landed counts.** Removing the label is the operator's _no_, and putting it back overrules them with nothing red. → [§](#the-label) · `test/issueInvestigation.test.ts`
- **While an investigation is owed, `issue-plan` stands aside, read off the `investigating` set that `issue-investigate` writes above it.** Moved below `issue-plan`, the rule compiles, stops holding, and puts a planner beside the investigator. → [§](#the-holds) · `test/issueInvestigation.test.ts`
- **Removing the label lifts every hold and drops the findings note from the planner's prompt.** It is the one lever, so it has to be total. → [§](#the-holds) · `test/issueInvestigation.test.ts`
- **Findings are fingerprinted to the text the investigator was dispatched with; an edit re-arms the rule, and a resolution of a stale record is refused 409.** Findings about an earlier text are about a different report. → [§](#the-findings) · `test/issueInvestigation.test.ts`
- **_Close_ and _ask_ close nothing and post nothing; the issue stays held while the label is on.** Closing the ticket and asking the reporter are the operator's own moves. → [§](#resolving-the-findings) · `test/issueInvestigation.test.ts`
- **No answer sends a fix to work without a plan, and a stored `pickup` reads as `plan`.** Every gate after the fix reads the plan, and with none the assessor reports a shortfall on finished work. → [§](#no-fix-without-a-plan) · `test/issueInvestigation.test.ts`
- **An investigator that spent its attempt cap fails open to the planner with no escalation.** Otherwise an investigator that cannot finish becomes the most effective way to stop the fleet. → [§](#fail-open) · `test/issueInvestigation.test.ts`

## What it is not

| Not                           | Because                                                                                                                                                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read off the ticket's type    | A `Bug` type and a `bug` tag say how the reporter filed it, not whether the cause is known. Plenty of bug reports name the line; plenty of stories are bugs. The appraisal, which already reads the ticket against the repository, judges that. → [who sets it](#the-label) |
| A fix                         | The investigator is in a read-only checkout and its prompt and tool both say not to implement. Its findings are testimony for the agent that does the work, never a patch.                                                                                                  |
| A verdict in the matrix       | It answers neither _is this finished_ nor _can it be worked from_. It parks nothing on its own: the hold it feeds is lifted the moment the label comes off. → [store](store.md#issue-verdicts-and-the-exclusion-matrix)                                                     |
| Something that acts by itself | The agent's `recommendation` is advice. Only an operator's resolution moves the issue, and _close_ and _ask_ close nothing and post nothing. → [resolving them](#resolving-the-findings)                                                                                    |

## The label

**The investigate label is the only switch the rule reads.** `investigateLabelFor(prefix)` in
`src/watchLabels.ts` derives it: `${labelPrefix}-investigate`, so `lubbdubb-investigate` on a stock
deployment. Unlike the watch tag an empty prefix does not switch it off — the label is then bare
`investigate`. An empty watch label can mean "watch everything"; an empty investigate label has no
reading at all, and a deployment without a prefix should still have the switch.

`pickupLabels` (`src/watchLabels.ts`) is the one rule for which labels pickup reads, shared with the
watch gate, so the label is read **exactly as the watch tag is**: under `requireOwnLabel`
(`userId` set) it reads `labelsAddedByViewer`, not `labels`, so a label somebody else put on the
ticket does not send the fleet to investigate it — the same trust boundary as the watch tag, and the
same failure if a provider cannot report authorship ([configuration](configuration.md#userid)). The label is
only read on an issue that already passes the watch gate: the rule walks `eligibleIssues`, so an
unwatched issue carrying it is left alone like any other.

Three hands put it on:

- **An operator, by hand**, on the tracker. That is the whole interface for "investigate this first".
- **An operator, from the Errors tab.** Investigate on an app error group files its bug — or finds the
  one already open under its key — with the watch tag and this label, as `labels` on the create or
  through `requestInvestigation` (`src/issueWatch.ts`) on a ticket that already exists
  ([app-errors](app-errors.md#the-presses)). It is the operator's hand, not the appraiser's, so it is not
  recorded as the once below.
- **The goal appraisal, once ever per issue.** `appraise_issue` takes an optional `investigate` flag,
  honoured only with `workable` — an `unclear` ticket gets its questions first, and a goal nobody can
  start from has no cause to look for ([issue-pickup](issue-pickup.md#a-bug-whose-cause-is-not-known)). The
  flag itself is not stored. The tool hands it to the `investigateLabel` seam on `McpToolDeps`, wired in
  `src/system/system.ts` to `applyInvestigateLabel` (`src/issueWatch.ts`) — the same
  `ActionSink.setIssueLabel` write the watch toggle makes, folded onto the stored world and the ticket
  mirror — and **awaits it before recording the verdict**.

**The label is in the world before the verdict exists.** The verdict is what releases the planner
once the appraiser exits, and the appraiser is still live — so still `appraising` — for as long as its
tool call is awaited. A write fired off after the verdict instead leaves a window in which a pulse
dispatches the planner; the plan row it writes then retires rule `issue-investigate` for good, and
the investigation the appraiser asked for never happens, with nothing red.

**The wait has a deadline**, 30 seconds (`LABEL_DEADLINE_MS` in `src/mcp/tools/appraiseIssue.ts`).
Neither tracker client sets a request timeout, so a write the tracker accepts and never answers would
otherwise hold the appraiser's tool call open for ever: no verdict, an issue `appraising` for good. Past
the deadline the miss is recorded and the verdict lands anyway — the investigation fails open, as
everything else here does. The write is not cancelled; if it lands later it is still recorded as the
one application.

**The label is applied once per issue, ever, and never by a sweep**, and that is what makes removing
it stick. A label the harness put on is recorded in `issue_investigate_labels`; `applyInvestigateLabel`
reads that first and writes nothing for an issue it has labelled before. An operator who takes the
label off a ticket the appraiser labelled has answered _no, plan it as it is_ — and a reconciler, or a
re-appraisal after the ticket is edited, that put it back would overrule them with nothing red. Only a
write that landed is recorded, so a failed one is not the once. An operator can always put the label
back by hand.

A failed label write is recorded through `errors.record`, and the verdict is recorded all the same:
the issue goes on to the planner as though the appraiser had not asked. That is the fail-open
direction. The recording is `applyIssueLabel`'s own (`src/issueWatch.ts`), which catches the tracker's
refusal and returns; `appraise_issue` adds no catch of its own, so the failure is recorded once.

## The rule — `issue-investigate`

Unconditional, registered in `DISPATCH_PIPELINE` directly after `issue-appraisal` and before
`issue-plan`. For each eligible issue it proposes one investigator when all
of these hold:

- the issue carries the label;
- it is not being appraised (`appraising`) — the appraisal goes first, because it may be the thing
  that asks for the investigation;
- there is no investigation against the issue's **current** text;
- it has no plan row and no work started (`hasWorkStarted`) — an issue already planned or worked has
  had its cause answered by someone acting on it, and a label added mid-flight investigates nothing;
- nothing else is live on `issue:<n>` or any `issue:<n>:*`.

The dispatch is a **code** agent in a read-only checkout of the default branch
([09](../v1/09-execution.md#the-read-only-checkout)), leased under `investigate/issue/<n>`, origin
`issue:<n>:investigate` — a `deliberation` family in `src/issueOrigins.ts`, so it is not prior work
and does not retire the appraisal or the planner. The prompt is `issue-investigate`
([dispatch](dispatch.md#prompt-templates)): reproduce it, find the root cause and say how sure, name
where it lives and what else shares the cause, then call `report_investigation` once with a
recommendation. `readOnlyNote` and `relatedWorkNote` are appended. Its only extra tool is
`report_investigation` ([tool-channel](tool-channel.md#report_investigation)).

A story held behind its predecessors is held here too, queued as `held: 'sequenced'`, for the
appraiser's reason: it reads the repository as it stands, and a predecessor that has not landed is
code it would be investigating without ([story-sequencing](story-sequencing.md#the-appraiser-is-held-as-well)).

## The holds

While the investigation is owed, **rule `issue-plan` stands aside** — and with it all
implementation, since nothing is implemented without a plan. It asks `investigationSupersedes`, and it holds in two cases, both only while the label is on:

| Case                                                                  | The planner is queued                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| An investigator is proposed, on cooldown, sequenced, or running       | `superseded`, naming `issue-investigate`               |
| A current record waits on the operator, or was resolved _close_/_ask_ | `superseded`, with `investigationHold`'s reason quoted |

The first case is the `investigating` set on the `StageContext`, written by the rule and read by the
two after it — the same mechanism as `appraising`, with the same two properties
([dispatch](dispatch.md#where-a-rules-body-lives)). It is written **before** the active-origin guard
when the investigator's own origin is what is active, so the hold lasts as long as the agent does
rather than only the pulse that proposed it. And it is load-bearing state: moved below `issue-plan`,
the rule would compile, stop holding, and put a planner beside the investigator.

**Removing the label lifts everything**, on the next pulse: both holds, and the findings appended to
the planner's prompt. It is the one
lever, so it has to be total: an operator who has decided the findings do not matter, or that a
closed-out finding was wrong, should not have to find a second control to release the issue — and
an issue with the label off is worked exactly as one that never had it
([below](#resolving-the-findings)).

## The findings

`report_investigation` writes one row of `issue_investigations` (`src/store/investigations.ts`),
keyed `issue:<n>` — one row per issue, overwritten by each new report, which resets its resolution:

| Field            | What it carries                                                                  |
| ---------------- | -------------------------------------------------------------------------------- |
| `reproduction`   | The smallest steps or inputs that show the bug, or what was tried and ruled out. |
| `root_cause`     | Why it happens, not where the symptom surfaces.                                  |
| `confidence`     | `high`, `medium` or `low`.                                                       |
| `locations`      | The files, functions and lines involved.                                         |
| `blast_radius`   | What else shares the cause or would be touched by fixing it.                     |
| `recommendation` | `plan`, `close` or `ask` — the agent's advice.                                   |
| `resolution`     | Null while it waits on the operator; then theirs, from the same three.           |

**It is fingerprinted to the ticket text.** `goal_ref` is `goalFingerprint` of the title and body the
investigator was **dispatched with**, read off its task, so an edit made mid-run is not swallowed.
`investigationStandings` (`src/intake/investigation.ts`) reads each issue once into an
`InvestigationStanding` — the record for its current text (`current`), whether the label is on, the
record **in force** (`inForce`: `current` while the label is on, else null) and the hold computed from
it. That is the one place the label rule is applied: `investigationNote` and the hold read `inForce` and never re-check the label, and the cockpit reads the hold. Every reader
goes through it, the dispatcher's `StageContext.investigations` and the pickup
verdict's `IssuePickupContext.investigations` alike, so the two cannot disagree. A record whose
fingerprint no longer matches is not current: an edited ticket has no current findings, so its holds lift and — with the label still on
— the rule re-arms and investigates the new text. A rewrite usually means the reporter said
something new, and findings about the old text are about a different report.

The issue's state snapshot carries the current record as `Issue.investigation`, null when there is
none, and the standing's hold beside it as `Issue.investigationHold`
([16](../v1/16-http-api.md#post-apiissuesnumberinvestigation)), and its pickup verdict reads
`investigation`, with the reason, while the label holds it ([issue-pickup](issue-pickup.md#a-bug-whose-cause-is-not-known)).
The three answers are declared once, `INVESTIGATION_RESOLUTIONS` in `src/intake/investigationResolutions.ts`:
the type, the tool's `recommendation` enum, the route's body and the cockpit's buttons (through
`src/wire.ts`) all read it, so the cockpit cannot offer an answer the route refuses.

In the cockpit the findings are a **`findings` ask** on the rail, standing while `investigationHold` is
set and the findings are unanswered — the hold, not the pickup verdict, which a higher-ranked status
(`blocked`, say) would hide while the findings still hold the goal: the four fields drawn whole, the agent's recommendation marked on its button among the
three resolutions, and **Investigate again** beside them. The goal header carries an `Investigation ·`
chip for a current record: the operator's answer once resolved, and _waiting on you_ only on the
findings ask's own terms — `investigationHold` — so with the label off it says nothing
asks. → [17](../v1/17-cockpit.md#hue-is-the-kind-weight-is-the-group)

## Resolving the findings

`POST /api/issues/:number/investigation` with `{resolution}` writes the operator's answer; `{clear:
true}` deletes the row. A resolution is accepted only for the record **in force**, read through the
same `investigationStanding` as everything else: one fingerprinted to the ticket text in the last
world snapshot, on an issue that carries the label. A stale row is refused with 409: an answer to
findings about an earlier text would be read back as an answer about this one if the ticket were
reverted, and it holds or releases nothing now. So is a current row with the label off, for the same
second reason — the findings gate nothing, and the answer would act only if the label came back.

| Resolution | What happens                                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `plan`     | The holds lift and the planner runs, with the findings **appended** to its prompt by `investigationNote`.                              |
| `close`    | The issue stays held while the label is on. The harness closes nothing — closing the ticket is the operator's own move on the tracker. |
| `ask`      | The same hold. The harness posts nothing to the reporter; the operator asks, and the rewrite that answers it re-arms the rule.         |
| _clear_    | The row is gone. With the label still on, the rule investigates again — the way to ask for a second look.                              |

The note is appended, never interpolated, for the reason every addition to a prompt is
([dispatch](dispatch.md#prompt-templates)): the planner's template is
operator-overridable, and an override that never learned a `{findings}` token would drop the findings
on exactly the deployments that customised most. It tells the agent the findings are one agent's
reading, accepted by an operator, to be checked against the repository.

The note reads the record **and** the label (`investigationNote` takes the `InvestigationStanding`):
taking the label off after resolving _plan_ drops the note from the planner's prompt. The label is the
one lever, and an issue without it is worked as though nothing had been investigated.

### No fix without a plan

There is no answer that sends a fix **straight to work** with no plan row, because every gate after the
fix reads the plan. The assessor reads delivery against the plan's parts, and with no plan there is no
part left open and nothing it can say was delivered, so it reports a shortfall on work that is done; the
shortfall's routing, validation authoring (`covers` names part slugs) and the close-out all lean on a
plan row in the same way, and each fails in its own odd manner without one. A small fix is a one-part
plan ([planning](planning.md)), which costs one planner and gives every one of those gates the thing it
reads. An investigator that thinks the fix is one contained change says so in its findings, and the
planner reads them.

A `pickup` recommendation or resolution is not an error where it turns up. A stored one **reads as
`plan`** (`withdrawnPickup` in `src/intake/investigationResolutions.ts`, applied by the store's row
reader), so the issue gets a planner on the next pulse. An operator override of the `issue-investigate`
template that still tells its agent to send `pickup` keeps working: `report_investigation` folds it to
`plan` on the way in rather than refusing the report. Only the route refuses it, with 400 — the cockpit
does not offer it, so a caller that sends it is out of date.

## Fail open

Every one of these leaves the issue to the ordinary funnel, exactly as it would be with no label:

- no label, or a label the provider cannot attribute under `requireOwnLabel`;
- a failed label write after an appraisal asked — the verdict is recorded regardless;
- an investigator that crashed, was killed or spent its attempt cap — `consider` returns false on an
  `escalate` or `hold` verdict and the rule passes no escalation, so nothing is written to
  `investigating`, no record exists to hold on, and the planner runs. **No escalation is raised**, the
  appraisal's rule ([dispatch](dispatch.md#issue-appraisal--the-goal-appraisal)): narrowing the funnel
  without that would make an investigator that cannot finish the most effective way to stop the
  fleet;
- an edited ticket — the old findings are no longer current;
- the label taken off.

The one arm that holds without an agent running is a record waiting on, or resolved by, a person —
and the label is always there to lift it.

## Cost

A labelled bug spends one more agent before a line of its work is written: appraisal, investigation,
planner. It is spent only where somebody — an operator, or an appraiser that read the ticket against
the code — said the cause is unknown, and it is the agent that makes the planner's spend land on the
cause.

## Persistence

`issue_investigations` and `issue_investigate_labels` are new tables and need no `ColumnMigrations`
entry. `issue_investigate_labels` (`origin_ref` `issue:<n>`, `applied_at`) records that the harness
put the label on, never that it was asked to: nothing reads it but `applyInvestigateLabel`, to refuse
a second write. Nothing is added to `issue_appraisals`: the appraiser's `investigate` flag is acted on
when it is cast and not kept, which is also what keeps a sweep from having anything to re-apply. → [store](store.md#migrations)

## Tests

`test/issueInvestigation.test.ts`, at the `RuleDispatcher` seam and through `buildSystem`:

- the label's name, with and without a prefix, and that it is read under `requireOwnLabel` exactly as
  the watch tag is;
- a labelled issue is investigated read-only before it is planned; an unlabelled one is not, and one
  still being appraised is not;
- a running investigator and unresolved findings each hold the planner; removing the label lifts both;
- an edit re-arms the rule;
- _plan_ runs the planner with the findings appended; _close_ and _ask_ dispatch nothing;
- a stored `pickup` row reads as `plan`, an investigator sending `pickup` is recorded as `plan`, and the
  route refuses `pickup` with 400;
- a spent attempt cap fails open to the planner with no escalation;
- `report_investigation` is named, placed only on the investigator's row, fenced to its origin, and
  fingerprints the text the agent was handed;
- an appraisal that asks labels the issue once, one that does not ask leaves it, and an `unclear`
  appraisal never labels; the label is in the world before the verdict is recorded; a second appraisal
  never labels again; a failed write still records the verdict and is not the once;
- with the label off, a _plan_ resolution's note is empty;
- the route resolves, clears, and refuses an unknown resolution with 400, a missing record with 404 and
  a record about an earlier text, with the label off, or on an issue missing from the world snapshot,
  with 409.

`test/investigationCockpit.test.ts` covers the cockpit half: the pickup verdict's investigation reasons
and their fall-back once answered or unlabelled, and the `findings` ask — what it draws, that it stands
exactly while the hold says the findings hold the goal, a higher-ranked pickup status included, and
that each answer and **Investigate again** reach the route — and that the header's _waiting on you_
chip follows the same hold.
