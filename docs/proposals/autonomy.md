# Proposal — autonomy levels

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

An **autonomy level** is which harness gates the operator still holds, set per kind of work.

| Level | Name               | The operator still signs off     | What goes ahead without a click                                                 |
| ----- | ------------------ | -------------------------------- | ------------------------------------------------------------------------------- |
| 1     | **Every step**     | Plan, proof plan, merge, verdict | Nothing. Today's behaviour, and every kind's default.                           |
| 2     | **Plan and merge** | Plan, merge, verdict             | The proof plan, accepted as the assessor wrote it.                              |
| 3     | **Plan only**      | Plan, verdict                    | The merge, **only where a release gate holds it**. Otherwise it asks.           |
| 4     | **Spot-check**     | Plan, and a sample of verdicts   | Most verdicts sign off as proposed. Any `not_proven` or `regressed` still asks. |

- **The plan is held at every level.** Planning says there is no switch for its gate, because the
  undo for a plan that started itself is a replan ([planning](../spec/planning.md#the-approval-gate)).
  This proposal keeps that. Letting plans go is a later, separate decision, and the owner's.
- **The goal is held at every level too.** Agreed work comes from the tracker, and the watch label is
  how it gets there ([mission](../mission.md#where-it-is-heading-and-where-it-is-now)).
- **Each level keeps everything above it.** Level 3 also accepts proof plans without a click.

### Kinds of work

A level is set per **kind**: the goal appraisal's `feature`, `bug` and `tech_debt`
([issue-pickup](../spec/issue-pickup.md)). A goal with no appraised kind is always level 1.

**Dependency updates** are a fourth kind. The bot pull request ladder — _manual_, _test_, _merge_ —
is already specified and not yet built ([bot-prs](../spec/bot-prs.md)). It would read the same
setting: _manual_ is no level, _test_ is level 2, _merge_ is level 3.

### The release gate is the project's

How a product holds a change back is specific to that product, so it lives in the product's
repository ([mission](../mission.md#principles): the project defines how; the harness decides
when). A project declares a `lookup` script named **`release-gate`** in its `sources.json`
([source-reads](../spec/source-reads.md#scripts)). Given a goal, it answers one of:

- `gated`, naming what holds it: _flag `invoice-import`, off in production_.
- `ungated`: this change reaches customers when it merges.
- `unknown`.

`unknown`, an error, or no script at all reads as `ungated`. Silence never reads as safe. At level 3,
an ungated merge is asked as it is today. The plan can say which flag it will use, so the answer is
known before the merge.

### Earned

For each kind and gate, LubbDubb counts what the operator did with that sign-off over the last six
weeks. A kind has **earned** the next level when, for the gate that level lets go:

| To reach | Counted over six weeks                                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Level 2  | 10 or more proof plans settled, 90% or more accepted unchanged.                                                                                 |
| Level 3  | 10 or more merges, 90% or more without a send-back, none sent back after merge in the last fortnight. And a `release-gate` script that answers. |
| Level 4  | 10 or more verdicts, 90% or more signed off as proposed, none `regressed`.                                                                      |

The thresholds are LubbDubb's, not config, as Insights' finding thresholds are
([insights](../spec/insights.md#findings)).

**Earned never changes the level.** It is a suggestion: _bug fixes have earned level 2_, on Insights,
with the record behind it. The operator moves the level, from the kind's page. That is the same shape
as `sendPrRepliesWithoutApproval`: an authority a person gives in advance, never a score the harness
acts on ([execution](../spec/execution.md#2-the-two-standing-authorities)).

### Stepping back

The harness may move a level in one direction only: **down**. A kind drops one level, and the
operator is told why, when:

- work of that kind is sent back after it merged;
- a verdict of that kind is `regressed`;
- a merge let through as `gated` turns out to have reached customers.

It never moves a level up. Taking control back is safe to do alone. Giving it away is not.

### The record

Each sign-off let through writes the same proposal row a click writes, settled at once, as a stack
landing's merge does ([execution](../spec/execution.md#3-either-the-standing-authority-or-an-ask)). Its
note names the authority: _level 3 for bugs, set by you on 12 Jan; gated by flag `invoice-import`_.
Six weeks later that note is the only way to tell a merge the operator clicked from one their level
let through.

Each level change is kept with who made it, when, and why: the operator, or a step back and its
cause.

## What it would change

- **Insights** draws the line: each kind at its level, a hollow dot where its record says it could be,
  and what holds it back ([insights](../spec/insights.md)).
- **Execution** gains a third standing authority, the kind's level, beside the stack landing and the
  reply setting.
- **After the merge**: the proof plan and verdict accept themselves where the level says so.
- **Bot PRs**: the three states read the level.
- **Store**: a table of level changes. **Cockpit**: the level control on a kind's page.

## Mission check

The harness still suggests and a person decides. A level is an authorization the operator gives in
advance, recorded like a stack landing. The plan and the goal stay human at every level. Nothing
reaches customers unauthorized: past level 2, a merge goes ahead alone only behind a release gate a
person controls. The harness can take autonomy back on its own, never give it.

## Open questions

- **Per kind, or per module?** A bug fix in billing is not a bug fix in the docs. Per kind is the
  simpler start; per kind and module may be where it ends.
- **The spot-check sample.** One in five verdicts? Or by cost, so the expensive ones always ask?
- **The thresholds.** Ten and 90% are a guess. A small team may never reach ten in six weeks.
- **Where the setting lives.** A store table, set from the cockpit, is proposed. Config would make
  it reviewable in a pull request but harder to step back automatically.
- **Plans.** Is there ever a level where a plan goes ahead alone? Not in this proposal.
