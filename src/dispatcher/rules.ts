// → docs/spec/dispatch.md

type RuleKind = 'rule' | 'admission' | 'terminal' | 'retired' | 'supervisor';

export interface RuleConditions {
  workItemStates: boolean;
  /** `validation.checkSets` — whether a delivered goal's check set is authored and proposed at all. */
  checkSets: boolean;
  workItemInProgress: boolean;
  review: boolean;
  sequencer: boolean;
  remoteValidation: boolean;
  /** Some environment declares a `watch`. */
  watch: boolean;
  /** `lessons.minGoals` is above 0. */
  lessons: boolean;
  /** `prAnswers.enabled`. */
  prAnswers: boolean;
}

export interface DispatchRule {
  name: string;
  description: string;
  kind: RuleKind;
  emittedBy?: string;
  enabled?: (c: RuleConditions) => boolean;
}

const RULES = [
  {
    id: 'manual-job',
    kind: 'rule',
    name: 'Operator-launched job',
    description:
      'A job the operator queued from the cockpit is drained before any world-driven rule, claiming the next free slot first — so a manual request takes priority, and simply waits in the queue when the fleet is at capacity.',
  },
  {
    id: 'local-queue-run',
    kind: 'rule',
    name: 'Test the head of the local queue',
    description:
      "The local queue has started its head entry: the harness prepared a detached checkout of the goal's branch with the integration branch merged in, and this puts one read-only code agent on it to run the project's local test skill (`localQueue.skill`, `test-local` by default) against the goal's `local` proof items, report each step with `local_queue_step`, record each item with `evidence_record` and end with `local_queue_report`. It passes through with no supervisor pick, because the environment supervisor already put the queue in order, and ranks straight after operator-launched jobs: the machine's one environment is waiting on it. Hard limits in code kill a run that does not start, runs too long or goes quiet. → docs/spec/local-queue.md",
  },
  {
    id: 'local-validation',
    kind: 'rule',
    name: 'Validate a goal on this machine',
    description:
      "The operator pressed Validate locally on a goal, so the harness brought that goal's code up in the machine's one dev environment and this puts one agent on it: write a test plan for the change, wait for the environment, drive the running application through the plan, and report passed, failed or blocked. It is dispatched while the environment is still coming up, because a bring-up is minutes inside one turn and writing the plan is exactly what that wait is worth spending on. The checkout is read-only and pinned to the commit the environment stands at, and the launch carries a browser as a second MCP server — the fleet has none otherwise, and a headless agent cannot open a page without one. It ranks directly behind operator-launched jobs, for their reason: somebody is at a screen waiting, with an environment already running on their machine. A row is one press of a button rather than a standing signal, so there is no cooldown budget and no escalation — it is re-proposed each pulse until it dispatches, the operator calls it off, or the environment goes away, and the last two settle the row.",
  },

  {
    id: 'pr-review-triage',
    kind: 'rule',
    name: 'Choose how to review a pull request',
    description:
      "A watched pull request the fleet has not reviewed, on a project that declares more than one way of reviewing, gets one desk agent to say which. The choice is a model's rather than a threshold's, because what makes a diff worth a careful read — it touches auth, it is the first change in a subsystem, the ticket calls it a spike — is judged rather than counted; it reads the project's routing charter and the shape of the change, never the diff, so routing costs a fraction of what reviewing does. Its verdict is a mode name, which decides the reviewer's prompt, charter and model profile before any of them is resolved. It runs above the PR concerns rather than among them because it takes no branch. Fails open and silent: no route means `pr-review` runs the default mode, so a triage that never answers costs a more careful read and never a pull request nobody reads. Inert where the project declares fewer than two modes — a decision with one option is not a decision — and where `review.routeExtension` hands the choice to the project's extension.",
    enabled: (c) => c.review,
  },
  {
    id: 'pr-split',
    kind: 'rule',
    name: 'Pull request wide enough to be two',
    description:
      'A watched pull request whose diff has grown past the file budget gets one read-only agent to answer a single question: is this one piece of work or several. The count is the prompt to look and never the answer — a rename across sixty files is one concept and a twelve-file diff spanning a schema change, an endpoint and a refactor is three — so what decides it is a model reading the diff, and a wide-but-coherent change is recorded as coherent and left alone. Where it finds seams it names them and proposes the plan that separates them, which changes nothing on its own: the amendment waits for an operator, the pull request is neither closed nor pushed to, and the agent on it is not stopped. It runs above the pull request concerns for the reason the triage does — reviewing, fixing CI on and merging a diff about to be cut in three is spend on work that is about to be redone — and it is the late half of a pair whose early half is the planner, told the same budget before any code exists. One round ever, whatever the answer: the verdict row is what stops it asking again, so a push to a pull request already judged coherent does not buy a second reading. Inert where the pull request maps to no issue, since a split it cannot express as a plan is one it cannot propose.',
  },
  {
    id: 'pr-describe',
    kind: 'rule',
    name: 'Write a pull request description the operator handed back',
    description:
      'The operator can hand one pull request back to an agent from its page instead of writing it. One read-only agent reads the diff and writes the body the agent would have written at `open_pr` — the same bullet list, checked by the same rules — and the harness puts it above the footer on the next pulse. Only on a press: nothing hands a description over by itself, so an undescribed pull request still carries the footer alone. It sits above the review so the reviewer reads a body rather than an empty one. Inert where the pull request has merged or closed.',
  },
  {
    id: 'pr-description-check',
    kind: 'rule',
    name: 'Check the description the operator wrote',
    description:
      'Every description the operator writes on a pull request is read against its diff by one read-only agent, without anybody asking. It reports findings and never text — `contradicted` where the description says something the diff does not do, `gap` where the diff raises something a reviewer would want to know and the description does not — and is told not to be picky, so a check that finds nothing is the ordinary result. What it finds is drawn under the description on the pull request\u2019s page, and raised on the rail only when there is something: a contradiction asks for a change, gaps alone are a low-priority note. One round per version: a rewrite is checked again, a version already checked — by this rule or by the operator\u2019s own Claude Code — is not. Inert where the pull request has merged or closed.',
  },
  {
    id: 'pr-answers',
    kind: 'rule',
    name: 'Answer the four questions on a pull request',
    description:
      'Every described pull request the fleet watches \u2014 one it opened, or one a person opened and tagged for watching \u2014 gets one read-only agent per head commit to answer the four questions a reviewer must be able to answer: is this what we asked for, what can\u2019t be undone if it is wrong, what is missing, and how far it reaches if it is wrong. Each answer names what it rests on, or is `unknown` with why. It reads the diff always, and the plan, the alignment note and the signal entries where they exist. The harness writes the answers into the body as a marked block, inside the footer of one it opened or at the end of one a person opened, and replaces the block on re-answer. Only after a description exists, so the person writes first. Inert where `prAnswers.enabled` is off. \u2192 docs/spec/pull-request-answers.md',
    enabled: (c) => c.prAnswers,
  },
  {
    id: 'pr-review',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Pull request not yet reviewed',
    description:
      "A watched pull request nothing has reviewed gets a read-only agent to read the diff and say what it found, before a person is asked to. It leads the PR concerns because the review is the earliest thing that can be done to a pull request and the one whose value decays fastest: a diff read on the pulse it opened is read once, where the same reading taken after a CI fix and a base merge is a reading of somebody else's work. It stands down — rather than ranking below — where a human reviewer already has unhandled threads open, since the diff is about to be rewritten and a second opinion on the old one is spent for nothing. One round, ever: the verdict is recorded against the pull request, nothing re-reviews it after a push, and what it found reaches the person whose approval the merge still needs. Off unless the operator turns it on, because it is the one rule that spends an agent on every pull request.",
    enabled: (c) => c.review,
  },
  {
    id: 'pr-review-comment',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Unhandled review comments',
    description:
      'Every unresolved review thread on a PR goes to one code agent together, to either fix the code or draft a reply defending the approach — review feedback must never silently rot. All of them at once, not one per cycle: comments from a single review pass are related, so answering them in isolation produces duplicate or contradictory fixes. It leads the PR concerns because a review is the one signal that can invalidate the diff itself: fixing CI or resolving a conflict against code a reviewer is about to have rewritten spends an agent on work the next push throws away, and re-conflicts the branch a second time.',
  },
  {
    id: 'pr-ci-failing',
    kind: 'rule',
    name: 'Failing CI',
    description:
      'A PR with failing CI gets a code agent on its branch to investigate and push a fix — broken builds block everything downstream, so this outranks every concern but an open review.',
  },
  {
    id: 'pr-ci-blocked',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'CI blocked elsewhere',
    description:
      'Every failing check on this PR is one the operator configured as somebody else’s to fix, and at least one asked to be escalated rather than ignored. No agent is dispatched — a human is asked once, since nothing an agent can do would turn the PR green.',
  },
  {
    id: 'pr-ci-gate',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Check waiting on an action',
    description:
      'A blocking check the operator configured with `states: ["pending"]` is sitting queued rather than running — an Azure status policy waiting on a command somebody has to issue. Nothing is red, so no other rule looks at it and the PR would wait forever. One code agent is sent to do what the rule’s guidance names, on its own origin `pr:<n>:ci-gate`: the cooldown budget for a stalled gate is not the budget for a broken build, and a gate the agent cannot clear escalates on its own attempt cap. Ranked below a red build — a failing check is a thing that broke, a waiting one is a thing that has not happened yet.',
  },
  {
    id: 'pr-base-update',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Base out of date',
    description:
      'A PR that has fallen **behind** its base branch is brought back into line so it never sits unmergeable while the base moves on. Behind means the provider has already said the merge is clean, so there is no judgement in it and no agent is spent: the harness asks the provider to merge the base in itself, in one request, and the act is audited under the same origin an agent would have been. A provider that cannot do the merge itself — Azure DevOps has no such endpoint — or one that refuses falls back to a code agent on the next pulse, so the cheap path being unavailable never leaves a PR behind. Second-to-last of the concerns, because a base merged now into code an open review is about to change is a merge done twice.',
  },
  {
    id: 'pr-base-update-conflict',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Conflicts with base',
    description:
      'A PR that **conflicts** with its base branch keeps its code agent, because resolving a conflict is judgement rather than a merge the provider has already called clean — and the prompt tells the agent to escalate if it cannot resolve cleanly. Split from `pr-base-update` so the two arms of one predicate can be priced apart in `agentModels.byRule`: conflict resolution and a routine base merge want different models, and on a provider with no direct-merge endpoint both arms would otherwise dispatch an agent on one profile. It shares the `pr:<n>:mergeable` origin with the behind arm — same PR, same problem, so one cooldown and one attempt budget. Below the other concerns but `pr-answers-fix`, for the reason the behind arm is.',
  },
  {
    id: 'pr-answers-fix',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    enabled: (c) => c.prAnswers,
    name: 'Close what the four questions found',
    description:
      'A pull request the harness opened whose answers on its current head name a `fix` \u2014 a small change on the branch that would turn a 🟡 or 🔴 answer green: the missing test or spec update, a feature flag that bounds the reach, a down migration that makes it undoable \u2014 gets one code agent on its branch to make those fixes. The answers agent names a fix only where it is cheap next to what it buys, so the harness aims for green without chasing it: an answer with no fix is left as it is. The push is answered again, and a fix that turned it green ends it. One origin per pull request, `pr:<n>:answers-fix`, so every round counts toward one attempt cap and the loop escalates once and stops. Never on a pull request a person opened, whose branch is theirs. Last of the concerns: review, CI and the base come first. Inert where `prAnswers.enabled` is off. \u2192 docs/spec/pull-request-answers.md#striving-for-green',
  },
  {
    id: 'pr-merge-ready',
    kind: 'rule',
    emittedBy: 'pr-ci-failing',
    name: 'Merge-ready PR',
    description:
      'A green, approved, mergeable PR with no open comments is driven the last mile — merged in, gated by the auto-send policy (below the confidence bar it escalates for approval instead).',
  },

  {
    id: 'work-item-in-progress',
    kind: 'rule',
    name: 'Advance to in-progress state',
    description:
      'A work item in a pickup state that an agent is actually working — a live task on the goal itself or on one of its plan parts — is moved to the configured in-progress state, so the board shows work in flight where it is rather than sitting in "Ready". It fires off the observed task rather than off the dispatch that started it: a candidate can be cut by headroom or held on cooldown, and parking an item in "Doing" that nobody is working is the failure the rule exists to avoid. Observational and idempotent, so a provider write that was refused is simply attempted again next cycle. A plan does not stop it — every worked item has one. It never fires for an item with an open PR, and the review rule never fires while a work agent is live with nothing open, so the two are mutually exclusive by construction.',
    enabled: (c) => c.workItemInProgress,
  },
  {
    id: 'work-item-in-review',
    kind: 'rule',
    name: 'Back off to review state',
    description:
      'A work item still in a pickup state is moved to the configured review state once its PR is open, or once its plan is underway with no agent working it, so the board shows it waiting on review rather than on the fleet.',
    enabled: (c) => c.workItemStates,
  },
  {
    id: 'work-item-back-to-pickup',
    kind: 'rule',
    name: 'Stranded in review state',
    description:
      'A still-open work item parked in the review state with no open PR, no plan still in flight, and an explicit verdict that work is outstanding — newer than the merge that finished its plan — is put to a human, once: move it back to the first pickup state, or mark the issue done. The harness never moves a work item backwards itself — an item in review with nothing open for it is a problem somebody should see, not one to hide by quietly re-filing it.',
    enabled: (c) => c.workItemStates,
  },

  {
    id: 'issue-appraisal',
    kind: 'rule',
    name: 'Issue goal needs checking',
    description:
      'A watched open issue nothing has been started for yet gets a code agent to read the ticket against the repository and say whether there is a goal here an agent could start from. It is the only gate in front of an issue that asks about *content*: every other one — the watch tag, the workflow state, the cooldown, the attempt cap, headroom — asks whether the harness is allowed to act, never whether there is anything to act on. A verdict of `unclear` stops the funnel for that issue and posts, on the ticket, the list of what the author has to add and how to get help adding it; it ends by itself the moment the ticket is rewritten, or when an operator confirms the goal. Ranked ahead of the planner, because appraising a goal the planner is about to decompose is the whole point. It is held behind a story\u2019s declared predecessors like the planner is: it reads the repository as it stands, so a story whose predecessor has not landed would be judged against a checkout missing what that predecessor was going to build \u2014 and unlike the hold, which is recomputed every pulse, the `unclear` that would come back is a record keyed to the ticket\u2019s text and outlives the reason for it. An appraiser that writes no verdict \u2014 crashed, killed or capped \u2014 leaves the issue to the planner, so a failure can never park one.',
  },
  {
    id: 'issue-investigate',
    kind: 'rule',
    name: 'Bug needs investigating',
    description:
      'A watched open issue carrying the investigate label, with nothing started for it, gets one read-only code agent to find the cause before anything is planned: a reproduction, the root cause and how sure it is, where in the code it lives, what else it touches, and whether the issue should be planned, closed or sent back to its reporter. The label is the only switch — an operator sets it, or the goal appraisal sets it once when it reads a bug whose cause is not known yet — and removing it lifts every hold this rule places. While the investigator is out, and while its findings wait on an operator, the planner stands aside; an operator who resolves the findings to *plan* has them appended to the planner\u2019s prompt — every fix is planned, so no answer skips the planner — and *close* or *ask* keep the issue held until the label comes off or the ticket is rewritten. The findings are keyed to the ticket\u2019s text, so an edit re-arms it. An investigator that writes nothing \u2014 crashed, killed or capped \u2014 returns the issue to the funnel with no escalation, so a failure can never park one.',
  },
  {
    id: 'issue-plan',
    kind: 'rule',
    name: 'Issue needs a plan',
    description:
      'A watched open issue with no plan yet gets a planning agent first: it reads the repository and decides how the work divides into parts, where one part is an ordinary answer rather than a privileged one — the count follows the seams it finds, and nothing downstream reads a one-part plan differently from an eight-part one. Planners rank ahead of pickups because a planner unblocks work. The same rule fires for a *replan* (an operator sent an existing plan back), with the planner primed with the current plan and part states so it amends rather than re-derives. A replan *from scratch* — asked where nothing has started under the plan — is planned cold instead: the planner is not shown the old plan, so its stale assumptions are not carried forward. A planner that never produces a plan fails open to working the issue whole after the attempt cap — or, for a replan, back to the decomposition the issue already had — so a failure can never park an issue.',
  },
  {
    id: 'issue-assess',
    kind: 'rule',
    name: 'Issue may be finished',
    description:
      'A watched open issue that has already had agents on it, has nothing in flight and no open PR, gets a code agent to read what was actually delivered and say whether the issue is finished. It writes `delivered` — weaker than the tracker’s `closed`, reversible, and its only effect is to stop pickup — or sends the issue back round with an outstanding-work note. It fires only for a goal with a plan: nothing is delivered without one, and the plan’s parts are what it reads delivery against. An assessor that spends its attempt cap leaves the goal where it is, so a failure can never park an issue.',
  },
  {
    id: 'issue-shortfall',
    kind: 'rule',
    name: 'Assessment says the goal was missed',
    description:
      'An assessor read the delivered work and said the issue’s goal is still not reached. This is the one consumer of that verdict, and it routes it by what the assessor said fell short rather than sending everything to a replan: a wrong decomposition goes back to a planner, one part that missed its own scope gets a follow-up part appended (the part itself is untouched — its branch is spent), and a wrong or ambiguous goal goes to a human, because no planner or agent can fix one. The first two spend agents, so they are proposed for your approval rather than taken; the third is only ever a question.',
  },
  {
    id: 'issue-retro',
    kind: 'rule',
    name: 'Delivered goal needs a retrospective',
    description:
      'An issue the harness has parked as delivered, with nothing in flight under it and no retrospective yet, gets one desk agent to write the run up: what shipped, and what came out of the process of shipping it. It is handed the shared scratchpad the working agents left and the record the harness kept — which rules fired, what was escalated and how it was answered, replans, shortfalls, what it cost — and it writes one document per goal, read in the cockpit on the station that used to say nothing. It schedules nothing, gates nothing and posts nothing to the tracker, so a retrospective that never gets written costs only the report: an agent that crashes or spends its attempt cap leaves the goal exactly as delivered, with no escalation, because there is nothing a human can do about a write-up that did not happen that they cannot do by reading the issue.',
  },

  {
    id: 'plan-approval',
    kind: 'rule',
    name: 'Plan needs your approval',
    description:
      '**Every** planner verdict is a proposal rather than work: the plan lands as `awaiting_approval`, this rule puts it to you once, and nothing is scheduled until you accept — `plan-part` holds the plan\'s parts. Accepting releases the plan, to `active` for a decomposition or to `single` for one pull request. Rejecting a decomposition retires the parts nothing has started for and falls the issue back to a single pull request; rejecting a single verdict sends the plan back to a planner with your reason, since the single-PR route is what a rejected decomposition already falls back to. Either way a "no" leaves the issue a route instead of parking it. A replan asks again — the amended verdict is a new proposal, and the old one cannot release it. There is no deployment in which a verdict commits the moment the planner writes it. A `single` verdict the harness *overruled* — parts are already in flight — is never asked about: the collapse was refused, so there is no decision in it.',
  },
  {
    id: 'plan-amendment',
    kind: 'rule',
    name: 'Change to a running plan needs your approval',
    description:
      'Somebody — an agent working the plan, or you at your own keyboard — has proposed a correction to a plan that is already running, and it waits here until you answer it. This is the alternative to a replan for the case a replan is wrong for: a part whose scope drifted, a dependency that turned out to be the other way round, a step nobody needs any more. **Nothing is paused while you decide.** The plan keeps scheduling exactly as it was, its agents keep working, and accepting ingests the amended document over it — merged on slug, so a part with a branch, a pull request or an outcome keeps all three and only its declaration is refreshed. Rejecting changes nothing at all, which is what "carry on as planned" means. One amendment per plan is asked about at a time.',
  },
  {
    id: 'plan-blocked',
    kind: 'rule',
    name: 'Approved plan is going nowhere',
    description:
      'Every part of a released plan is blocked, so no agent has been dispatched for it and none will be. The only thing that blocks a part is the ref collision — a flat `issue/<n>` branch, which git will not let the part branches sit beneath — and a branch does not clear itself. No agent is dispatched, because none could help; a human is asked once, and told the two ways out: clear the branch, or abandon the decomposition and work the issue as one pull request. Only released plans, since an unapproved one is already in front of you with the same warning on the ask.',
  },
  {
    id: 'local-validation-fix',
    kind: 'rule',
    name: 'Fix what a local validation found',
    description:
      'A local validation was reported `failed` with findings, so one code agent is put on the branch that was validated to fix them. Writable and on that branch rather than a new one, because that is where the change being validated lives; the branch gate defers it while a part agent is already there, which is right — two agents on one branch is the thing that gate exists for. One dispatch per failed reading, latched on the row, so a fix that crashed is not retried behind the operator: pressing the button again is the same decision they made the first time. It opens no pull request and records nothing on the validation — the reading belongs to the agent that took it, and the branch\u2019s own pull request rules pick the push up. A validation that ran from the integration branch gets no fix, because there is no branch of the goal\u2019s to put one on.',
  },
  {
    id: 'plan-part',
    kind: 'rule',
    name: 'Plan part ready',
    description:
      "One part of a multi-PR plan whose dependency has pushed a branch worth stacking on, and which has no agent, gets a code agent on `issue/<n>/<slug>` — based on that dependency's branch while it is still open, on the default branch once it merged. Parts rank after planners, bottom of a stack first, and `maxConcurrentPartsPerIssue` caps how many parts of one plan may have agents at once: a human stacks safely because they hold the decomposition in their head, and N concurrent agents do not. A part held by that cap is queued as `capped` rather than skipped, so the limit is visible instead of looking like nothing happened.",
  },

  {
    id: 'issue-pickup',
    kind: 'retired',
    name: 'Open issue without a plan',
    description:
      'Retired. It worked an issue whole, with no plan, once the planner had spent its attempt cap without writing one. Nothing is implemented without a plan now: every gate after the work — the assessor, the shortfall routing, validation authoring — reads the plan, and an issue worked with none failed each of them in its own odd way. A capped planner escalates to a human instead (rule `issue-plan`). The id stays so decisions and spend recorded under it still read, and so a deployment whose `agentModels.byRule` names it still boots.',
  },
  {
    id: 'criteria-alignment',
    kind: 'retired',
    name: 'Your criteria against the ticket',
    description:
      'Retired. It compared the criteria an operator wrote for a goal with the acceptance criteria the ticket carried of its own, by one desk agent, while the goal\u2019s intake sitting was open. Goal criteria were removed, and the sitting with them: a goal is planned as soon as nothing else holds it, and the planner\u2019s own acceptance criteria, per part, are what it is checked against. The id stays so decisions and spend recorded under it still read, and so a deployment whose `agentModels.byRule` names it still boots.',
  },
  {
    id: 'prediction-judge',
    kind: 'retired',
    name: 'Second reading of a prediction',
    description:
      'Retired. It put one sealed desk agent on an operator\u2019s prediction, to mark it against the plan beside the operator\u2019s own marks. Predictions were removed, and the judge with them. The id stays so decisions and spend recorded under it still read, and so a deployment whose `agentModels.byRule` names it still boots.',
  },
  {
    id: 'obstacle-repair',
    kind: 'retired',
    name: 'Something is blocking the fleet',
    description:
      'Retired. It put one code agent on an obstacle two agents had reported and which was blocking the fleet now \u2014 a red base branch, or three voices on one wall. Obstacles were removed, and the board this repaired from with them: an agent stopped by something that is not its goal concludes `blocked` with its reason, and the goal waits for an operator to release it. The id stays so decisions and spend recorded under it still read, and so a deployment whose `agentModels.byRule` names it still boots.',
  },

  {
    id: 'validation-plan',
    kind: 'rule',
    enabled: (c) => c.checkSets,
    name: 'Delivered goal has no validation check set',
    description:
      "A goal the harness has parked as delivered, whose validation check set nobody has written, gets one code agent in a read-only checkout of the default branch to write it. Authoring is deliberately late: a planner writes against code that does not exist yet, so every check it writes is a guess about a screen, a command or a table the second part may move — and `delivered` is the first moment nothing further is coming, which the last merged pull request is not, because the assessor may answer `more_work` and send the goal back round. What the plan carries instead is a prose **hint**, read by an operator at the approval gate and handed to this agent as input along with what any `coverage` part built and what the deployment can actually drive. The agent declares the whole set in one call and says where it departed from the hint; declaring nothing is a complete answer and carries a reason, because null with no account of itself is indistinguishable from an agent that did nothing. It ranks directly above `validate-check`, on that rule's own argument one step earlier: it produces the input every other validation rule reads, and validation's standing promise is that it blocks nothing — so it sits below every rule that produces product work. A goal carrying a plan-time set is left alone only while somebody is halfway through it — any check on it passed, failed, waived, deferred, claimed or handed to the fleet — because re-authoring supersedes checks and withdraws readings. A plan-time set whose live checks are every one of them unrun has no reading to lose and is re-authored against the merged code: those rows carry no steps and so no area, and counted as an authored set they would leave the goal manual for ever with nothing red. An agent that crashes or spends its attempt cap leaves the goal exactly as delivered with no escalation — the goal is parked either way, and a check set nobody wrote is a bench row that says so. It runs only where `validation.checkSets` is on: authoring is the half of validation that writes rather than reads, and a deployment still working out what the approval card asks for turns it off and keeps everything else — the bench, the hand-over, a plan-time set — exactly as it was.",
  },

  {
    id: 'watch-plan',
    kind: 'rule',
    enabled: (c) => c.watch,
    name: 'Delivered goal has no post-deploy watch',
    description:
      "A goal the harness has parked as delivered, with a plan, whose post-deploy watch is owed and nobody has written, gets one code agent in a read-only checkout of the default branch to write it with `watch_plan`. It is the catch-up for the assessor, which writes the watch itself in the turn it answers `delivered`, after the check set — so it fires only when that turn ended first. The watch is written this late on purpose: a query written at plan time is a guess about code that does not exist yet, and the merged code is the first place the message template, the operation name and the shape of the fix are all known. The plan's watch hint and the operator's words on its tick are handed to the agent as an input, not an instruction, and a watch the operator sent back comes back here with their words appended. The watch is owed only where the assessor's `delivered` verdict asked for it: a goal delivered before that, while nothing declared a `watch`, or already carrying live checks — a plan-time `watch` block, the operator's own — was never asked, and is left alone. It ranks directly below `validation-plan`, on that rule's argument: it produces an input and blocks nothing. Inert where no environment declares a `watch`.",
  },

  {
    id: 'validation-plan-approval',
    kind: 'rule',
    enabled: (c) => c.checkSets,
    name: 'A written validation check set nobody has accepted',
    description:
      "A goal whose validation check set has been authored and not yet accepted is put to an operator as a proposal, and nothing reads the set as work until they answer. It is the plan-approval gate one subsystem over and for the same reason: a check set is a claim about what running the delivered goal would settle, written by an agent, and the operator who read the plan's hint at the approval gate is the one entitled to say whether the set that came back from it is the right one. Accepting releases it — the bench draws it, a sheet may assemble off it, and a check handed to the fleet may be dispatched. Rejecting takes the authoring stamp off and leaves the rows where they are: the next planner amends what it wrote rather than starting from nothing, and is given the operator's words for why the last set came back. It ranks directly below `validation-plan`, which produces its input, and directly above `validate-check`, which reads what it releases — and it proposes an **empty** set as readily as a full one, because a planner declaring nothing worth running is exactly the verdict a second pair of eyes is for, and a set nobody releases is a sheet that waits for ever. What a release does not authorize is any query a check carries: agent-authored SQL against a real store is a per-environment consent answered on its own dry run, and the ask names the checks that carry one rather than spending that consent on a per-goal press. It runs only where `validation.checkSets` is on, with `validation-plan` that produces its input: off, a set authored before the flag was turned off is proposed by nobody and read as work by nothing, and turning the flag back on puts it up.",
  },

  {
    id: 'validate-check',
    kind: 'rule',
    name: 'Handed-over validation check',
    description:
      'A validation check on a delivered goal that the **operator** handed to the fleet, and which nobody has recorded a reading against, gets a code agent to run it on a throwaway branch cut from the default branch and report what it saw. The hand-over is the entire gate: a planner’s `fleetCandidate` nomination dispatches nothing, because whether an agent can run a check depends on what logins and browsers this deployment has, which a planner reading the repository cannot know. It ranks below every rule that produces work for a goal, below even one-shot pickup — only `remote-validation` and `validation-failed`, which read and diagnose work somebody has already done, `repo-lesson`, which drafts a fix nobody has asked for yet, and the three advice desks and two Feature desks, which produce no work at all, sit below it — because validation’s standing promise is that it blocks nothing — a check that could take the final slot from a blocked part or a red build would make the one feature that gates nothing the reason something else did not run. An agent that finds it cannot do the work hands the check back with its reason instead of recording a failure, which returns it to the operator; one that crashes or spends its attempt cap leaves the check exactly as it was, `unrun` and still flagged, with no escalation — the flag is already the ask.',
  },

  {
    id: 'remote-validation',
    kind: 'rule',
    name: 'Validation sheet pressed against a deployed environment',
    description:
      "An operator read a goal's validation sheet against a deployed environment and pressed go, which opened a run row; this puts one code agent on that row. Nothing here asks a model to judge anything — what the agent does is invoke the project's own runner command against the deployed build, publish the report it produces, and say where the report landed. It **states no outcome**, and the tool it answers with has no field it could state one in: one invocation carries many rows and one exit code, so the machine-readable report is the only source of row outcomes. It is a code agent because the run needs a checkout at the environment's *current* commit with the suite's dependencies installed, which is worktree work; because it takes minutes, which a pulse must not block on; and because only a dispatched task gives the run a lease, a reaper, a transcript and a kill. The checkout is read-only and pinned to the deployed commit rather than to a branch — the specs that describe the deployed build are the ones in it, and a branch tip describes a product nobody is running. It ranks below `validate-check`, which is an older obligation an operator explicitly assigned to the fleet, and above `validation-failed`, because it produces that rule's input and the other way round delays every diagnosis by a pulse. A run row is one press rather than a standing signal, so there is no cooldown budget and no escalation: it is re-proposed each pulse until it dispatches, the operator calls it off, or the pin goes bad. One agent per run across a restart is the store's conditional flip and never a check the rule makes first, and nothing is dispatched for a sheet nobody pressed — the rule reads run rows and never sheets. Inert where no environment declares a `validate` block, which is a different thing from a rule that looks live and never fires.",
    enabled: (c) => c.remoteValidation,
  },

  {
    id: 'validation-failed',
    kind: 'rule',
    name: 'A validation check came back failed',
    description:
      'A validation check that somebody ran against the delivered goal and recorded as **failed** gets one code agent, in a read-only checkout of the default branch, to reproduce it and say what is behind it. It is the one negative verdict in the harness that used to schedule nothing: an assessment that says the goal was not reached reaches `issue-shortfall`, a red build reaches `pr-ci-failing`, and a person who watched the delivered thing not work wrote a note that waited for them to come back to it. It is deliberately **not** wired through a shortfall, which would clear the goal’s delivery row and so un-park the goal, settle its close-out obligation and decline the very bench row the reading was taken for — a shortfall says the work is not finished, and a failed check says the finished work does not do what somebody checked it for. The agent fixes nothing and files nothing on its own authority: it diagnoses, and the doors it already has carry the two honest endings — `escalate` for a real defect somebody has to decide about, and `validation_amend` for a check describing something that no longer exists. It cannot record a reading at all, structurally: `validation_report` resolves its check from the dispatch origin and this rule’s origin is not one it parses, so an agent that decides the check actually passes is refused by the tool rather than by a sentence in a prompt. Each reading gets its own attempt budget — a check that failed, was fixed and failed again is looked at again — and a spent cap escalates nothing, because the flag and the note are already in front of the operator.',
  },

  {
    id: 'repo-lesson',
    kind: 'rule',
    name: 'The fleet keeps coming back for the same reason',
    description:
      "LessonDesk opened a draft for a group of remedies — one kind of return, one cause, one check or review area, each a `documented` or `undocumented` miss — that spans at least `lessons.minGoals` distinct goals in thirty days; this puts **one** code agent on it, on its own branch `lesson/<tag>/<id>` cut from the default branch, to pick the fix that stops the miss for good: remove the cause in the code, make it enforced with a lint rule, type or test, correct a contradiction between the code and the repository's docs, or write it down in the nearest `CLAUDE.md` — or nothing, when it is a matter of taste. A small fix is a pull request, a large one a ticket the operator decides on, and the agent says which with `lesson_conclude`, never by opening a pull request itself: the harness renders the pull request's body from the evidence, cites every pull request behind it as a full link, labels it, and watches it like the fleet's own. The group's remedy summaries, their pull requests and their goals' retrospectives are appended to the prompt. It ranks below `validation-failed` and above the advice desks: it produces work, but work nobody asked for, so a red build or a waiting goal is always worth the slot first. A draft is one assembly rather than a standing signal, so there is no cooldown budget and no escalation: it is re-proposed each pulse until it dispatches, and a task that ends without concluding settles the draft unanswered. Inert where `lessons.minGoals` is 0, the default.",
    enabled: (c) => c.lessons,
  },

  {
    id: 'bot-pr-risk',
    kind: 'rule',
    name: 'Bot pull requests nobody has read for risk',
    description:
      "BotPrRiskDesk opened a risk run — on `botPrs.riskSchedule` or because somebody pressed Summarise on the Bot PRs tab — over up to twenty dependency-bot pull requests whose current head has no verdict, majors first; this puts **one** desk agent on the whole batch rather than one per pull request, because what each needs is a paragraph and not a review. The agent is handed each update's package, versions, CI state, release notes and changed files, already fetched and appended to its prompt, and answers `bot_pr_risk` once per pull request with low, medium or high and a line on why. It is advice and nothing else: no rule reads a verdict, nothing is approved, merged or posted, and a pull request the agent never answers for is simply unread and goes in the next batch. It sits at the bottom with the Feature desks because it produces no work — a slot is better spent on a red build than on a paragraph about a green one. A run row is one assembly rather than a standing signal, so there is no cooldown budget and no escalation: it is re-proposed each pulse until it dispatches, and it settles when its agent's task ends, however that happens.",
  },

  {
    id: 'app-error-triage',
    kind: 'rule',
    name: 'App errors nothing linked to a goal',
    description:
      "AppErrorTriageDesk opened a triage run — automatically, within `appErrorTriagePerDay`, or because somebody pressed Triage on an Errors row — over up to ten app error groups that moved (new, returned or spiking) and whose deterministic link named no goal: an undecided window, a tie, or no evidence at all. This puts **one** read-only code agent on the whole batch, in a detached checkout of the default branch so it can follow a method-name frame to its file. Each group's frames, state, counts and the deterministic link's account are appended to its prompt with a wider list of candidate goals than the linker uses — every goal landed on the integration branch in the thirty days before the group's anchor, with what it changed where the linker already knows, and for a returned group the goal of its tracker ticket, the fix that did not hold. The query each environment was read with, and each group's telemetry link, are in the brief; the message and stack are **not** — the agent asks for them with `app_error_detail`, which also runs the environment's `errors.detail` query for that group where one is declared, and every such read is recorded and drawn on the row. It answers `app_error_triage` once per group — caused-by one of that group's candidates, pre-existing, or unclear — and that is advice drawn beside the link and nothing else: no rule reads a verdict, nothing is filed and no gate moves. Each episode — a group, its state and its anchor — is answered at most once, so a group that returns again is triaged again; one the agent never answers goes in a later run. It sits beside `bot-pr-risk` at the bottom because it produces no work. A run row is one assembly rather than a standing signal, so there is no cooldown budget and no escalation: it is re-proposed each pulse until it dispatches, and it settles when its agent's task ends, however that happens.",
  },

  {
    id: 'feature-summary',
    kind: 'rule',
    name: 'Feature has moved since anybody said where it was',
    description:
      "Something under a Feature has changed standing since its summary was written — or it has never had one — so one desk agent writes the account a developer would give the person who asked for the Feature: where it is, what of it is usable today and where, what is blocking, and what is left. The trigger is a comparison rather than an event: the summary stores a digest of where every child stood when it was written, and this rule fires exactly when that digest no longer matches, so an unmoved Feature costs one string comparison a pulse and no agent, for ever. What the digest is built from is standings and never text, so a typo fixed in a child's title re-summarises nothing. It ranks below every other rule — `validate-check` included, which is otherwise the bottom — because it is the only rule that produces no work at all: validation is a reading somebody asked for, and this is a paragraph about readings already taken. It schedules nothing, gates nothing and posts nothing to the tracker, so a summary that never gets written costs only the paragraph: an agent that crashes or spends its attempt cap leaves the Feature exactly as it was, with no escalation, because there is nothing a human can do about it that they cannot do by reading the board under it.",
  },

  {
    id: 'feature-sequence',
    kind: 'rule',
    name: 'Feature has stories nobody has put in an order',
    description:
      'A Feature has gained or lost stories since anybody wrote an order for them — or has never had one — so one desk agent reads the Feature and its children and proposes which go first. It writes nothing to the tracker, cuts no branch, and holds nothing until a person accepts it: a proposal an operator has not answered leaves every story eligible exactly as it is today. It sits beside `feature-summary` at the bottom for the same reason — it produces no work of its own — and fails open and silent, because a sequencer that crashed leaves the Feature with the ordering it already had, and an inbox item per unsequenced Feature would be a queue of chores generated by a feature nobody asked for.',
    enabled: (c) => c.sequencer,
  },

  {
    id: 'supervisor-run',
    kind: 'supervisor',
    name: 'A worker a supervisor briefed',
    description:
      "A goal's supervisor dispatched one worker with a brief of its own — a free move no rule offers, which is how a release is tested and watched with the project's own skills. It has no position in the pipeline, because no stage proposes it: the supervisor does, and the harness ranks it with every picked move, after `plan-part`, and cuts it to headroom. Its origin is `issue:<n>:run:<id>`, so one worker per run holds, and its tools are the universal ones and `evidence_record`, which is how what it found reaches the goal.",
  },

  {
    id: 'branch-notify',
    kind: 'admission',
    name: 'One agent per branch',
    description:
      'At most one code agent works a PR branch: a fresh signal for a branch that already has a running agent is delivered to that agent as a note instead of spawning a second one.',
  },
  {
    id: 'cooldown-escalate',
    kind: 'admission',
    name: 'Attempt cap reached',
    description:
      'A persistent concern that repeated agent attempts failed to clear is escalated to a human instead of dispatching again — the cooldown/attempt cap that keeps the loop bounded.',
  },
  {
    id: 'idle',
    kind: 'terminal',
    name: 'Nothing actionable',
    description:
      'No rule matched this cycle, so a no-op is recorded — idleness is a decision too, and stays auditable.',
  },
] as const satisfies readonly ({ id: string } & DispatchRule)[];

