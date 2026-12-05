# Mission

LubbDubb exists to make sure **the work being done is the right work, and that it is done right.**

The job it serves has changed. The person running it is no longer only an engineer working through a
list. They talk to customers, set the direction of the product and weigh everything that bears on it:
part product owner, part engineer. v1 worked through the list. v2 helps decide what belongs on it.

## What the harness does

It reads everything it can reach: the [inbox](spec/16-inbox.md), customer conversations, company
goals, usage logs, discussions and plans. From that it:

- **Orders the agreed work.** The stories already in the tracker are ranked by what their owners
  say matters now, each case backed by the sources and checked against them. → [14 — Priorities](spec/14-priorities.md)
- **Suggests changes to stories.** A tweak that would satisfy something a customer asked for on a
  call, put to the story it belongs on.
- **Raises concerns and conflicts.** Two stories that pull against each other, or a story that pulls
  against a company goal or a customer request.
- **Proposes ideas.** Work the sources point to that nobody has written down yet.
- **Builds what is approved, and shows that it worked.** Work is not done because an agent says so.
  It is done when there is something to look at: tests green, logs clean over a window, a check
  somebody ran. Silence never reads as success.

Every suggestion names its source: the call, the goal, the log line. "Why this, and why now" always
has an answer.

## What the overseer does

**Validates.** Ideas, plans and results are approved by a person. Nothing reaches the outside world
unauthorized, and nothing closes a ticket.

**Closes gaps.** Agents are capable. When one gets something wrong, it is almost always because it
did not know something: a decision made in a meeting, a customer's real need, a constraint nobody
wrote down. The fix is not to correct the output but to give the harness access to what was missing,
so the same mistake is not made twice. Most of that information is spread across the company today,
so finding it and connecting it is the overseer's real work.

## Where it is heading, and where it is now

**Heading:** full autonomy, deciding what to build as well as building it.

**Now:** the harness suggests and the human decides. Two things hold the line where it is: the
information is not all reachable yet, and company policy requires a person to sign off. Each gap
closed and each source connected moves the line.

So the harness does not go off and build everything it could. Agreed work comes from the tracker.
Anything new, or any change to agreed work, is a suggestion until a person approves it.

## Principles

**Owners keep the record current.** Work has owners, as on a team: a supervisor owns its goal, a
feature supervisor its feature and a module supervisor its module. Owning a feature means making sure
what it is and why is right and up to date. But an owner's understanding is only useful to the team
once it is written down where the team can read it, so it lives on the feature's ticket, and a
module's in its document: one copy, which the team works from and depends on. Owning it is keeping
that record right, not holding it privately. Because others depend on it, the harness never edits it
directly; the owner suggests a change and a person accepts it. Tickets go stale, because things
change every day; keeping up with that is the owner's job. An owner reads the record fresh, suggests
what it should now say, and keeps as its notes only what the record does not hold: what it is watching, a
change it has suggested and not yet had accepted, and the evidence behind it (what it read, where,
and how) so a conclusion can be reproduced. Its notes are never a second copy of the record, which
would drift. Those below an owner read the record and do not second-guess it; a question goes up to
the owner above before it reaches a person. → [22](spec/22-feature-supervisor.md#the-record-and-the-notes),
[24](spec/24-module-supervisor.md)

**The project defines how; the harness decides when.** Anything specific to a product (how to
test it, which environment to use, what normal looks like in its logs, where results go) lives in
that product's repository as a skill or script, never in LubbDubb. LubbDubb triggers those skills at
the right moment and holds them to a contract: the names it calls and the shape of what they
return. So an engineer who wants none of the automation runs the same skills with plain Claude Code
and installs nothing of ours, and the harness never bakes in one product's way of working.
→ [07](spec/07-project-knowledge.md), [the skills a project supplies](project-skills/README.md)

**Context, not control.** The harness's job is to make sure agents know what the overseer knows. A
correction is a sign of a missing source, not a reason to supervise more closely.

**Suggest, don't decide, for now.** The harness proposes changes to agreed work. A person accepts
them.

**Trust the arrangement, not the agent's account.** Reliability comes from gates, tests, evidence,
an audit trail and a bounded set of things an agent may do. Never from an agent saying it is done.

**Review is triaged, not skipped.** Most of a pull request will not be wrong; the risk sits in a few
places. The harness's job at review time is to say where to look, so a reviewer reads the two things
that matter properly instead of forty that do not, badly.
→ [07 — The fleet review](v1/07-pull-requests.md#the-fleet-review)

**The person writes the pull request description.** Writing down what a change does is how it gets
understood, not a report of having understood it. Remove that step and the understanding goes with
it, unnoticed. → [07](v1/07-pull-requests.md#the-operator-writes-the-description)

**Fewer, better asks.** The person is the constraint. The answer is asks that are worth their time,
not more of them. → [25 — Supply and the runway](v1/25-supply.md)

## Not built yet

Today the harness delivers agreed work, orders it using the sources a project's priorities skill
can reach and the signals it keeps, captures conversations from the inbox onto stories, and gives
each feature an owner that keeps its requirements and suggests changes to its stories
([22](spec/22-feature-supervisor.md)), and each module a project names an owner of its conventions
above them ([24](spec/24-module-supervisor.md)), each woken when a source it owns changes
([20](spec/20-signals.md#who-it-wakes)). Insights tells the overseer what to change, ranked by the
agent time it costs, and checks each change for a fortnight after ([25](spec/25-insights.md)). Still to build ([roadmap](roadmap.md)):

- More sources: email and meeting transcripts.
- Suggested changes to stories from sources beyond a feature's owner.
- Concerns and conflicts between stories, goals and customer requests.
- Ideas proposed from the sources.
- The feature's ticket as the record a goal reads, and suggested changes to the feature's own ticket
  ([22](spec/22-feature-supervisor.md#the-record-and-the-notes)).
- Ranking from each owner's own case for its work, with the signals as a check
  ([14](spec/14-priorities.md#the-owners-case)).
- Recording every correction as a gap: a question passed on to the overseer is recorded with what was
  missing ([25](spec/25-insights.md#gaps)); a correction in a conversation or a declined plan is not,
  nor where the missing thing should have come from.

## The test of it

The overseer's day is spent approving ideas, plans and results, and closing gaps. It is not spent
re-explaining things to agents. A correction that has to be made twice is a gap that was never
closed.
