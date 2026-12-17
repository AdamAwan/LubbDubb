---
summary: 'Letting sign-offs go per kind of work: the switches, the release gate a merge needs, what each switch lets through, the daily spot-check, earned, and taking a switch back'
area: core
owns:
  - src/autonomy/**
  - src/types/autonomy.ts
  - src/wire/autonomy.ts
  - src/store/autonomy.ts
  - src/store/schema/autonomy.ts
  - src/server/routes/autonomy.ts
  - src/executor/standingAuthority.ts
  - web/src/apiAutonomy.ts
  - web/src/console/spotCheckAsk.tsx
---

# Letting sign-offs go

> **Not yet built:** taking the merge switch back when a merge let through as `gated` turns out to
> have reached customers — nothing records that yet, so nothing can read it
> ([taking it back](#taking-it-back)); and the dependency bot pull requests' _merge_ state, which is
> to read the merge switch when it is built ([bot-prs](bot-prs.md)). The cockpit's switches, **Let it
> go**, **Ask me again** and **Spot-check now** on a kind's page are drawn by
> [insights](insights.md); the spot-check card on Needs you is built.

The mission is heading to full autonomy, and says each gap closed moves the line
([mission](../mission.md#where-it-is-heading-and-where-it-is-now)). Without this every goal of every
kind is held at every sign-off whatever its record, so a bug fix that has merged cleanly fifty times
waits on the operator exactly as long as a new feature does, and the operator spends time on asks they
always answer the same way ([supply](supply.md)).

So each sign-off the operator gives inside the harness can be **let go per kind of work**: a switch
the operator turns, an authority given in advance like a stack landing
([execution](execution.md#2-the-standing-authorities)), recorded, and shown back to them every day.

## Invariants

- **Only the operator lets a switch go; the harness only ever turns one back to ask.** Taking control back is safe to do alone, giving it away is not; `Autonomy.takeBack` writes only `ask`, and nothing but the switch route writes `let_go`. → [§](#taking-it-back) · `test/autonomy.test.ts`
- **A goal with no appraised kind always asks.** The kind is the goal appraisal's, read once per sign-off; a goal the appraisal never typed has no switch. → [§](#kinds-of-work) · `test/autonomy.test.ts`
- **A let-go merge goes through only where the project's `release-gate` script answers `gated`.** No script, an error, a refusal, `unknown`, `ungated` or no row all read as ungated, and an ungated merge asks as it always has: silence never reads as safe. → [§](#the-merge) · `test/autonomy.test.ts`
- **A switch is asked after the hold and after a stack landing.** A standing rejection or a pending ask still governs a let-go merge, and a landing's rungs are the landing's. → [§](#the-merge) · `test/autonomy.test.ts`
- **What a switch lets through writes the same record a click would, and its note names the switch.** A merge writes an accepted proposal decided by `autonomy`; a proof plan is accepted with the authority as its note; a verdict is settled `done` with it. → [§](#the-record) · `test/autonomy.test.ts`
- **Only a `proven` verdict signs itself off.** `not_proven` and `regressed` always ask, and a `regressed` verdict takes its kind's verdict switch back. → [§](#the-verdict) · `test/autonomy.test.ts`
- **Every sign-off let through is a pass until it is spot-checked, and a pass can be sent back the way a click would have.** Sending one back also takes its switch back. → [§](#the-spot-check) · `test/autonomy.test.ts`
- **The spot-check card is raised at most once a day, and never on a day nothing went through.** The day it was raised is kept in the store, so a restart does not raise it again. → [§](#the-spot-check) · `test/autonomy.test.ts`
- **Earned never turns a switch, and a pass is not evidence for its own switch.** → [§](#earned) · `test/autonomyEarned.test.ts`
- **A decision `autonomy` made is not an ask.** The asks Insights counts leave it out, as they leave out `auto_send`. → [§](#the-record) · _no test_

## The sign-offs

Three sign-offs can be let go. Two never are.

| Sign-off (`SignOff`) | Let go, it means                                                                                                                  | Needs                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `proof_plan`         | The supervisor's proof plan is accepted as written ([post-merge](post-merge.md#the-proof-plan)).                                  | Nothing more.            |
| `merge`              | A pull request merges when its gates are green, **only where the release gate holds it**. Otherwise it asks.                      | A `release-gate` script. |
| `verdict`            | A `proven` verdict signs itself off and goes on the spot-check. `not_proven` and `regressed` always ask.                          | Nothing more.            |
| The plan             | Never let go: the undo for a plan that started itself is a replan ([planning](planning.md#the-approval-gate)). It is the owner's. | —                        |
| The goal             | Never let go: agreed work comes from the tracker, and the watch label is how it gets there.                                       | —                        |

Every switch starts on **ask** (`SwitchState`), which is the behaviour without this. The operator turns
them in whatever order suits them: a fixed ladder would decide that order for every team, and a team
that trusts its proof plans but not its merges can say so.

### Kinds of work

Switches are set per **kind**, the goal appraisal's `feature`, `bug` or `tech_debt`
([issue-pickup](issue-pickup.md)): `Autonomy.kindOf` reads
`store.verdicts.getAppraisal(issueOriginRef('root', goal))?.kind`. A goal with no appraised kind
always asks. A reading lists all three kinds whether or not any goal of the kind exists.

Dependency updates are a fourth kind of work: the bot pull request states _manual_, _test_ and
_merge_ are specified and not yet built ([bot-prs](bot-prs.md)), and the _merge_ state is to read the
merge switch when they are.

## The release gate

A merge is not a release. A product can keep a merged change from its customers — a feature flag off
by default, a staged rollout, an environment a person promotes to — and **where a release gate holds,
a harness gate can go**: a change that lands dark reaches no customer when it merges, and a person
still decides when customers see it, by turning the flag on.

How a product holds a change back is the product's, so it lives in its repository: the project
declares a `lookup` script named **`release-gate`** in its `sources.json`
([source-reads](source-reads.md#scripts)) taking a `goal` argument. `Autonomy.releaseGate` runs it
through `SourceReads.runUnrecorded` with the goal and an hour's `since`, and reads `rows[0]`:

| `gate`    | Means                                                                            |
| --------- | -------------------------------------------------------------------------------- |
| `gated`   | Merging reaches no customer; `by` names what holds it (_flag `invoice-import`_). |
| `ungated` | This change reaches customers when it merges.                                    |
| `unknown` | The script cannot tell.                                                          |

Only `gated` is gated. No script, a local script of the name, a script without a `goal` argument, a
refusal, a run that throws (recorded through `errors.record`), `unknown`, `ungated` and a missing row
all read as **ungated**. Silence never reads as safe. `AutonomyReading.releaseGate` says whether such a
script is declared; without one the merge switch lets nothing through, and Insights says so.

## What each switch lets through

### The merge

The merge switch is the third standing authority ([execution](execution.md#2-the-standing-authorities)).
`ActionExecutor.authorize` asks `standingAuthority` (`src/executor/standingAuthority.ts`) **after** the
proposal hold, and for a `merge_pr` only after a standing stack landing, so a rejection the operator
gave, a pending ask and a landing all still govern. Then `Autonomy.mergeLetGo` resolves the pull
request's goal (`prGoals`: its work-graph root, else the issue linking it), reads the goal's kind and
that kind's merge switch, and only if it is let go runs the release gate. Only `gated` lets it
through: the same `createProposal` → `decideProposal(…, 'accepted', note, 'autonomy')` →
`runAuthorized` path a landing takes, and a pass is recorded. Anything else asks, unchanged. A merge
that is going to ask anyway never runs the script.

### The proof plan

`proof_plan_write` writes the plan as it always does. Where the goal's kind has `proof_plan` let go,
it raises no card: it sets the version `accepted` with the authority as its note, records a pass, and
the tool's result says `"status": "accepted"` with `acceptedBy` naming the switch, so the supervisor
goes on as if the operator had accepted it ([post-merge](post-merge.md#the-proof-plan)).

### The verdict

`verdict_propose` records the outcome task as it always does. Where the outcome is `proven` and the
goal's kind has `verdict` let go, it settles the task `done` through `settleHumanTask` with the
authority as its note — so the operator-answer listener tells the supervisor the verdict was signed
off, exactly as a click would — records a pass, and the result carries `signedOffBy`. `not_proven` and
`regressed` always ask. A `regressed` verdict on a goal of a kind takes that kind's verdict switch
back, by the harness, with the goal named ([taking it back](#taking-it-back)).

## The record

Each sign-off let through writes the record a click writes, settled at once, and its note names the
authority, e.g. _merge let go for bug fixes by you on 12 Jan; gated by flag invoice-import_. Six weeks
later that note is the only way to tell a merge the operator clicked from one their switch let
through. The decider `autonomy` reads _you, letting the merge go_; Insights' ask counts leave it out
(`src/insights/askRecords.ts`), because nothing was asked.

`src/store/autonomy.ts` keeps three tables ([store](store.md#autonomy)):

- **`autonomy_switches`** — every turn of every switch, append-only, with who (`operator` or
  `harness`), why and when. The newest row per kind and sign-off is the switch's state; no row is
  `ask`. A turn to the state a switch already has writes nothing.
- **`autonomy_passes`** — each sign-off a switch let through: kind, sign-off, goal, `ref` (what it
  settled: `pr:<n>:merge`, `proof_plan:<goal>:<version>`, `human_task:<id>:<settled at>`, so a verdict task reopened and signed off again is a new pass), the note, when, and
  when it was sent back. One per `ref`.
- **`autonomy_marks`** — when the operator last spot-checked, and when the card was last raised.

## The spot-check

What went through without a click is not forgotten. The `autonomy` pulse pass
(`src/system/pulseDesks.ts`, every minute) raises one `spot_check` human task, **Spot-check what went
through for you**, once a day from 09:00 local time, when there are passes since the last spot-check
and no spot-check card is open. Its detail lists them grouped by kind. A day with nothing let through
raises nothing; the day a card was raised is kept in `autonomy_marks`, so a restart does not raise it
twice. The same row is reopened the next day it is due.

On Needs you the card (`web/src/console/spotCheckAsk.tsx`) reads `GET /api/autonomy`'s
`sinceSpotCheck` and lists each pass with a **Send back** that needs a note, and one **Done**. Done —
or `POST /api/autonomy/spot-check`, or the task settled `done` any other way — records the spot-check
time and settles the open card. Done sends `seen`, the newest pass the operator was shown, and the
time recorded stops short of any pass newer than it, so a merge let through while the card was open
is on the next spot-check rather than marked checked unseen.

### Sending a pass back

`POST /api/autonomy/passes/:id/send-back` with a note marks the pass sent back, takes its switch back
for its kind by the harness — `sent back from the spot-check: <note>` — and sends the work back
the way a click on the original would have:

| Pass       | Goes back by                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| verdict    | The outcome task is reopened and declined with the note; the listener records the `verdict` send-back, and the supervisor is told `operator_answered` under the pass's own key, since the task's was spent when the switch signed it off.         |
| proof plan | `sendBackProofPlan` sets the version `sent_back` and records the `proof_plan` send-back, as the card's answer does, only while it is still the newest; the supervisor is told `operator_answered` either way, and that it was replaced if it was. |
| merge      | A `spot_check` send-back on the goal, and an `operator_answered` event to its supervisor so it reacts. A merge cannot be unmerged; what follows is the supervisor's.                                                                              |

A pass already sent back is refused (409); an unknown one is 404.

## Earned

For each kind and sign-off, `earnedOf` (`src/autonomy/earned.ts`, pure) counts what the operator did
over the last **six weeks**:

| Sign-off   | Counted                   | Earned when                                                                                                                                |
| ---------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Proof plan | goals with a settled plan | 10 or more, 90% or more accepted with none of the goal's versions sent back.                                                               |
| Merge      | goals of the kind merged  | 10 or more, 90% or more with no send-back, none sent back after its merge in the last fortnight, **and** a `release-gate` script declared. |
| Verdict    | outcome tasks settled     | 10 or more, 90% or more signed off, and no verdict `regressed`.                                                                            |

A goal or task a switch let through is left out of both counts: a pass is not the operator agreeing,
so it is never evidence for its own switch. A verdict's outcome is read off its task's title
(`verdictOutcomeOf`). `Earned.short` says what is missing in a line — _7 of 10 proof plans so far_,
_needs a release-gate script_ — or null when earned. The thresholds are LubbDubb's constants, not
config, as Insights' finding thresholds are ([insights](insights.md)).

**Earned never turns a switch.** It is a suggestion with a **Let it go** beside it; only the operator
presses it. That is the shape of `sendPrRepliesWithoutApproval`: an authority a person gives in
advance, never a score the harness acts on.

## Taking it back

The harness turns a switch one way only: **back to ask**, by `harness`, with the reason on the change.
It does so when:

- **work of that kind is sent back after it merged** — the `autonomy` pass finds, for each kind whose
  merge or verdict switch is let go, a send-back recorded after the switch was let go on a goal of the
  kind that had merged (its first `pr_merged` world event) and at or after that merge, and takes that
  switch back naming the goal. It is idempotent: a switch already asking writes nothing, and a switch
  let go again counts only send-backs after it;
- **a verdict of that kind is `regressed`** — the verdict switch ([the verdict](#the-verdict));
- **the operator sends a pass back** from the spot-check — that pass's switch;
- _a merge let through as `gated` turns out to have reached customers_ — the merge switch. Not yet
  built: nothing records a gate that leaked.

The operator can turn any switch back to ask at any time.

## In the cockpit

`GET /api/autonomy` answers an `AutonomyReading`: per kind, its three switches and what earned says
of each; whether a `release-gate` script is declared; the last spot-check; and every pass since it,
newest first. `POST /api/autonomy/switch` (`SwitchRequest`) turns a switch either way — it is the only
way a switch is let go, and an unknown kind, sign-off or state is a 400. `POST /api/autonomy/spot-check`
and `POST /api/autonomy/passes/:id/send-back` (`PassSendBack`, note required) are above. Every POST
answers the fresh reading. The cockpit calls them through `web/src/apiAutonomy.ts`; the switches on a
kind's page are drawn by [insights](insights.md).
