---
summary: 'The world snapshot, pull requests and issues, the ref vocabulary, world events, the closed-PR window'
area: core
owns:
  - src/world/worldDiff.ts
  - src/types/{world,tasks}.ts
  - src/wire/world.ts
  - src/tasks.ts
  - src/integrations/closedWindow.ts
---

# World model

The domain vocabulary lives in `src/types/`, one module per subsystem (`world.ts` holds the types this
document describes), and every import site names the `src/types.ts` barrel that re-exports them. The
cockpit names the same types rather than keeping a copy of them: `web/src/types.ts` re-exports the wire
contract in `src/wire.ts`, which is declaration-only
and reaches the SPA through `import type`, so nothing survives erasure and the web bundle still imports
no server code. See [HTTP API](http-api.md#the-wire-contract).

## Invariants

- **`WorldSnapshot.pullRequests` holds open pull requests only, and nothing in the dispatcher reads `closedPullRequests`.** Every PR predicate trusts the list to be open by construction rather than by remembering to filter a status. → [§](#worldsnapshot) · _no test_
- **Nothing in `decide` gates on `staleSources`.** A stale world is still the best available world, and refusing to dispatch on one would turn a provider blip into a stalled fleet. → [§](#worldsnapshot) · _no test_
- **A decision a later pulse cannot revise — settling a stack landing — is never taken from a world any source reported stale.** A stale slice under-reports, and an under-reported rung reads as one that left the chain, revoking the operator's authorization for good. → [§](#worldsnapshot) · `test/stackLanding.test.ts`
- **The world-event diff is never taken against, and the baseline never moved onto, a world any source reported stale.** Moving it would make the next fresh pulse re-announce everything, releasing every standing delivery verdict. → [§](#world-events-the-activity-feed) · `test/staleWorld.test.ts`
- **An issue whose run the operator dismissed is cut from the dispatch world even while the tracker still returns it open and watched.** Abandon is a kill switch; a forgotten or failed tag removal must not undo it. → [§](#what-is-in-the-dispatchers-world-and-what-puts-it-there) · `test/endRun.test.ts`
- **Only `issue-assess` and `issue-retro` act on a retained run; every other rule excludes it in its own body.** Relying on the stub's `closed` state refuses it by coincidence, which a later change removes with nothing failing. → [§](#what-is-in-the-dispatchers-world-and-what-puts-it-there) · `test/issueRuns.test.ts`
- **`prState` is the only way to read a PR's state, and it never invents `closed`.** A PR nobody reported closed is open or merged; inferring abandonment from a disappearance would read a merge the open list missed as abandoned. → [§](#pullrequest) · `test/closedPrs.test.ts`
- **A newly appeared object emits a single `*_opened`/`*_added`, and a removed object emits nothing.** A merge therefore arrives only as an appearance in `closedPullRequests`. → [§](#world-events-the-activity-feed) · `test/worldDiff.test.ts`
- **The closure signal for an issue is the ticket mirror, never `issue_closed`.** Both real providers snapshot open issues only, so `issue_closed` never fires on a real deployment; a hold designed off it ships and observes nothing. → [§](#world-events-the-activity-feed) · _no test_
- **`Issue.linkedPrNumber` is sticky, so no gate may read it as "has an open PR".** It stays set after the PR merges, and gating on it would retire an issue that needs a second PR. → [§](#issue) · _no test_

## `WorldSnapshot`

One instant of the outside world, produced by `Connector.getState()`:

```ts
interface WorldSnapshot {
  takenAt: string; // ISO
  pullRequests: PullRequest[]; // OPEN pull requests, and only those
  closedPullRequests?: PullRequest[]; // PRs that left the open set within the closed-PR read
  issues: Issue[];
  staleSources?: string[]; // integration ids serving a last-good slice, absent when all are current
}
```

`closedPullRequests` is a **window**, `closedPrWindowMs` wide, and it is meant to be: everything in the
harness that reads it is asking about _recently_. What has to outlive it is kept elsewhere — a merge in
the work graph, and the pull request's last reading in `pr_archive`, which is what the cockpit's goal
page draws its closed rows from ([store](store.md#the-closed-pull-request-archive)).

`pullRequests` contains **open PRs only**. Every dispatcher rule and every PR predicate
(`openPrForIssue`, `basePrOf`, `inheritedCiFailure`, `isStackedPr`) takes that list and trusts it to
be open. Recently-closed PRs are carried in a separate field so that property holds by construction
rather than by remembering to filter a status in nine places. **Nothing in the dispatcher reads
`closedPullRequests`.**

`takenAt` is the clock the whole cycle is judged against: cooldown arithmetic uses it rather than
wall-clock at decision time, so a cycle is evaluated against when its world was observed.

`staleSources` names the integrations whose slice is **last known good** rather than freshly read —
a provider read that failed and fell back ([integrations](integrations.md#snapshot-failures)). Absent when
every slice is current, so nothing has to tell "no stale sources" from a snapshot written before the
field existed. It is named per integration rather than counted, because which half of the world is
old changes what a decision taken against it is worth: a stale issue list with fresh pull requests is
a fleet that will not pick up new work, and the reverse is one that may act on a pull request that
has since merged.

**Nothing in `decide` gates on it.** A stale world is still the best available world, and a pulse that
refused to dispatch on one would turn a provider blip into a stalled fleet — the failure the fallback
exists to prevent. Its first consumer is the cycle's rationale row, which is prefixed
`[stale: <ids>]` so the Decision log explains a decision the world no longer justifies
([observability](observability.md#the-decision-log)).

**The world-event diff is the second gate.** `recordWorldChanges` takes no diff against — and does not
move the baseline onto — a world any source reported stale (see [World events](#world-events-the-activity-feed)).
Dispatching still proceeds on the best world available; only the transition record waits for a whole one.

**One pass does gate on it, and it is the exception that says what the rule is for.** Every other fold
that reads absence corrects itself on the next healthy pulse; settling a stack landing
([pull-requests](pull-requests.md#landing-a-stack)) does not, because it is a compare-and-set onto a terminal
status that revokes an authorization the operator gave. A stale slice under-reports, and an
under-reported rung is indistinguishable from one that left the chain — so that pass settles nothing
from a world any source disowned. The test for a future gate is that one: a decision this pulse can
revise takes the best world available, and a decision it cannot must wait for a whole one.

### What is in the dispatcher's world, and what puts it there

The snapshot above is the connector's answer and stays that way — everything that _reports_ the world
(the cockpit's world panels, the work graph, `world_read`, the appraisal desk) reads it verbatim. What
`decide` is given is a **derived** view, built in `Harness.runCycle`, and two things shape it:

- **PRs the fleet may not act on are removed** and handed over separately as `hiddenPrs` — the ones
  carrying no `-watch` tag, and the ones a colleague opened
  ([pull-requests](pull-requests.md#whose-pull-request-is-it)) — so nothing acts on one while gates that must
  not read "absent" as "merged" can still see it.
- **Runs the tracker has forgotten are added.** A goal the harness has worked, whose issue no
  longer comes back from the connector, and which the operator has not dismissed, is rebuilt from its
  `issue_runs` row by `retainedRunIssues` and appended to `issues`. Their numbers ride alongside as
  `DispatchContext.retainedIssues`.
- **Abandoned goals are removed.** An issue whose `issue_runs` row is dismissed
  ([http-api](http-api.md#post-apiissuesnumberdismiss-run)) is cut from `issues` even when the tracker
  still returns it open and watched, so no `issue:<n>` rule can staff it again. Abandon is a kill
  switch; a watch tag the operator forgot, or one whose removal failed, must not undo it.

The second exists because a run's life is not the tracker's answer. `listOpenIssues` fetches open
issues only, so a PR carrying `closes #N` takes the goal out of the world at the exact moment
`issue-assess` and `issue-retro` — the two rules that run _after_ a merge — become due. The union is
what lets them finish; `issue_runs` is where the goal's title, body and labels survive the close, so a
retained issue is one an assessor can actually read.

**Every rule but those two skips a retained issue in its own body.** A retained stub reads `closed`,
which most gates refuse already — and that is the point: safety by coincidence is what a later change
removes with nothing failing. `issue-plan` is gated at `eligibleIssues`, the two
work-item rules test `retained` directly, and the plan- and shortfall-driven rules reach their issue
through `StageContext.liveIssue`, which returns null for one. See
[dispatch](dispatch.md#the-rule-book).

## `PullRequest`

| Field                | Meaning                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `number`       | Provider id and PR number.                                                                                                                                                                                                                                                                                                                                                                                      |
| `title`, `branch`    | Title and head branch.                                                                                                                                                                                                                                                                                                                                                                                          |
| `baseBranch?`        | The branch this PR targets. Absent means the provider did not report one.                                                                                                                                                                                                                                                                                                                                       |
| `ciStatus`           | `passing` \| `failing` \| `pending` \| `unknown`. The fold of `ciChecks`, and the field every gate reads.                                                                                                                                                                                                                                                                                                       |
| `ciChecks?`          | `CiCheck[]` — the individual checks behind `ciStatus`, each `{name, status, blocking?, advisory?, expired?}` where status is `passing`/`failing`/`pending`. Absent means the provider reported no per-check detail, which per-check CI policy reads as "act generically".                                                                                                                                       |
| `headSha?`           | The commit the checks ran against — GitHub's `head.sha`, Azure's `lastMergeSourceCommit`. The one thing that tells a check that was **fixed** from one that **flaked**: red then green is a push on a different commit and a flake on the same one. Absent means the provider does not report it, and every reader must then stay silent rather than guess.                                                     |
| `unresolvedComments` | `PrComment[]` — review comments waiting on the author, each with `handled`.                                                                                                                                                                                                                                                                                                                                     |
| `reviewThreads?`     | `PrReviewThread[]` — the same threads with their replies, where they hang in the diff, and one of four states (`open`/`answered`/`resolved`/`reopened`). `unresolvedComments` is a **fold** of this, so the two cannot disagree. Absent means the provider does not report threads, which every surface must say rather than draw as "no review" → [pull-requests](pull-requests.md#review-threads).            |
| `approved?`          | Approval folded from reviews/votes.                                                                                                                                                                                                                                                                                                                                                                             |
| `mergeable?`         | Tri-state: `true`, `false`, or absent for unknown.                                                                                                                                                                                                                                                                                                                                                              |
| `mergeableState?`    | `dirty` \| `behind` \| `blocked` \| `clean` \| `unknown` — GitHub's `mergeable_state`, normalised.                                                                                                                                                                                                                                                                                                              |
| `merged?`            | Already merged. Once true, no rule acts on it.                                                                                                                                                                                                                                                                                                                                                                  |
| `state?`             | `open` \| `merged` \| `closed`. Set by providers that report closed PRs. Read it via `prState`, never directly.                                                                                                                                                                                                                                                                                                 |
| `closedAt?`          | ISO instant the PR left the open set. Only set on a closed/merged PR.                                                                                                                                                                                                                                                                                                                                           |
| `labels?`            | Drives the provider-agnostic exclusion gate. Absent means no labels.                                                                                                                                                                                                                                                                                                                                            |
| `viewerAuthored?`    | That the credential the harness posts under **opened** this pull request, resolved by the provider against the viewer identity and never against `filters.prAuthor`. `false` is what takes a pull request out of the dispatch world; absent means the provider cannot say, and the readers fall back to the branch shape ([pull-requests](pull-requests.md#whose-pull-request-is-it)).                          |
| `viewerAssignment?`  | `assignee` \| `reviewer-required` \| `reviewer-optional` — that a **person** put this pull request on the operator, resolved by the provider against `userId`. The one field about a pull request with no rule behind it: it decides a court ([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)) and nothing else. Absent means nothing is assigned **or** the provider does not resolve it. |
| `author?`            | Who opened the pull request, as the provider names them **to a person** — Azure's `displayName` (falling back to the UPN), GitHub's login. Read by one surface: the row that says a colleague asked you for a review ([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)). Absent means the provider does not report it, and every sentence drops the name rather than inventing one.         |
| `viewerApproved?`    | That **the operator personally** has given this pull request an approving verdict — their own vote, never `approved`, which is any reviewer's. The one thing that ends an assignment ([pull-requests](pull-requests.md#when-the-assignment-ends)). Absent means the provider did not say, and is never read as a verdict.                                                                                       |
| `assignees?`         | Who the tracker says is on this pull request, as `{id, name}`: GitHub assignees, and Azure reviewers named individually. `id` is what an assignment is written with. Read by one thing, the assign ask ([pull-requests](pull-requests.md#asking-who-should-look-at-it)). Absent means the provider did not say, never "nobody".                                                                                 |
| `url?`               | The provider's canonical web URL, when it supplies one.                                                                                                                                                                                                                                                                                                                                                         |

A `CiCheck` carries three optional flags, each absent-means-the-long-standing-behaviour so every
provider and persisted row that predates them reads unchanged:

- **`blocking`** — false when the provider says the check does not block completion (an Azure
  "Optional" branch policy). Display and briefing only; nothing gates on it. Whether a _check_ blocks
  and whether the _PR_ can merge are different questions, and the second is `ciStatus`'s alone.
- **`advisory`** — the check is reported for visibility and nothing else. `classifyCiFailures` never
  classifies it (no rule, not even `match: "*"`, can claim one) and `ciNeedsAttention` never counts
  it, so it can neither dispatch an agent nor escalate. It is how a policy that merely _restates_ a
  signal something else already owns at higher fidelity — the Azure comment policy against rule `pr-review-comment` —
  is made visible without outranking the rule that owns it.
- **`expired`** — the check is `pending` with nothing in flight: its last run is stale against the
  branch's current commits, so it resolves only when somebody queues a new one. Only ever set
  alongside `pending`, and only by a provider that reports the distinction (Azure's build-validation
  policies, from `context.isExpired`); absent reads as "pending, and possibly still running".
  `ciStatus` is untouched by it. It moves one thing: `classifyWatchedChecks` watches an expired check
  with no `ci.checks` rule naming it, so rule `pr-ci-gate` sends an agent to queue the run
  ([pull-requests](pull-requests.md#ci-checks)).

`prState(pr)` (`src/pr/prHealth.ts`) is the only correct way to read a PR's state. It returns `state`
when present and otherwise folds back onto `merged`. It **never invents `closed`** — a PR nobody told
us was closed is open or merged, never abandoned. Inferring abandonment from a disappearance is
exactly the bug the closed-PR list exists to fix.

## `Issue`

A tracker issue or work item — the thing that becomes a PR.

| Field                     | Meaning                                                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `number`, `title`, `body` | Identity and content.                                                                                                                                                                                             |
| `labels`                  | All labels/tags. Drives the watch gate and label-encoded priority.                                                                                                                                                |
| `labelsAddedByViewer?`    | The subset the authenticated viewer added. `undefined` when authorship is not tracked. Read instead of `labels` when `userId` is set.                                                                             |
| `state`                   | `open` \| `closed` — collapsed.                                                                                                                                                                                   |
| `workItemState?`          | The provider's **native** workflow state (e.g. Azure `System.State`: "New"/"Ready"/"In Review"). `undefined` for GitHub and the fake.                                                                             |
| `issueType?`              | The provider's **native** item type (Azure `System.WorkItemType`: "Feature"/"User Story"/"Bug"). `undefined` for GitHub and the fake.                                                                             |
| `parent?`                 | The item this hangs off, carrying **its description**. Tri-state — see below.                                                                                                                                     |
| `children?`               | The items hanging off this one. No bodies. `undefined` when hierarchy isn't tracked.                                                                                                                              |
| `siblings?`               | The **other** children of `parent`. `undefined` when there is no parent or no hierarchy.                                                                                                                          |
| `linkedPrNumber`          | The last PR **in this repository** that cross-referenced this issue ([github](integrations.md#the-github-provider)). **Sticky** — it stays set after that PR merges, so no gate may treat it as "has an open PR". |
| `url?`                    | Provider web URL.                                                                                                                                                                                                 |

### Relations

`IssueRelative` is the summary a relation is carried as — `number`, `title`, `issueType`,
`workItemState`, the `state` collapse, and a `body` **only on a parent**. It is deliberately not an
`Issue`: only the item the harness was handed is ever dispatched against, and typing a relative as a
full issue invites code to treat context as something to act on.

`parent` has **three** states and all three are read:

| Value       | Means                         | Read as                                                                                   |
| ----------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| `undefined` | The tracker has no hierarchy. | GitHub and the fake. Every relation-based rule is off.                                    |
| `null`      | Tracked, and there is none.   | An **orphan** — reported, never invented (see [issue-pickup](issue-pickup.md#hierarchy)). |
| An object   | The parent, with its body.    | The feature's goal, appended to the prompts below.                                        |

A parent the harness could not _read_ — deleted, or in a project this identity cannot see — leaves
`parent` `undefined`, not `null`. Reporting an unreadable link as a missing one would tell the orphan
check the item belongs to no feature, which is a different and wrong thing to say.

A **retained run**'s issue is one of these too, rebuilt from its stored snapshot rather than returned
by a provider: `state` is `closed`, and the rest is the issue as it last stood while live. Nothing
flags it on the object — the connector's answer and a synthesized stub must stay indistinguishable in
shape, or a provider field and a harness field start being read as one — so which issues are retained
is carried beside the world, in `DispatchContext.retainedIssues`.

**On the wire the same stub is marked, not dropped.** `/api/state` ships the retained runs beside
`world.issues` as `retainedRuns`, and each carries a `stale` field no live issue has: when the harness
last saw the item in the open set, and — where the ticket mirror holds the item — the tracker's own word
for it now (`Resolved`, `Closed`, open with the watch tag gone). The reading the marking qualifies is the
tracker's copy: title, body, labels, `workItemState`. Everything else on the goal is the harness's own
record — its run, plan, pull requests, spend, pad and instructions — and is as current as any live
goal's, which is why the cockpit keeps drawing the goal rather than losing it the moment the tracker
does ([cockpit](cockpit.md#the-goal-page)).

## The ref vocabulary

Refs are the strings that tie a piece of work to the world item it exists for. They are used as task
`originRef`s, as world-event refs, as `world_read` arguments, and as keys in the
cockpit's link map.

| Ref shape                    | Names                                               | Branch the dispatcher uses |
| ---------------------------- | --------------------------------------------------- | -------------------------- |
| `pr:<n>`                     | A pull request (world events, link map)             | —                          |
| `pr:<n>:ci`                  | A PR's failing-CI concern                           | the PR's own `branch`      |
| `pr:<n>:mergeable`           | A PR's base-update / conflict concern¹              | the PR's own `branch`      |
| `pr:<n>:ci-gate`             | A PR's waiting-check concern²                       | the PR's own `branch`      |
| `pr:<n>:comments`            | A PR's unhandled review threads, together           | the PR's own `branch`      |
| `pr:<n>:comment:<commentId>` | One review thread (a signal, not a dispatch origin) | the PR's own `branch`      |
| `issue:<n>`                  | An issue, and its plan row's `origin_ref`           | `issue/<n>`                |
| `issue:<n>:plan`             | A planning agent for that issue                     | `plan/issue/<n>`³          |
| `issue:<n>:part:<slug>`      | One part of a decomposed issue                      | `issue/<n>/<slug>`         |
| `job:<id>`                   | An operator-launched job                            | `job.branch` or `job/<id>` |

¹ Also the origin of the agentless base merge (`update_pr_branch`), which is why its attempts count
against the same cooldown a dispatch on this origin would
([dispatch](dispatch.md#pr-base-update--two-arms)). The branch column still answers for the arm that
dispatches.

² Its own origin rather than `pr:<n>:ci`, so a red build and a stuck gate never share one attempt cap.
Also the origin of the agentless requeue of an expired build policy (`requeue_ci_check`), on
footnote 1's reasoning exactly
([dispatch](dispatch.md#pr-ci-gate-a-check-that-waits-rather-than-fails)).

**Origin and branch are 1:1 for every world-driven rule.** That is why the origin de-duplication gate
already functions as a branch gate. Rule `manual-job` (`job:<id>`) is the one dispatch path where the property
does not hold by construction — the operator supplies a free-string branch — so it is enforced
explicitly there (see [execution](execution.md)).

³ A **lease key**, not a ref: the planner reads the repository and commits nothing, so it runs in a
read-only checkout and mints no branch ([planning](planning.md#rule-issue-plan--the-planner),
[worktrees](worktrees.md#the-read-only-checkout)). The same is true of `issue:<n>:appraisal`,
`issue:<n>:assess` and the validation origins, which is why they are not in this table's branch column
as refs either.

The `issue/<n>` vs `issue/<n>/<slug>` split is why planners are named `plan/issue/<n>`: git stores refs
as files, so `refs/heads/issue/12` and `refs/heads/issue/12/plan` cannot coexist — and the name has to
stay clear of the parts even now that nothing mints it, because the lease key is what the branch gate
reads.

## World events (the activity feed)

`diffWorlds(prev, next)` in `src/world/worldDiff.ts` is pure and infra-free: no ids, no clock. The
store stamps identity and timestamps when persisting the result.

The diff is never taken against a world any source reported stale (`next.staleSources` non-empty). A
stale slice is by construction equal to the last one the same source reported, so a diff against it
loses nothing — but moving the baseline onto it would make the next fresh pulse diff a real world
against an empty one and re-announce everything, releasing every standing delivery verdict. The
baseline stays on the last world anybody actually read.

Object identity is by domain `id`. Two standing rules:

- A newly appeared object emits a single `*_opened`/`*_added` and **not** its per-field transitions on
  top — "it's new" already says everything.
- A removed object emits nothing. A disappearance is not a progress signal.

| Kind           | Emitted when                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `pr_opened`    | A PR id appears in the open list.                                                              |
| `pr_ci`        | `ciStatus` changed.                                                                            |
| `pr_approved`  | `approved` went false→true.                                                                    |
| `pr_mergeable` | `mergeable` went false→true.                                                                   |
| `pr_merged`    | `merged` went false→true **while still open**, or the PR appears in the closed list as merged. |
| `pr_closed`    | The PR appears in the closed list, not merged.                                                 |
| `pr_comment`   | An unresolved comment id appears that was not there before.                                    |
| `issue_opened` | An issue id appears.                                                                           |
| `issue_closed` | `state` went open→closed — **unreachable on both real providers**, see below.                  |
| `issue_linked` | `linkedPrNumber` went null→set.                                                                |

Because the second rule (removals are silent) is absolute, `pr_merged` **cannot** be observed on the
open list against a real provider — GitHub (`state: 'open'`) and Azure (`status: 'active'`) both drop
a PR from the world the moment it merges. The merge therefore arrives as an _appearance_ in
`closedPullRequests`. A closed row is news the first cycle it appears there and never again (it
lingers for the whole retention window), and a merge already announced off the open list — which the
fake provider does, marking a PR merged in place before it closes — is not announced twice.

**`issue_closed` has the identical defect, and no closed-issue list to arrive on instead.** The
transition needs an in-place open→closed, and both real issue providers snapshot the open set only —
`GitHubIssuesIntegration.snapshot` calls `listOpenIssues()` (`state: 'open'`), and Azure's
`workItems.ts` is the same shape. The `state: 'all'` sibling call exists, but it feeds the **ticket
mirror**, not the world. So a closed issue simply leaves `issues` and the branch is never reached: no
`issue_closed`, ever, on any real deployment. A _reopen_ does emit `issue_opened`, which is the one
thing this issue's lifecycle does report.

**So the closure signal a reader wants is the ticket mirror** (`src/store/tickets.ts`,
[store](store.md)), never `world_events`. A hold or lens designed off this table would otherwise pick `issue_closed` as
its signal, ship, and observe nothing. `deliveryHold` and
`appraisalHold` both name it among the events they expire on, and both are relying on `issue_opened` and
`issue_linked` for anything that actually fires.

The kind itself stays, as `pr_merged`'s open-list arm does: it is the honest reading of a transition a
provider that reported closed issues would deliver, and the fake provider writes rows of it.

## The closed-PR window

`config.closedPrWindowMs` (default 6h, `0` disables) bounds how far back a provider looks for PRs that
have left the open set. `src/integrations/closedWindow.ts` holds the provider-agnostic half:

- `closedReadSince(nowMs, windowMs, sweptTo, catchUpMs)` — the ISO instant to look back to: the window,
  extended back to the sweep mark when the harness has been down through part of it, floored at
  `closedPrCatchUpMs`. The window measured from `now` alone is a claim about the clock, not about what
  has been seen, and everything fed from this list loses a merge that fell in the gap
  ([integrations](integrations.md#the-closed-pull-request-read)).
- `withinClosedWindow(closedAt, since)` — the honest client-side cut. Providers filter server-side
  where the API allows, but the coarse filters available (GitHub sorts by _updated_; Azure's time
  range is boundary-inclusive) let older rows through. A PR with no recorded close time is dropped:
  it cannot be placed in the window, and a wrong "closed just now" is worse than a missing row.

Cost is deliberately bounded: **one extra list request per snapshot per provider, with no per-PR
fan-out.** A closed row carries no CI, review or comment detail, because nothing acts on a dead PR.

Three things consume the list — the world diff (above), plan reconciliation (see
[planning](planning.md)), and the cockpit's "Recently closed" section. Each degrades to the older
"absence means merged" reading when the window is disabled or the provider does not report closed PRs.

## Harness-internal types

- **`Task`** — `kind`, `title`, `prompt`, `branch`, `originRef`, plus `originTitle` /
  `originSummary` / `dispatchReason` captured at dispatch so the cockpit can explain a running agent
  without re-fetching. Status: `queued` \| `running` \| `waiting` \| `done` \| `interrupted` \|
  `failed`. Active means `queued`, `running` or `waiting`.
- **`Agent`** — `taskId`, `status`, `cwd`, `pid`, `waitingReason`, `sessionId`, timestamps, cumulative
  usage (`costUsd`/`inputTokens`/`outputTokens`/`numTurns`), and the progress `note` + `notedAt`.
  Status: `starting` \| `running` \| `waiting` \| `done` \| `killed` \| `interrupted` \| `failed`.
  Live means `starting`, `running` or `waiting`.
- **`Job`**, **`Finding`**, **`Plan`**, **`PlanPart`** — see [jobs-and-tickets](jobs-and-tickets.md) and
  [planning](planning.md).
- **`Escalation`** — `type` (`approve_change` \| `answer_question` \| `resolve_ambiguity` \|
  `review_reply`), `status` (`open` \| `answered` \| `dismissed`), `prompt`, `context`, optional
  `agentId`/`taskId`, `response`.
- **`Action`** / **`Decision`** — see [dispatch](dispatch.md).
- **`WorldEvent`**, **`ErrorLogEntry`** — see [observability](observability.md).
- **`AgentFlag`**, **`AgentFile`** — see [artifacts](artifacts.md).
