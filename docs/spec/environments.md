---
summary: "Landings, reach, arrivals and what they open: the probe, the three verdicts, health, groups, the gate and the bench's order"
area: integrations
owns:
  - src/environments/**
  - src/types/environments.ts
  - src/server/stateEnvironmentViews.ts
  - src/store/schema/landings.ts
---

# Environments

`src/environments/`. **Off by default**: `environments` is an empty list, no probe runs, and the
cockpit draws no environment surface at all. → [Configuring an environment](#configuring-an-environment)

A goal's work merging is not the same as a goal's work arriving. Between the merge and the thing
running somewhere there is a release train, a deploy pipeline, an approval gate and a rollback
button, and the harness sees none of them. This is the subsystem that closes that gap: it records
the commit each of a goal's pull requests **landed as**, and then asks the operator's own command
whether each of those commits has got to each environment.

Two halves, and they are deliberately independent. The first runs on every deployment whether or not
any environment is configured, because what it captures expires. The second runs only when there is
something to ask.

An environment may also be asked a third question, on its own command and its own clock: whether it is
**well** right now. That half answers about the environment rather than about any commit, nothing in
the harness reads what it writes, and it is off unless an environment declares it.
→ [Is the environment well?](#is-the-environment-well)

An environment may also carry **meaning**: arriving there can be what opens the obligations a
delivered goal owes a person, and what puts a line on the ticket. Both are opt-in, per environment,
and a deployment that declares neither gets an observation, drawn on the goal page. Which release an
environment runs, and the history of its deploys, is [releases](releases.md). → [What an arrival means](#what-an-arrival-means)

A goal's work **arriving** is not the same as that work **behaving**, and this subsystem has no
opinion about the second: a goal reads `reached` whether the fix worked, did nothing, or made things
worse. That question is asked twice, in two shapes, and both hang off the arrival this one records:
[post-merge](post-merge.md#the-post-deploy-watch) opens a window and watches declared telemetry over hours, and
[remote-validation](remote-validation.md) assembles the goal's validation sheet for that environment and asks,
at a moment somebody chooses, whether the product still works with this change in it.

## Invariants

- **A landing is recorded by a sweep for unattributed merges on every pulse, whether or not any environment is configured.** A hook on the merge loses landings to any restart that straddles it, and the merge SHA has a `closedPrWindowMs` shelf life. → [§](#recording-a-landing) · `test/environments.test.ts`
- **The environment desk runs immediately below `graph.record`.** Attribution walks the graph's `parentRef` chain, and one line higher every merge on its own pulse reads a stale graph. → [§](#recording-a-landing) · `test/pulsePipeline.test.ts`
- **The attribution walk stops on a bare `issue:<n>`, never on the `issue:` prefix.** A prefix test files a part's merge under the part, and the goal gets no environment row and no gate ever opens. → [§](#recording-a-landing) · `test/environments.test.ts`
- **A reach verdict is three-valued, and `unknown` never folds into `absent`.** A failed probe, a missing binary and an unfetched commit are not news about deployment, and `absent` is counted and acted on. → [§](#the-three-verdicts) · `test/environments.test.ts`
- **A stacked pull request's squash onto a topic branch is not a landing.** Counted, it is a permanent `absent` that holds the goal `partial` and every gate its arrival opens, for ever. → [§](#what-counts-as-a-landing) · `test/environments.test.ts`
- **A merge onto a branch no goal's pull request heads is a landing recorded at `on_integration = no`, never skipped.** Skipped, the graph still counts it as unattributed, and a cherry-pick onto a release branch holds its goal `partial` for ever. → [§](#what-counts-as-a-landing) · `test/environments.test.ts`
- **Only `on_integration = yes` is terminal; a `no` is provisional and re-asked every pulse.** Between a merge and the next fetch the clone says a confident no, and a terminal `no` holds the goal's gates for good. → [§](#what-counts-as-a-landing) · `test/landingPlacement.test.ts`
- **With no environment naming a gate, `openedGoals` returns null, never an empty set.** An empty set withholds every bench row on every deployment and looks exactly like the feature working. → [§](#opens) · `test/environments.test.ts`
- **An arrival is announced only if the harness watched it happen, and is stamped either way.** Drop either half and a rename, a new environment or a new build comments on every ticket that ever shipped. → [§](#announcing-an-arrival) · `test/environments.test.ts`
- **An arrival is never written as a `WorldEvent`.** `deliveryHold` expires a delivery verdict on any world event for the goal, so one would un-park the goal it announced and hand the work back to the fleet. → [§](#every-part-every-environment) · _no test_
- **Without `atExtension`, an environment's head comes from its `at` command exactly as before, extension loaded or not; with it, an extension that cannot answer is a probe that did not answer — every landing `unknown`, the head untouched — never `absent`.** → [§](#from-the-projects-extension) · `test/extensionReadings.test.ts`
- **`ValidationReadyDesk` runs above `DeliveryCloseOutDesk` in the pulse.** Below it, the close-out is asked for on the very pulse the delivery lands, beside the checks it should wait for. → [§](#the-bench-asks-for-one-thing-at-a-time) · `test/pulsePipeline.test.ts`
- **A check-set record with no pending `validation_plan` proposal never holds a delivered goal's close-out.** → [§](#the-close-waits-on-a-live-ask-not-an-unanswered-record) · `test/deliveryCloseOut.test.ts`

## What it is not

| Not                     | Because                                                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A deployment tool       | Nothing here deploys, promotes, approves or rolls back. It observes, and the only write it makes is to its own two tables.                                                                                                                                                                                   |
| A dispatch input        | `src/environments/` is a lens. Nothing under `src/dispatcher/` may import it, for the reason the work graph and `prAttentionStatus` may not — see [dispatch](dispatch.md). What a gate holds is a **bench row**, never a dispatch: no agent waits on an environment, and no rule reads what the desk writes. |
| A provider integration  | An environment is a **command**, not an API. GitHub Deployments and Azure Releases are two answers among many, and most teams use neither. → [The probe](#the-probe)                                                                                                                                         |
| A rollback detector     | A confirmed landing is never re-asked. An environment that goes back past a commit still reads as holding it. → [What it does not see](#what-it-does-not-see)                                                                                                                                                |
| An agent-visible signal | No prompt mentions environments, no MCP tool touches them, and no rule reads what the desk writes.                                                                                                                                                                                                           |

## Recording a landing

`src/environments/landings.ts`. A `GoalLanding` is one row: a pull request number, the goal it was
work for (`issue:<n>`), and the commit the merge produced on the base branch.

**The SHA is a provider fact and cannot be recovered afterwards.** `merge_pr` squashes, and a
squash-merged branch has no ancestry link to its base — so the branch tip answers "is this in
production" with a permanent no, whatever the truth is. What a downstream check has to be handed is
the commit the merge _created_, which only the provider reports: `merge_commit_sha` on GitHub,
`lastMergeCommit.commitId` on Azure. Both arrive on `PullRequest.mergeCommitSha`, populated by
`mapClosedPull` in each provider's `sourceControl.ts` and by the fake in
`src/integrations/fake/fakeGitHub.ts`.

`unrecordedLandings` is a **sweep, not a hook on the merge**. Attributing on the pulse that saw the
transition is the shape that loses landings silently: the harness restarts across it, or a person
merges in the web UI between two pulses, and that commit is never recorded — which the cockpit then
draws identically to work that never shipped. Asking "which merged pull requests have no landing"
instead means any pulse inside `closedPrWindowMs` records it, including every merge already in the
window when the harness first runs.

The goal is resolved by walking `parentRef` from the PR's node in the **work graph** up to its goal
root, falling back to the world's own `issueForPr`. The graph is the primary source because it is the
one that persists the edge: `closedPullRequests` forgets a merge after `closedPrWindowMs` and the
graph does not. That is also why the desk runs **immediately below `graph.record(world)`** in the
pulse — one line above it and every merge on the pulse it happened would read a graph one cycle
stale.

**The walk stops on a bare `issue:<n>`, never on the `issue:` prefix.** A plan's parts are nodes of
their own — `issue:35916:part:orc-bucket-config` — and a part's pull request hangs off the part, not
off the issue two levels up ([planning](planning.md)); the graph fills `prParent` part-first on purpose,
because work lineage is what a parent means. A prefix test stops one node short, and every reader of
these tables then asks about a ref nothing was filed under: `goalReach` finds no landings for the
goal, `allGoalReach` drops it, and the goal gets **no environment row at all** — while `openedGoals`
never opens a gate the goal is held on, so a delivered goal's bench rows wait for good. Both are the
same silence in the same direction, on exactly the goals big enough to have been planned. Rows a
prefix test once wrote are repaired once at boot ([store](store.md)).

A merged pull request whose provider reported no merge commit produces **no landing at all**, rather
than a row pointing at nothing. Nor does a stacked one that merged onto another pull request's
branch; one that merged onto any other branch is recorded placed off the integration branch —
→ [What counts as a landing](#what-counts-as-a-landing).

## The probe

`src/environments/prober.ts`. One method: **where is this environment?**

Not "do you have this commit". That question costs a process spawn per landing per environment per
pulse, so the cost of the whole subsystem grew with every goal that had ever merged; this one is
asked once per environment however many goals are in flight, and the clone answers the rest.

The harness ships no opinion about how to answer, because the question has no generic form. An
environment is a git ref on one deployment, a pipeline's last successful `sourceVersion` on another,
and on a third several services at once. So the operator supplies a command, and
`CommandEnvironmentProber` runs it in a shell in `repoRoot` with `LUBBDUBB_ENVIRONMENT` set.

**Nothing about a commit is passed in.** There is no `LUBBDUBB_COMMIT` and no `{commit}` placeholder,
which removes a whole class of failure rather than defending against it: a token an operator's
command never learned about is the prompt-template mistake in another costume
([dispatch](dispatch.md#prompt-templates)), and a command that silently answers about whatever the
bare form means is a confident wrong answer rather than an error. A question with no parameter has no
parameter to drop.

**Exit 0 with at least one token is the only answer there is.** Anything else — a non-zero exit, a
signal, a timeout, or a command that printed nothing — is the probe failing to answer, and every
landing then reads `unknown`. That includes the silent success, which is worth naming: a pipeline
query with no successful run prints nothing and exits 0, exactly as a broken query does. Unanswered
is the direction that gets asked again rather than the one that reports the fleet as never shipped.

Output is split on whitespace, and **several tokens is several services**: a landing is in the
environment only when it is in _every_ commit named. The laggard governs, which is what lets one
`for` loop over three services be one environment rather than three.

A probe is killed after 30 seconds and the kill answers nothing: a probe that hung is a probe that
said nothing.

### From the project's extension

`src/environments/extensionProber.ts`. `"atExtension": true` in place of `at` hands
"which commit is this environment at" to the project's extension, through the `deployedCommits` slot of
[extensions](extensions.md#the-slots). Only what answers changes: the head record, the clone's verdicts, the
interval and everything downstream are the same.

- **Opt-in per environment.** An environment without the key keeps `CommandEnvironmentProber` even
  when an extension fills the slot. `RoutedEnvironmentProber` is the one object that picks, per
  environment, and every desk that asks for a head (the environment desk, the remote-run and
  remote-reading desks) asks through it. The command a desk hands it is `atCommand`
  (`src/environments/readingExtensions.ts`): `at`, or `the "deployedCommits" slot` in its place.
- **The slot is asked `{ environment }` and answers `{ commits }`**: at least one, each one token —
  the several-services rule above holds unchanged. Nothing about a commit is passed in, for the reason
  `at` passes nothing.
- **One owner.** `at` beside `atExtension` refuses boot, as does `atExtension` that is not `true`; with
  neither, an environment with no `at` is refused as it always is. The key with no loaded extension filling
  `deployedCommits` refuses to build (`checkReadingExtensions`, beside the other extension checks in
  `buildFoundation`).
- **Not-ok is the probe not answering**: a throw, a timeout (30 seconds, as the command's kill) or a
  wrong-shaped answer leaves every landing `unknown` with the slot's own words as its detail, records
  it on the error log, and leaves the head as it was. It never falls back to a command, and is never
  `absent`.
- **A restart means nothing here.** A call is one question and one answer; nothing outlives it, so a
  restart loses at most the call in flight, and the next probe asks again.

### The head

Every probe that answers also records **where the environment is**, in `environment_heads`: the
commits it named (joined by a space, the several-services rule above), the head before that, when it
was last observed, and `changed_at` — **when the harness noticed the head move**. Nothing else keeps
an environment's head over time: reach is per landing and arrivals are per goal, and "since the
deploy" ([app-errors](app-errors.md#the-deploy-window)) needs to know when it moved.

- **The first head ever recorded is no deploy**: `changed_at` stays null, because the harness cannot
  say when that build arrived. Only a head that differs from the one held moves `previous_sha` and
  `changed_at`; the same head again only moves `observed_at`.
- A probe that could not answer leaves the record as it was.
- `changed_at` is as precise as the probe's cadence — `environmentProbeIntervalMs` for an environment
  that is probed for its head alone, a pulse when landings are pending.

An environment that declares **`errors`** reads its head, so it is probed on
`environmentProbeIntervalMs` **even with no landing due**; every other environment keeps the rule
below that nothing pending means nothing asked. The interval runs from the last time the desk _asked_,
held in memory — not from `observed_at` — so a probe that cannot answer is asked once an interval
rather than every pulse, and a restart asks once.

## Asking the clone

`GitObserver.contains(commits, heads)` (`src/git/gitObserver.ts`). Given what the environment named,
which of these landings does it hold?

Local, and batched. Two `git` invocations answer the whole pending set:

- `rev-list --ignore-missing --no-walk <shas>` — the objects this checkout **holds**. `--no-walk`
  prints the arguments themselves rather than their history, and `--ignore-missing` drops the ones
  never fetched instead of failing the call over one of them.
- `rev-list --ignore-missing <shas> --not <head>` — of those, the ones the head does **not** reach.
  The walk emits ancestors as well as the commits asked about, so the caller intersects; git drops
  `--no-walk` the moment a range is present, which is why this is a second call rather than one
  clever one. It returns instantly for a commit the head already has — the steady state — and pays
  only for how far ahead of the environment the branch has run.

The objects are as fresh as the plan reconciler's `git fetch`, floored by `planning.gitFetchIntervalMs`
([planning](planning.md)). The seam itself stays read-only and fetch-free — and on a partial clone that
takes saying so to git, because otherwise asking about a commit it does not hold _is_ a fetch:
every call the observer makes runs with `GIT_NO_LAZY_FETCH=1`
([git](git.md#a-read-only-call-never-opens-a-socket)). A probe that could not answer is
recorded in the error log rather than swallowed, so the reading below is never mute.

### The three verdicts

| The clone says                                                  | Verdict   |
| --------------------------------------------------------------- | --------- |
| the commit is reached from every head the probe named           | `reached` |
| the commit is held, and some head does not reach it             | `absent`  |
| the probe could not answer, or this checkout has no such object | `unknown` |

Folding the third case into "not there" is the failure the type is shaped around. An expired
credential, a missing binary, a commit nobody fetched and a genuine not-yet-deployed all fail the
same way, and only one of them is about deployment. Read as `absent` they are indistinguishable on
the glass, and the cockpit states in the operator's own words that the work has not shipped — for a
reason that has nothing to do with shipping.

**A commit this checkout does not hold is the third row, not the second.** `absent` is a commit the
clone _has_ and the head does not reach — a positive statement about deployment. An object never
fetched says nothing about deployment at all, and on a partial clone it is the ordinary case rather
than the exotic one: the probe declines to fetch it, reads it as not held, and the landing stays
`unknown` to be asked again next pulse. The two must not be run together, because `absent` is
counted and acted on and `unknown` is only waited on.

An environment naming its own commit has nothing to say no _about_: either it answered or it did
not, and whether a landing is in it is a question for the clone. That is why the probe is not asked
"do you have this commit" with an exit code for an answer — `cmd.exe` exits `1` for a command it
cannot find, so on Windows a code alone cannot tell a typo'd probe from a commit that has not
shipped.

### What counts as a landing

**A landing is a merge onto the integration branch, not a merge.** When a plan stacks its parts —
part 2's pull request based on part 1's branch — the stacked pull request's squash commit lands on
part 1's _topic branch_, and part 1's own merge later carries all of it down to the integration
branch in one squash. The stacked merge commit therefore sits on a branch that is deleted, is an
ancestor of nothing, and can never be found in any environment.

Recorded as a landing it is a permanent `absent` in the goal's denominator, and that is the quietest
failure this subsystem has: the goal reads `partial landed:1 total:3` in every environment for ever,
`newArrivals` never writes an arrival because it only ever reads `reached`, and every gate the
arrival opens — the validation checks, the close-out — is held with nothing red anywhere.

Two cuts, because neither is enough alone:

- **`baseBranch`.** `unrecordedLandings` skips a merged pull request whose `baseBranch` is defined,
  is not `defaultBranch`, and is **stacked** — `carrierOf`, the test `carriedLandings` uses, finds the pull request that heads
  its base or the `pr:<n>` `baseRef` on its graph node; `unattributedMerges` skips a graph node with a `baseRef`, which
  the work graph fills with `pr:<n>` for exactly this shape. That is the cheap cut and it needs no
  clone, but it answers only about pull requests the harness saw while they were open.
- **The clone.** `baseBranch` is absent on a pull request first seen after it merged, and a stacked
  node whose base was never observed has no `baseRef` either. So the desk reconciles: for every
  landing it has not yet placed **as `yes`** it asks `git.contains(shas, [defaultBranch])`, and reads
  the [three-valued](#the-three-verdicts) answer as it is read everywhere else — `true` is on the
  integration branch, `null` is the clone unable to say and is asked again next pulse, and `false`
  is a commit the clone holds that the integration branch does not reach: it never landed on its own.

**A merge onto a branch no pull request heads is recorded, placed `no`.** A fix cherry-picked onto a
release branch is a second merged pull request for the same goal, its base neither the integration
branch nor any pull request's branch. Skipped like a stacked squash, it would have no landing row —
but its graph node has no `baseRef` either, so `unattributedMerges` would count it into `total` and
the goal would read `partial` (`1 of 2`) in every environment for good, with the reconcile never
seeing it to drop it. So `unrecordedLandings` writes it at `on_integration = no` from the start: out
of `total`, never probed, and on the goal's rows as `unplaced` — a merge not on the integration
branch rather than work owed. It is re-asked with every other `no` inside the per-pulse cap, after
the unasked rows; `carriedLandings` finds no carrier for it, since no pull request heads its base.
The same holds where a pull request **does** head the release branch but is no goal's work — a
`release/1.x → main` release pull request. `carrierOf` finds it, but it never gets a landing of its own
for `carriedLandings` to carry the cherry-pick onto, so `carrierOf` names a pull request heading the base
as a carrier only when it is goal work (in the work graph's PR index, or attributable to an issue);
anything else is recorded at `no` as above.
Not hiding it from the count by carrying the base branch on the node is deliberate: a denominator
that quietly shrank is a number nobody can account for.

**Only `yes` is terminal; `no` is provisional and is re-asked until it answers `yes`.** The
integration ref the reconciler reads is `origin/<defaultBranch>` in a clone that
[never fetches](#asking-the-clone) on this path, and LubbDubb's worktrees share the target repo's
object store — so between a merge and the next `git fetch` the merge commit is **present locally and
not yet reachable from `origin/<defaultBranch>`**, which is the one shape where `contains` returns a
confident `false` where the honest answer was `null`. Every other reader of the column treats `false`
as settled: `reconcile` would not revisit it, `due()` skips it, and `goalReach` drops it from the
goal's landings. So a `false` written inside that window is a **one-way door** — the goal's work is
never probed for again, `newArrivals` never sees `reached`, and every gate the arrival opens is held
for good with nothing red.

So the `no` is provisional, and that needs no migration: the reconciler's pending
set is every landing not placed `yes`, `markLandingIntegration` is a plain `UPDATE` keyed on
`pr_number`, so a row written wrong corrects itself on the next pulse the clone can see the commit,
`due()` starts probing it and `recordArrivals` recomputes. Landings never asked are placed **before**
the re-asks in the pending set, so a new merge is never starved out of the per-pulse cap by a
deployment's accumulated stack merges. Re-asking costs nothing per landing: `contains` is two `git`
invocations for the whole batch, whatever its size.

**The verdict is marked, never deleted.** `goal_landings` is keyed on `pr_number` and `landedPrs()`
is what stops the sweep re-adding a row, so a delete would flap on every pulse. It is an additive
`on_integration` column, and a null means _not yet asked_ rather than _no_ — which is why it needs no
backfill: an unasked row is asked on the next pulse. A landing standing
at `no` is dropped from the goal's `total`, is not probed for in any environment, and is counted on
the row as `unplaced` so the cockpit can say what the fraction is missing rather than draw a number
nobody can account for — all of it for as long as the clone keeps saying `no`, and none of it for
longer.

A consequence, deliberately: a goal whose work all merges onto a long-lived feature branch reads `absent` with `total: 0` until that branch's own pull request merges. That is a fraction
of nothing rather than a permanent false `partial`, and the second is the reading that holds gates.

Dropped from the count is not dropped from the record: the stacked pull request is recorded again on
the commit that carried it down → [A stacked pull request rides its carrier](#a-stacked-pull-request-rides-its-carrier).

### A stacked pull request rides its carrier

Dropping the stacked squash from the denominator stops it holding the goal short, but on its own it
leaves the stacked pull request with **no landing at all**: its part reads `pending` in every
environment for ever, and a goal whose only merge was stacked onto another goal's branch has nothing
to count, so it never gets a row and never arrives. Its work did ship — inside the squash of the pull
request it merged into.

So `carriedLandings` (`src/environments/landings.ts`) records the stacked pull request as a landing
whose `sha` is its **carrier's**: the merge commit of the pull request whose head branch it merged
into, followed down the stack until a rung that landed on the integration branch. The carrier is found
from the world (the pull request whose `branch` is this one's `baseBranch`) and, when the closed
window has forgotten both, from the work graph's `baseRef`, which persists. It runs on the desk
**after** `reconcile`, and takes the carrier's `on_integration` and `merged_at` with the commit, since it
is the same commit and that merge is when the stacked work reached the integration branch. A carrier
the clone places off the integration branch carries nothing.

- **Nothing to carry yet is not a landing.** A stacked merge whose carrier has not landed is skipped
  and asked about again next pulse; the graph keeps the edge after the closed window lets it go.
- **A row already written as its own squash is re-pointed** — `on_integration` is `no` there, so the
  desk rewrites `sha` to the carrier's (`carryLanding`) and the next pulse probes it. This is the
  only path that moves a landing's `sha`.
- **A merge after the carrier merged is not carried.** When the world still holds both closing times
  and the stacked pull request merged later, the carrier's squash had already gone; it is left out
  rather than credited with work the environment cannot hold.

Two landings sharing one `sha` is the correct shape here: each part gets its own row in the
[reach matrix](#every-part-every-environment), with the same verdicts as the rung that carried it.
App-error linking reads the same rows and so sees both goals in one deploy with one diff, which it
reports as a tie rather than choosing ([app-errors](app-errors.md#frames-against-diffs)).

### When a held goal is going nowhere

`src/environments/stuck.ts`. A goal that is **delivered**, unshortfalled, holds an open `validate` or
`close_out` gate, and has a landing an environment has read `absent` for more than six probe
intervals is stuck by definition — either the work never went anywhere or something in front of it
did not run, and both are a person's to answer. It goes through `errors.record` and rides in
`attention_read` as a `heldGoals` row, because a held validation check is work waiting on somebody.
How long a landing has read `absent` is measured from the reading's `status_since`, not from when it
was last probed ([releases](releases.md#a-readings-status-since)).

It catches a landing that never left the clone's topic branches and a genuinely skipped deployment
alike. Deliberately **not** a Needs-you rail row, for the reason the hold itself is not one:
every delivered goal is held for as long as a deploy takes, and a rail carrying all of them buries
the asks somebody can answer.

The desk holds which pairs it has already reported **in memory** rather than in a table, so a restart
says each one once more. That is the cheap end of the trade on purpose: a row per report is a log,
and a repeated line in the error feed after a restart is a great deal quieter than silence.

**Not implemented, and worth doing:** an environment whose head is _newer_ than the merge makes
`absent` mean broken rather than pending, which would sharpen this from a timeout into a fact. The
probe reports a commit, so the comparison is available; nothing does it yet.

## Is the environment well?

`src/environments/health.ts`, `healthProber.ts`. A second command, `health`, and a second question:
not _where_ this environment is, but whether it is **up** right now.

Beside reach rather than folded into it, because the two have different right answers at the same
moment. A testUk holding every commit a goal owns while its search index is down is `reached`, and it
is `unhealthy`; folded, the loudest half of the pair is the one nobody can see. They are also on
different clocks — reach is asked only while some landing is unconfirmed, so an established fleet
spawns nothing, while health is worth asking on a fleet that has shipped nothing all week.

**Off unless an environment declares it.** An environment with no `health` is not asked, gets no row,
and draws nothing — the rule the whole subsystem is built to, for the reason the card is absent
entirely on a deployment with no environments at all.

### The output contract, which is all the schema the harness has

The command prints one JSON object and the harness reads four fields out of it:

```jsonc
{ "state": "Healthy" }

{ "state": "NotHealthy", "tier": "Orange", "reasons": ["Pipeline failing"] }

{ "state": "NotHealthy", "tier": "Red", "reasons": ["Pipeline failing", "Solr down"] }
```

The harness knows nothing about pipelines, Solr, pods or dashboards, exactly as it knows nothing
about Kusto ([post-merge](post-merge.md#the-post-deploy-watch)). It imposes a shape and reads nothing else.

- **`state`** is `Healthy`, `NotHealthy` or `Unknown`. The vocabulary is deliberately generous on the
  way in and closed on the way out: `Healthy`, `healthy` and `HEALTHY` are one word, `NotHealthy`,
  `not-healthy` and `unhealthy` are another, because this contract is a script somebody writes once
  from an example — but what comes out is one of three values the cockpit can draw and the store can
  key on.
- **`tier`** is `Red` or `Orange`, and says how bad an unhealthy one is. A **closed** set, because the
  tier is what decides how loudly the reading is drawn: a tier the cockpit cannot rank would be drawn
  at some tone nobody asked for, so an unrecognised one is refused and says so on the glass, where the
  person who wrote the script will read it. A **missing** tier is not refused — the state is the
  signal and the tier is the detail — and an untiered `NotHealthy` is drawn at the loudest tone there
  is, since an unstated severity is not a reason to draw an outage quietly. A `tier` on a **healthy**
  report is refused: the two halves disagree about the only thing the reading is for.
- **`reasons`** are the check's own sentences, drawn verbatim and never parsed. Bounded at twelve of
  200 characters, because a row is a reading and not a log.
- Anything else in the object is ignored.

**The state is three-valued for `EnvironmentReachStatus`'s reason**, and it is the sharp edge of this
half. A check that could not answer — the binary is missing, the credential expired, it timed out —
must be readable as neither of the other two. Read as `healthy`, an environment nobody is watching
reports that it is fine; read as `unhealthy`, a broken credential is a page in the night. So every
unreadable answer lands on `unknown` with an account of why: no output, output that is not JSON, a
state nobody declared, a `reasons` that is not a list.

**The report is read from stdout whatever the exit code**, and that is the one place this differs from
`at` and from `observe`. A health script that says `NotHealthy` and exits 1 is the shape half the
world already writes — `set -e`, a `curl -f`, a pipeline task's own convention — and refusing it would
turn every real outage into `unknown` on exactly the deployments whose script works. The exit code is
consulted only when stdout said nothing readable, and then it is the better account of the silence:
`exited 127: command not found` rather than "did not answer with JSON". A check that declared
`Unknown` itself keeps its own reasons, because it answered — what it answered was that it could not
tell.

A check is killed after 30 seconds and the kill answers nothing, as everywhere else here.

### What is stored, and for how long

One row per environment in `environment_health`, replaced on every reading: health is a **status**, not
a history, and a table growing a row per environment per interval would be a log nothing reads.

What survives the replace is `changed_at` — when the environment last became what it is now — because
"red" and "red since Tuesday" are different sentences and the second is the one an operator acts on.
It is moved by a change of **state or tier** and not by a change of **reasons**: a check whose list
shifts while an outage runs is the same outage, and a clock restarting under it every interval would
report a fresh one forever.

A reading is not re-asked inside `environmentHealthIntervalMs` (default 5 minutes), which is its own
key rather than `environmentProbeIntervalMs` because the costs differ in kind: a probe is asked only
while something is unconfirmed, and this is asked on every declaring environment whether or not
anything has shipped. That number _is_ the standing cost of the feature, and it is also how stale the
worst reading on the glass may be while somebody is looking at it.

**Nothing reads what this pass writes.** It opens no gate, holds no obligation, files no bench row and
reaches no prompt — a health reading is drawn, and that is all it does. That is why the pass's
position in the desk is a preference rather than an invariant, and why the desk says so in the file:
the orderings either side of it are real, and a later reordering of this one must not be read as
breaking one.

### Health in the cockpit

**One row in [the bar's menu](cockpit.md#the-bars-menu), `Env`**, reading the worst reading as a count
and a word — `1 red`, `2 not well`, `1 no answer`, `4 well` — tinted red or amber while something out
there is not well, and muted while everything is. A tint lights the menu's dot, so an outage shows
without opening anything. It opens the **Environments panel**: one row per environment that declares a
check, with the word, how long it has been that word, when it was last read, and the check's own reasons
behind the row's marker. There is no Environments card on the overview.

The bar once also carried an **Env** chip beside the fleet cap, drawn only during an outage; it went with
the bar's tidy ([cockpit](cockpit.md#the-top-bar-and-the-panels)). The menu's dot is the glance it gave.

**The menu row is absent, not zeroed, where no environment declares a check**: a row reading `0 well` on a deployment that configured none announces a
feature as broken. The panel is still reachable by URL there, and says so in words rather than drawing
an empty box.

The ranking, the wording and the tones are [cockpit](cockpit.md#the-environments-gauge).

Nothing here re-decides anything: the word is the check's own tier, and `unknown` draws as its own
reading rather than folded into either of the two that mean something. The tones are ones the cockpit
already defines, so a theme switch needs no new token — `unknown` takes the same amber as `orange` and
is told apart by the word beside it, which is the honest pairing: a check that could not answer is a
thing to look at, and drawing it green or red would be claiming an answer it did not give.

### Being told

The menu row is where the reading is read; it is not a way to be told. It and the notification below are
both **volume rather than meaning** — nothing here opens a gate, files a bench row or reaches a prompt,
which is still the whole of what health does.

**An `environments` notification category**, beside Needs you, Errors and Agent finished
([cockpit](cockpit.md#notifications)). It fires on a change of **state or tier** between two readings the
cockpit holds both of — which is `changed_at`'s own rule read forwards, and it is the rule that makes
this channel survivable: a check whose reason list shifts under one tier is the same episode still
running, and firing on it would be a notification every `environmentHealthIntervalMs` for as long as the
outage lasts. Three things follow from it, each of which is the feature failing quietly if it is dropped:

- **The all-clear is a notification too.** A channel that announces outages and never their end leaves
  somebody checking the cockpit to find out, which is what being notified was meant to replace. It
  carries how long the episode ran, measured between the two readings' `changedAt` rather than against
  the clock, so it says the same thing however late the cockpit noticed.
- **An `unknown` gets its own sentence** — _"liveEu did not answer"_, with the harness's account of why.
  Told as an outage, an expired credential is a page in the night about a credential, which is the
  failure the three-valued state exists to prevent; told as nothing, an environment nobody is watching
  reports that it is fine.
- **An environment the previous snapshot had no reading for announces nothing.** A first reading is not
  an event: a newly configured environment — or a snapshot that arrived without the list at all — would
  otherwise announce itself on the pulse the cockpit first saw it, healthy and unhealthy alike. It is
  `notifiableChanges`' seeding rule applied per environment.

The decision is pure and lives with the other three categories in `web/src/cockpit/notify.ts`;
`test/notify.test.ts` is where what fires is read.

### What health does not see

- **Whether the environment being ill is anything to do with the harness's work.** A red testUk and a
  goal that has just arrived in it are two readings on one page, and nothing here relates them. That
  question is [post-merge](post-merge.md#the-post-deploy-watch), which asks a goal's own declared checks.
- **A history.** The menu row is the current reading and `changed_at` is as far back as it goes; there is
  no chart of last week's outages, and the reason is the one above — this is a status.
- **An environment's health while nothing else is configured.** `environments` is still the off
  switch for the whole subsystem: `health` alone on an entry with no `at` is not a configuration the
  policy allows, because `at` is what an environment _is_ here.

## Configuring an environment

```jsonc
{
  "environments": [
    {
      "name": "testUk",
      "at": "az pipelines runs list --pipeline-ids 42 --status completed --result succeeded --top 1 --query '[0].sourceVersion' -o tsv",
      "health": "./scripts/health.sh",
      "arrival": { "opens": ["validate", "close_out"], "comment": true },
    },
    { "name": "hallway", "at": "./scripts/deployed-sha.sh hallway", "arrival": { "workItemState": "Worthy" } },
    { "name": "liveUk", "at": "./scripts/deployed-sha.sh uk", "group": "prod", "arrival": { "comment": true } },
    { "name": "liveEu", "at": "./scripts/deployed-sha.sh eu", "group": "prod", "arrival": { "comment": true } },
    { "name": "liveUs", "at": "./scripts/deployed-sha.sh us", "group": "prod", "arrival": { "comment": true } },
  ],
  "environmentProbeIntervalMs": 300000,
  "environmentHealthIntervalMs": 300000,
}
```

**Arrival is deployment, not exposure.** `at` says a commit is deployed; on an environment that rolls a
build out to tenants in stages, most traffic may still run the previous one for days. Reach and arrival
stay deployment facts — the gates an arrival opens are about the build being there — and exposure is a
question only the [post-deploy watch](post-merge.md#exposure) asks, through an optional
`watch.exposure` probe that is passed the goal's landed commits. `at` still takes no parameter.

`environments` is `fileOnly` in `CONFIG_FIELDS`, for `whitelistedApprovals`' reason: each entry is a
shell command the harness runs on a schedule, which is a thing to write deliberately in a file rather
than to fill in beside twenty other rows. No agent can write it — nothing in `src/mcp/` touches
config.

`validateEnvironments` (`src/environments/policy.ts`) refuses a list that cannot mean what it says,
because each failure is otherwise silent in the same direction:

- a **nameless** entry stores its readings under `""`;
- a **duplicate** name has two commands writing over one key;
- an **empty** `at` names no commit, which leaves every goal unanswered forever;
- a **`command`** key, which is the previous shape and asked a different question. Named rather than
  ignored: loading it silently is an environment that never answers anything;
- an empty **`health`**, which answers nothing — an environment whose health row reads `unknown`
  forever looks exactly like one whose credentials expired, and left out entirely is the honest way to
  say the question is not asked here;
- an `arrival` that **opens nothing, says nothing and moves nothing**, or one naming an obligation the
  harness does not file. An `"opens": []` reads as a gate and gates nothing, which is the shape most
  likely to be written by somebody who meant one and left it for later;
- an empty **`arrival.workItemState`**, which names no column. A blank state word would be written to
  the tracker and refused there, one arrival at a time, on the deployment that meant a real one;
- an **`errors`** block whose `list` is empty or carries no `{since}`
  — → [app-errors](app-errors.md#configuring-an-environment);
- a **`group`** named after an environment, or one whose members disagree about `arrival`
  — → [Groups](#groups).

`name` is the display label _and_ the key every reading and arrival is stored against, so renaming an
environment discards what was known about it rather than migrating it. What re-learning it does is
probe the deployment's whole history back — every landing is due again under the new name, and every
verdict is written down again. What re-learning it does **not** do is announce any of it: the readings
are new, but the deploys they confirm are not, and that distinction is the announce guard's whole
subject (below).

Adding an environment to a deployment that has been running is the same event by a different route,
which is why it has the same answer.

`environmentProbeIntervalMs` (default 5 minutes) is how long an unconfirmed landing rests before its
environment is asked where it is again. It is also the precision of every "arrived at" the cockpit
shows, which is why it is not larger: an interval nobody would call fresh makes a timestamp nobody
should quote.

## Groups

`src/environments/groups.ts`. Three regions of production are three commands and **one place**.
`group` says so:

```jsonc
{ "name": "liveEu", "at": "./scripts/deployed-sha.sh eu", "group": "prod", "arrival": { "comment": true } }
```

Everything that asks _where_ an environment is stays per environment — the probe, the reading, the
health check, the watch, the validation sheet. What a group changes is everything that asks whether
the work has **got there**, because that is the question an operator asks about production and not
about `liveEu`.

A **band** is the unit those readers work in: a declared group, or an environment that declared none
standing for itself. One shape rather than two, so the grouped case is not a second code path only
some surfaces learned.

**The laggard governs, and that is the whole of the semantics.** It is the rule the probe already
uses for an `at` that prints several commits — the landing is in the environment only when it is in
every service named — read one level up. A band holds a goal's work when every environment in it
does, so:

- a band's gate **opens on the whole band**. `openedGoals` is an AND inside a band and still an OR
  across them: two bands that each declare `opens` are two independent ways in, exactly as two
  environments were before groups existed. → [`opens`](#opens)
- a band is **said once** on the ticket, by the environment whose arrival completed it, naming the
  group. The others are stamped `announced_at` saying nothing. Three comments reading "this has
  reached liveEu / liveUs / liveEu" is the thing an operator wanted one line for.
- a band rolls up its members' reach into a `GoalGroupReach`, computed on the **server** off the same
  rows the per-environment card draws — `reached` only when every member is, `partial` when some are,
  `unknown` when none is and one could not say. A cockpit that worked the roll-up out for itself
  would be a second opinion drawn beside the readings it describes.

**An arrival is still recorded per environment.** `goal_arrivals` keeps its `(goal, environment)`
key, and a group is read off those rows rather than stored beside them: membership is configuration,
and a band written into the table is a band that cannot be changed without a migration. Regrouping
environments therefore costs nothing — nothing is re-probed and nothing is re-announced, because
every reading and every arrival is still filed under the name that produced it.

### What validation refuses

Two shapes are refused by `validateEnvironments`, because both are the feature failing in the
direction nothing goes red:

- **a `group` named after an environment.** A band is drawn and gated under its name, so the two
  would be one row standing for two different things.
- **members that disagree about `arrival`.** A group is one place; one member opening a gate the
  others do not is the gate opening on part of it — which is exactly the reading a group was
  declared to stop, now written down as configuration that looks deliberate.

### Groups in the cockpit

The Environments card on a goal page draws the band row above its members, indented under it: the
group's roll-up, what arriving there opens, and the names it is made of. The card's folded count is
in **places**, not in commands — `1/2 reached` on a deployment with a group of three and a staging,
not `1/4`. The Feature board draws one reach column per band for the same reason.

The health panel does not roll up: a group's members can be well and unwell at the same moment, and
health has no AND to take. Each reading keeps its own row, named `prod · liveEu`, and the top bar's
chip counts readings as it always did. → [Health in the cockpit](#health-in-the-cockpit)

**A group is not a validation target.** A sheet, a watch window and a state query are all assembled
against one environment, because each of them drives something — a browser, a query, a tenant — that
belongs to one deployment. Three regions are three sheets, and folding them would be claiming a run
answered about a place it never reached. → [remote-validation](remote-validation.md)

## What an arrival means

An **arrival** is one goal's _whole_ work confirmed in one environment, the first time it was —
`goal_arrivals`, one row per `(goal, environment)`.

A row rather than a fold, because an arrival is a **moment and reach is a status**. `goalReach` can
say a goal is in testUk on every pulse from now until the heat death; only a row can say it has just
got there, which is what keeps the ticket to one comment rather than one every five minutes, and what
lets the signal read as something that happened.

`arrival` on an environment declares what its arrival does. Every field is optional and an `arrival`
declaring none of them is refused.

Two things happen on an arrival whatever `arrival` says, because they are declared elsewhere: a watch
window opens where the environment declares an `observe` and the goal declares a check
([post-merge](post-merge.md#opening)), and a **remote validation sheet** is assembled where the
environment declares a `validate` block ([remote-validation](remote-validation.md#when-a-sheet-is-assembled-and-what-runs-without-asking)).
Both ride the same freshness guard as the announce pass and stamp the arrival either way — the sheet
on `goal_arrivals.sheeted_at` — because without it the first pulse after either ships works through
every arrival the table has ever held.

### `opens`

The obligations a delivered goal owes a person are filed on the delivery
([jobs-and-tickets](jobs-and-tickets.md), [validation](validation.md)): a `validate` row for the checks, and a
`close_out` row for the ticket. `opens` moves that moment to the arrival.

```jsonc
{ "name": "testUk", "at": "…", "arrival": { "opens": ["validate", "close_out"] } }
```

The delivery is when a check becomes _meaningful_; it is not yet when one becomes **runnable**. A
check against a build nobody can open is a row asking for work that cannot be done, which is the
failure the bench exists to end — and a close asked for before anybody could look at the thing is a
decision made on nothing.

Three rules hold it together:

- **Delivery is still required.** A gate adds a condition; it does not replace one. A goal the
  assessor sent back files neither row, gate or no gate.
- **Any band that opens it.** Declared on two bands, the gate is satisfied by whichever the goal
  reaches first — two acceptance environments are two entries, not a ranking. Inside a band it is an
  AND: a gate declared on a group opens when every environment in the group holds the work, and the
  members must agree about `arrival` for the question to have one answer. → [Groups](#groups)
- **Nothing declared, nothing changes.** With no environment naming a gate, `openedGoals` returns
  **null** rather than an empty set, and the desks file on the delivery. The distinction is
  load-bearing: an empty set would withhold every bench row on every deployment on earth, and would
  look identical to the feature working.

A gate holds only the **filing** of a row. Everything that settles one still runs, so a ticket closed
by hand while a goal is held still discharges a close-out filed before the gate was configured.

A second, later hold exists on the same two obligations and is **off**: `watch.holds`, which withholds
a row until the environment's post-deploy watch on that goal has settled rather than until the goal
arrives. It reads the same way — nullable, satisfied by whichever declaring environment gets there
first, cleared by an operator's release, holding the filing and never the settling — and it is off for
the reason this hold is kept off the Needs-you rail: a 48-hour hold on every delivered goal would put
every goal on the bench in a state nobody can act on. What a watch does by default is put what it is
reporting into the close-out's own detail.
→ [post-merge](post-merge.md#it-holds-nothing-unless-asked)

### `comment`

`{ "comment": true }` puts one line on the goal's ticket when its whole work arrives — through
`ActionSink.upsertIssueComment`, mechanical bookkeeping in `setWorkItemState`'s sense and deliberately
not auto-send gated: nothing is deciding _whether_ the work arrived.

**One comment per arrival, not one living comment edited in place.** The appraisal's comment is a standing
state and is edited ([issue-pickup](issue-pickup.md)); this is a thing that happened at a time. Four short
comments are the timeline a reader wants from "where did this get to", and an edited comment would
silently rewrite the record of the last environment each time.

### `workItemState`

```jsonc
{ "name": "hallway", "at": "…", "arrival": { "workItemState": "Worthy" } }
```

The state the goal's work item is moved to when it arrives here — the last hop of the walk the three
pickup keys start ([configuration](configuration.md#the-in-progress-state)): `Ready → Doing → In Review` under
the dispatcher's rules, then `→ Worthy` under this one, when the work is actually somewhere a person
can look at it. Without it the board's last honest column is "In Review", which stops moving the
moment the pull request merges and says nothing about whether the thing shipped.

It is the arrival's business rather than a dispatcher rule's because the dispatcher does not read
arrivals: the fact is written here, once, by the desk that recorded it, on the same guard and the same
stamp as the comment (below). One environment's arrival is one state move — two environments naming
the same state is idempotent from the tracker's side, and two naming different ones move the item
only **forward**: the operator's list is the order the work travels in, so an arrival on an
environment declared _before_ one the goal has already reached writes no state (`announceableArrivals`
reads the furthest band each goal holds). Reading staging after production would otherwise drag the
item back from "Live" to "In Test". The same holds for an item the world already reports **closed**:
it is past every environment, and moving it would reopen it. The comment is still posted in both
cases; only the state move is withheld, and the arrival is stamped either way. The harness never
moves a work item backwards ([dispatch](dispatch.md#work-item-in-review--work-item-back-to-pickup--work-item-state)).

**A provider that cannot write states leaves the arrival unstamped**, the failure on the error log,
and the move retried on the next pulse — the same shape as a failed comment. GitHub issues carry no
`workItemState`, so naming one on a GitHub deployment is an error every pulse rather than a quiet
no-op: the key was written deliberately and the board it names is not moving.

No label is written for an arrival: it would be a second representation of a fact the harness
already holds and that the goal page already draws. The one exception is the release name, where
`arrival.tagRelease` is set ([releases](releases.md#tagging-a-work-item)).

### Announcing an arrival

Every unannounced arrival goes through the announce pass, and every one comes out stamped —
`announced_at`, whether or not there was anything to say. That stamp is the whole of how an
environment that grows `arrival.comment` next month announces its _next_ arrival rather than every one
already in the table.

An arrival on a **grouped** environment carries one further condition: nothing is said until every
environment in the band has arrived, and then it is said once, by the arrival that completed the
band, naming the group. → [Groups](#groups)

**An arrival is announced only if the harness watched it happen**: its confirming reading must be
within two probe intervals of now. Without that line the first pulse after an operator adds
`comment` to an environment that has been probing for a month posts on every ticket already in it. That is the backfill-on-boot failure a nullable column has
([store](store.md#when-a-null-means-something)), wearing a ticket thread, and it reads to the
team as the harness having lost its mind. Two intervals rather than one because a landing confirmed on
the previous pulse is still an arrival this harness saw, and a probe pass that ran long must not turn
that into silence.

**A fresh reading is not on its own enough, because a name can be fresher than what it is reading.**
Readings and arrivals are both keyed on the environment's name, so a name the harness has never used
before starts with no readings at all: every landing in the deployment's history is due, every probe
writes its verdict _now_, and every arrival is therefore "fresh" by the test above. That is the third
way into the harm the guard exists to prevent — a rename, or an environment added to a deployment with history, comments on every ticket it has ever shipped, 200 a
pulse until it has worked through them. Nothing errors, no verdict is wrong, and the harness's own
state is left correct; the failure lands entirely on other people's ticket threads, where each comment
is deliberately a new one rather than an edit and so cannot be taken back.

So a fresh reading is announced when **either** of two further things holds:

- the **name** was already asking before the announce window opened — this reading is one of a series
  rather than the first of them; or
- the **work** landed inside that window — there is no history for a new name to have mistaken this
  for.

Either alone is wrong in one direction, which is why it is both. The name test alone silences a
brand-new deployment's first genuine arrival, which is the feature's whole first impression. The
landing test alone silences a slow deploy — a release train, an environment somebody promotes to on
Thursdays — where the merge is days older than the arrival and the harness watched every pulse of the
wait.

What falls out is the behaviour switching `comment` on has: a name with no history catches the
deployment's past up **silently**, stamping as it goes, and speaks for the next goal that
arrives after it.

The guard is the announce pass's, not the comment's: an `arrival.workItemState` rides the same two
tests, so adding one to an environment that has been probing for a month moves the next goal to arrive
rather than re-filing every ticket the deployment has ever shipped.

The stamp goes down **after** both writes, so a failed comment or a refused state move leaves the
arrival for the next pulse rather than marking it said.

### Lifting the hold

A gate needs an escape, because some goals are never going to reach an environment at all: a docs
change, a config change, work whose deployment nothing here can see. Without one they would sit
delivered with an empty bench for good, which is the harness _losing_ an obligation rather than
holding it.

`POST /api/issues/:number/environment-gate` writes an `environment_gate_releases` row, and it lifts
**every** gate on that goal at once — the case it exists for is work that does not ship, not work that
ships to three environments out of four. Cleared by deleting the row, so "not released" keeps exactly
one representation (`clearIssueConclusion`'s reason).

**The note is required**, unlike every other operator verdict's summary. The others record a
judgement about the work; this one records a decision to stop waiting for evidence, on a goal that
will then read as closed-out with nothing on the glass to say no environment ever confirmed it. The
row is the only account of why, and `GateReleaseBody` refuses a release without one.

## The bench asks for one thing at a time

The two obligations are **sequenced**, gate or no gate: the `close_out` row is not filed while the
goal's `validate` row is still open.

Filed together, the bench would say "run these checks" and "close this ticket" in the same breath, and the second is an invitation to skip the first: whoever is looking has
the close in front of them and no reason to believe the order matters.

### The close waits on a live ask, not an unanswered record

`DeliveryCloseOutDesk` holds the close-out on a check set only while a `validation_plan` proposal for
the goal is still **pending** — a card actually on the bench — in addition to the hold for an open
`validate` human task. The `validate` row is only filed once the set is released
([validation](validation.md#the-check-set-is-proposed-before-it-is-work)), so without this the bench
would show the checks proposal and the close-out together; accepting files the `validate` row on the
same pulse, which takes over the hold.

A record that is merely unanswered — authored and unreleased, or sent back for rewriting — with no live
proposal holds nothing. The rules that put a check-set card on the bench run only when
`validation.checkSets` is on (off by default) and only when a goal's supervisor picks them, and the
planner rule has no escalate at its attempt cap, so such a record can sit unanswered for ever with
nothing on the bench to explain why; holding the close on it would withhold the close-out with it. A
goal whose origin is not a plain root origin holds nothing from this arm. The trade-off accepted: a
sent-back set with nobody asking about it does not strand the close, even though nobody has answered
it either — `closeOutDetail` carries the check set's state on the row, so this is not a silent loss of
visibility.

### What else holds the close

A validation page waiting for its OK holds the `validate` row open the same way, so the close waits on
it too ([validation](validation.md#saying-so-on-the-bench), [remote-validation](remote-validation.md#the-ok)).

It is read off the **bench**, not off the verdict. A `flagged` verdict would hold the close for good
on a goal with one failing check, and the operator's way of saying "I am done with this" is the row,
not the checks: skipping what they will not run, which settles it, or settling it from a conversation
([cockpit](cockpit.md#an-ask-that-settles-itself-offers-a-conversation-not-a-dismissal)). The close-out's detail still carries what validation is
outstanding ([validation](validation.md)), so a row settled early is closed in front of the count rather
than past it.

### The order in the pulse

`DeliveryCloseOutDesk` files no `outcome` row. The kind stays in `HumanTaskKind` because rows of it
exist on deployed databases; opening the store **declines** every one still open
(`declineRetiredOutcomeRows`, [store](store.md)), never marks it done, because declining is what records
the question as unanswered rather than as an answer.

This is why `ValidationReadyDesk` runs **above** `DeliveryCloseOutDesk` in the pulse. Below it, the
close-out would read a bench the validate row had not been filed onto yet and ask for the close on the
very pulse the delivery landed — the two rows arriving together, which is the thing the sequence
exists to stop.

**Clearing the delivery retracts the `close_out` row, and re-delivering brings it back**, on the
validate row's rule and through the same mechanism: the retraction wears the `DESK_SETTLED` marker
([jobs-and-tickets](jobs-and-tickets.md#the-seven-arms-that-file-one)) and the pass reopens the row it recognises.
The reopen waits on the same holds as a first filing — environment opened, no validation ahead, watch
cleared — and while one applies the row stays declined, with nothing filed beside it; it reopens on the
first pulse the holds clear. Without the second half the retraction is permanent, and a missing `close_out` row is the one absence
that looks exactly like a goal that was never delivered — worse here than on the validate side, since
this is the row that says the goal is finished. An operator's own answer on the row still stands
forever.

## The desk

`src/environments/environmentDesk.ts`, run from the pulse beside the other bookkeeping and not in the
dispatcher — it staffs nothing, decides no dispatch, and no rule reads what it writes.

Eight passes: attribute the merges nothing has attributed yet, ask each environment whether it is well
([above](#is-the-environment-well)), place the landings the clone has not placed yet
([above](#what-counts-as-a-landing)), ask each environment where it is, record the goals that have just
arrived, report the delivered goals held behind an environment that is going nowhere
([above](#when-a-held-goal-is-going-nowhere)), say so on their tickets, and run the post-deploy
watch's own window pass ([post-merge](post-merge.md#the-window)).

The probe pass also records each environment's [head](#the-head). The app-error read
([app-errors](app-errors.md#the-desk)) is **not** a pass here: it is its own pulse entry, `appErrors`,
directly below this desk, so the head it holds a reading against is the one this pulse recorded.

The placing pass runs **above** the probe, because a landing it marks as not on the integration branch
is one the probe must not ask about: asked, it writes an `absent` that nothing can ever turn into a
`reached`, which is the reading this whole section exists to stop.

The fifth is **held here rather than run beside this desk**, and its position is the invariant rather
than a preference: a watch window opens on an arrival the third pass records, so above that pass it
would read arrivals that have not been written yet and the whole feature would be one pulse late
forever, with nothing red. Making the order a line in this file is what stops a reordering elsewhere
being silent.

`RemoteValidationDesk` ([remote-validation](remote-validation.md#the-desk)) is on the same rule from the other
side: it is **not** a pass on this desk, because it is not a lens — it feeds a dispatch rule through
the store — but it runs immediately **below** this whole desk and above `ValidationReadyDesk`, for
that fifth pass's reason and for one more. Below `ValidationReadyDesk` the bench row would state the
previous pulse's sheet, so the sentence an operator reads at the moment they decide to press would be
the one from before the readings landed.

The attribution pass runs unconditionally; the other five return immediately with no environments
configured. That split is not tidiness: a merge SHA is only on offer while its pull request is inside
`closedPrWindowMs`, so a deployment that configures its first environment next month still wants this
month's landings on record when it does.

What is asked, and what is not:

- **A `reached` verdict is never re-asked.** That is what makes the steady state cost nothing: an
  established deployment's landings are almost all confirmed everywhere, and the only live questions
  are this week's.
- An `absent` or `unknown` older than `environmentProbeIntervalMs` is asked again.
- **An environment with nothing pending is not asked where it is at all**, so a fleet whose work is
  confirmed everywhere spawns nothing — unless it declares `errors`, which asks for its
  [head](#the-head) once an `environmentProbeIntervalMs`.
- At most **200 landings per environment per pulse**. The bound is on the git half rather than on
  the probe: the spawn count is one per environment however many goals are in flight, and what is
  left to scale is the argument list the clone is handed. What the cap leaves out is asked on the next
  pulse, oldest landing first, so the queue drains in a fixed order and nothing starves.

A probe that could not answer writes `unknown` against **every** landing it was going to answer for,
rather than leaving them untouched: an environment that has gone dark is a thing the cockpit has to be
able to say, and silence there is indistinguishable from nobody having got round to it.

A pass that throws is recorded through `errors.record` and never fails the cycle.

## The lens

`src/environments/reach.ts`. `goalReach` folds a goal's landings and their readings into one row per
environment.

The fold itself is `rollUpReach`, and it is **exported rather than private** because the
[feature board](cockpit.md#the-feature-board) asks the same question one tier up: a Feature is to
its goals what a goal is to its landings, and `partial` is the interesting value in both places. One
implementation and not two, because the rule that matters — **`unknown` never folds to `absent`** — is
exactly the one a second copy would get wrong quietly. Nothing else about the feature board is this
subsystem's concern; it reads these rows and writes none.

`partial` is the reading the lens exists for. A goal is several pull requests, they land separately,
and a release cut between two of them puts half a feature in production. Folded to a boolean, that
reads as "shipped" — wrong in the expensive direction.

**The denominator is the goal's work, not its merges.** A plan is cut into parts up front and they
merge one at a time, so a fraction counting only what has landed is whole on the day the _first_ part
merges: the environment holding one of four parts read `reached`, the arrival was recorded, its
comment went out and its gates opened — on a quarter of the feature, with nothing red and nothing to
suggest the other three parts were ever coming. So `total` counts the parts the goal still owes a
merge as well, and each of them counts as **`absent`, never `unresolved`**: a part with no commit yet
is not a question the probe could have answered, and reading it as `unknown` would send an operator
looking at a probe that is working perfectly.

`partsOwed` decides what is still owed, and its three exclusions are each the difference between a
fraction that closes and one that never does:

- a **settled** part (merged or concluded) is done being owed — and a merged one is already in the
  count as its landing, so counting it twice would halve every planned goal's reading;
- a **retired** part was un-planned by an amendment and is not work any more; likewise every part of
  an **abandoned** plan, since the plan is the thing that claimed they were work;
- a part expected to produce anything **other than code** never merges anything. A report, a
  determination or a person's hand-check left in the denominator sits there for good: the goal reads
  `partial` in an environment holding every commit it has, its arrival is never recorded, its comment
  never posted and its gated `validate` and `close_out` rows never filed. That is a goal held off the
  bench for ever by a part with nothing to deploy, and it is silent — the card reads `3/4` and looks
  exactly like work waiting on a release. `expectedKind` null reads as `code`, as everywhere else.

It is a rule about the **denominator only**. The goal set is unchanged: a plan whose first part has
yet to merge is still dropped rather than drawn `0/4` on every environment from the day it was cut.

**`unknown` beats `absent`.** Nothing may report work as not-deployed on the strength of a probe that
could not answer, or a merge whose commit nobody caught. So:

| Counts                                                         | Status    |
| -------------------------------------------------------------- | --------- |
| nothing owed at all                                            | `absent`  |
| every landing confirmed, and nothing still owed a merge        | `reached` |
| some confirmed, some not                                       | `partial` |
| none confirmed, something unresolved                           | `unknown` |
| none confirmed, and everything owed is unmerged or answered no | `absent`  |

`total` counts the goal's landings the clone has **not** placed off the integration branch
([above](#what-counts-as-a-landing)) **plus** its merges the sweep could not attribute
(`unattributedMerges`) **plus** the plan parts it still owes a merge (`partsOwed`). The middle term is
read from the work graph rather than the world for the reason above: a world-only count would report
every goal fully accounted for the moment its merges aged out of the closed window.

`at` is the _newest_ reading among a fully-reached goal's landings — the moment the whole goal was
there, not the moment the first part of it arrived. It is also what an arrival is stamped with, and
what the announce pass reads to tell an arrival it watched from one it merely discovered.

Each row also carries `opens`, the gates the operator declared on that environment. It rides on the
row rather than being looked up beside it so that nothing drawing the hold holds a second copy of the
configuration to disagree with this one.

`allGoalReach` folds every goal worth a row, and is the one place that set is decided — shared by the
cockpit's panel and by the desk that records arrivals, because two folds of "which goals have been
anywhere" would be two answers to the question a ticket comment is posted off.

## In the cockpit

`buildEnvironmentReach` in `src/server/stateEnvironmentViews.ts` ships `CockpitState.environmentReach`: one
`GoalReachView` per goal that has landed something or has a merge nothing could attribute. The goal
set comes from the landings and the work graph, never from the world — a goal is at its most
interesting to this panel once its ticket has closed, which is precisely when the world stops listing
it.

### Every part, every environment

Beneath the environment rows the goal page draws the **reach matrix**: the goal's parts down, the
configured environments across, one cell per pair. Beneath, because the rows above it are scoped to
the one environment the pane is showing and the matrix is the unscoped picture — the question it
answers is _where is everything_, which is the one the rows deliberately cannot ask. The rows are `GoalReachView.landings` — one
`GoalLandingReach` per landing, carrying what each environment's probe said about it — folded against
the plan's parts by `buildGoalReachMatrix` (`web/src/view/goalReachMatrix.ts`).

**It exists because a goal is checked as a whole or not at all, and its parts are not.** `rollUpReach`
answers `reached` only when every landing the goal owes has been read as present, and `newArrivals`
skips everything else — so between the first part landing and the last there is no arrival, no sheet,
no watch and no gate. Through all of that the environment rows can say only _how many_ landings are
short. One part sitting in staging while three are unwritten is the ordinary shape of a multi-part
goal, and `2/5` does not say which two, nor that the two are not the problem. The matrix says which,
and the card says the rest in a sentence: _nothing can be checked yet_, and what is owed before the
first check can exist.

**The counts and the rows are read off the same two lists**, in `src/environments/reach.ts`, so a cell
and the fraction over it cannot disagree — the first rule of a tab's reading ([cockpit](cockpit.md#the-panes)),
one layer down.

A cell is five-valued, and the two additions to [the three verdicts](#the-three-verdicts) are both
things that must not fold into `absent`:

| Cell       | What it means                                                                               |
| ---------- | ------------------------------------------------------------------------------------------- |
| `reached`  | the probe found it                                                                          |
| `absent`   | the probe looked and the environment does not hold it                                       |
| `unknown`  | the probe could not say                                                                     |
| `pending`  | nobody asked — a part with no pull request, or a landing no probe has read yet              |
| `unplaced` | the clone places this landing on no integration branch ([above](#what-counts-as-a-landing)) |

**An `unplaced` row is an account, never a blocker.** `goalReach` filters `onIntegration !== false`
_before_ it builds `total`, so a stacked squash is dropped from the denominator rather than held in
it — that is the repair [above](#what-counts-as-a-landing), and a surface that reads the row as a dead
end announces a trap the harness has already stepped around. What the row is for is the same thing the
`N merges not on the integration branch` line is for: the work is real, its commits went somewhere
else, and a denominator that quietly shrank is a number nobody can account for.

**A merge no part claims gets a row too.** `unattributedMerges` counts it into `total`, so without one
it is a thing measured against the goal that appears nowhere on the goal's page. That includes a merge
counted that is no landing yet: the reach record ships those as `unattributed` (pull request numbers,
off `unattributedMergesByGoal`), and the matrix draws each as a row of `pending` cells, so `N owed`
always names the N.

The matrix is absent where no environment is configured, or where the goal has neither parts nor
landings — the same rule as the card below it.

The goal page draws an **Environments** card under the pull requests, one row per configured
environment, with the count on every row that is not whole: `0/3` and `2/3` are the difference
between work that has not started moving and work that is halfway there, and the word alone says
neither. Where the goal has landings the clone placed off the integration branch, the row says how
many — `1/3 · 2 merges not on the integration branch` — because a denominator that quietly shrank is
a number nobody can account for, and the merges are real work whose commits went somewhere else. Each row's sentence says **work**, not merges — the count includes a plan's unmerged parts,
so a row reading `some of this goal's merges are here` beside `1/4` would be a sentence disagreeing
with the number next to it. The tones are ones the cockpit already defines — `partial` takes the _attention_ tone rather
than a success one, because half a feature in production is the state most likely to want somebody.

Each row that opens something says so (`opens the validation checks and the close-out`), on the row
that would do the opening: an operator reading a held goal asks "waiting for what" exactly once, and
the answer is configuration they may not remember writing.

**A gate is also what puts the environment's name on a goal-page tab.** `arrival.opens` is read twice
and means one thing both times: here, as what this environment's arrival _does_, and by
`goalObligations` as which obligation this environment _carries_ — so the goal page's `validate` and
`close` tabs each name whichever environment declares that gate, and a `watch` block does the same for
the `watch` tab ([cockpit](cockpit.md#the-panes)). The obligations are the tabs and the environments are
where they are discharged, which is why a deployment that validates on test and watches production
gets that row without the cockpit having an opinion, and why two environments opening one gate put a
picker on that one tab rather than reshaping the row. What `opens` changes is therefore no longer only
when a gate lifts: it is also **where on the page** the work behind that gate is read, and an
environment whose `opens` is edited moves a tab's name with it.

The gate's own hold is drawn on `close` and nowhere else, whichever gate is held. The hold is the
operator's to release and the release control stands beside the environment rows, so sending them to
the gate's own tab would be sending them away from the control. The tab says `gate held` before it
says the delivery or the count, because what wants a person outranks how far the work got
([cockpit](cockpit.md#the-panes)).

**A hold is drawn, because nothing else would draw it.** `GoalReachView.gateHold` is non-null only for
a goal that is delivered and gated right now, and the card states it in a sentence with the release
control beside it. Without that line a delivered goal with an empty bench is indistinguishable from a
finished one, and the harness would be waiting where nobody could see it. It is deliberately **not** a
Needs-you row: with a gate on the first environment, every delivered goal is held for as long as a
deploy takes, and a rail carrying all of them would bury the asks somebody can actually answer.

**So a held goal gets a row _because_ it is held**, and that is the second arm of the goal-set rule —
one `GoalReachView` per goal that has landed something, has a merge nothing could attribute, **or is
held right now, or released from one**. Without the third clause the rule and the sentence above contradict each other on
exactly the goals that matter: a goal delivered with nothing merged has landed nothing to fold, so it
ships no row, and both the hold sentence and the release control live inside a card an empty list
stops drawing. Those are the goals the escape hatch was written for — a docs change, a config change,
work that shipped from another repository — so the control would be absent precisely where it is
needed, and the goal would sit delivered with both obligations withheld, reading as finished. The row
draws
`absent 0/0` on each configured environment, which is the honest fraction: nothing has landed, of
nothing. A **released** goal is kept for the same reason as a held one: the `Not waiting on an
environment` line and its note are drawn in that card too, so a release that dropped the row would
lift the gate and erase the only account of why. The arm widens **only** the cockpit's fold — `EnvironmentDesk` passes no `held` set, so
nothing about which arrivals are recorded or commented on moves — and it cannot bury anything, since a
hold is non-null only while a goal is delivered, unshortfalled and not yet gated through.

The goal row in the overview carries the **furthest environment** holding the goal whole — last
declared, not best, since the operator's list is the order the work travels in. `partial` and
`unknown` are not furthest anything: a chip reading `liveUs` for half a feature is the boolean rollup
the lens refuses to make, one layer up.

Arrivals also reach the **World signals** panel, merged into the feed at render time from
`CockpitState.environmentArrivals`. They are deliberately **not** `WorldEvent`s: those are derived by
diffing consecutive world snapshots, and a standing delivery verdict is expired by _any_ world event
on its issue ref ([world-model](world-model.md), `deliveryHold`) — so an arrival written as one would lift
the delivery park on the very goal it announced and hand the work straight back to the fleet to do
again.

The card is absent entirely when nothing is configured. A row of question marks on every deployment
that never set one up would be a feature announcing itself as broken.

## What it does not see

Stated so a later change does not discover them as bugs:

- **A merge that left the closed window unobserved.** The harness down for longer than
  `closedPrWindowMs` loses that landing permanently. It is lost rather than wrong: the merge is
  counted as unattributed and the goal reads `unknown`, never `absent`.
- **A rollback.** A confirmed landing is never re-asked, so an environment that goes back past a
  commit still reads as holding it. Under `at` the answer would be a local ancestry question rather
  than a spawn per landing, and it is not done.
- **A goal arriving twice.** A goal that grows another pull request, lands it and is confirmed again
  has one arrival row, so it collects no second comment. The reach row moves back through `partial`
  and on to `reached`, which is what the card draws; the arrival is the first time, and stays it.
- **Arrival time finer than the probe interval.** `at` is the timestamp of the first poll that said
  yes, not of the deploy.
- **Work that lands in another repository**, or a monorepo environment that deploys one
  subdirectory. The first has no commit in this clone to ask about; the second will answer "reached"
  for a commit that never touched the deployed path. Both are answerable — a per-environment repo
  root, a per-environment path filter — and neither is implemented. The second is also what makes the
  hold need a hand-lift: a docs-only goal never arrives anywhere a pipeline-shaped probe can see, and
  a path filter is what would let the harness work that out for itself.
- **An environment that deploys from a branch the integration branch does not reach.** A cherry-picked
  release branch has a different commit for the same change, and ancestry answers `absent` about it
  forever. The cherry-pick's own pull request is recorded off the integration branch
  ([above](#what-counts-as-a-landing)), so it does not inflate `total`, but nor is it probed for.

## Persistence

Six tables, described in [store](store.md), all owned by `EnvironmentStore` (whose module and the
deploy history beside it are [releases](releases.md)):

| Table                       | One row per               | Written                                                                                                                                                                  |
| --------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `goal_landings`             | merged pull request       | `OR IGNORE` — a merge is a settled fact; `on_integration` updated in place, and `sha` re-pointed only for a [carried](#a-stacked-pull-request-rides-its-carrier) landing |
| `environment_reach`         | `(sha, environment)`      | `OR REPLACE` — an observation of something that moves                                                                                                                    |
| `goal_arrivals`             | `(goal_ref, environment)` | `OR IGNORE` — arriving twice is not two arrivals                                                                                                                         |
| `environment_gate_releases` | goal                      | `OR REPLACE`, deleted to clear                                                                                                                                           |
| `environment_health`        | environment               | replaced each reading, `changed_at` held across an unchanged one                                                                                                         |
| `environment_heads`         | environment               | upserted by every probe that answered, `previous_sha` and `changed_at` moved only by a different head                                                                    |

`goal_landings` is keyed on the pull request for `branch_reaps`' reason — a branch name is reusable,
and a goal can land more than once.

`goal_arrivals` is `OR IGNORE` rather than `OR REPLACE` for a second reason beyond the first: a
replace would clear `announced_at` — and, with it, `watched_at` and `sheeted_at` — so a goal that grew
another merge would collect a comment per later landing, re-open a settled window, and assemble a
second sheet where re-running the one that exists is the whole design one document over.
`sheeted_at` is a column on an **existing** table and carries the `ColumnMigrations` entry that rule
requires, declared in `src/store/environments.ts` beside `watched_at`; its null means _not considered
yet_, which the freshness guard reads correctly, so it needs no backfill.

All are bounded by the landings times the environments, and none is pruned.
