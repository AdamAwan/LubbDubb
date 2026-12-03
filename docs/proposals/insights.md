# Proposal — insights: what to change, not what happened

**Status: under discussion.** Nothing here is built. It waits on the module supervisor
([24](../spec/24-module-supervisor.md)) settling, and replaces the v1 Insights page
([v1 17](../v1/17-cockpit.md#insights)) when it lands.

## The problem

Insights today is eight tabs, six windows and two scopes (`web/src/components/InsightsPage.tsx`,
`src/insights/`). Each tab answers a question, but the overseer has to go and read it, judge whether
the number is bad, and work out what to do. Most of what it draws — pull requests opened, MCP call
counts, phase splits — has nothing the overseer can do about it.

The mission says the overseer is the constraint and throughput is bounded by how fast asks are
answered ([mission](../mission.md#what-the-overseer-does)). A page that adds reading without adding a decision works
against that.

## Direction

### Only what you can act on

**A thing is shown only if it says what to do.** Each finding carries:

1. What is happening, in one sentence, with the number.
2. What it costs: agent time first, then money, idle fleet, weaker proof or days late.
3. One to three actions that do something — answer the asks, put a goal first, open a goal, fix in
   setup.

Anything with no action is either on a **checked and fine** list, so a quiet page is not mistaken
for a broken one, or under **Records**: the raw tables and CSV, one click down, for digging or
reporting up.

### The page

Its own tab, replacing Insights, headed **What should you change?** over a fixed seven-day window.

- **Four vitals**: how long asks wait on you, when the allowance runs out at this pace, the share of
  goals merged without a send-back, agent time per shipped goal.
- **Where the effort went**: agent time by goal (beside each goal's priority), by module, and by
  kind of work — new features, bug fixes, rework after a send-back. Context only: anything in it to
  act on is also a finding.
- **Findings**, ranked by cost, each naming the supervisor that filed it.
- **Checked and fine**, then **Records**.

No pool scope for now; it comes back when every fleet is on v2.

### Effort is agent time

The scarce thing is the fleet's workpower, so effort is agent time — how much of it a goal, a
module or a kind of work holds. Cost is shown beside it, never instead of it.

Agent time rolls up goal → feature (`featureOf`, [22](../spec/22-feature-supervisor.md)) → module
(`module_features`, [24](../spec/24-module-supervisor.md)). A project without the module extension
sees no module split and nothing else changes.

### Typical findings

| Finding                                        | Action                                      |
| ---------------------------------------------- | ------------------------------------------- |
| Asks wait on you longer than they used to      | Answer them; let small asks be handled      |
| A goal holds far more agent time than its rank | Put the higher one first; pause or split it |
| Bug fixes in one module are rising, same code  | Open a goal to clean up that code           |
| Goals keep asking about the same missing thing | Add it to the ticket template               |
| One test keeps failing then passing            | Have the fleet fix it                       |
| The allowance runs out before the reset        | A cheaper model for a phase; hold low ranks |
| The fleet cannot reach a tool                  | Fix in setup                                |
| Shipped work is not holding                    | Tighten the proof plan                      |

### After you act

Acting on a finding turns it into a **before and after** check, watched by the supervisor that filed
it, for about two weeks: "since the template changed, 5 goals, no asks about who sees it". This
replaces the Trend tab, tied to the thing changed rather than to a chart to read.

## Who finds them: count first, think only when something trips

Three kinds of question:

| Kind                        | Example                                                                 | Answered by                          |
| --------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| **Countable now**           | Agent time per goal or module, ask waits, allowance runway, flaky tests | A script over what is already stored |
| **Countable once recorded** | Why work was sent back, what an ask was about, a bug's root cause       | A label the supervisor records       |
| **Needs judgement**         | "Fixing these one at a time is not working", and what to do instead     | A supervisor turn                    |

The aim is to move questions down this table: **a supervisor records why at the moment it decides**,
when it already knows and it costs nothing, rather than a turn working it out from transcripts later.

- **LubbDubb counts.** A supervisor never supplies a number; a finding's numbers come from the store
  and are checked before it is shown.
- **Supervisors judge, only when a count trips.** A rising count wakes the owner — a module's
  supervisor for its module, a feature's for its feature, the fleet supervisor for what nobody owns —
  to write the why and suggest the actions. The module supervisor's weekly look is the natural slot
  for the rest.
- LubbDubb merges findings about the same thing and ranks them by cost.

Questions a module supervisor is asked:

1. Which goals hold more agent time than their priority deserves?
2. Is bug-fix time in this module rising, and is it the same code?
3. What keeps sending work back here?
4. What do the asks in this module keep being about?
5. What is getting no attention — a stuck goal, an ignored lesson?

The first four are countable once labels exist; the fifth is countable now.

### Labels

A **label** is a short reason recorded with a decision, from a list, so it can be counted: a
send-back's reason, what an ask was about, a bug's cause, why a plan changed. It is the same record
as a **gap** in [roadmap stage 5](../roadmap.md#5--close-the-gaps) — a question passed to the
overseer, kept with what was missing — and that is the first one worth building.

A fixed list never fits everything; free labels sprawl. So:

- **A small core list per question, plus `other`.** A supervisor always picks one. Every label comes
  with one line saying what happened, so the detail is never lost.
- **A repeated `other` becomes a proposal.** When several `other` lines say the same thing, a
  supervisor proposes a label, with the existing label it would fold into.
- **A proposed label is used at once, marked provisional.** Counts and findings use it straight away.
  The overseer approves it, and it becomes the project's; or rejects it and picks where it folds — the
  suggested label, another, or `other` — and every row that used it is relabelled. Unanswered, it
  stays provisional and keeps working.
- **Bounded.** At most three provisional labels per question at once, and about fifteen labels per
  question in all; a label unused for a month is proposed for removal.
- **A high share of `other` is itself a finding**: the list is missing something.

## Options weighed

- **Keep the tabs and tidy them.** Rejected: the problem is that the page reports rather than
  advises, not how it is laid out.
- **Fixed detectors only.** Cheap and predictable, but cannot say why — "the gap was who sees the
  change" needs judgement.
- **A supervisor sweep every week.** Catches the most, but spends agent time on modules where
  nothing changed.
- **Count first, supervisors on a trip, labels to move questions into counting (chosen).**

## Open questions

- **Cards on Needs you.** Findings live on Insights. Whether one that needs the overseer today also
  raises a card on Needs you, and which.
- **A renamed module.** Its old supervisor is not retired yet ([24](../spec/24-module-supervisor.md)),
  so effort by module would split between the two names.
- **Labels for which decisions first.** Gaps first (stage 5), then send-backs; asks, bug causes and
  replans after.
- **The core lists.** Their first contents, and whether a project may start with its own on top.
