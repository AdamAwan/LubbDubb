---
summary: 'The rule pipeline: the context, the action vocabulary, origins, rules, admission, ranking, cooldown, prompts'
area: core
owns:
  - src/dispatcher/**
  - src/issueOrigins.ts
---

# Dispatch

The dispatcher answers one question per cycle: _given the world and the fleet, what should happen?_
Its output is a bounded, validated action plan — never direct effects.

```ts
interface Dispatcher {
  decide(ctx: DispatchContext): Promise<DispatchResult>;
}
```

`DispatchResult` is `{ actions, rejected, rationale, upcoming? }`.

`RuleDispatcher` is the walk of the rule pipeline this document describes. The system wires
`SupervisedDispatcher` around it (`src/dispatcher/supervisedDispatcher.ts`): what the rules propose
for a goal is sorted onto that goal's menu, and only what its supervisor picks is executed
([moves](moves.md#the-menu)). A rule proposes; it never dispatches on its own.

## Invariants

- **Every rule in `DISPATCH_PIPELINE` has a stage of its own in `STAGES` or names, in `emittedBy`, the pass that produces it.** A rule with neither is walked every cycle and proposes nothing, with nothing red. → [§](#the-rule-book) · `test/dispatchPipeline.test.ts`
- **An `issue:<n>:…` origin is minted and read only through `src/issueOrigins.ts`, and every family declares a role.** The strings are persisted in tasks, decisions and plan refs, so a change of shape orphans every row written in the old one. → [§](#the-issue-origin-vocabulary) · `test/issueOriginVocabulary.test.ts`
- **`issue-appraisal` and `issue-investigate` run before the stages that read `appraising` / `investigating`, and a writer adds the issue while its own deliberation is pending or in flight.** Moved below its readers, or written only on the proposing pulse, the hold silently lapses and two agents work one issue. → [§](#where-a-rules-body-lives) · `test/dispatchPipeline.test.ts`
- **A desk or sweep that writes a table `buildDispatchInputs` reads must run above `decide`.** Those rows are read once, below the last sweep phase, on the stated promise that nothing between writes them. → [§](#assembling-the-context) · _no test_
- **Every agent dispatch goes through the candidate list, and a held candidate is queued with its reason and never dispatched, whatever the headroom.** An inline `raw.push` of a `dispatch_*` action bypasses both the headroom cut and Up next — "nothing happened and nobody can say why". → [§](#rank-then-slice) · `test/upNext.test.ts`
- **A pushed item is never held by a cap or a wait: not the headroom, the executor's concurrency cap, a cooldown, the part cap, sequencing, open questions or a missing supervisor pick, and a push is spent the moment its work starts.** A push that still waited on a cap would tell the operator the harness was too busy to do the one thing they asked for. → [§](#pushing-one-item-through) · `test/pushThrough.test.ts`
- **Only executed dispatches count as attempts, and a spent attempt cap escalates once and then holds silently.** A deferred dispatch never ran, and re-escalating every pulse would flood the inbox. → [§](#the-re-dispatch-cooldown) · `test/dispatchCooldown.test.ts`
- **A re-dispatch inherits only a `done` agent's conversation, at most once per transcript, on a new task and agent row.** Every other ending has an owner a re-attach would race, and reusing a row would migrate one attempt's spend onto another. → [§](#a-re-dispatch-inherits-the-last-agents-conversation) · `test/retryResume.test.ts`
- **A concern on a branch whose agent is queued, starting or waiting is held — no note, no dispatch.** Injecting into a waiting agent flips it to running and derails the human escalation it is waiting on. → [§](#one-agent-per-branch) · `test/ruleDispatcher.test.ts`
- **A pull request whose reading predates a task on it reaching a terminal is skipped whole by the concern pass.** Its comments, checks and merge state are world facts the agent just changed, so deciding on the old reading sends a second agent to redo the work. → [§](#a-reading-behind-the-fleet-decides-nothing) · `test/readingBehindFleet.test.ts`
- **Anything new an agent must read is appended to the rendered prompt, never interpolated.** An override that never learned a new `{token}` silently drops it, and `loadPromptTemplates` throws on an override naming an unknown id, so a removed id breaks the deployments that overrode it. → [§](#prompt-templates) · `test/promptTemplates.test.ts`

## Assembling the context

`buildDispatchInputs(store, pulse)` in `src/dispatcher/dispatchInputs.ts` is what produces a
`DispatchContext`, and it lives here rather than in `src/harness.ts` on purpose: the harness's job is
the pulse, and a rule that wants a new kind of row is otherwise an edit to the harness before a line
of dispatch logic is written. With the assembly beside the rules, a new row type is the store module,
this function, `DispatchContext`, the `StageContext` and the rule — none of them the pulse.

The split between what it reads and what it is handed is not taste, it is the
[read-once rule](pulse.md#ordering). `pulse` carries every reading the cycle already took
for its own work — the world split, the fleet, the queued jobs, the plan graph, the verdicts and
their signals, the retrospective origins, the reviews and their routes, the decision window, the
feature standings and the headroom — because a second read of those would be another query, and
worse, a second answer to "which reading was this decided against?". Everything whose **only**
consumer is `decide` is read here, at one point, below the last sweep phase: the escalations and
proposals, the standing jobs, the plan atoms and amendments, the validation checks and
plans, the local run and its validations, the selector offerings, the feature summaries and
sequences, the priority, pause and profile overrides, the prior remedies, the PR splits and the
reviewed-elsewhere set, and the goals parked `blocked` (read off the open escalations that ask to
release them, [issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)).

Reading them here rather than where the pulse reads its own is safe for one stated reason: **no desk
and no sweep between the two points writes any of those tables.** The sweeps that do write — the
escalation tidies, the issue runs, the reviewed-elsewhere probe, the local
validation sweep — all sit above this point, so the rows are the rows step 9 would have read. A new
desk or sweep that writes one of these tables must therefore sit above `decide` like every other
writer, or the dispatch decides against a reading it invalidated.

### `DispatchContext`

What the dispatcher gets to look at (`src/dispatcher/dispatcher.ts`). The fields every rule reads:

| Field                | Contents                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `world`              | The snapshot with excluded PRs removed.                                                          |
| `hiddenPrs?`         | The removed ones, so "still open" stays knowable.                                                |
| `tasks`, `agents`    | The full fleet, from the store.                                                                  |
| `openEscalations`    | Open escalations.                                                                                |
| `supervisorBlocks?`  | Goals concluded blocked whose question is with a supervisor; parked as an escalation parks them. |
| `queuedJobs`         | Operator jobs awaiting a slot, oldest first.                                                     |
| `plans`, `planParts` | The plan graph, already reconciled this cycle.                                                   |
| `recentDecisions`    | The last 200 decisions — the cooldown and notify-dedup memory.                                   |
| `priorityOverrides?` | Operator "Up next" re-ordering, keyed on candidate origin.                                       |
| `agentHeadroom`      | How many agents may still be started this cycle.                                                 |

## The action vocabulary

`src/dispatcher/actions.ts` defines the complete set as a zod discriminated union on `type`. This is
what makes an LLM decision-maker safe: it can only ever ask for one of these, and anything malformed
is rejected and audited rather than executed.

| Action                | Required payload                                             | Optional payload                                                               |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `dispatch_code_agent` | `branch`, `title`, `prompt`, `reason`                        | `originRef`, `originTitle`, `originSummary`, `jobId`, `partId`, `base`, `rule` |
| `dispatch_desk_agent` | `title`, `prompt`, `reason`                                  | `originRef`, `originTitle`, `originSummary`, `jobId`, `rule`                   |
| `escalate_to_human`   | `escalationType`, `prompt`, `reason`                         | `context`, `taskId`, `agentId`, `rule`                                         |
| `respond_to_agent`    | `agentId`, `response`, `reason`                              | `originRefs`, `rule`                                                           |
| `reply_on_pr`         | `prNumber`, `draft`, `reason`                                | `commentId`, `resolve` (default `false`), `confidence` (0..1), `rule`          |
| `merge_pr`            | `prNumber`, `reason`                                         | `method` (`merge`\|`squash`\|`rebase`, default `squash`), `confidence`, `rule` |
| `propose_plan`        | `planId`, `originRef`, `prompt`, `caveats`, `card`, `reason` | `rule`                                                                         |
| `update_pr_branch`    | `prNumber`, `base`, `originRef`, `reason`                    | `rule`                                                                         |
| `requeue_ci_check`    | `prNumber`, `checks`, `originRef`, `reason`                  | `rule`                                                                         |
| `set_work_item_state` | `number`, `state`, `reason`                                  | `rule`                                                                         |
| `no_op`               | `reason`                                                     | `rule`                                                                         |

`reason` is mandatory on every action — it is what the audit log shows. `rule` defaults to `null`,
because an act reaching the executor from outside the pulse (an accepted proposal, agent lifecycle)
has no proposing rule. Every action also accepts an optional
**`admission`** beside it, defaulting to `null`: `rule` names what proposed the act, `admission` what
became of it, and both are lifted into their own decision columns (see
[Two columns on the decision row](#two-columns-on-the-decision-row)).

`parseActions(raw)` validates an array, partitioning into `actions` and `rejected` (each rejected item
keeps its raw value and a joined zod error path/message).

## The issue-origin vocabulary

A dispatch origin under an issue is `issue:<n>`, or `issue:<n>:<suffix>` with an optional id —
`issue:412`, `issue:412:plan`, `issue:412:part:schema`, `issue:412:validate:some-check`. The strings
are **persisted**: `tasks.origin_ref`, `decisions.rule`, a plan's part refs, an escalation's own
origin, a bench row's ref, and the keys `agentModels.byRule` prices work under. A string that changes
shape silently orphans every row already written in the old one.

`src/issueOrigins.ts` is the one place the vocabulary is stated. Each **family** is one entry —
`issue:<n>` itself, `plan`, `appraisal`, `sequence`, `split:<pr>`, `part:<slug>`, `describe:<pr>`, `describe-check:<pr>`, `assess`, `retro`,
`validate-plan`, `watch-plan`, `validate:<check>`, `validate-failure:<check>`, `validate-local:<id>`,
`validate-local-fix:<id>`, `validate-remote:<run>`, `summary`, `shortfall`, `review-stranded` — and the entry carries
three things and nothing else: the **suffix**, how its **id** is shaped (a pattern, or `null` for a
family whose suffix is the whole of it), and its **role**.

Both halves come off that one entry. `issueOriginRef(family, n, id?)` mints; `parseIssueOrigin`,
`issueOriginId`, `issueOriginNumber`, `inIssueOriginFamily` and `issueSubtreeNumber` read; and
`issueOriginRole` classifies. **A family cannot exist without a role**: the table is a
`Record<IssueOriginFamily, …>` over the family union and `role` is a required field, so a new family
without one does not compile, and `test/issueOriginVocabulary.test.ts` holds every family to the exact
string it mints.

`validate-plan` carries no id where `validate:<check>` does, and that is the shape of the thing rather
than an inconsistency: there is one check set per goal and it is written once, so there is nothing to
name — `assess` and `retro`'s shape.

### The three roles

The `issue:<n>:*` subtree holds materially different things, and `issueOriginRole(n, ref)` is what
tells them apart — `null` for an origin that is not under issue `n` at all, and one of:

- **`work`** — the pickup root and a plan's parts, plus `validate-local-fix:<id>`. Something was built.
- **`evidence`** — `assess`, `retro`, `describe:<pr>`, `describe-check:<pr>`, `validate-plan`, `watch-plan`, `validate:<check>`,
  `validate-failure:<check>`, `validate-local:<id>` and `validate-remote:<run>`. Not work, but only
  ever downstream of some.
- **`deliberation`** — `plan`, `appraisal`, `sequence` and `split:<pr>`. The harness thinking about the
  issue; a task on one says it has been thought about, never that anything was built.

Matching the whole subtree instead would let the planner's own task make every issue look worked,
so it would be assessed rather than planned, the assessor would honestly report nothing delivered,
rule `issue-shortfall` would replan, and the issue would cycle the funnel without a line of its work
ever being written.

An **unrecognised** suffix is its own answer rather than a silent default, so a new family nobody
classified is visible rather than quietly counted as work. It is also a role a family may be **declared** with, which is what `summary`
and `shortfall` carry today: both are read as unrecognised by every consumer, and both are suspected
defects rather than a decision the vocabulary endorses — `issue:<n>:summary` in particular is a real
dispatch origin (rule `feature-summary`) whose spend files under "other". It **does** expand under a
goal's priority flag, which cuts on the role being non-null and so cannot tell `unrecognised` from a
declared one. Declaring the role, rather than leaving the family out of the table, is
what makes that visible instead of invisible.

A role is judged on the **suffix**, never on the id: `issue:<n>:validate-local:` with no id is still
that family and still `evidence`, because a role that fell back to `unrecognised` on a malformed id
would lose exactly the origin an operator needs to see. The stricter parsers — the ones that hand a
caller the id — are the ones that refuse it.

## The rule book

`src/dispatcher/rules.ts` holds the registry as data. Every action the `RuleDispatcher` emits carries
a `rule` id from it (and, when an admission transformed it, an `admission` id too);
`Store.recordDecision` lifts each into its own column, `decisions.rule` and `decisions.admission`; and
`/api/state` ships the whole registry so the cockpit's Decision log can expand a row into the rule
that fired and why that rule exists.

**A rule has no number.** It has a name and a position in `DISPATCH_PIPELINE`, and the position is
never rendered — the cockpit shows the id and the name. A number hand-written on each entry would be
a second copy of the ordering, and would rot as one. Order lives in one array, and
`concernUrgency` reads that array rather than restating a slice of it.

`kind` splits the registry into five vocabularies:

- **`rule`** — proposes work from the world. These are the pipeline, in the order below.
- **`admission`** — decides what becomes of something a rule proposed (see
  [Admission](#admission)). Not ordered per-feature and not a stage.
- **`terminal`** — a property of the finished cycle rather than of any rule.
- **`retired`** — a rule that no longer runs. It has no stage, so it is not in the pipeline, and it is
  kept for the same reason the other non-rules are: rows name it. `RETIRED_RULE_IDS` is also what lets
  `agentModels.byRule` still name one at boot, ignored, rather than refuse to start a deployment that
  configured it. Four rules are retired: `issue-pickup`
  ([planning](planning.md#a-planner-that-writes-no-plan-escalates)), `criteria-alignment`,
  `prediction-judge` and `obstacle-repair`. Each keeps a `RULE_TOOLS` row of `[]`. The two goal-scoped
  ones keep their `issueOrigins.ts` families (`criteria-alignment`, `prediction-judge`, both
  `deliberation`), and `obstacle-repair`'s `obstacle:<id>` origin keeps `obstacleOriginId` and the
  `obstacle` spend phase ([observability](observability.md)), because their tasks and spend are persisted under
  those origins and must still read as what they were.
- **`supervisor`** — `supervisor-run`, the worker a goal's supervisor briefed itself: a free move no
  rule offers ([moves](moves.md#free-moves)). It has no position in the pipeline; it is in the
  registry so the decisions and spend it produces name a rule like every other dispatch.

The registry keeps every kind because `decisions.rule` is **persisted**: a row naming
`cooldown-escalate` must still resolve years later. So the registry is the display vocabulary and the
pipeline is the ordered subset that runs.

`emittedBy` is the fourth field, and it is what makes the pipeline's coverage checkable. A rule of
kind `rule` either has a **stage of its own** — a module under `src/dispatcher/rules/` registered in
`STAGES` under its id — or it names, in `emittedBy`, the rule whose stage produces it. Nothing else is
a legal third state, and that is carried by the types rather than by a convention: `OwnStageRuleId` is
the rule ids with no `emittedBy`, `STAGES` is a **total** `Record<OwnStageRuleId, …>` so a rule with
neither fails `typecheck`, and `DISPATCH_PIPELINE`'s element type declares `emittedBy` as an
`OwnStageRuleId` so an `emittedBy` naming a rule that is itself emitted — or naming nothing — fails
there. Both arms matter: under a `Partial` map a rule added to `DISPATCH_PIPELINE` with no stage is **silently inert** — walked
every cycle, proposing nothing, with nothing red and nothing to read. The walk skips an `emittedBy`
entry outright, which is why a shared pass runs once per cycle rather than once per id it can emit;
pointing all of them at the same function instead would run it eight times over. `test/dispatchPipeline.test.ts`
asserts the same shape at runtime, against the loosening of the type rather than against the types.

### The rules, in evaluation order

`enabled` is the predicate that switches an optional rule into the pipeline; a rule with none is
unconditional.

| Id                         | Name                                        | `enabled`            | Fires when                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manual-job`               | Operator-launched job                       | —                    | A queued job exists. Drained ahead of every world-driven rule.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `local-queue-run`          | Test the head of the local queue            | —                    | The local queue has started its head entry on a prepared checkout; one read-only code agent runs the project's checks on it. → [local-queue](local-queue.md#running-the-head)                                                                                                                                                                                                                                                                                             |
| `local-validation`         | Validate a goal on this machine             | —                    | An operator pressed Validate locally — or the [automatic press](validation.md#the-automatic-press) did — so the harness brought that goal's code up in the machine's dev environment and one agent writes a test plan, drives the running application through it and reports. Dispatched while the environment is still coming up, read-only and pinned to the commit it stands at, with a browser as a second MCP server. → [validation](validation.md#local-validation) |
| `pr-review-triage`         | Choose how to review a pull request         | `review`             | The project declares two or more `review.modes` and a watched, unreviewed PR has no route yet. One desk agent picks a mode; no branch, no checkout. Fails open onto `review.defaultMode`. Inert under `review.routeExtension`, where the project's extension picks instead ([pull-requests](pull-requests.md#the-review-from-the-projects-extension)). → [pull-requests](pull-requests.md#choosing-how-to-review)                                                         |
| `pr-split`                 | Pull request wide enough to be two          | —                    | An open PR the provider measured past `planning.fileBudget` changed files, mapping to an issue, with no verdict row against it. One read-only agent on `issue:<n>:split:<pr>` says whether the diff is one concept or several, and proposes the plan that separates them when it is several. One round for the life of the PR, whatever the answer. → [pull-requests](pull-requests.md#how-wide-a-pull-request-is)                                                        |
| `pr-describe`              | Write a description handed back             | —                    | The operator pressed **Hand it to the agent** on an open part's pull request whose agent sent no draft. One read-only agent on `issue:<n>:describe:<pr>` reads the diff and writes the body through `pr_describe`, under `open_pr`'s rules. Only on a press. → [pull-request-descriptions](pull-request-descriptions.md#the-agents-draft)                                                                                                                                 |
| `pr-description-check`     | Check the description the operator wrote    | —                    | The operator wrote or rewrote an open part's pull-request description and nothing has checked that version. One read-only agent on `issue:<n>:describe-check:<pr>` reads it against the diff and reports findings — never text — through `description_review`. Not picky; a contradiction raises an ask, gaps alone a low-priority note. → [pull-request-descriptions](pull-request-descriptions.md#every-description-is-checked-without-asking)                          |
| `pr-answers`               | Answer the four questions on a pull request | `prAnswers`          | A described pull request the fleet watches has no answers on its head commit. One read-only agent per head commit. → [pull-request-answers](pull-request-answers.md)                                                                                                                                                                                                                                                                                                      |
| `pr-review`                | Pull request not yet reviewed               | `review`             | A watched PR nothing has reviewed yet, with no unhandled human threads on it. A read-only agent reads the diff and reports through `review_report`. One round for the life of the PR. → [pull-requests](pull-requests.md#the-fleet-review)                                                                                                                                                                                                                                |
| `pr-review-comment`        | Unhandled review comments                   | —                    | A PR carries unhandled review threads. All of them go to one agent.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `pr-ci-failing`            | Failing CI                                  | —                    | An open PR has failing CI that is not inherited from its base, at least one failing check is actionable under `ci.checks`, and no agent is on its branch.                                                                                                                                                                                                                                                                                                                 |
| `pr-ci-blocked`            | CI blocked elsewhere                        | —                    | Same, but every failing check is configured non-actionable and at least one asks to escalate. Asked once; no agent is dispatched.                                                                                                                                                                                                                                                                                                                                         |
| `pr-ci-gate`               | Check waiting on an action                  | —                    | A check is waiting rather than failing: a `ci.checks` rule watches it in a non-failing state (`states`), or the provider reports it `expired`. Own origin `pr:<n>:ci-gate`.                                                                                                                                                                                                                                                                                               |
| `pr-base-update`           | Base out of date                            | —                    | A PR is `behind` its base: the provider merges it up to date, with no agent.                                                                                                                                                                                                                                                                                                                                                                                              |
| `pr-base-update-conflict`  | Conflicts with base                         | —                    | A PR conflicts with its base: a code agent resolves it. Shares `pr-base-update`'s `pr:<n>:mergeable` origin, priced separately in `agentModels.byRule`.                                                                                                                                                                                                                                                                                                                   |
| `pr-answers-fix`           | Close what the four questions found         | `prAnswers`          | A pull request the harness opened has answers on its head naming a `fix`; the branch agent makes it. → [pull-request-answers](pull-request-answers.md#striving-for-green)                                                                                                                                                                                                                                                                                                 |
| `pr-merge-ready`           | Merge-ready PR                              | —                    | A non-stacked PR is green, approved, mergeable, and has no unhandled comments.                                                                                                                                                                                                                                                                                                                                                                                            |
| `work-item-in-progress`    | Advance to in-progress state                | `workItemInProgress` | A work item in a pickup state has a live **work** agent on it, no open PR and no plan.                                                                                                                                                                                                                                                                                                                                                                                    |
| `work-item-in-review`      | Back off to review state                    | `workItemStates`     | A work item in a pickup state has an open PR (or is decomposed).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `work-item-back-to-pickup` | Stranded in review state                    | `workItemStates`     | A still-open work item parked in the review state has no open PR, no plan in flight, and an explicit `more_work` conclusion newer than the merge that finished its plan. Asks a human once; moves nothing.                                                                                                                                                                                                                                                                |
| `issue-appraisal`          | Issue goal needs checking                   | —                    | A watched open issue nothing has been started for has no verdict on its goal text.                                                                                                                                                                                                                                                                                                                                                                                        |
| `issue-investigate`        | Bug needs investigating                     | —                    | A watched open issue carrying the investigate label, with nothing started and no findings against its current text. One read-only code agent on `issue:<n>:investigate` finds the cause; the planner stands aside until an operator resolves the findings or the label comes off. → [bug-investigation](bug-investigation.md)                                                                                                                                             |
| `issue-plan`               | Issue needs a plan                          | —                    | A watched open issue has no plan yet — or an operator asked for a replan.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `issue-assess`             | Issue may be finished                       | —                    | A watched issue — open, **or a retained run** — has had work, has nothing in flight and no open PR. On `delivered` it writes the goal's validation check set too.                                                                                                                                                                                                                                                                                                         |
| `issue-shortfall`          | Assessment says the goal was missed         | —                    | An assessment recorded that a watched open issue was worked and its goal is still not reached. Claims no headroom.                                                                                                                                                                                                                                                                                                                                                        |
| `issue-retro`              | Delivered goal needs a retrospective        | —                    | A goal the harness parked as delivered, with nothing in flight under it and no write-up yet, gets one desk agent to write the run up. Retained runs included.                                                                                                                                                                                                                                                                                                             |
| `plan-approval`            | Plan needs your approval                    | —                    | A planner's verdict — either arm — is `awaiting_approval` and no verdict is pending.                                                                                                                                                                                                                                                                                                                                                                                      |
| `plan-amendment`           | A change to a plan needs approval           | —                    | A plan that is **running** has an amendment pending against it and no card up for that amendment. Touches the plan not at all; claims no headroom.                                                                                                                                                                                                                                                                                                                        |
| `plan-blocked`             | Approved plan is going nowhere              | —                    | A released plan has something blocked and nothing moving, so nothing will be dispatched for it — and a live part nobody refused is stuck behind it. Asks a human once; dispatches nobody.                                                                                                                                                                                                                                                                                 |
| `local-validation-fix`     | Fix what a local validation found           | —                    | A local validation was reported `failed` with findings: one writable code agent on the branch that was validated. Once per reading, latched on the row. Never a shortfall. → [validation](validation.md#when-it-fails)                                                                                                                                                                                                                                                    |
| `plan-part`                | Plan part ready                             | —                    | A part of an active plan is `ready` and unstaffed.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `validation-plan-approval` | A check set needs your acceptance           | `checkSets`          | A delivered goal's validation check set has been authored and not yet accepted. Raises a proposal and dispatches nobody; until it is answered no sheet assembles off the set and `validate-check` dispatches nothing for it. Below `validation-plan`, which writes its input; above `validate-check`, which reads what it releases. → [validation](validation.md#the-check-set-is-proposed-before-it-is-work)                                                             |
| `validate-check`           | Handed-over validation check                | —                    | A validation check on a delivered goal that the operator handed to the fleet has no reading against it. One code agent on a throwaway branch cut from the default branch. Ranked below every rule that produces work, because validation blocks nothing. → [validation](validation.md)                                                                                                                                                                                    |
| `remote-validation`        | Validation sheet pressed                    | `remoteValidation`   | An operator pressed go on a goal's validation sheet against a deployed environment, which opened a run row. One code agent, read-only and pinned to the **deployed commit**, invokes the project's own runner command and says where the report landed — it states no outcome. Below `validate-check`, above `validation-failed`, whose input it produces. → [remote-validation](remote-validation.md#the-dispatch--rule-remote-validation)                               |
| `validation-failed`        | A validation check came back failed         | —                    | A check somebody ran against the delivered goal was recorded **failed**. One code agent, read-only on the default branch, reproduces it and says what is behind it. Never wired through a shortfall. → [validation](validation.md#when-a-check-fails)                                                                                                                                                                                                                     |
| `repo-lesson`              | The fleet keeps coming back                 | `lessons`            | A repo-lesson draft is open and waiting: a group of `documented` or `undocumented` remedies spanned `lessons.minGoals` goals in thirty days. One code agent on `lesson/<tag>/<id>` picks the fix that stops the miss and concludes with `lesson_conclude`. Inert where `minGoals` is 0. → [repo-lessons](repo-lessons.md#drafting-a-lesson)                                                                                                                               |
| `bot-pr-risk`              | Bot pull requests unread for risk           | —                    | A risk run over up to twenty dependency-bot pull requests is open and waiting ([bot-prs](bot-prs.md#the-risk-summary)). One desk agent for the whole batch; advice only.                                                                                                                                                                                                                                                                                                  |
| `app-error-triage`         | App errors nothing linked                   | —                    | A triage run over up to ten moved app error groups the deterministic link named no goal for is open and waiting ([app-errors](app-errors.md#agent-triage)). One read-only code agent for the whole batch; advice drawn beside the link.                                                                                                                                                                                                                                   |
| `feature-summary`          | Feature has moved                           | —                    | A Feature's children stand somewhere other than where its summary was written, or it has none. One desk agent says where the Feature is. Produces no work at all, so nothing may wait behind it.                                                                                                                                                                                                                                                                          |
| `feature-sequence`         | Feature has unsequenced stories             | `sequencer`          | A Feature has gained or lost stories since anybody wrote an order for them, or has never had one. One desk agent proposes which go first; holds nothing until an operator accepts. Beside `feature-summary` at the bottom, for its reason. → [story-sequencing](story-sequencing.md)                                                                                                                                                                                      |

`workItemStates` is the one condition that is not a feature flag: it is true when the operator has
configured **both** `issueInReviewState` and a non-empty `issuePickupStates`. `workItemInProgress` is
the same shape over the other pair — `issueInProgressState` and a non-empty `issuePickupStates` — and
is a separate condition because the two states are separate knobs: setting one must not switch on the
rule that reads the other. `remoteValidation` is a feature flag and reads whether **any** environment
declares a `validate` block: a rule with no run rows to read would already produce nothing, so the
condition buys one thing and it is worth having — the book draws it as **inert** on a deployment that
has not turned the feature on, rather than as a rule that looks live and never fires.
→ [remote-validation](remote-validation.md#the-dispatch--rule-remote-validation) `lessons` is the same kind of flag
over `lessons.minGoals`: above 0, `repo-lesson` is in the pipeline; at 0 it is drawn inert,
even over a draft row left from when it was on. → [repo-lessons](repo-lessons.md#drafting-a-lesson)

The eight PR-concern rules and `pr-merge-ready` run as **one pass** over the open PRs rather than nine,
because at most one agent works a branch and the fold that picks the top concern has to see them
together. That pass is `src/dispatcher/rules/prConcerns.ts` — it gathers every concern on a watched
pull request, collapses them to one per pull request, and ranks across pull requests. Its relative
urgency inside the group is still the pipeline order: `concernUrgency` looks up the index.

Each concern is **built by its own module** under `src/dispatcher/rules/prConcerns/`, one per rule,
each answering with a concern or with nothing; `prConcerns.ts` holds the order it calls them in, the
branch-notify, the merge-ready check and the single dispatch tail. The order of those calls _is_ the
priority order — the fold takes `concerns[0]` — so a builder moved in that list is a behaviour change,
not a tidy-up. The `pr-ci-blocked` escalation is the one builder that answers with an action rather
than a concern: it is the other arm of the failing-CI branch and never produces both.

The pass is registered in `STAGES` under `pr-ci-failing`, and the other eight ids declare
`emittedBy: 'pr-ci-failing'`. It stays under that id whatever the order inside the group: the nine are
contiguous, so nothing runs between them and the pass contributes at the same point in the walk
whichever id carries it. Moving the registration to track "the first of them" would be a second copy of
the ordering. The module is named for what it does rather than for the id it is registered under. The
**rule ids** are persisted in `decisions.rule`, matched as origin patterns in
`src/store/tasks.ts`, and priced in `agentModels.byRule`, so a rename of one is a data migration and
not a tidy-up.

`pr-review-triage` is deliberately **not** in that group: it dispatches a desk agent rather than a branch
agent, so the one-agent-per-branch fold does not apply to it, and it runs as its own stage above the
group — which also keeps the group contiguous.

`pr-split` is not in it either, and for a different reason: it takes a read-only checkout of its own
under `split/pr/<n>` rather than the pull request's branch, so it is not competing for the branch the
fold arbitrates. It runs above the group for the reason the triage does — reviewing, fixing CI on and
merging a diff that is about to be cut in three is spend on work about to be redone — and below the
triage, because how to read a pull request is settled before whether it should have been three.
`pr-describe` sits beside it for the same reason — a read-only checkout of its own, under
`describe/pr/<n>` — and above `pr-review` so the body is written before anybody reads the diff.
`pr-description-check` follows it on the same terms, under `describe-check/pr/<n>`.
Nothing waits on its verdict: it holds no rule, gates no merge and produces no work of its own, and a
pull request it never gets to is one that is reviewed and merged exactly as it would have been.

**One consequence for `pr-review`**, which with `pr-answers-fix` is one of the two rules in the group with an `enabled` condition: the walk
cannot switch a single rule inside a shared pass off, so what the condition holds is what the pipeline
and the cockpit _advertise_, and `needsFleetReview` is what actually holds the concern. Both read
`review.enabled` — one field under both, so they cannot disagree.

**The fleet's own review leads them all** ([pull-requests](pull-requests.md#the-fleet-review)), and stands
down entirely — rather than ranking below — while a human reviewer has unhandled threads open: the
diff is about to be rewritten, so a second opinion on the old one is spent for nothing.

**A review outranks CI, CI outranks a waiting gate, and the gate outranks the base.** A review is the
one PR signal that can invalidate the diff rather than report something wrong around it — a reviewer
asking for a different approach means the code the CI failure is about, and the hunks the conflict is
in, are both about to be rewritten. An agent sent at CI or at a conflict first does work the next push
discards, and in the base case resolves the same conflict twice, since the rewrite re-conflicts the
branch. A failing check outranks a waiting one because it is a thing that broke rather than a thing
that has not happened yet, and a gate run against a red branch may have to be run again once it is
green. All of them still get their agent; they get it against the diff the review settled on.

#### `pr-ci-gate`: a check that waits rather than fails

An Azure `status` branch policy can be blocking, enabled, and `queued` indefinitely — the harness's
`checkStatusOf` maps it to `pending`, and nothing else in the system reads a pending check. The PR is
not red, so `ciNeedsAttention` is false and `pr-ci-failing` never fires; `prAttentionStatus` falls
through to "CI is still running" and stays there. The PR is stuck on a command a human has to run, and
`states` is how an operator says so. Three choices carry this rule:

- **Its own origin, `pr:<n>:ci-gate`.** Sharing `pr:<n>:ci` with the real CI concern would put one
  cooldown budget across two unrelated problems: a red build spending its three attempts would leave
  the gate permanently capped without a single agent ever having been sent at it, and the
  `cooldown-escalate` raised at the cap would name whichever of the two the fold happened to pick. It
  would also break notify de-dup, which is keyed on the origin — a gate signal reaching an agent
  already on the branch is not the CI signal that origin already delivered. The cost is a PR that can
  carry two CI-ish concerns competing for one branch agent, and that cost is already paid: concerns
  fold per PR, the top one wins, the rest are re-raised next pulse. There is no equivalent machinery
  for un-conflating a shared attempt cap.
- **The re-dispatch loop ends at the attempt cap.** A watched-pending check may still be pending after
  the agent runs — clearing it is not the agent's to do, and the world has not changed, so the concern
  is raised again. Nothing about the gate self-clears, so the **only** thing that bounds it is the
  origin's own cap: three attempts, then `cooldown-escalate` hands it to a human on `pr:<n>:ci-gate`.
  That is why the origin split matters twice over — the escalation names the gate, and the gate's
  attempts are not spent by a build. Pinned by `test/ciPolicy.test.ts`.
- **Stacks: the same guard as CI, and no more.** The concern is suppressed when `baseFixingCi`
  attributes the PR's failure to a rung below it that has a fix coming, so a PR whose real problem is the red base does not
  also collect an agent for its gate. It is _not_ suppressed merely for being stacked: a status policy
  is evaluated per pull request, so each rung of an otherwise-healthy stack genuinely has its own gate
  to clear, and suppressing those would park the whole stack on the bottom one.

**Two things reach the rule, and only one of them is configured.** The first is the `states` walk
above. The second is a check the provider reports as `expired` — an Azure build-validation policy
whose last run predates the branch's commits, so it is `queued` with nothing in flight and never
resolves until a build is queued. `classifyWatchedChecks` watches one with no `ci.checks` rule naming
it, the same way an unclaimed _failing_ check dispatches: expiry is the provider stating that no run
is coming, which is not an opinion an operator improves on, and the config-only alternative
(`states: ["pending"]` on the build checks) fires equally on builds that are merely mid-flight. A rule
claiming the check in `pending` with a non-dispatch action still shadows it. Everything else about the
rule is shared — one origin, one cap, the same stack guard. → [pull-requests](pull-requests.md#ci-checks),
[integrations](integrations.md#the-azure-provider)

**And only one of them is an agent's job.** The guided arm genuinely is: only the
operator's words can say what releases a check they asked to be watched, and the prompt is built
around carrying them. The expired arm is not — the harness knows exactly what the state is and
exactly what clears it, and the evaluation hands over the id to address a requeue to. So the concern
carries an `act`, exactly as `pr-base-update`'s `behind` arm does, and the same paragraph applies word
for word: a staffed branch is still told rather than written to, the act takes the same
`dispatchVerdict` on the same origin, nobody authorizes it, and it gets no queue row.
`requeue_ci_check` names every expired check on the gate in one action — the concern is one per pull
request, and splitting a repository's two required builds across pulses would spend the origin's whole
attempt budget on a gate nothing was wrong with
([execution](execution.md#requeue_ci_check--the-expired-build-without-an-agent)).

The direct path is **all-or-nothing across the gate's checks**, because the dispatch it replaces is
one agent for the whole of it. Three things put a check back on the agent, and any one of them takes
the gate with it:

- **A watched check that is not expired.** It is waiting on something only the operator's `guidance`
  names; there is nothing to requeue.
- **Expired _and_ guided.** The operator's words outrank the known cause: they wrote them about this
  check knowing what it is, so a requeue would do something other than what they asked and then
  report the gate cleared.
- **No `requeueRef`.** The provider reported the expiry and handed over nothing to address.

**The retry waits for nothing else on the pull request.** `prConcerns` takes the act out of the concern
fold and stages it beside whatever leads it, so an expired build is requeued while review comments wait
for a decision, or while a worker on the branch is parked on the operator. A requeue writes to a policy
evaluation and not to the branch, so there is no collision to avoid. The one exception is a worker
**running** on the branch: it is told, as above, because its next push would expire the new run. Nor does
it wait for the goal's supervisor ([moves](moves.md#an-expired-build-is-retried-without-a-pick)).

**The fallback is the same shape, and a pulse later.** A provider that cannot requeue answers
`ok: false` from the composite, and so does Azure answering 200 for a policy it declined to restart —
`skipped` either way, audited and not an error; a call that fails is `rejected` and _is_ recorded.
`directActUnperformed` reads that row back out of `recentDecisions` on the next pulse and builds the
concern as the dispatch it always was, with the same `pr-ci-gate` prompt and the same expiry note. So
a gate is never left waiting merely because the cheap path was unavailable, and the memory is the
audit log — the same place the cooldown reads its attempts.

The prompt is `pr-ci-gate`, written for a gate rather than a red build — `pr-ci-fix` tells an agent to
investigate a failure, which here is an instruction to go looking for a bug that does not exist. It is
unchanged by the direct path above: it is what the fallback sends, and what an expired check that
carries guidance or no handle still gets. The
waiting check names, the rule's `guidance` and the expiry note (what an expired check needs, since no
operator wrote guidance for a check nobody had to name) are **appended** to the rendered template,
never interpolated: an operator override that never learned a new `{token}` would silently drop it, and the check names are the half the agent cannot act without.

### Where a rule's body lives

One module per rule under `src/dispatcher/rules/`, each exporting a single
`(s: StageContext) => void`. `RuleDispatcher.decide` keeps only the walk: it builds the context once,
looks each rule up in the `STAGES` map by id, and applies the cut. A rule's body as a closure inside that method would
capture its locals without naming any of them, so what a rule read — and, for the two sets below,
what it _wrote_ for a later rule to read — would be discoverable only by reading every other rule.

`StageContext` (`rules/context.ts`) is that seam, and it carries the operator's policy objects
(`pickup`, `cooldown`, `templates`, `planning`, `ci`, `defaultBranch`, `workItemStates`) rather than a
handle on the dispatcher — a stage that could reach the class could reach anything on it, which would
relocate the coupling rather than remove it. Everything on it is derived once, before the first stage
runs: a projection of the world, an append-only collector (`raw`, `candidates`), or a predicate
several rules must answer identically (`partsPlanFor`, `deliveryParked`, `appraisalParked`, `consider`).
Deriving one of those twice is exactly how two rules come to disagree about an issue.

**`activeOrigins` counts work a requeue is redoing.** It is the origins of every active task, plus
the `originRef` of every job standing in for one (`DispatchContext.standingJobs`). A crash recovery's
requeue retires the task and files a job, whose own origin is `job:<id>` — so without the second half
the rule that produced the original sees nothing in flight and staffs the same work twice. The
job's side of it is [jobs-and-tickets](jobs-and-tickets.md#standing-in-for-another-origin).

**Three rules may act on a retained run; the rest say so themselves.** `ctx.world.issues` is the live
tracker unioned with the runs it has forgotten (see
[world-model](world-model.md#what-is-in-the-dispatchers-world-and-what-puts-it-there)), and
`StageContext.retained` names which are which. `issue-assess` and `issue-retro` act on one: they
are the two steps that come _after_ a merge, which is exactly when a PR carrying `closes #N` has
already taken the ticket out of the world. `local-validation` is the third, for the same reason and
only for a row on the integration branch — a goal validated after it merged
([validation](validation.md#the-automatic-press)); on any other ref it asks `liveIssue` like the rest. Every other rule excludes them **in its own body** —
`eligibleIssues` for `issue-plan`, a direct `retained` test in the two work-item rules,
and `StageContext.liveIssue` for the plan- and shortfall-driven rules, which returns null for a
retained issue. None of them leans on the stub's `closed` state: it would refuse them by coincidence,
and coincidence is what a later change removes with nothing failing.

**Two fields are written by one stage and read by later ones, and that ordering is load-bearing.**
`appraising` and `investigating` are outputs of `issue-appraisal` and `issue-investigate` and inputs to
the stages after them (`issue-investigate` reads the first, `issue-plan` both) — the whole mechanism
behind `superseded`. The assessor needs no such set: it fires only for a goal with a plan, which the
planner never does, so there is nothing for it to stand in front of. It works because `DISPATCH_PIPELINE` runs the writers first; moving either rule below
its readers would not fail to compile, it would silently stop suppressing and put two agents on one
issue.

Each set names **an appraisal or an assessment that is pending _or_ in flight**, and the second half is
the one that is easy to lose. A writer's own dispatch guards stand it down once its agent is running —
the origin is active — so a set written only on the pulse that _proposes_ the deliberation is empty on
every pulse after it: the reader sees nothing superseding it and dispatches beside the agent that is
still deliberating, which is exactly the two agents on one issue the ordering exists to prevent. So a
writer adds the issue to its set **before** the active-origin guard when its own origin is what is
active, and the reader's hold lasts as long as the deliberation does. Every other stand-down — no
verdict to act on, prior work, a plan row, a spent attempt cap — writes nothing, because those release
the issue to the funnel rather than holding it.

Adding a rule is still two things and not three: a registry entry in the position it should run, and a
module registered in `STAGES` under that id — or, where an earlier pass already produces it, an
`emittedBy` naming that pass instead of a module. There is no third option: a rule with neither does
not compile. Nothing anywhere renders a position.

### Not rules

| Id                  | Kind        | What it is                                                                                                                 |
| ------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `branch-notify`     | `admission` | A fresh PR signal landed on a branch whose agent is already **running**, so it is delivered as a note, not a second agent. |
| `cooldown-escalate` | `admission` | An origin spent its dispatch attempts without clearing, so the proposal became an escalation.                              |
| `idle`              | `terminal`  | No rule emitted anything — recorded as a `no_op`, so idleness stays auditable.                                             |

## Admission

`src/dispatcher/admission.ts`. A rule answers _is there work here_; admission answers _may it
proceed, and if not, what does the operator get told instead_ — a different question, asked of every
proposal in the same way whichever rule made it.

Every way a proposal can be held, turned into a note or turned into an escalation is one verdict of
one step, so none of them is invisible: a rule superseded by an earlier one is queued with that
reason rather than silently dropped.

| Verdict      | Becomes                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| dispatch     | The agent spawns.                                                                                                                 |
| note         | `respond_to_agent` on the branch's running agent (`branch-notify`).                                                               |
| escalate     | `escalate_to_human` (`cooldown-escalate`).                                                                                        |
| `cooldown`   | Queued, held by the per-origin re-dispatch throttle.                                                                              |
| `capped`     | Queued, held by `maxConcurrentPartsPerIssue`.                                                                                     |
| `unapproved` | Queued, held because the plan's decomposition is still a proposal.                                                                |
| `superseded` | Queued, held because an earlier rule claimed this issue — for as long as it holds it.                                             |
| `questions`  | Queued, held by an open question in the story's discussion file. → [discussions](discussions.md#an-open-question-holds-the-story) |
| `waiting`    | Queued, held by fleet headroom — the only reason the cut decides, not a rule.                                                     |

**Every held reason reaches the queue.** That is the contract, and it is what makes "nothing happened
and nobody can say why" unrepresentable.

### Two columns on the decision row

The vocabularies are split in the registry, and they are split on the audit row too: `decisions.rule`
names **what proposed** an act, `decisions.admission` **what became of it**. Both ride on the action —
`rule` and `admission` are optional fields on every action schema — and `Store.recordDecision` lifts
each into its own column. `AdmissionId` (`Extract<…, {kind: 'admission'}>` off the registry) types the
second, so a rule id structurally cannot land there.

| Emission                                | `rule`                    | `admission`         |
| --------------------------------------- | ------------------------- | ------------------- |
| An ordinary dispatch, merge, escalation | the rule that proposed it | null                |
| The PR-concern attempt cap              | the top concern's rule    | `cooldown-escalate` |
| `plan-part`'s attempt cap               | `plan-part`               | `cooldown-escalate` |
| `issue-plan`'s attempt cap              | `issue-plan`              | `cooldown-escalate` |
| The branch note                         | **null**                  | `branch-notify`     |

**Only these two admissions ever reach the column.** The rest (`cooldown`, `capped`, `unapproved`,
`superseded`, `waiting`) hold a candidate that was never executed, so there is no decision row for
them at all — they are queue statuses on the Up next projection and nothing more.

**The branch note's `rule` is null deliberately.** Its `fresh` set is a flatMap over every concern on
the PR, so one note can carry a CI signal and a review thread at once and no single rule proposed it.
Attributing it to the top concern would name a proposer picked by the _urgency_ order — which exists
to decide who gets the one agent when the branch is **free** — for a note whose other half that rule
never asked for. Nothing is lost by refusing: `originRefs` already lists every concern the note
covers, which is a finer answer than a rule id.

`askedAlready(origin, openEscalations, recentDecisions)` is the shared "has this already been put to a
human" predicate the escalating rules (`pr-ci-blocked`, `plan-blocked`, `issue-shortfall`'s
escalate arm) use. Both readings are needed: an **open inbox item** is the visible state but outlives
the recent-decision window, and a **recent executed escalation** covers the case where the item has
been answered while the world has not moved. `work-item-back-to-pickup` uses it too, on
`issue:<n>:review-stranded` — an escalation-only origin like `shortfall`'s, declared `unrecognised`
because nothing is ever dispatched on it.

## Rank-then-slice

Agent-dispatch rules do **not** dispatch inline. Each collects a `Candidate`
(`{origin, rule, title, kind, branch, reason, action, held?}`) onto one ordered list. Only after every
rule has run does a single walk apply the headroom cut:

- A candidate whose origin already has an active task is skipped entirely (it is staffed, so it is
  not "up next").
- A candidate with `held` set — `'cooldown'` or `'capped'` — is queued with that status and **never
  dispatched, whatever the headroom**.
- Otherwise, while headroom remains: the action is emitted, the origin is added to `activeOrigins`,
  headroom decrements, and the item is queued as `dispatching`.
- With headroom exhausted, the remainder queue as `waiting`.

The whole ranked list — above and below the cut — is returned as `DispatchResult.upcoming`
(`QueueItem[]`). This is what makes the cut visible instead of making below-cut work vanish.

```mermaid
flowchart TD
    CTX(["DispatchContext"]) --> WALK["walk DISPATCH_PIPELINE in order,<br/>running each rule whose enabled predicate says the operator has it on"]
    WALK --> NA["non-dispatch acts, pushed straight through<br/>merge_pr · propose_plan · set_work_item_state · update_pr_branch<br/>requeue_ci_check · escalate_to_human · respond_to_agent"]
    WALK --> CAND["one Candidate list, appended as the walk proceeds —<br/>so the pipeline order is the priority"]
    CAND --> OV["rankByPriorityOverride<br/>manual jobs first · a flagged goal's whole subtree next · overridden origins after that · the rest in their natural order"]
    OV --> CUT{"the headroom cut — one walk"}
    CUT -- origin already staffed --> SK["skipped entirely: it is being worked, so it is not up next"]
    CUT -- "held: cooldown · capped · unapproved · superseded" --> Q1["queued with that status,<br/>never dispatched whatever the headroom"]
    CUT -- headroom remains --> DI["the dispatch_* action is emitted;<br/>headroom decrements, queued as dispatching"]
    CUT -- headroom spent --> Q2["queued as waiting"]
    NA --> OUT(["DispatchResult<br/>actions · rejected · rationale · upcoming"])
    DI --> OUT
    Q1 --> OUT
    Q2 --> OUT
```

**Any new dispatch rule must route through the candidate list.** An inline `raw.push` of a
`dispatch_*` action bypasses both the headroom cut and the queue.

### Candidate order

Candidates are appended as the pipeline is walked, so **the pipeline order _is_ the priority** — there
is no second list to keep in step with it. What each stage contributes:

1. **Queued jobs** (`manual-job`), oldest first — a manual request takes the next free slot.
2. **PR concerns** (`pr-review-comment` / `pr-ci-failing` / `pr-ci-gate` / `pr-base-update` /
   `pr-base-update-conflict`), ranked **cross-PR** by
   concern class then by PR number. `pr-base-update` produces **no candidate at all**
   when the provider can take the merge directly — see [below](#pr-base-update--two-arms) — so
   what the two contribute here is the conflict, and the fallback after a direct update that did not
   happen. The two are adjacent and mutually exclusive on any one PR, so their relative position only
   ever decides which of two _different_ PRs goes first. World order is arbitrary and must not decide who wins scarce
   headroom. Only the single most urgent concern per PR becomes a candidate, and "most urgent" is
   their pipeline order. An operator-flagged `urgent` CI check sorts its PR ahead of all of them, and
   is read off **every** concern on the PR rather than off the one that won — the flag is set by a CI
   check, which is not the top concern on a PR that also has an open review, and reading it from the
   winner would make the operator's escalation conditional on nobody having commented.
3. **Goal appraisals** (`issue-appraisal`) — asking whether a goal can be worked from comes before deciding
   _how_ to work it, so an appraisal ranks ahead of the planner and **supersedes** the planner for
   that issue, from the pulse it is proposed on until the appraiser has answered.

   The two are the same kind of agent doing the same read, which reads like an argument for one rule
   answering both — and the saving would be real, a whole dispatch per goal. What refuses it is the
   **profile**: the appraisal is the stage that _mints_ the pin ([issue-pickup](issue-pickup.md#the-gate-the-appraiser-proposes-a-human-confirms)),
   and a divergent proposal **holds the funnel until a human answers it**. So the appraiser runs on its
   own `byRule` entry, deliberately cheap, and the planner resolves onto whatever the pin says. One
   merged agent would have to pick a profile before anything about the goal is known: plan every goal at
   the appraiser's cheap entry, or pay the deep one on every ticket the appraisal exists to refuse. A
   fourth `unclear` verdict cannot recover that either, because the hold exists to be answered _before_
   the money is spent and a planner that has planned has spent it. The appraisal is a **pricing and
   admission gate**; the planner is what it prices. What the split costs is one cold read, and that is
   paid back by [the handover](worktrees.md#handing-a-conversation-on) rather than by merging the
   stages.

   **Investigations** (`issue-investigate`) follow directly, for the same reason one step on: finding
   why a bug happens comes before deciding how to fix it, so an investigator ranks ahead of the planner
   and supersedes it while it is pending or running. → [bug-investigation](bug-investigation.md#the-holds)

4. **Planners** (`issue-plan`) — a planner unblocks work, so it wins a slot before the work it
   unblocks.
5. **Assessors** (`issue-assess`) — an assessment decides whether an issue needs work at all, so it
   is asked before the work is scheduled. A part is scheduled off a plan the assessor does not fire
   beside (`planInFlight`). `issue-shortfall`, which routes what an assessment found, claims no headroom and so
   appears nowhere in this ranking: it only proposes and escalates.
6. **Retrospectives** (`issue-retro`), a desk agent per delivered goal with no write-up.
7. **Plan parts** (`plan-part`), ranked by dependency depth, then issue number, then part sequence, so
   the bottom of a stack is cut before the branch its dependents will base on is needed. A part a
   **person** owns (`partIsHuman` — `expectedKind: 'human'`) is filtered out before any of that: it
   produces no candidate at all, so it costs no cooldown arithmetic, no attempt cap, no slot and
   nothing for the headroom cut to hold. It is deliberately not "queued and held" the way `capped`
   and `unapproved` are, because those two say _the fleet will get to this_ and this one never will —
   it is waiting on a person, and the cockpit's bench is where it is visible.
   → [jobs-and-tickets](jobs-and-tickets.md#human-tasks)
8. **Handed-over validation checks** (`validate-check`), below every rule that produces work.
   Validation's standing promise is that it blocks nothing, so a check must never take the final slot
   from a blocked part or a red build — that would make the one feature that gates nothing the reason
   something else did not run. Below the cut it queues as `waiting` like anything else, which is how a
   hand-over that the fleet has no room for stays visible instead of looking like a button that did
   nothing.
9. **Pressed validation sheets** (`remote-validation`), below the handed-over check because that is
   an obligation an operator explicitly assigned to the fleet and the older one, and above the
   diagnosis because this rule **produces that rule's input** — the other way round reads as
   backwards and delays every diagnosis by a pulse. Not beside `local-validation`, which ranks second
   for a reason that does not hold here: that is a person at a screen with an environment burning on
   their own machine, and this is a press somebody walks away from.
   → [remote-validation](remote-validation.md#the-dispatch--rule-remote-validation)
10. **Failed validation checks** (`validation-failed`), directly below the run and for its reason. A
    check waiting to be run is work nobody has done; this is a second opinion on work somebody has,
    so it goes below — and below every rule that produces work for `validate-check`'s reason, which is
    the same promise.
11. **Repo lessons** (`repo-lesson`), one code agent drafting the fix for a miss the fleet keeps
    repeating — below every rule that produces work for a goal, because a lesson is work nobody has
    asked for yet, and above the advice desks because, unlike them, it produces a change somebody
    can merge. → [repo-lessons](repo-lessons.md#drafting-a-lesson)
12. **Bot PR risk** (`bot-pr-risk`), one desk agent over a batch of dependency-bot pull requests —
    below every rule that produces work, because what it writes is advice beside a pull request
    nobody is obliged to act on, and above the Feature desks only because somebody may have pressed
    for it and be watching the tab. → [bot-prs](bot-prs.md#the-risk-summary)
13. **App error triage** (`app-error-triage`), one read-only code agent over a batch of moved app
    errors the deterministic link named no goal for — directly below the bot PR risk run and for its
    reason: what it writes is advice beside an error row, it produces no work, and somebody may have
    pressed Triage and be watching. It is a code agent, unlike its neighbour, because the agent follows
    method-name frames into the code; that costs a slot's checkout, which is one more reason it ranks
    where nothing that produces work waits behind it. → [app-errors](app-errors.md#agent-triage)
14. **Feature summaries** (`feature-summary`), a desk agent per Feature whose standing has moved —
    below even a handed-over validation check, because it is the only kind of rule in the book that
    produces no work at all: a check is a reading somebody asked for, and this is a paragraph about
    readings already taken. Nothing may wait behind it.
15. **Feature sequences** (`feature-sequence`), a desk agent per Feature whose stories nobody has put
    in an order — **last**, beside `feature-summary` and for its reason: it proposes an ordering and
    holds nothing, so it produces no work either. → [story-sequencing](story-sequencing.md)

A superseded candidate is **queued, not dropped** — with the superseding rule named in its `reason`,
and attributed to the rule that proposed it rather than to whatever held it.

Non-dispatch actions (`merge_pr`, `propose_plan`, `set_work_item_state`, `update_pr_branch`,
`requeue_ci_check`, `escalate_to_human`, `respond_to_agent`) are
pushed directly, because they claim no headroom.

### Operator re-ordering

The operator can change what the harness picks up first by re-ordering the cockpit's Up next band.
Because the queue is a per-pulse projection, what persists is not the array but a **priority
override keyed on the candidate's origin** — the same stable identity every rule and gate already
uses. Overrides live in the `priority_overrides` store table and reach the dispatcher as
`DispatchContext.priorityOverrides`.

The pure `rankByPriorityOverride` (`src/dispatcher/priorityOverride.ts`) re-sorts the collected
candidates **once, immediately before the headroom cut**, into three tiers:

1. **`manual-job` items stay first**, in their own order — a manual job is distinct work, not a
   re-prioritisation of existing work, so an override never moves one.
2. **Overridden origins next**, by ascending rank (`0` = "do this next"). This is what jumps a
   world-driven item ahead of the natural cross-rule ranking above.
3. **Everything else** keeps its natural (already-ranked) order, so an item the harness surfaces
   later slots in behind the arranged prefix until the operator re-arranges.

A ranking from the priorities turn, where there is one, places its origins between the manual jobs
and everything else ([priorities](priorities.md#applying-the-order)).

It **only re-orders**. It never clears a `held` verdict: a cooldown, cap, pause, absent watch tag or
unapproved plan holds an item wherever the override places it, because the cut walk reads `held`
independently of position. The two exceptions are `sequenced` and `questions` — `LIFTABLE_HOLDS` in
`src/dispatcher/admission.ts`, the same pair `StageContext.issueHold` answers: an override, or the goal's
priority flag, clears either, because both hold work only until the operator says go — an order and an
open question are the operator's to overrule ([discussions](discussions.md#an-open-question-holds-the-story)).

An override is written by `POST /api/upnext/order` (replace-all) and pruned once its origin stops
being tracked — see [http-api](http-api.md) and [store](store.md).

### Pricing one queued row

Every queued row carries the profile it would launch on: `QueueItem.profile`, the name resolved by
`resolveAgentProfile` from the same two inputs the dispatch itself is stamped from, with
`profileSource` saying which level of the chain answered (`pin`, `rule`, `default`). It is resolved
in the cut walk, so a `held` or `waiting` row is priced as well as a dispatching one — "what will
this cost when it finally runs" is precisely the question being asked of a row nobody has started.
It is `null` where a run would carry no `--model` flag at all: no `agentModels`, or a rule with no
entry and no `default`.

The operator can change it from the row. That writes a **profile override keyed on the candidate's
origin** — the same key and the same lifecycle a priority override has: stored in
`profile_overrides`, reaching the dispatcher as `DispatchContext.profileOverrides`, pruned by the
same `upNextOverrideTtlMs` sweep once the harness stops tracking the origin. Two tables rather than
two columns on one, because "do this sooner" and "do this cheaper" are independent statements and an
operator who makes one has made nothing of the other.

It is the **narrowest and highest-precedence level of the pin chain**, ahead of the plan's part
profile and the goal's tag ([issue-pickup](issue-pickup.md#pinning-one-goal-to-a-profile)): those are
standing statements about work, this is a person reading the queue as it stands now. The chain is
applied in one place — `StageContext.pinFor`, where a candidate becomes a dispatched action — and
the override is consulted _outside_ `pinnedProfileFor` because it is keyed on the whole origin
rather than on the `issue:<n>` subtree. That is what makes the lever reach a `pr:<n>:ci` or a
`pr:<n>:comments` row, which has no goal tag and no part to carry one, and which is the row an
operator most often recognises as mechanical.

It is **standing, not one-shot**: nothing consumes it at dispatch, so the pin chain stays a pure
function of the origin and a retry of the run it priced runs on the same profile. And it **prices
only** — an override never un-holds a held candidate and never lifts one over the headroom cut, the
same way a priority override only orders.

Written by `POST /api/upnext/profile` — see [http-api](http-api.md#post-apiupnextprofile) — and drawn
as the `ProfilePicker` on each Up next row ([cockpit](cockpit.md)).

### Marking a goal a priority

The override above arranges **one pulse's queue, origin by origin**, and that is the wrong grain for
the thing an operator most often wants to say: _get this goal over the line first_. A goal's work
changes origin as it progresses — `issue:<n>:plan` while a planner owns it, three `issue:<n>:part:<slug>`
once a plan is approved, `pr:<m>:comments` and `pr:<m>:ci` once the pull requests are open — so a
drag on the row that was queued when the operator dragged it moves exactly that one candidate and
silently stops applying the moment the goal takes its next step. The flag survives all of it.

It is stored in `goal_priorities` keyed on `issue:<n>` (presence is the whole value — there is no
rank), reaches the dispatcher as `DispatchContext.goalPriorities`, and is expanded to the origins it
covers by the pure `expeditedOrigins` (`src/dispatcher/goalPriority.ts`). The flagged numbers are
widened **once**, at the top, and three families reach it off that widened set:

- **The items under a flagged container**, transitively, through the shared `cascadeToChildren`
  (`src/issueRelations.ts`) — see [below](#a-flag-on-a-container-covers-the-work-under-it).
- **The `issue:<n>` subtree** of each, through `issueOriginRole` — the pickup root, the parts, the
  planner, the appraisal, the assessor, the retrospective and the validation checks. Asked through
  that function rather than by `startsWith` for its own reason: a bare prefix test matches
  `issue:19:plan` for goal 1.
- **The pull requests that work opened**, whose origins name the PR and never the goal.
  Resolved the three ways the cockpit's `goalOfPr` resolves it — a part's own `prNumber`, the issue's
  `linkedPrNumber`, and the branch convention read off `issueBranch`/`partBranch` rather than a
  fourth regex. A PR concern is usually the _last_ thing between a goal and the line, so a priority
  that stopped at the goal's own dispatches would rank everything except the work that finishes it.

### A flag on a container covers the work under it

**The widening is the whole of it, and everything else follows without knowing.** The plans, the
parts and the pull requests above are each resolved off the set of flagged numbers, so
expanding that set once — before any of them are computed — is what carries a Feature's flag onto its
stories' parts and onto the pull requests those stories opened. There is no second rule to keep in
step.

**It is the same cascade the pause uses, through the same function, and that is the point.** Were
the flag to stop at the number it was given, on a tracker with a hierarchy the two marks on a Feature
would mean different spans of work: pausing one would stop every story under it, and flagging one
would move that Feature's own appraisal, plan and summary up the queue while every story under it
stayed exactly where it was — the operator's most common instruction, _get this Feature over the line
first_, applied and reported applied, and acted on by no agent.

A **container** is `isContainerIssue`'s answer, off the deployment's `containerTypes`
([configuration](configuration.md)), which is why `expeditedOrigins` takes them: on a flat tracker nothing is
a container, every flag covers exactly the goal it names, and this paragraph describes no behaviour at
all. A flagged number the mirror does not hold is kept as itself rather than dropped — a mark on work
the harness cannot see is still the operator's instruction, and the subtree of origins under it is
still theirs to rank.

`rankByPriorityOverride` gives it **the tier above the drag and below `manual-job`**, and within the
tier the candidates keep their natural order — which is the pipeline's own answer about what that
goal needs first (appraisal before planner, planner before parts, a review before a red build). A second
opinion about the order _within_ a goal is not what the operator asked for and would be a worse one.

**A flag outranks a drag** because the two have different lifetimes: a drag is pruned when its origin
stops being ranked, while a flag stands until the operator clears it, so honouring a drag above a
flagged goal would work for one pulse and be silently lost on the next.

**It orders and does nothing else** — the same contract the override keeps. A cooldown, the part cap,
an unapproved plan, a superseding rule, an absent watch tag or the appraisal's hold holds a flagged goal's work
exactly where it holds anything else's, and the flag never raises `maxConcurrentPartsPerIssue`. The
queue rows a flagged goal contributes carry `expedited`, which is the only reason the panel can say
why they are where they are.

**Nothing prunes it, deliberately.** A goal waiting on a human, on a review or on a base contributes
no candidate at all, which is exactly when the flag must still be there — so it is cleared by
`POST /api/issues/:number/priority` and by nothing else, and it is a boolean on the goal page rather
than a queue arrangement that decays.

### Pushing one item through

A flag says _this goal first_ and still waits its turn at every cap. The operator also needs to say
_get on with this one thing now_: one part, or one pull request's next piece of work (address the
comment, fix the build), so it can land and come off their list. That is a **push**.

It is stored in `pushed_items` keyed on what it names, reaches the dispatcher as
`DispatchContext.pushes`, and is matched by `pushCovers` (`src/dispatcher/push.ts`): a push covers the
origin it names, and a `pr:<n>` push covers every `pr:<n>:…` origin, because which concern a pull
request raises next (`pr:<n>:comments`, `pr:<n>:ci`) is not the operator's question. A part with no pull
request yet is pushed as `issue:<n>:part:<slug>`.

**A push lifts every cap and every wait.** A pushed candidate's `cooldown`, `capped`, `sequenced`,
`questions` or `briefing` hold is lifted (`PUSH_LIFTS`, `src/dispatcher/admission.ts`); it ranks first after
`manual-job`; it is dispatched even when headroom is spent; its action carries `pushed: true`, so the
executor skips `maxConcurrentAgents` for it; and the supervised gate admits it without a supervisor
pick and without waiting on the goal's review decisions ([moves](moves.md#a-pushed-item)). The operator
asked, and being told _no, too much else is running_ is the answer they pushed to avoid.

**It does not lift what is not a cap.** An unapproved plan is the operator's own unanswered question;
a superseded candidate gives way to another move asking about the same issue; a paused dispatch is the
operator's own stop; a busy branch would put two agents in one worktree; a usage limit is the
account's. Those stay, and the part's line says which one is in the way
([cockpit](cockpit.md#pushing-a-part-through)). A spent cooldown attempt cap drops the candidate
altogether, so a push on it finds nothing to start and says so.

**One push, one start.** A push starts one piece of work over the cap per pulse (`pushStarts`): a
second origin it covers waits for headroom like anything else. The executor spends the push the moment
the work it covers starts (`clearPushes` in `src/executor/actionExecutor.ts`), so a start that ends
quickly is not started again, and work already running when the push was made does not spend it. A
start that fails leaves the push in place to try again. Each pulse, `reconcileArrangements`
(`src/dispatcher/arrangements.ts`) drops a push that covered nothing tracked for
`upNextOverrideTtlMs`. A push never has to be remembered and cleared, unlike the flag.

## `QueueItem`

```ts
{ origin, rule, title, kind, branch, status: 'dispatching' | HeldReason, reason, expedited?, pushed? }
```

`status` is `dispatching` or one of the held reasons in [Admission](#admission) — `waiting`,
`cooldown`, `capped`, `unapproved`, `superseded`, `sequenced`, `questions`, `briefing` (a planner waiting for
its feature's [brief](feature-supervisor.md#the-brief)). `rule` is always the rule that **proposed** the
candidate; what held it is the status. `expedited` is present only on a row whose goal the operator marked a
priority ([above](#marking-a-goal-a-priority)) — the ordering's own explanation, shipped as a fact so
the cockpit does not re-derive it. `pushed` is present only on a row a push covers
([above](#pushing-one-item-through)).

`Harness` caches the last plan as `harness.upcoming` (`{cycleId, at, items}`), and
`buildStateSnapshot` ships it as `upcoming`. It is a **per-pulse projection recomputed from the world
every cycle**, not a persisted FIFO.

## The re-dispatch cooldown

`src/dispatcher/dispatchCooldown.ts`. The dispatcher's origin de-dup only sees _currently active_
tasks, so an agent that finishes without clearing its concern would leave the origin dispatchable and
be re-spawned every heartbeat. `dispatchVerdict(origin, now, recentDecisions, policy)` supplies the
missing memory, purely from the audit log:

| Verdict    | Meaning                                                           |
| ---------- | ----------------------------------------------------------------- |
| `dispatch` | Free to (re-)dispatch.                                            |
| `cooldown` | Attempted too recently; queued as held, retried after the gap.    |
| `escalate` | The attempt cap is spent and no human has been looped in yet.     |
| `hold`     | Cap spent and already escalated — do nothing, do not re-escalate. |

`DEFAULT_COOLDOWN` is `{ maxAttempts: 3, cooldownMs: 900000 }` (15 minutes). Only **executed**
dispatches count as attempts: a deferred one (paused, or no headroom) never ran. An executed
`update_pr_branch` counts too, on its `originRef` — and a `requeue_ci_check` for the same reason —
because the question is how many times the harness has
tried to clear an origin, not how many agents it spent, and an act that runs and leaves the PR behind
is the same loop a dispatch that leaves it behind is. A _failed_ one is not an attempt: it never
happened, and the agent it falls back to gets the origin's full budget. "Now" is the world
snapshot's `takenAt`. Everything on an origin at or before the harness took down an ask about it
(`settlesOrigin`, [pull-requests](pull-requests.md#an-ask-about-a-problem-that-has-gone)) is ignored, here and
in `askedAlready`. An `escalate` verdict emits `escalate_to_human` carrying the throttled rule as
its `rule` and `cooldown-escalate` as its `admission`, and claims no headroom.

### Every proposing rule reads the verdict through `consider`

`StageContext.consider(candidate, opts?)` is the one place a rule turns a verdict into a queue entry:
`dispatch` pushes the candidate, `cooldown` pushes it `held: 'cooldown'`, `escalate` raises
`opts.escalate` if the rule has one, and `hold` does nothing. It returns whether the candidate was
proposed, which is what `issue-appraisal` gates its `appraising` write on — the set a later stage
reads to know an agent is already on the issue.

Most proposing rules call it, and it is the only place any of them reads `dispatchVerdict`. `opts.escalate`
is optional because most have nowhere to escalate _to_: a summary or a sequence that has spent
its attempts falls silent rather than putting a question to an operator, and only
`pr-description-check` and the PR concerns raise one through it. `issue-plan` and `plan-part` escalate a
spent cap too, but read their verdict through the plan route rather than `consider`. `opts.decisions` narrows the attempt
window — `validation-failed` counts only the decisions since the reading it is answering, so a check
that fails again gets a fresh budget rather than inheriting the last failure's.

**A rule that skips it is making a claim, not forgetting.** `remote-validation`, `manual-job`,
`local-validation` and `local-validation-fix` propose from a row that is one press rather than a
standing signal: re-proposed until it dispatches or the operator calls it off, with no attempt budget
to spend. `issue-plan` reads its verdict off `PlanRouteVerdict.planner` instead, and `plan-part` folds
the verdict against its own `capped` and `unapproved` holds. Nothing mechanical separates those from an
omission, which is why the helper is a shared body rather than a gate.

### A re-dispatch inherits the last agent's conversation

The cooldown stops a _loop_, not a _repeat_: three cold attempts would each re-pay discovery and
each walk the same path, because nothing told it the path had been walked. `src/executor/retryResume.ts` decides, per dispatch, whether to continue the previous agent's
conversation instead — [runtime](runtime.md#inheriting-a-conversation-on-re-dispatch) is the
launch this produces.

`retryResumeFor(originRef, store)` returns the agent to inherit from, or null for a cold start.
**Only a `done` agent qualifies**: `done` is precisely
the population this cooldown was written for — an agent that finishes without clearing its concern —
and every other ending already has an owner a re-attach would race or override.

| Status                             | Why not                                                               |
| ---------------------------------- | --------------------------------------------------------------------- |
| `starting` / `running` / `waiting` | Live. A concern reaching a live agent is `respond_to_agent`.          |
| `crashed`                          | A recovery verdict is outstanding; the desk offers a wider choice.    |
| `killed` / `interrupted`           | _Decided_ endings. Resurrecting one is what `autoResume` refuses too. |
| `failed`                           | Has just spent its `resumeAttempts` budget crashing.                  |

**A conversation is inherited at most once.** Stated as a property of the transcript — two agent rows
already carrying the id — rather than as an attempt number, so it needs no view of the cooldown policy
and holds however an operator sets `maxAttempts`. The first attempt mints the id, the second inherits
it, the third finds it twice-held and goes cold. That is the deliberate hedge that a conversation
which has failed twice may be worse than a clean one; under the default three attempts it lands on the
final one.

Attempt accounting is untouched. A resumed attempt is still an attempt, still counts toward
`maxAttempts` and still escalates at the cap: this changes what an attempt _costs_ and _knows_, not
how many there are. Identity is untouched too — a retry writes a **new task row and a new agent row**,
so `withCaller`'s `token → agent → task → origin` resolution and every spend view that joins agent to
task keep working, and each attempt's cost stays readable against the same origin. Reusing either row
would break one of those; re-pointing `agent.taskId` would migrate attempt one's usage onto attempt
two's task.

The dispatch prompt gains one block, `retryNote`, ahead of the rendered template rather than after it:
the agent must know it is on ground it has covered before it reads the restated concern, or the
restatement is simply a second task. It says which attempt this is, that the previous turn ended
without clearing the concern, that the restatement below is the world as it reports itself _now_, and
— for a code dispatch — that the worktree was removed at reap and recreated from the branch, so
uncommitted edits it remembers are gone. It is deliberately not `buildResumeMessage`'s "you were
resumed after a server restart": nothing restarted, and an agent that believes otherwise re-reads its
branch looking for work it did itself minutes ago.

A desk retry keeps the previous scratch directory; a code retry goes through `ensure`, which recreates
the removed worktree at the same deterministic path. Either way the executor checks the resolved cwd
against the previous agent's and starts cold if they differ, because that is where the transcript
lives.

## One agent per branch

For a PR whose branch already has an active task, `resolveBranchAgent` returns:

- **`running`** — the branch's agent is live. Every fresh, not-yet-notified concern is collapsed into a
  single `respond_to_agent` note listing them, carrying the concern origins in `originRefs`. It is
  recorded with `admission: 'branch-notify'` and **no** `rule`: it folds several concerns, so no one
  rule proposed it (see "Two columns on the decision row").
- **`busy`** (queued / starting / **waiting**) — every note is held. Injecting into a waiting agent
  would call `agents.respond`, which flips `waiting → running` and would derail a pending human
  escalation. The signals persist, so a later cycle delivers them once the agent is running.
- **`free`** — a dispatch candidate.

Notify de-duplication reads `recentDecisions`: `notifiedOriginsByAgent` collects `agentId::origin`
pairs from **executed** `respond_to_agent` decisions, so a persistent signal is not re-notified every
cycle. It is best-effort over the recent window — a note that ages out simply gets sent again.

## A reading behind the fleet decides nothing

The PR concerns are the rules whose "is this still outstanding" is a **world** fact rather than a
stored verdict: `pr-review-comment` reads `comment.handled`, `pr-ci-failing` the check runs,
`pr-base-update` `mergeableState`. An agent working the branch is what changes all three, and it
changes them _out there_, where only a fresh read brings them back.

So before any concern is gathered, the pass asks `StageContext.readingBehindFleet(pr.number)`: did a
task on this pull request — its branch, or one of its concern origins — reach a terminal _after_ the
world being decided against was read? If so the pull request is skipped whole, because what is stale is
the reading and not one field of it.

Without it, an agent that answers three review threads and exits is followed a quarter of a second
later by a [local cycle](pulse.md#the-local-cycle) deciding against the reading from before
it replied — three threads still unhandled, the branch free again — and a second agent is dispatched to
answer the same three comments. The re-dispatch cooldown below hides that only for agent runs shorter
than its gap.

It costs at most one cycle on one entity: the same fact puts that entity on the next real read's
`fresh` set ([pulse](pulse.md#the-fresh-set)), so the pulse after it decides on a reading that
contains the agent's work. Nothing is queued in the meantime — a stale reading is not a busy fleet.

## `work-item-in-progress` — the item is being worked

Opt-in: it fires only when the operator set **both** `issueInProgressState` and a non-empty
`issuePickupStates`, and only for items carrying a native `workItemState`. It never fires on a closed
item or on a retained run.

- Item in an effective pickup state, **not already in** `issueInProgressState`, with **no open PR**
  and a **live work task** on it (`liveWorkTask`) → move it to `issueInProgressState`. A plan does not
  stop it: every worked item has one now, so a rule that refused planned items would never fire.

"Live work task" is `issueOriginRole(number, task.originRef) === 'work'` over the active tasks — the
pickup root `issue:<n>` and a plan part, and nothing else. An appraisal, a planner, an assessor or a retro
leaves the item where it is: those are deliberation about the goal, not work on it.

It fires off an **observed task**, not off the dispatch that started one, and that is the design
rather than an implementation detail. The obvious alternative is to stamp the move where a pickup
candidate becomes a dispatch, at the headroom cut — but that cut is generic, fires exactly once, and
fires for candidates that are then held or superseded. A provider write refused there would never be
retried, and a candidate cut for want of headroom would park an item in "Doing" nobody is working.
Observing costs one pulse of lag and is idempotent and self-healing instead.

It is **mutually exclusive with `work-item-in-review` by construction**: that rule owns an item with
an open PR, or a plan that is underway with **no** live work task on it, and this one needs a live
work task and no open PR. The two conditions cannot both hold. If they ever overlapped the item would
ping-pong, one provider write per pulse, forever — so the exclusivity is a test rather than a comment.

Every worked item has a plan, so a rule that refused planned items would make the in-progress state
unreachable. The walk is Ready → Doing while a part agent works
with nothing open, then In Review when a PR opens or the plan is underway with nobody on it. It never
goes backwards: the review state is outside the pickup set, so this rule cannot pull an item out of it.

## `work-item-in-review` / `work-item-back-to-pickup` — work-item state

Opt-in: it fires only when the operator set **both** `issueInReviewState` and a non-empty
`issuePickupStates`, and only for items carrying a native `workItemState` (Azure work items; GitHub
issues have none, so it is a no-op for them). It never fires on a closed item.

- Item in a pickup state **and** (an open PR exists for it, or its plan is **underway**) → move it to
  `issueInReviewState`. Underway is `partsPlanFor` (an `active`/`complete` status) with at least one
  part started — `dispatched`, `in_review`, `merged` or `concluded` — and **no live work task** on the
  item, which is `work-item-in-progress`'s case. A plan just approved, with nothing started, leaves the
  item where it is, so the agent about to start moves it to "Doing" rather than past it. That costs
  nothing, because no rule re-picks an item from the pickup state.
- Item in `issueInReviewState` with no open PR, **no plan in flight, and an explicit `more_work`
  conclusion that is not older than the merge which finished its plan** → **ask a human**, once, on origin `issue:<n>:review-stranded`: move it back to the **first** entry of
  `issuePickupStates`, or mark the issue done. Nothing is moved.

**The harness never moves a work item backwards.** Every state it writes is a step forward along the
walk Ready → Doing → In Review → an environment's arrival state; the only backward move is a person's
(the cockpit's state control, [http-api](http-api.md#post-apiissuesnumberstate)). An item in review with
nothing open for it and work outstanding means something has gone wrong — a PR closed unmerged, a
replan, a shortfall — and quietly re-filing it to "Ready" would mean nobody saw it. So it is put to the
operator, who moves it back or settles it (a `done` conclusion clears the
condition, so the question does not come back). `askedAlready` keeps it to one ask while the
escalation is open or recent. The cost is deliberate: until somebody moves it, nothing picks the
item up, because the review state is outside the pickup gate.

The forward arm is idempotent — after the move the item no longer matches.

The pickup states these two read are the **effective** ones (`effectivePickupStates`, see
[issue-pickup](issue-pickup.md#the-effective-pickup-states)), so an item `work-item-in-progress` moved to
`issueInProgressState` is still one this rule can advance when its PR opens. Without the fold it
would be stranded there: outside the pickup list, so never picked up again and never moved on.

The inverse arm's gate is the conclusion, **not** the absence of a PR, and that is load-bearing.
`openPrForIssue` reads only the open list, so "this PR merged" and "there was never a PR" are one
observation; asking on absence would raise a card for every merged ticket waiting on test. `done` and `undeclared` both leave
the item where it is — see [the conclusion verdict](issue-pickup.md#concluding-an-issue) for why
silence stops the harness rather than releasing it.

Both arms read **one predicate**, `workItemRelease` (`src/dispatcher/rules/workItemRelease.ts`): no
open PR, no plan in flight (`planInFlight` — `planning`, `awaiting_approval` or `active`), an explicit
`more_work` conclusion, and, when the plan is `complete`, a conclusion **no older than the last of its
parts to settle**. Back-to-pickup acts only when it holds; in-review refuses to park when it holds.
One answer per world snapshot, so the two cannot disagree.

**A plan in flight holds the item, whatever verdict stands.** Between one part's PR merging and the
next opening there is no open PR, and a shortfall or an operator's `more_work` outranks the plan's
roll-up in `resolveIssueConclusion` — so without the hold the arm would ask "move it back?" on every
gap between parts, and through every replan. The plan is already the answer to "who does the rest".

**A verdict the plan's last merge outdates is spent.** When the last part merges the plan rolls up
`complete`, the in-flight hold lifts, and a stored `more_work` recorded _before_ that merge still
outranks "every part of the plan merged" — `issue_conclusions` rows are cleared only by a person — so
without this the arm would raise its card the moment the final PR merged, about work the merge had just
delivered.
Whether the goal is reached after that merge is the assessor's question
([`issue-assess`](#issue-assess--the-assessor)), and a shortfall it writes afterwards is newer
than the merge and asks as before. The finish time is the latest `updatedAt` among the plan's settled
parts, not `plan.updatedAt`, which a status-comment write also bumps.

An in-flight plan resolves to `more_work` through the roll-up, and `work-item-in-review` parks a
decomposed item precisely _because_ it has a plan, so taking that roll-up as a release would move every
decomposed item with no part PR open to the pickup state and straight back on the next pulse, forever.
A decomposed item stays in the review state for the life of its
plan. An explicit verdict on a finished plan — a shortfall, an operator's or agent's `more_work`, newer than its last merge — still releases it: the
operator is asked to move it back, and once they have, in-review leaves it in the pickup state rather
than parking it again.

### The thrash guard

Every `set_work_item_state` passes a backstop in the executor (`setWorkItemState`,
`src/executor/providerActs.ts`) whatever rule emitted it: an item already moved
`WORK_ITEM_THRASH_LIMIT` (6) times in the last hour is **held** — the decision is recorded `skipped`
and nothing is sent. The first hold in the window is also written to the error log, so a ping-pong
between rules shows up red instead of as a tracker history. It counts only `executed` moves, so it
lifts on its own once the window passes, and the error is written again on the first hold after any move that got through; the limit sits well above any legitimate walk
(Ready → Doing → In Review is two, and a person's move back adds no harness move). It is a backstop, not the fix: two rules that
disagree are still a bug in the rules.

## `issue-appraisal` — the goal appraisal

Rule `issue-appraisal` is **unconditional** and puts an appraising agent in front of the whole funnel. Every other
gate an issue passes asks whether the harness is _allowed_ to act; this is the only one that asks
whether the ticket says anything to act on. Full argument, the verdict's lifetime and what ends a
hold are in [issue-pickup](issue-pickup.md); the dispatcher's half is:

- A **code** agent — the judgement needs the repository — in a **read-only checkout** of
  `defaultBranch` ([worktrees](worktrees.md#the-read-only-checkout)), leased under `appraisal/issue/<n>`,
  origin `issue:<n>:appraisal`. The name is a lease key rather than a ref: the appraiser reads the repository and writes nothing, so nothing is minted
  and nothing is left for a reap that only ever collects merged branches.
- Driven off `eligibleIssues` (unlike rules `issue-assess` and `plan-part`), because an issue the state gate or the watch
  gate excludes is not going to be worked and so has nothing to appraise.
- Fires only when nothing has been started: no verdict against the issue's _current_ text, no prior
  work (`hasWorkStarted`, which is `hasPriorWork`: `issueOriginRole` excludes every deliberation
  origin, so a crashed appraiser does not retire its own retry), no plan row, and nothing live on `issue:N` or
  any `issue:N:*`.
- **Suppresses rules `issue-plan` and `issue-investigate` for as long as the appraisal is pending or
  running**, from a set built once, so the rules cannot hold different opinions about which issues are
  in it. → [the two load-bearing fields](#where-a-rules-body-lives)
- **Fails open**: a spent attempt cap returns the issue to the funnel — the planner — with no
  escalation, as the assessor does, because holding the issue on a spent cap would make the appraisal
  the most effective way to stop the harness working. The planner itself does not fail open: one that
  writes no plan escalates ([planning](planning.md#a-planner-that-writes-no-plan-escalates)).

`dispatchReason` and the prompt carry the issue's title and body, and the dispatch's `originTitle` /
`originSummary` are what the verdict is later fingerprinted against — dropping them would stamp every
verdict with the fingerprint of an empty goal.

The prompt also carries `relatedWorkNote` — the item's parent, siblings, children, and for an orphan
the open containers it might belong to — **appended**, never interpolated, for
[the prompt templates' reason](#prompt-templates). That block is what the appraiser's `parent` proposal
picks from: the appraisal's verdict carries where the goal belongs on the backlog as well
as whether it can be worked from, and neither placement holds anything.
→ [issue-pickup](issue-pickup.md#where-the-goal-belongs-the-placement-proposals)

## `issue-investigate` — finding the cause first

Rule `issue-investigate` is **unconditional** but reads one switch, the investigate label
(`${labelPrefix}-investigate`), which an operator sets by hand or the goal appraisal sets once. The
label, the record and the resolutions are owned by [bug-investigation](bug-investigation.md); the dispatcher's half
is:

- A **code** agent in a **read-only checkout** of `defaultBranch`, leased under `investigate/issue/<n>`,
  origin `issue:<n>:investigate` — a deliberation family, so it is not prior work.
- Driven off `eligibleIssues`, after `issue-appraisal`: an issue still being appraised is skipped, as is
  one with findings against its current text, a plan row, work started, or anything live under
  `issue:<n>`.
- **Writes `investigating`** — before the active-origin guard when its own origin is the active one, as
  `appraising` does — and `issue-plan` reads it through `investigationSupersedes`,
  which also holds while a current record waits on the operator or was resolved _close_ or _ask_.
  Every one of those holds reads the label first, so removing it lifts them all.
- Held behind a story's predecessors like the appraiser, queued `sequenced`, then by an open question, queued
  `questions` — one `StageContext.issueHold` call.
- **Fails open**: a spent attempt cap returns the issue to the planner with no escalation.

The prompt carries the title and body, and the dispatch's `originTitle` / `originSummary` are what the
findings are fingerprinted against. `readOnlyNote` and `relatedWorkNote` are appended. A resolution of
_plan_ appends the findings to the planner's prompt (`investigationNote`), only while the label is on.
No resolution skips the planner ([bug-investigation](bug-investigation.md#no-fix-without-a-plan)).

## `issue-assess` — the assessor

Rule `issue-assess` is **unconditional** and puts an assessing agent in front of re-pickup. It exists
because rule `work-item-in-review`'s park is a **tracker state**, so it only protects providers that have one: on
GitHub there is no review state, `openPrForIssue` reads only the open list, and the moment a
delivering PR merges the issue is again "open, watched, no open PR" — `eligibleIssues`' entire filter.
`delivered` is the same park, generalised off the tracker onto a row the harness owns.

A PR carrying `closes #N` closes the ticket the moment it merges, so the assessor cannot wait for a gap
between the merge and the close: the run outlives the ticket ([retained runs](world-model.md#what-is-in-the-dispatchers-world-and-what-puts-it-there))
and the question stays askable until the operator dismisses it. Without that, no `issue_deliveries`
row would be written and `issue-retro`, whose only precondition is that row, would never fire.

The rule dispatches a **code** agent — it needs a worktree to read what was delivered — in a
**read-only checkout** of `defaultBranch` ([worktrees](worktrees.md#the-read-only-checkout)), leased under
`assess/issue/<n>`, origin `issue:<n>:assess` (merged work is _on_ the default branch, so it is the
only checkout in which the question can be answered). The namespace is not cosmetic, for
`plan/issue/<n>`'s reason: git stores refs as files, so `refs/heads/issue/12` and
`refs/heads/issue/12/assess` could not coexist — and the name is a lease key, never a ref, the
assessor having nothing to commit.

It fires for issue N when all of:

- N is open **or a retained run**, and passes `issueWatchGateReason`. Deliberately **not**
  driven off `eligibleIssues`, for rule `plan-part`'s reason — that list applies the workflow-state
  gate, and the Azure case this must cover is precisely an item rule `work-item-in-review` parked in
  the review state.
- N **has a plan**. Nothing is delivered without one, and the assessor judges delivery against its
  parts: with none it finds nothing delivered and reports a shortfall on finished work, which every
  later gate then trips over ([planning](planning.md#a-planner-that-writes-no-plan-escalates)). A goal
  with no plan row gets a planner instead.
- No `delivered` verdict stands, no open PR, and no plan still scheduling something — `planInFlight`
  (`src/plans/parts.ts`), which is `planning`, `awaiting_approval` or `active`. The status is the whole
  reading, and the part count has no say in it
  ([planning](planning.md#the-status-is-the-plans-life-and-only-that)).
- Nothing live on `issue:N` or any `issue:N:*` origin.
- **At least one task has ever existed** on an origin that could have _delivered_ something
  (`hasPriorWork`).
- `dispatchVerdict('issue:N:assess')` says dispatch.

The prior-work condition does two jobs. It stops the assessor being noise — without it a brand-new
issue satisfies every other precondition trivially, since nothing is in flight because nothing ever
started. It is also the **discriminator between assessing and planning**: no prior tasks means the
work has not started, so the funnel owes it a planner; prior tasks with nothing in flight means it may
be finished, so the assessor asks. Work is only started off a plan row, and the assessor needs one, so the two never fire
on one issue: with a plan the planner is not owed, and without one the assessor does not fire.

**Which origins count is decided in one place**, `issueOriginRole` — and it answers off the same
declaration that mints them, so a family cannot reach the dispatcher unclassified
([The issue-origin vocabulary](#the-issue-origin-vocabulary)). `hasPriorWork` counts **work** and
**evidence**, and does not count an **unrecognised** suffix, failing toward a redundant pickup an
operator can see rather than a parked issue they cannot. `test/issueAssess.test.ts` asserts the
vocabulary from the assessor's side and `test/issueOriginVocabulary.test.ts` from the vocabulary's.

It is answered from `ctx.tasks`, **never from the work graph**. The graph is keyed on these same
origin strings, which is why it reads like a graph query; it is the same question asked of the source
the dispatcher already holds. Nothing in `src/dispatcher/` reads the graph — see
[store](store.md).

**It fails open**: a spent attempt cap writes no verdict and raises **no escalation**, and the issue
is left as though it had never been assessed, because holding it on a spent cap turns any assessor
crash into a permanently parked issue. A cooling assessor stays visible in the queue as `cooldown`.
This is the appraisal's discipline and not the planner's: a planner that writes no plan
escalates ([planning](planning.md#a-planner-that-writes-no-plan-escalates)).

**It is told where the goal's merges are.** What was done is already `world_read`'s to serve — the
plan graph and the work subtree, provenance and all. What that subtree cannot carry is the **merge
commit**, which a squash leaves the branch no ancestry link to, and the **branch**; both are appended
by `recordDispatchTask`, keyed on this exact origin, as an index into the checkout rather than a
second account of the run.
→ [execution](execution.md#where-a-goals-merges-are-reaches-the-assessor)

The agent casts its verdict with the `assess_issue` tool ([tool-channel](tool-channel.md)):
`delivered` writes the park, `more_work` writes an `issue_shortfalls` row that rule `issue-shortfall` routes. See
[`issue-pickup.md`](issue-pickup.md) for what the park holds and what ends it.

**On `delivered` it writes the goal's validation check set too**, in the same turn, with
`validation_plan`. It is the same reading: the assessor is already standing in the delivered code with
the work graph in front of it, and `delivered` is by its own verdict the moment that code stops
moving — so a separate validation planner would open a fresh agent to re-derive what this one had just
finished. The verdict is cast **first** and the check set after it, which is
what makes every way the turn can end survivable; rule `validation-plan` stays as the catch-up for the
one that ends between them. The briefing is **appended** to the rendered prompt, and only for a goal
that has a plan and no check set — the two gates `validation-plan` itself refuses on — and only where
`validation.checkSets` is on ([validation](validation.md#the-authoring-gate)).
→ [validation](validation.md#one-agent-two-outputs)

## `issue-shortfall` — routing a failed assessment

The other end of the loop the assessor opens. Plan → Work → is the goal achieved? → No → re-plan:
the check is rule `issue-assess`, the replan `POST /api/plans/:id/replan`, and this rule joins them.
Without it a negative verdict would schedule nothing: a plan whose parts are all settled gives
rule `plan-part` nothing to do, and a delivered goal is out of `eligibleIssues`.

**The operator's door into the same two dead ends is the instruction route**, not this rule. Pressing
**More work** on a goal whose delivery holds it out of `eligibleIssues`, or whose plan has rolled up
`complete`, would otherwise write the words and stop, so the route retracts the delivery and sends a settled plan back to a
planner ([http-api](http-api.md#post-apiissuesnumberinstruction)). Nothing here reads instructions, and a
rule that did would be a second opinion about a decision the operator already made.

This rule is the one consumer of `issue_shortfalls`, and it routes by the cause the assessor
**declared** rather than one the harness derived. Deriving it would send every shortfall to a replan
and re-decompose plans whose shape was never the problem.

| cause  | means                                                        | arm                                         |
| ------ | ------------------------------------------------------------ | ------------------------------------------- |
| `plan` | the decomposition is wrong — a part is missing, or the split | **A** — propose a replan                    |
| `part` | the split was right; one named part missed its own scope     | **B** — propose one appended follow-up part |
| `goal` | the issue itself is wrong, ambiguous or obsolete             | **C** — escalate, and schedule nothing      |
| _none_ | nothing was named beyond "the work is not finished"          | nothing at all                              |

**Arm A** flips the plan to `planning`, which is the entire effect: rule `issue-plan` already routes such a
plan back to a planner with the `issue-replan` prompt and `currentPlanSummary`, and `plannerVerdict`
already narrows the cooldown to decisions since `plan.updatedAt` so the original planner does not
throttle it. `releasePlan`'s pattern — one status write, and a rule that was already there starts
working. The assessor's summary is appended to `plan.reason`, which `currentPlanSummary` already
renders, rather than to a new `{shortfall}` placeholder an operator override could silently drop.

**Arm B** appends one part (slug `<slug>-followup`, `dependsOn: []`, the assessor's summary as its
scope) through the same `upsertPlanParts` an amendment uses, and leaves the part that fell short
**exactly as it is**. Returning it to `ready` is the tempting version and the wrong one:
`partHasWork` is the existing statement of why — a merged part's PR is on the default branch and its
branch is spent, so re-dispatching puts an agent on a branch whose PR is closed. Appending meets
"never retire a part with work started" by construction rather than by a check. The plan moves
`complete` → `active` through the roll-up it already computes.

The slug is resolved against the parts the plan already holds, because "appended" is true by
construction only while the slot it lands on is empty. `<slug>-followup` **collides on purpose** with
a follow-up nobody has started — one more shortfall against the same scope re-declares it rather than
stacking a `-followup-followup`. But `upsertPlanParts` preserves progress on conflict, so a follow-up
that has since **merged** would swallow the write whole: no row is added, `rollUpPlanStatus` leaves
the plan `complete`, nothing is ever dispatched, and the declaration recording what that merged pull
request was for is overwritten with the scope of work nobody did — while every surface, including the
audit line and the `clearShortfall` that consumes the verdict, reports an append. A follow-up part may
also **fall short itself**, and there the named part _is_ the collision, so the same thing arrives one
step sooner. So a slot already taken by anything with work started, a terminal status, or a retirement
takes the next free number — `<slug>-followup-2`, `-followup-3` — which is the honest form of "this
scope, again, a second time" and leaves `partDepth`/`partBase` alone, `dependsOn` being empty either
way. The settlement's `detail` says which of the two happened, since it is copied verbatim into the
decision log and the accept only settles the verdict when the arm reports `ok`.

**Arm C** files an escalation and schedules nothing. It is deliberately **not** a proposal: a
proposal whose accept and reject both do nothing is not a decision. It is deduped the way rule `pr-ci-blocked`'s
escalation is — on an open item for `issue:<n>:shortfall` **and** on a recent executed one in the
audit log, each covering the other's blind spot.

Arms A and B are `Proposal`s (kind `shortfall`, ref `issue:<n>:shortfall`) because both spend a
fleet, and a plan the harness rewrote on its own would churn `plan_parts` under whatever is running.
The **full** `proposalHold` applies, unlike a plan proposal's: the row persists until its arm is
performed, so without the durable `rejected` arm one refusal would be re-asked every pulse. It
expires on world signal like any other rejection — `proposalWorldRef` maps the ref to `issue:<n>`
unmodified — or a replan refused once would veto every future one.

**The loop is bounded by machinery that already exists.** The human is the outer bound: nothing is
rewritten without a click. `dispatchVerdict`'s cooldown and 3-attempt cap on `issue:<n>:assess` is
the inner one, so `assess → propose → replan → work → assess` is bounded at three rounds by a
counter already in the code. Nothing new counts it: a second counter claiming to bound the same loop
would be two answers to one question.

**With no plan row, both plan-shaped arms degrade to arm C** rather than being taken. A replan needs
a plan for rule `issue-plan` to pick up and a follow-up needs one for rule `plan-part` to append to, so
accepting either without one would park the issue on a transition nothing consumes — the same
fail-safe direction as the planner's and the assessor's.

Rejecting acts on nothing and **leaves the row standing**: the verdict is still true, you declined to
act on it, and the cockpit chip should keep saying so. That is the asymmetry with `refusePlan`, which
exists only because a plan is the sole thing that schedules anything for a decomposed issue. A
shortfall gates nothing, so refusing one leaves the issue exactly where it was.

## `plan-amendment` — putting a change to a running plan

A change to a plan that is **already running** is a proposal, exactly as the plan itself was. The rule
is `plan-approval` with one field moved: the pending row is an amendment in `plan_amendments` rather
than the plan's own status, the hold is `planAmendmentHold` on
`planAmendmentProposalRef(amendmentId)`, and the thing it must **not** do is touch the plan. Every part
that was dispatchable stays dispatchable while the question is open, which is the whole difference
between this and a replan. It claims no headroom and starts nothing.

It fires only on an `active` plan whose goal is open and watched. An amendment against one that has
since been replanned, refused or backed out is settled where the world moved
(`supersedePlanAmendments`), so a row this skips is already on its way to `superseded` — and skipping
is the safe direction either way, since applying refuses outside `active` and a card nobody's answer
can settle is worse than no card.

The action is `propose_plan_amendment`, and **the card's body is built in the executor, not here**: it
is a reading of the plan out of the store — which parts the amendment moves against the plan as it
stands when the card is created, and what applying it would leave running — rather than of the cycle's
world. The executor re-asks the hold and re-reads the row for the same reason every proposing action
does: an operator may have answered from another tab between the rule and the write.

What the two answers do is **appended** to the rendered `plan-amendment` template rather than
interpolated, for `plan-approval`'s reason — an override that never learned a `{settlement}` token
would drop it silently on exactly the deployments that customised most. Both halves of it matter and
neither is obvious from every other plan verdict an operator has answered: accepting does not stop
anything, and rejecting does not send the plan back to a planner.
→ [planning](planning.md#amending-a-running-plan)

The action has a goal, so it goes on that goal's menu, except when the operator wrote the amendment:
that card is passed straight to the executor
([moves](moves.md#an-operators-amendment-goes-straight-to-the-operator)).

## `issue-retro` — the retrospective

Rule `issue-retro` is **unconditional** and puts one **desk** agent on a goal the harness has already
parked as delivered, to write the run up: what shipped, and what came out of the process of shipping
it. It is the consumer of a step the cockpit had always named and the harness had never taken — _report
what was done_, which drew the working agent's conclusion note or an em dash and was read by nothing.
The goal page's tail draws it now ([cockpit](cockpit.md#the-pull-requests-and-the-tail)).

It fires when the issue passes the watch gate, has a standing delivery (or resolves `done`), has no
`retrospectives` row, and has nothing live anywhere under `issue:<n>`. **A retained run counts**
and is deliberately not gated out: this and `issue-assess` are the two rules the union of
forgotten runs into the issue list exists for, since both come after the work is over — which is
exactly when a delivering PR has already closed the ticket. The origin is
`issue:<n>:retro`, its own for `assessOrigin`'s reason: the cooldown and attempt cap that throttle
write-ups must not eat the budget that gets work done. There is no branch and no worktree — the agent
writes no files, and a checkout would only tempt it to start work on a finished goal.

**It gates nothing, and that is what makes the fail-open cheap.** A goal is delivered whether or not
anybody wrote it up, so an agent that crashes, is killed or spends its attempt cap leaves no row, no
escalation and no hold: the station reads _Nothing written_. No escalation is raised because there is
nothing a human can do about a report that did not happen that they cannot do by reading the issue.

### What the agent is handed

Three things, all **appended** to the rendered `issue-retro` prompt rather than interpolated into it —
`loadPromptTemplates` rejects only _unknown_ placeholders, so a `{dossier}` token would be silently
dropped by exactly the overrides that customised most:

1. **The scratchpad** for its issue, attributed and quoted (`retroPad`, over `padTestimony`). This is
   the half nothing else could supply: what the agents that did the work chose to record for whoever
   came next.
2. **The dossier** (`retroDossier`, `src/retro/dossier.ts`), the record only the harness kept — the
   plan and its parts with their outcomes, the pull requests open and closed, the decisions with the
   rule ids that fired, escalations and how they were answered, proposals, the appraisal, the delivery,
   any shortfall, the conclusion, the claims raised while working it, agents spawned and reported
   spend. It **reads rows the
   pulse already wrote and derives no verdicts**: a fold that computed one would be a second opinion
   about a decision made somewhere else.
3. **The ask for misses** (`retroMissAskNote`, `src/retro/retro.ts`), added by the rule itself right
   below the template: pass `misses` to `retro_submit`, each a cause, a guard and a file the goal paid
   for, and an empty list when there were none. It is what lets a retrospective feed a repo lesson
   ([repo-lessons](repo-lessons.md#retrospective-misses)), and it names that consequence only where lessons
   are on, as the remedy ask does.

### What it is bounded by

This is the one dispatch in the harness whose prompt grew with **elapsed time** rather than with the
size of the work. A goal that took one pull request rendered a page; a goal that ran for weeks across
a replanned six-part plan rendered every dispatch, notify and escalation ever made under it. Nobody
watches a prompt get big, and the cost was never only tokens — a writer handed three hundred
mechanical rows writes a worse retrospective than one handed the arc.

Every list is capped by a named constant in `src/retro/dossier.ts`, **per list rather than against one
byte budget**, so a goal with three hundred decisions and two claims does not lose the claims.
`priorWork.ts` sets the pattern: a stated maximum, and **what the cap dropped is named**, with the
total beside it — a run long enough to truncate is itself part of the story. A dossier that dropped
nothing renders exactly the rows it always did.

**Those constants are the only bound, and the newest rows are the ones they keep.** Two things hold
that up, and neither is visible at the call site:

- **Every list arrives oldest-first.** The caps keep the _tail_, so a list handed over newest-first —
  which is how every store read orders — keeps the **earliest** rows and then prints a note saying it
  dropped exactly those. Recent rows are the ones still true of the goal, and a write-up that explains
  a goal by its first fortnight and never mentions the one it was delivered in reads perfectly well.
  `RetroDossierInput` states the order on every list for that reason; `retroBriefing` reverses
  each store read.
- **Every list is scoped to the goal in SQL, not after the fact.** `listDecisions` carries
  a fleet-wide `LIMIT 200`, and a client-side `mine` in front of one is a second cap that is not
  per list, not stated, and names nothing when it drops. It also drops hardest on a busy fleet, where
  a goal's rows survive only while nobody else writes 200 on top of them — and the decision section
  renders that as "No decisions are recorded against this issue", a denial rather than a truncation.
  `listDecisionsForGoal` is the goal-scoped read the dossier uses instead
  ([store](store.md)).

The decision log is the one rendered as **shape, then exceptions**, because it is both the noisiest
list and the least individually informative: a dispatch that was executed says only that the harness
worked.

- One **shape line** always — how many decisions, tallied by the rule that fired, then by outcome.
- Then everything the harness did **not** simply carry out (`outcome` is not `executed`, or an
  `admission` transformed it), in full. `admission` is rendered here and nowhere else in the dossier,
  and it is exactly a retrospective's subject: it says a dispatch became an escalation.
- Then a **tail** of the routine ones for context, capped, because the end of a run is usually what
  the write-up is about.

**A run where nothing was refused collapses to the shape line**, and loses nothing by it: with no
exceptions to sit beside, the counts are what the rows would have said. That asymmetry is the point —
an uneventful goal gets a compact record and an eventful one keeps every row worth learning from,
rather than both being trimmed to the same length.

The **pad is capped far higher than any goal reaches** (`retroPad`), and deliberately so. The dossier's
lists are the harness's own mechanical churn; the pad is what an agent thought was worth the
keystrokes, so the eventful runs are exactly the ones whose testimony must survive. The cap exists
because uncapped is uncapped, not because it is expected to bite.

Assembled in `ActionExecutor.recordDispatchTask` for the branch gate's reason — every dispatch passes
through it — and keyed on the exact retro origin, so a finished goal's audit trail never lands in
front of an agent dispatched to fix CI.

Every row it gathers is selected by one predicate, `mine`: the ref **equals** `issue:<n>` or starts
with `issue:<n>:`. The boundary is the point. A bare `startsWith('issue:1')` also matches
`issue:19:plan:plan`, so on any repository with more than nine goals the dossier quietly attributes
another goal's record to this one — the failure is invisible because the dossier is prose and reads
perfectly well either way.

**An escalation is matched on its task _or_ its own `context.originRef`**, and needs both arms: an
agent's escalation carries no origin of its own, and the harness's carries no task. The `taskId`-less
shape is not an edge case — it is what `propose_plan` and `propose_shortfall` write, the two most
consequential human decisions a goal ever produces — and selecting on the task alone dropped every one
of them into a section that renders perfectly well without them. The origin arm goes through `mine`
like everything else, so it does not reopen the boundary above, and the escalations that carry a pull
request or a stack ref rather than a goal stay out as they should.

The agent submits with `retro_submit`; the summary is required, the document is trimmed rather than
refused, and the write upserts on the issue so a revision is one row. Its `misses` are validated
against fixed lists and replace the goal's earlier ones in the same transaction. Nothing is posted to the
tracker and nothing is scheduled from what it says.

## `validation-plan` — writing the check set

`validation-plan` puts one code agent on a delivered goal that has no validation check set, to write
it. It runs only where **`validation.checkSets`** is on, with `validation-plan-approval` and the
assessor's fold ([validation](validation.md#the-authoring-gate)). It is the **catch-up rather than the
ordinary path**: the assessor writes the set in the turn it
answers `delivered` ([validation](validation.md#one-agent-two-outputs)), so this rule now fires for the
turn that ended between the two calls — a crash, a kill, a spent attempt cap — and for a goal an
operator parked by hand. It costs nothing when the fold works, because an authored set answers its own
gate; and it cannot be dropped, because putting the check set behind a turn that has to reach its end
is the one thing a dying agent cannot promise. Authoring is deliberately late and the argument for
that is [validation](validation.md#when-the-check-set-is-written); the dispatcher's half is:

- A **code** agent in a **read-only checkout** of `defaultBranch`, leased under
  `validate-plan/issue/<n>`, origin `issue:<n>:validate-plan`. A check is written against the
  delivered code, which is what that checkout is; nothing here is committed or pushed.
- **One origin per goal**, with no id on the suffix, because there is one check set and it is
  written once — `assess` and `retro`'s shape rather than `validate:<checkId>`'s. Which origins may
  author a set at all is declared once, in `checkSetAuthoringIssue` (`src/validation/authoring.ts`):
  this one and `issue:<n>:assess`, and nothing else. Classified as
  **evidence** in `src/issueOrigins.ts`: left unclassified it reads `unrecognised`, stops expanding
  under a goal's priority flag, and files its spend under "other", neither of which is red.
- Fires for a goal **parked as delivered** that **has a plan** and whose check set is **not
  authored**. The plan gate is not caution: `covers` names live part slugs, so `validation_plan`
  refuses a goal with no plan in as many words, and dispatching an agent to be refused by the tool it
  was sent to call is spend with no outcome. The authoring gate is the `validation_plans` stamp **or**
  a plan-time set somebody is **halfway through** — any check on it passed, failed, waived, deferred,
  claimed or handed to the fleet. A plan-time set whose live checks are every one of them unrun is not that: it carries no
  steps and so no area, and counted as authored it leaves the goal manual for ever with nothing red,
  so this rule comes for it. → [validation](validation.md#a-plan-time-check-set-that-nobody-has-run)
- Ranks directly **above `validate-check`**, which is that rule's own argument one step earlier: it
  produces the input every other validation rule reads. Everything `validate-check` says about
  ranking below work applies unchanged — validation blocks nothing.
- The prompt is `validation-plan`, and the plan's hint, what any `coverage` part built and what each
  configured environment can drive are **appended** to it rather than interpolated.
- Fails silent: an agent that crashes or spends its attempt cap leaves the goal exactly as delivered,
  with **no escalation**. The goal is parked either way and a bench with no checks on it already says
  what happened.

## `watch-plan` — writing the post-deploy watch

`watch-plan` is `validation-plan` one output over: the catch-up for an assessor whose turn ended before
it wrote the goal's post-deploy watch with `watch_plan`, or for a watch the operator sent back
([post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks)). It is a `DISPATCH_PIPELINE`
entry directly below `validation-plan`, registered in `STAGES`, and `enabled` only where some
environment declares a `watch` — read off `watchPlanNote` being non-empty, so nothing here imports
`src/environments/`.

- A **code** agent in a **read-only checkout** of `defaultBranch`, leased under
  `watch-plan/issue/<n>`, origin `issue:<n>:watch-plan`, classified **evidence**. Which origins may
  write the whole watch is declared once, in `watchAuthoringIssue` (`src/validation/watchAuthoring.ts`):
  this one and `issue:<n>:assess`.
- Fires for a goal **parked as delivered** that **has a plan** and whose watch is **owed** (`watchOwed`):
  a `watch_plans` row with no `authored_at`. The row is written by the assessor's `delivered` verdict, or
  un-authored by a send-back; a goal with **no row** was never asked — delivered before the assessor wrote
  watches, while nothing declared one, or already carrying live checks — and is never dispatched for, so
  taking the build sends no author to every goal ever delivered.
- The prompt is `watch-plan`; the plan's `watchHint`, the operator's words on its `watch` tick, any
  send-back words and the deployment's sources are **appended** (`watchBriefing`, the one the assessor's
  appendix uses too).
- Shares its loop with `validation-plan` (`dispatchDeliveredAuthor`, `src/dispatcher/rules/deliveredAuthor.ts`):
  a delivered goal with a plan still owed an output only a reader of the merged code can write.
- Fails silent, as `validation-plan` does.
- The pulse reads `watch_plans`, the live-watched goal refs and the `watch` caveat answers only where some
  environment declares a `watch` (`buildDispatchInputs`' `watched`); elsewhere the rule is inert anyway.

## `validation-plan-approval` — putting the check set to you

`validation-plan-approval` raises a proposal and dispatches nobody. The argument for the gate is
[validation](validation.md#the-check-set-is-proposed-before-it-is-work); it runs only where
**`validation.checkSets`** is on ([validation](validation.md#the-authoring-gate)); the dispatcher's half is:

- Emits `propose_validation_plan` for a goal **parked as delivered** whose `validation_plans` row is
  **authored** and **not released**, unless a `validation_plan` proposal is already pending on the ref.
  The ref is `issue:<n>:validate-plan` — the planner's own origin, because `issue:<n>:plan` belongs to
  the code plan and two proposals on one ref would hold each other.
- Read off the authored record and the live checks, never off a check count: an **empty** set is
  proposed exactly as readily as a full one, because declaring nothing worth running is the verdict
  most worth a second pair of eyes, and an unaccepted set is a sheet that waits for ever.
- What the operator is deciding about — the planner's note, where it departed from the plan's hint, and
  every check with its journey and who each step falls to — is **appended** to the rendered ask and
  carried as the escalation's `detail`. An override that never learned about steps cannot drop the half
  nobody can decide without.
- The ask **names the checks carrying a `state` step** and says the accept does not approve their
  queries: that consent is keyed on `(query digest, environment)` and answered on its own dry run
  ([remote-validation](remote-validation.md#a-query-is-approved-by-a-person-before-it-is-ever-run)).
- Accepting releases the set through `ProposalDesk.accept` → `runAuthorized` → `releaseValidationPlan`,
  audited under `human:<proposal id>`. Rejecting takes the authoring stamp off and leaves the rows to
  amend, so rule `validation-plan` comes back for it with the operator's words.

## `validate-check` — running a handed-over check

`validate-check` puts a code agent on one validation check the operator handed to the fleet, on a check
set they have **accepted** — an authored set nobody released is not work yet
([validation](validation.md#the-check-set-is-proposed-before-it-is-work)). Everything about what a check _is_ is [validation](validation.md); the dispatcher's
half is:

- A **code** agent — a check runs things — in a **read-only checkout** of `defaultBranch`
  ([worktrees](worktrees.md#the-read-only-checkout)), leased under `validate/issue/<n>/<checkId>`, origin
  `issue:<n>:validate:<checkId>`. Its own namespace for `assess/issue/<n>`'s hard reason, and the
  check id on both so two handed-over checks get two worktrees rather than fighting over one. The name
  is a lease key rather than a ref: the prompt already says nothing here is to be committed or pushed.
- **One origin per check, never one per goal.** The origin carries the cooldown and the attempt cap,
  so a shared one would let a check that can never be run spend the attempts of the four beside it —
  `pr-ci-gate`'s split against `pr-ci`, argument for argument.
- Fires only for a goal **parked as delivered**, a **retained run included** (`issue-retro`'s
  reason — it runs after the work is over, which is when a delivering PR has closed the ticket). A
  check is executed against the delivered goal; run mid-flight it reports a failure about something
  that does not exist yet.
- **The hand-over is the whole gate.** `fleetCandidate` is the planner's nomination and dispatches
  nothing: whether an agent _can_ run a check depends on what logins and browsers this deployment
  has, which a planner reading the repository cannot know. `actor` is written by one route and one
  operator.
- **And never under a live desktop claim.** A check the operator's own Claude Code has taken is one
  somebody is running right now; dispatching underneath it would put two things in the same
  environment against the same procedure, the second reading overwriting the first. Read through
  `claimIsLive` rather than off `claimed_by`, so a claim whose session died means the same thing here
  as it does to a person trying to take one — the alternative is a killed session blocking a check
  from the fleet forever. → [validation](validation.md#the-claim)
- **Fails open and silent**, `issue-retro`'s rule: a crashed or capped agent leaves the check `unrun`
  and still flagged, with no escalation. The flag is already the ask.

The check's own procedure, expectation and resource names are **appended** to the rendered
`validation-check` prompt rather than interpolated — the half the agent cannot act without, and an
override that never learned a new `{token}` would silently drop it.

The agent answers with `validation_report` ([tool-channel](tool-channel.md)), whose third arm — `blocked` —
returns the check to the operator without recording a reading. See
[validation](validation.md#the-hand-over) for why there are three answers rather than two.

## `validation-failed` — looking into a failed check

`validation-failed` puts a code agent on a validation check somebody ran against the delivered goal
and recorded as `failed`. Why a failure is worth an agent at all — and why it is not a shortfall — is
[validation](validation.md#when-a-check-fails); the dispatcher's half is:

- A **code** agent in a **read-only checkout** of `defaultBranch`
  ([worktrees](worktrees.md#the-read-only-checkout)), leased under
  `validate-failure/issue/<n>/<checkId>`, origin `issue:<n>:validate-failure:<checkId>`. Its own
  namespace for `validate/issue/<n>/<checkId>`'s hard reason — git stores refs as files — and its own
  origin because it is its own budget: a check that took three tries to run would otherwise get no
  diagnosis, and a diagnosis that cannot settle would eat the attempts of a re-run nobody has asked
  for yet.
- The **origin shape is load-bearing beyond the budget.** `validation_report` parses `:validate:`
  alone, so this agent is refused a reading structurally rather than by a sentence in its prompt.
- Fires on the same gates as `validate-check` — a goal **parked as delivered**, no live desktop claim
  — plus the state itself: `failed`, and live. A withdrawn check is not asked about, and the other
  four states are somebody's settled answer or `validate-check`'s business.
- **One dispatch per reading.** The cooldown window is narrowed to decisions stamped after the
  check's `resultAt`, `plannerVerdict`'s adjustment: a `failed` row stands until somebody records
  something else, so an unnarrowed window would spend one budget across the check's whole life.
- **Fails open and silent**, `validate-check`'s rule: a crashed or capped agent leaves the check
  exactly as it was, with no escalation. The check is `failed`, the goal is flagged and the close-out
  line quotes the note — a second inbox item would ask the same person the same question twice.

The check's procedure and expectation, and the reading being diagnosed — its note and who took it —
are **appended** to the rendered `validation-failed` prompt rather than interpolated, the two halves
the agent cannot start without.

## `feature-summary` — where a Feature is

`feature-summary` puts one **desk** agent on a Feature to write the account a developer would give the
person who asked for it: where it is, what of it is usable today and where, what is blocking, and what
is left. What the summary _is_ and how it is drawn is [cockpit](cockpit.md#the-feature-summary); the
dispatcher's half is:

- A **desk** agent, **no branch and no worktree**, on origin `issue:<n>:summary` — `issue-retro`'s
  shape and its reasons. It writes no files, a checkout would only be a temptation to start work on
  somebody's story, and its own origin keeps its cooldown and attempt cap out of the budget that gets
  work done under that container.
- **The gate is a comparison, not an event.** The summary stores the digest of where every child stood
  when it was written; the rule fires exactly when that no longer matches the standing now. An unmoved
  Feature costs one string comparison a pulse and no agent, for ever.
- **The digest covers only what the summariser is shown.** `featureStandingKey` hashes one line per
  child (`featureStandingLine`): its state and work state, when an agent went on it, the delivered and
  fell-short sentences, and when it last landed. The dossier draws **that same line** for each child, so
  the two cannot drift: a fact added to one is added to both. A hidden input that moves would dispatch an
  agent that cannot see the movement, refile the same account, and never clear the mismatch. Changing
  what the digest covers moves every stored key, so a deployment taking the change re-summarises each
  Feature once.
- **It says what moved.** The lines the summary was written against are kept on the row; the dispatch
  reason names the lines that went and came (at most six), the dossier opens with a "What moved"
  section, and the harness logs `[lubbdubb] feature #n standing moved` with the same diff whenever a
  Feature's key changes between pulses. A loop is then diagnosable from the task list rather than
  from an audit.
- **Three refilings that said nothing new hold it.** A filing is a repeat when its account is word for
  word the one on file, **or** its standing is one this run of repeats was already written at (an A→B→A
  flip reworded is still a flip). A repeat bumps `repeats` and adds its standing to `repeat_keys`
  (the last eight kept); anything else resets both. At `FEATURE_SUMMARY_REPEAT_CAP` (3) the rule stops
  dispatching at **any standing in `repeat_keys`** — so a fact flipping between two values stops
  costing an agent — and dispatches again the moment the standing reaches somewhere new. The prose
  comparison is the store's; the rule calls `summaryHeld` on the counts and keys, which is also what
  the board reads, so the two agree. The filing that reaches the cap records one error
  (`source: agent`) naming the Feature and carrying its lines, and the board's stamp reads "refiled
  unchanged n times" in place of "moved since this was written". This is a fail-safe, not the fix:
  the rule's cooldown only paces a loop (it is what set the fifteen-minute rhythm of the one that found
  this), and its attempt cap counts within the last 200 decisions, which a busy fleet rolls through
  long before the next attempt.
- **It reads no lens and no prose.** `DispatchContext.featureStandings` carries a number, a title, a
  digest and its fact lines per Feature and `featureSummaryKeys` carries origins, digests, lines and
  repeat counts —
  `retrospectiveOrigins`' rule, and for its reason: a rule branching on what an agent wrote about a
  Feature would let one account of it change what the harness schedules next. Nothing under
  `src/dispatcher/` touches `buildFeatureBoard`.
- **Absent means off.** Both fields are empty on a deployment without summaries — no `featureBoard`
  flag, or a tracker with no hierarchy — and nothing is ever summarised. The board itself is drawn
  without the flag ([cockpit](cockpit.md#the-two-gates)); one conjunction (`featureSummariesOn`) gates
  the rule's inputs, the dossier, the digest and the cockpit's banner, so they cannot come to
  different answers about whether anything is being summarised.
- **One at a time.** A summariser already on the Feature is not joined by a second: it reads the
  standing again when it submits, so the movement that would have dispatched the second is already
  in what the first is writing.
- **Fails open and silent**, `issue-retro`'s rule: nothing is gated on a summary, so a crashed or
  capped agent costs the paragraph and nothing else, with no escalation — there is nothing a person
  can do about it that they cannot do by reading the board under it.

Every item under the Feature, where each stands, the sentence whoever ruled on it wrote and the
summary already on file are **appended** to the rendered `feature-summary` prompt rather than
interpolated. The append rule as always, and here it is the whole of what the agent can say: a
summariser has no worktree and no world of its own.

The agent submits with `feature_summary` ([tool-channel](tool-channel.md)); `standing` is required, the three
sections are optional and trimmed rather than refused, and the write upserts on the container so a
revision is one row. Nothing is posted to the tracker and nothing is scheduled from what it says.

**The prompt asks for the shape the card draws, and the lengths it names are enforced.** Two
sentences of lede, then one-line bullets under `usable` and `blocked` and a single line for
`remaining` — a card is read in about ten seconds, and what the agent will not cut, `validateFeatureSummary`
cuts for it: an over-long `standing` is refused outright and an over-long section is clipped at a line
boundary so no half-bullet reaches the board. An operator's override that relaxes the wording does not
relax the caps. → [cockpit](cockpit.md#the-feature-summary)

## `pr-base-update` — two arms

`needsBaseUpdate(pr)` ([pull-requests](pull-requests.md#needsbaseupdatepr)) is one predicate over two very
different situations, split on `mergeableState === 'behind'` — and, since the two cost different
things, carried by **two rule ids**: `pr-base-update` for the behind arm, `pr-base-update-conflict`
for the other. One pass in `prCiFailing.ts` builds both, off that one boolean.

**Conflicted** (`dirty`) is judgement: a code agent on the branch, the `pr-base-update-conflict`
prompt, and an instruction to escalate if it cannot resolve cleanly. Unchanged.

**Why two ids and one origin.** `agentModels.byRule` keys on the rule id
([runtime](runtime.md#model-assignment-by-rule)), so a single id priced conflict resolution and a
routine base merge on one profile — and on a provider with no `update_pr_branch` endpoint (Azure
DevOps has none) _both_ arms dispatch an agent, so the cheap arm's existence is not what saves the
deployment from paying deep-model prices for a base merge. The **origin stays one**
(`pr:<n>:mergeable`) because it is one PR with one problem: a cooldown and an attempt budget shared
across the arms is the honest accounting, and a PR that flips from `behind` to `dirty` between pulses
must not have its attempt count reset by the flip. The cost of sharing is one inexact backfill:
`RULE_OF_ORIGIN` (`src/store/tasks.ts`) maps the origin back to a rule for rows dispatched before the
`rule` column existed, and it can only answer `pr-base-update` — which is what those rows carried at
the time, and is stated as an approximation in its comment rather than as a structural fact.

The id is spelled the same as the **prompt id** the conflict arm renders, which is a coincidence of
naming and nothing more — the two vocabularies never meet, and the behind arm's prompt keeps its own
name (`pr-base-update-behind`).

**Merely behind** is not. The provider has already said the merge is clean — that is what `behind`
_means_, as against `dirty` — so there is no judgement anywhere on that path, and cutting a worktree,
launching a model and paying a cold read of the repository to run two git commands was the clearest
piece of pure waste in the pipeline, repeated every time the base moved under an open PR. The rule
emits `update_pr_branch` instead: the executor asks the provider to merge the base in itself
([execution](execution.md#update_pr_branch--the-base-merge-without-an-agent)), in one request, and the act
lands in the decision log under the same `pr:<n>:mergeable` origin an agent would have.

What that does **not** change:

- **A staffed branch is still told, not written to.** The concern is built either way, so a branch
  with a running agent gets the note it always got, and a busy one holds it. Merging the base in
  underneath a working agent would push a commit its worktree has never seen. The saving is in not
  staffing a free branch, not in acting where the harness would not have.
- **The origin's throttle.** The act takes the same `dispatchVerdict` a dispatch would, on the same
  origin, so a base update that runs and leaves the PR behind cools down and then escalates on the
  attempt cap rather than firing every pulse (see [the cooldown](#the-re-dispatch-cooldown)).
- **Who authorizes it.** Nobody, deliberately: this is a write to a branch the harness owns, of a
  merge the provider called clean, and the agent path took it without asking. A cheap path that asked
  a human what the expensive one never did would be a new gate wearing an optimisation's clothes.

What it does not get is a queue row. An act that completes in one request and claims no slot has
nothing to be "up next" for, and a row that appeared and vanished within a pulse would say the fleet
was busy with something it never staffed.

**The fallback, and why it is a pulse later.** Not every provider can do this: GitHub has
`PUT /repos/{owner}/{repo}/pulls/{n}/update-branch`, Azure DevOps has no equivalent, and a repository
can refuse the write. Both show up on the decision row — `skipped` for "this provider cannot", audited
and _not_ an error, `rejected` for a failure, which is also recorded through `errors.record`
([observability](observability.md)). `directActUnperformed` reads that row back out of `recentDecisions` on
the next pulse and builds the concern as the dispatch it always was, with the same
`pr-base-update-behind` prompt. So the memory is the audit log — the same place the cooldown reads its
attempts, which is what stops the two holding different opinions about what has been tried — and the
cost of a provider that cannot do it is one recorded act and one pulse, never a PR left behind its
base. It ages out with the window, which retries the cheap path: right for a refusal that was
transient, one wasted request for a provider that never had it.

## `pr-merge-ready` — the merge gate

A PR is merge-ready when **all** of:

- it is not stacked (`isStackedPr(pr, defaultBranch)` is false),
- `ciStatus === 'passing'`,
- `approved === true`,
- `mergeable === true`,
- `mergeableState` is none of `behind`, `blocked`, `dirty`,
- every entry of `unresolvedComments` is `handled`,
- and, with `review.blocking` on, the fleet has reviewed it — a row in `pr_reviews`, whatever the
  verdict said ([pull-requests](pull-requests.md#the-merge-gate)). Unknown is never clear.

It emits `merge_pr` with `method: 'squash'` and `confidence: 0.9`. The executor then authorizes it —
merging or putting it to a human — see [execution](execution.md#authorizing-an-outbound-act).

**Unless a verdict on `pr:<n>:merge` is standing.** `proposalHold(kind, ref, ctx.proposals,
{rejectionSignals: ctx.rejectionSignals})` suppresses the rule while the merge is unanswered or has
been rejected, so one question is asked once. A rejection stops standing at the first world event on
that PR since it was given (`DispatchContext.rejectionSignals`, wired in `harness.ts`), at which point
this rule fires again — and the merge-readiness list above still has to pass, which is what keeps the
expiry from re-asking on a PR that has merely been commented on.

## The rationale

`buildRationale` produces `"Rule dispatcher: nothing actionable."` for a lone `no_op`, otherwise
`"Rule dispatcher chose N action(s): <types>"`. It is persisted as its own decision row each cycle.

## Prompt templates

`src/dispatcher/promptTemplates.ts` holds every agent- and escalation-facing prompt the rule
dispatcher emits, each under a stable `PromptId`, each with a built-in default, a declared placeholder
list, and a doc string. The registry's entries are written in four sibling modules —
`issuePrompts.ts`, `validationPrompts.ts`, `pullRequestPrompts.ts` and `ticketPrompts.ts` — and
spread into it in that order, which is the order `describe` returns them in.

The dispatcher's ids: `issue-plan`, `issue-replan`, `issue-plan-escalation`, `plan-part`,
`plan-approval`, `plan-amendment`, `issue-shortfall`, `plan-part-escalation`, `issue-assess`,
`issue-appraisal`, `issue-investigate`, `issue-retro`, `feature-sequence`, `feature-resequence`,
`feature-summary`, `validation-plan`, `watch-plan`, `validation-check`, `validation-plan-approval`,
`validation-failed`, `local-validation`, `local-validation-fix`, `remote-validation`, `pr-ci-fix`,
`pr-ci-gate`, `pr-base-update-behind`, `pr-base-update-conflict`, `pr-review-triage`, `pr-split`,
`pr-describe`, `pr-description-check`, `pr-answers`, `pr-answers-fix`, `pr-review`,
`pr-review-comment`, `pr-concern-escalation`, `bot-pr-risk`, `app-error-triage`, `repo-lesson`,
`pr-title`, and the filing ids `raise-bug`, `work-item-ticket-body`, `brief-ticket-body`,
`app-error-ticket-body` and `local-validation-ticket-body`. The supervisors' and the operator-facing
turns' ids are in the same registry and owned by their own specs. The filing ids are route-driven rather than dispatcher-driven — they are here
because _how a ticket should be worded_ is the operator's opinion, which is what the book exists to
make overridable. What a planner must write for the [plan's card](planning.md#what-the-operator-is-shown) is
`planCardNote`, appended to `issue-plan` and `issue-replan` alike, then what its feature's supervisor has to say
(`alignmentNoteFor`, `sentBackNote`; [feature-supervisor](feature-supervisor.md#the-brief)). A replan from scratch renders `issue-plan` with `freshReplanNote` appended, never `issue-replan`
([planning](planning.md#replanning-from-scratch)).

Not every entry is a prompt. `pr-title` is rendered straight onto a pull request, and
`work-item-ticket-body`, `brief-ticket-body`, `app-error-ticket-body` and `local-validation-ticket-body` are written straight into the tracker: the harness files those items itself
([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)), so what stays overridable is the item's **body**
rather than an instruction to an agent.

**An id that nothing renders is not in the book.** An override file named after one refuses to
start, naming the file ([configuration](configuration.md#old-keys)).

Overrides: drop `<id>.md` into `promptTemplatesDir` (default `.lubbdubb/prompts`). They are read
**once at boot**. `loadPromptTemplates` fails fast — at boot, not as a silently broken prompt — when a
file names no known id, references a placeholder the id does not declare, or is empty once its doc
header is stripped. A single leading `<!-- ... -->` block is stripped before the prompt reaches the
agent; a comment inside the body is left alone. `renderTemplate` substitutes `{name}` tokens and
leaves an unmatched token untouched — matched against the variables' own keys only, so `{toString}` or
`{constructor}` is unmatched rather than filled with an `Object.prototype` member.

`docs/prompt-templates/` holds ready-to-copy samples of the current defaults, one file per id.

A rule's prompt and the MCP tools advertised to the agent it dispatches are **two statements of the same
intent**, and they must agree: what a template (or a note appended to it) names, the rule's row in
`RULE_TOOLS` should advertise → [tool-channel](tool-channel.md#which-tools-an-agent-is-advertised). Disagreement is
not a broken channel — an override naming a tool the row omits is still answered, because an unadvertised
tool is hidden from `tools/list` and never from `tools/call` — but the agent is being asked for something
its own tool list does not show. An operator override is always free to name any tool; the agreement is
asked of the built-in pair.

### What a CI-fix dispatch carries

`pr-ci-fix` renders five lines naming the pull request and its branch. Appended after it, never
interpolated into it, are five things:

- **`ciFailureNote`** — the operator's per-check `guidance`, which checks are non-blocking, and which
  are failing but held (`src/ci/ciPolicy.ts`).
- **`priorCiRemediesNote`** — what the last few reds on **these** checks turned out to be, according
  to the agents that fixed them (`src/remedies/priorRemedies.ts`,
  [observability](observability.md#the-note-a-later-dispatch-carries)). Scoped to the checks that are red now
  and empty when the record says nothing about them, so a fresh deployment's prompt is byte-identical
  to a build without it.
- **`remedyAskNote`** — the ask to call `report_remedy` before finishing (one sentence of it, on what
  a repeat miss can become, only where `lessons.minGoals` is on —
  [repo-lessons](repo-lessons.md#the-record-and-the-desk)). Unconditional, unlike the
  note above it, because the account is the thing being asked for and a fleet with nothing recorded
  yet is the one that most needs the ask. It is here rather than only in the tool description because
  `report_remedy` is named nowhere in the protocol addendum — a tool discoverable from `tools/list`
  alone is a tool an agent finishes without.
- **`dependencyCiBrief`** — on a watched dependency-bot pull request only: what the update is, the four
  things a red build on one can be, and the ask to say which through `dependency_outcome`. Empty on
  every other pull request. An outcome other than `adapted` on the current head also **holds** the
  rule on that pull request until its head moves. → [bot-prs](bot-prs.md#when-ci-fails-on-one)
- **`ciEvidenceNote`** — what those checks actually reported: the check-run annotations or build-
  timeline errors where the provider extracted any, otherwise the tail of the failing job's log
  (`src/ci/ciEvidence.ts`, [integrations](integrations.md#outbound-is-many-small-interfaces-not-one-fat-one)).

`pr-review-comment` carries the same last two, with the prior-remedy half unfiltered — there is no
review equivalent of a check name, and filtering to this pull request would leave it empty on the
first review of every branch. Both ride **after** the thread list, the re-check instruction and
`replyToolNote` (below): they are the least urgent thing in the prompt and the only part not about the
review in front of the agent.

**`replyToolNote`** (`src/dispatcher/reviewThreads.ts`) is the review dispatch's own third appendix,
and it does two things a tool description cannot do alone. It names `reply_to_review`, which is
classified `point-of-use` precisely because only this dispatch ever calls it. And it says **not to
post to the thread by hand** — not with `gh`, not with `az`, not with the provider's REST API, not
from any shell — because that is what an agent does otherwise: this prompt hands out thread ids, tells
the agent to prepare a reply, and a deployment's `agentAllowedTools` commonly reaches the tracker's
CLI. A reply posted that way is unsigned, unrecorded by the harness and attributed to whoever is
logged in on the machine, and nothing anywhere says it happened.

It also teaches **`resolved: true`** — the flag on that call which is the only thing that closes a
thread, since the reply goes out as the harness and the agent has no click of its own. And it says
when _not_ to set it: a defence of an approach the reviewer may still reject is their thread to
close. Told only that the flag exists, an agent resolves the threads it is arguing with.

`reviewRecheckNote` counts as a new arrival only a thread reading `handled: false`; one reading
`handled: true` is already answered and waiting on the reviewer, and the note says to leave it.
→ [pull-requests](pull-requests.md#the-agent-checks-the-list-again-before-it-finishes)
→ [execution](execution.md#where-a-reply_on_pr-comes-from), [tool-channel](tool-channel.md#reply_to_review)

The evidence is fetched in the **executor**, at dispatch, not in the rule. The rule pipeline is
synchronous and pure over the world snapshot, and the world read is per pulse — so the only place a
per-dispatch network read belongs is where the task row is written. It joins the check _names_ the
CI policy decided on to the `evidenceRef`s the provider wrote onto `CiCheck`, reading the pull
request out of the world baseline, which `recordWorldChanges` has already set to this cycle's world.

Three properties hold, and each is the answer to a way this fails silently:

- **A fetch that fails changes nothing.** No provider capability, a 404, a timeout, a token without
  scope: the prompt is byte-identical to the one composed before evidence existed, and the failure is
  recorded through `errors.record`. A dispatch never fails because a log could not be read.
- **The cap is per prompt, not per check**, and names what it dropped. Three red checks split one
  budget rather than taking one each, and a trimmed excerpt says so — an agent that reads a partial
  log as a whole one concludes from an absence this code manufactured.

  **It holds against a single line longer than the whole budget**, which is ordinary provider output:
  both readers flatten a multi-line message onto one line so the cap's line arithmetic stays honest,
  and an Azure task issue or a GitHub annotation routinely carries a whole stack trace. Such a line is
  cut to what is left rather than admitted whole, from the same end its kind is read from — a log's
  tail, an error's head. That is a **third** loss beside "not fetched" and "trimmed to fit", and it is
  named as its own: _one line was longer than the budget and was cut mid-line to fit_. Without it a
  single 46 KB flattened stack rides into a prompt that promised 6 000 characters, and the per-check
  split multiplies rather than bounds it.

- **Rule `pr-ci-gate` gets none of it.** A waiting check has produced no failure to excerpt, and an
  **expired** one's last run is against commits the branch has moved past, so its output would point
  an agent at code that no longer exists. What a gate is waiting for is the operator's `guidance`,
  which `ciWatchNote` already carries.

### What an escalation prompt may be

**An escalation's `prompt` opens with a one-line lede, and never carries text the harness is quoting
from an agent.** The cockpit reads the first paragraph as the card's headline and everything after it
as the body ([cockpit](cockpit.md)), so a prompt that opens with a paragraph opens with a wall.

Quoted text goes beside the prompt instead, as `context.detail`, with `context.detailFrom` naming who
wrote it. That is what rule `issue-shortfall` does with an assessment, rule `plan-approval` does with
the plan's diagnosis and approach, and rule `pr-ci-blocked` does with its list of escalate-only checks
— spliced into the sentence it would be a wall, and an assessment is up to two thousand characters.
Templated, an operator override could bury it mid-paragraph;
carried beside the prompt, no override can reach it. The three templates that are an escalation's
_whole_ prompt — `issue-plan-escalation`, `plan-part-escalation`, `pr-concern-escalation` — render
to a single line, asserted in `test/promptTemplates.test.ts`.

`plan-approval` and `issue-shortfall` are deliberately multi-paragraph: what accepting and rejecting
_do_ is the harness's own prose, it is not quoted from anyone, and the card renders it as the body
under the headline. That is the split working, not an exception to it.

**The refusal is not on the action schema, and that is deliberate.** `parseActions` _drops_ a rejected
action into the audit log, so a length or newline check on `escalate_to_human.prompt` would make a
rule that wrote a blob stop escalating altogether — trading an ugly card for a question that never
reaches a person. The prompt builders are pure functions with unit tests instead
(`shortfallEscalationPrompt` in `src/delivery/shortfall.ts`).

`PromptTemplates.describe()` returns the whole book — id, doc, placeholders, the **effective** text
and whether an override replaced it — which is what `GET /api/prompts` serves to the cockpit's
Prompts panel ([http-api](http-api.md#get-apiprompts), [cockpit](cockpit.md)). `overridden` is held on the
book from the overrides it was constructed with rather than re-derived by comparing text back against
the registry: the book is the one thing that knows an override happened, and a consumer deciding it a
second way could disagree with it.
