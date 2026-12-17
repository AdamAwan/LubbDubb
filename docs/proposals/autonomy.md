# Proposal — letting sign-offs go

**Status: under discussion.** Nothing here is built. It is the ground the Insights page's
_how far can you let go?_ line stands on, and it is written before that line, because the line has
nothing to plot without it.

## The problem

The mission is heading to full autonomy, and says each gap closed moves the line
([mission](../mission.md#where-it-is-heading-and-where-it-is-now)). Nothing in the harness records
where that line is. Every goal of every kind is held at every sign-off, whatever its record. A
dependency bump that has merged cleanly fifty times waits on the operator exactly as long as a new
feature does.

So the operator spends time on asks they always answer the same way
([supply](../spec/supply.md)), and the harness cannot say which work has earned less of their time.

## What holds work back today

Two different things stand between a goal and a customer. They are worth keeping apart.

**Harness gates.** The operator signs off inside the harness:

1. **The goal.** The operator hands it to the fleet with the watch label
   ([issue-pickup](../spec/issue-pickup.md#one-label-model)).
2. **The plan.** Every plan is a proposal until a person approves it
   ([planning](../spec/planning.md#the-approval-gate)).
3. **The proof plan.** The operator accepts the checks the assessor wrote
   ([post-merge](../spec/post-merge.md#the-operator-accepts-the-set)).
4. **The merge.** One click per pull request, or a stack landing over named pull requests
   ([execution](../spec/execution.md#2-the-two-standing-authorities)).
5. **The verdict.** The operator signs off or sends back what the supervisor proposed
   ([post-merge](../spec/post-merge.md#the-verdict)).

**Release gates.** A merge is not a release. A product can keep a merged change from its customers:
a feature flag that is off by default, a staged rollout, an environment a person promotes to. These
are the project's, not the harness's ([environments](../spec/environments.md#what-an-arrival-means)).

The point: **where a release gate holds, a harness gate can go.** If a change lands dark behind a
flag, merging it without a click reaches no customer. The person still decides when customers see
it, by turning the flag on. Autonomy in the harness's steps does not have to mean autonomy over
what customers get.

## The proposal

Each sign-off is its own **switch**, set **per kind of work**, and the operator
turns them in whatever order suits them. A fixed ladder would decide that order for every team;
switches let a team that trusts its proof plans but not its merges say so.

Three sign-offs can be let go. Two never are.

| Sign-off       | Let go, it means                                                                                                                                                                                                                 | Needs                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Proof plan** | The checks are accepted as the assessor wrote them.                                                                                                                                                                              | Nothing more.            |
| **Merge**      | A pull request merges when its gates are green, **only where a release gate holds it**. Otherwise it asks.                                                                                                                       | A `release-gate` script. |
| **Verdict**    | A `proven` verdict signs itself off and goes on the daily spot-check. `not_proven` and `regressed` always ask.                                                                                                                   | Nothing more.            |
| The plan       | Never let go. Planning has no switch for its gate, because the undo for a plan that started itself is a replan ([planning](../spec/planning.md#the-approval-gate)). Letting plans go would be a later decision, and the owner's. | —                        |
| The goal       | Never let go. Agreed work comes from the tracker, and the watch label is how it gets there ([mission](../mission.md#where-it-is-heading-and-where-it-is-now)).                                                                   | —                        |

Every switch starts on **ask**: today's behaviour.

### Kinds of work

Switches are set per **kind**: the goal appraisal's `feature`, `bug` and `tech_debt`
([issue-pickup](../spec/issue-pickup.md)). A goal with no appraised kind always asks.

**Dependency updates** are a fourth kind. The bot pull request states — _manual_, _test_, _merge_ —
are already specified and not yet built ([bot-prs](../spec/bot-prs.md)). They would read the same
switches: _merge_ is the merge switch let go.

### The release gate is the project's

How a product holds a change back is specific to that product, so it lives in the product's
repository ([mission](../mission.md#principles): the project defines how; the harness decides
when). A project declares a `lookup` script named **`release-gate`** in its `sources.json`
([source-reads](../spec/source-reads.md#scripts)). Given a goal, it answers one of:

- `gated`, naming what holds it: _flag `invoice-import`, off in production_.
- `ungated`: this change reaches customers when it merges.
- `unknown`.

`unknown`, an error, or no script at all reads as `ungated`. Silence never reads as safe. With the
merge switch let go, an ungated merge is still asked, as it is today. The plan can say which flag it
will use, so the answer is known before the merge.

### The spot-check

What went through without a click is not forgotten. Once a day, LubbDubb puts one card on Needs you:
_what went through for you yesterday_, one row per sign-off it let go, grouped by kind, each with its
record behind it (the checks, the merge and its gate, the verdict's evidence). The operator reads it
and either leaves it, or sends a row back, which is the same send-back a click on the original would
have been.

A **Spot-check now** button on the kind's page shows the same list at any time, from the last
spot-check to now.

### Earned

For each kind and sign-off, LubbDubb counts what the operator did with it over the last six weeks. A
switch has been **earned** when:

| Sign-off   | Counted over six weeks                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Proof plan | 10 or more settled, 90% or more accepted unchanged.                                                                                             |
| Merge      | 10 or more merged, 90% or more without a send-back, none sent back after merge in the last fortnight. And a `release-gate` script that answers. |
| Verdict    | 10 or more signed off, 90% or more as proposed, none `regressed`.                                                                               |

The thresholds are LubbDubb's, not config, as Insights' finding thresholds are
([insights](../spec/insights.md#findings)).

**Earned never turns a switch.** It is a suggestion, _you've taken bug fixes' proof plans as written
19 times in 20_, with a **Let it go** button beside it on the kind's page and on Insights. Only the
operator presses it. That is the same shape as `sendPrRepliesWithoutApproval`: an authority a person
gives in advance, never a score the harness acts on
([execution](../spec/execution.md#2-the-two-standing-authorities)).

### Taking it back

The harness may turn a switch one way only: **back to ask**. It does, and tells the operator why,
when:

- work of that kind is sent back after it merged (the merge and verdict switches);
- a verdict of that kind is `regressed` (the verdict switch);
- a merge let through as `gated` turns out to have reached customers (the merge switch);
- the operator sends a row back from the spot-check (that row's switch).

It never lets a switch go. Taking control back is safe to do alone. Giving it away is not. The
operator can also press **Ask me again** on any switch at any time.

### The record

Each sign-off let through writes the same proposal row a click writes, settled at once, as a stack
landing's merge does ([execution](../spec/execution.md#3-either-the-standing-authority-or-an-ask)). Its
note names the authority: _merge let go for bugs by you on 12 Jan; gated by flag `invoice-import`_.
Six weeks later that note is the only way to tell a merge the operator clicked from one their switch
let through.

Each switch change is kept with who made it, when, and why: the operator, or a take-back and its
cause.

## What it would change

- **Insights**: each kind's row shows which sign-offs it still asks for, which it has earned, and
  what holds the rest back ([insights](../spec/insights.md)).
- **Execution** gains a third standing authority, a kind's merge switch, beside the stack landing
  and the reply setting.
- **After the merge**: the proof plan and verdict accept themselves where the switch says so.
- **Needs you**: the daily spot-check card.
- **Bot PRs**: the _merge_ state reads the merge switch.
- **Store**: a table of switch changes. **Cockpit**: the switches, **Let it go**, **Ask me again** and
  **Spot-check now** on a kind's page.

## Mission check

The harness still suggests and a person decides. A switch is an authorization the operator gives in
advance, recorded like a stack landing, and everything it lets through is shown to them daily. The
plan and the goal are never let go. Nothing reaches customers unauthorized: a merge goes ahead alone
only behind a release gate a person controls. The harness can take a switch back on its own, never
let one go.

## Open questions

- **Per kind, or per module?** Per kind to start. A bug fix in billing is not a bug fix in the docs,
  so per kind and module may be where it ends.
- **The thresholds.** Ten and 90% are a guess. A small team may never reach ten in six weeks.
- **Where the switches live.** A store table, set from the cockpit, is proposed. Config would make
  them reviewable in a pull request, but harder for the harness to take back.
- **The spot-check's hour**, and whether a day with nothing let through sends nothing (proposed: it
  sends nothing).