export type DispatchRuleId = (typeof RULES)[number]['id'];

export type AdmissionId = Extract<(typeof RULES)[number], { kind: 'admission' }>['id'];

export type StageRuleId = Extract<(typeof RULES)[number], { kind: 'rule' }>['id'];

type EmittedRuleId = Extract<(typeof RULES)[number], { emittedBy: string }>['id'];

export type OwnStageRuleId = Exclude<StageRuleId, EmittedRuleId>;

type PipelineEntry =
  | { id: OwnStageRuleId; emittedBy?: undefined; enabled?: (c: RuleConditions) => boolean }
  | { id: EmittedRuleId; emittedBy: OwnStageRuleId; enabled?: (c: RuleConditions) => boolean };

export const DISPATCH_PIPELINE: readonly PipelineEntry[] = RULES.filter(
  (r): r is Extract<(typeof RULES)[number], { kind: 'rule' }> => r.kind === 'rule',
);

export const RETIRED_RULE_IDS: ReadonlySet<string> = new Set(
  RULES.filter((r) => r.kind === 'retired').map((r) => r.id),
);

export const DISPATCH_RULES = Object.fromEntries(RULES.map(({ id, ...rule }) => [id, rule])) as Record<
  DispatchRuleId,
  DispatchRule
>;

export function concernUrgency(rule: DispatchRuleId): number {
  const at = DISPATCH_PIPELINE.findIndex((r) => r.id === rule);
  return at === -1 ? Number.MAX_SAFE_INTEGER : at;
}
