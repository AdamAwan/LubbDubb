# Mission

LubbDubb exists to make sure **the work being done is the right work, and that it is done right.**

The job it serves has changed. The person running it is no longer only an engineer working through a
list. They talk to customers, set the direction of the product and weigh everything that bears on it:
part product owner, part engineer. v1 worked through the list. v2 helps decide what belongs on it.

## What the harness does

It reads everything it can reach: the [inbox](spec/16-inbox.md), customer conversations, company
goals, usage logs, discussions and plans. From that it:

- **Orders the agreed work.** The stories already in the tracker are ranked by what the sources say
  matters now. → [14 — Priorities](spec/14-priorities.md)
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

**Ownership, not perfect tickets.** Everything an agent needs being in the ticket is still the ideal,
and in practice impossible: things change every day and nobody keeps tickets up to date. So, as on a
team, work has owners who keep up with it — a supervisor owns its goal, and the direction is owners
for features and modules too, so architecture stays consistent across features and a feature's
goals are kept on course. New information goes to its owner; a question goes up to the owner above
before it reaches a person. → [proposals/bosses.md](proposals/bosses.md)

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
- Recording every correction as a gap: a question passed on to the overseer is recorded with what was
  missing ([25](spec/25-insights.md#gaps)); a correction in a conversation or a declined plan is not,
  nor where the missing thing should have come from.

## The test of it

The overseer's day is spent approving ideas, plans and results, and closing gaps. It is not spent
re-explaining things to agents. A correction that has to be made twice is a gap that was never
closed.
