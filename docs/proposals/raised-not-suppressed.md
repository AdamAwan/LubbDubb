# Proposal — doubts are raised, not suppressed

**Status: under discussion.** Nothing here is built. It builds on the feature and module supervisors
([22](../spec/22-feature-supervisor.md), [24](../spec/24-module-supervisor.md)) and the planning
funnel ([v1 08](../v1/08-planning.md)).

## The problem

A goal works from its ticket and, where it has one, its feature's ticket and notes. When an agent
sees that the ticket disagrees with the code, the module's document or a source, nothing makes it say
so. It can decide alone either way: "the ticket says X, so I'll do X" or "the ticket is wrong, so I'll
do Y". Both bury the doubt. The first builds the wrong thing on a stale ticket; the second overrides
the record nobody asked it to override. Either way the owner who could have settled it, and the
operator, never hear of it.

Today the only defence is a line in a prompt. The mission says not to rely on that: _trust the
arrangement, not the agent's account_.

Checking every pull request with a supervisor is not the answer either. A pull request is reviewed
once ([v1 07](../v1/07-pull-requests.md#one-round-and-what-that-decides)); a supervisor reading
every push or comment thread would scale with the fleet's output, not its mistakes.

## The rule

**A doubt always goes up, and the owner decides.** A goal neither overrides its record nor follows it
against what it found. It raises the conflict; the feature supervisor (or module, above it) settles it
with authority; the goal works to that.

The supervisor's authority is over _what is right_: its answer binds the goal, through its notes,
until the operator accepts or declines the ticket change it suggests. It is not authority over moves:
supervisors still never dispatch, never pick a goal's move and never write the tracker
([22](../spec/22-feature-supervisor.md#invariants)).

## Direction

### 1. A plan declares its conflicts

The plan document ([v1 08](../v1/08-planning.md#the-plan-document)) gains a plan-level field,
`conflicts`: each place the planner found the ticket at odds with the code, the module's document, the
feature's notes or a source, with what it found and where. It is required, and may be empty. An empty
list is a claim, so it can be checked.

Each conflict becomes a plan caveat ([v1 08](../v1/08-planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)),
so nothing reaches an approval without being ticked.

### 2. The feature supervisor reviews the plan first

Before the plan's approval ask reaches the operator, the goal's live feature supervisor is woken with
a `plan_proposed` event carrying the plan. It reads it against the feature's ticket, its notes and the
module's document, and settles it one of three ways:

- **Endorse** — the plan fits. A line saying so goes on the ask.
- **Settle a conflict** — it rules on each declared conflict. The ruling goes into its notes (so every
  goal under the feature works to it), and where the ticket is wrong it suggests the change as a card
  ([22](../spec/22-feature-supervisor.md#suggesting-a-change)).
- **Name an undeclared conflict** — a disagreement the plan did not list. This is a suppressed doubt:
  it is added as a caveat, and recorded as a gap ([25](../spec/25-insights.md#gaps)) with the
  send-back label `convention` or `misread`, so Insights sees how often goals bury things.

A conflict the feature cannot settle goes up to the module as a question does
([24](../spec/24-module-supervisor.md#questions)).

The operator still approves every plan. The supervisor's review is what they read first.

Load: one wake per plan, before any code exists. Not per push, not per comment.

### 3. Mid-build doubts go up as questions

A building agent that hits a conflict the plan did not foresee asks up, as today (`ask_operator`
routes to the feature first). The change is in what the prompt and the brief say it must do: stop
that part and ask, not decide.

### 4. The one review checks the plan was followed

The fleet review ([v1 07](../v1/07-pull-requests.md#the-fleet-review)) is given the approved plan,
the supervisor's rulings and the module's document. Its single pass checks the diff matches them. A
mismatch is a doubt suppressed after approval: a `convention` finding that wakes the feature
supervisor, not only a line for the operator. A clean pull request wakes no one.

### 5. The feature supervisor checks the whole once all parts are merged

Each part is reviewed alone, so the parts can each pass and together still miss the ticket. When the
goal's last part merges, its feature supervisor is woken once with a
`goal_built` event: the ticket, its own rulings, the approved plan and what each part delivered. It
says whether the result is what the feature needed:

- **Aligned** — a line saying so goes on the goal's close-out.
- **Not aligned** — it names what is missing or wrong. That is a card for the operator with a
  follow-up to file, and a gap recorded with what was missed. The goal does not close on its say-so
  alone, nor is it held open by it: the operator decides, as with every close.

Nothing here holds a release: a merge releases, so by the time the whole can be seen it is already on
its way out. The check therefore runs as soon as the last part merges, the earliest point the whole
exists, and a miss is put right by a follow-up, never by holding back what shipped.

This sits beside the proof plan ([04](../spec/04-post-merge.md)), not in place of it. The proof plan
asks _does it work_; this asks _is it what we meant_.

Load: one wake per goal.

## What this does not do

- It does not re-review on every push or weigh in on review threads. Those stay as v1 has them.
- It does not move the check to after the merge. By then the fix is a new pull request.
- It gives no supervisor a move, a dispatch or a write to the tracker.

## Open questions

- **How long the review waits.** A dead or over-budget feature supervisor must not hold a plan. Pass
  it on unreviewed after `QUESTION_WAIT_MS`, saying so on the ask, as questions are.
- **Goals with no feature.** No feature supervisor means no review; the conflicts still reach the
  operator as caveats. Whether a module supervisor should review instead.
- **Replans.** Whether a replan is reviewed again, or only its changed parts.
- **Fleet review is off by default.** Part 4 only works where a project turns it on. Whether a cheaper
  plan-versus-diff check should run regardless.
- **What "conflict" covers.** Ticket against code and the module's document is clear; ticket against
  a customer source or company goal overlaps with concerns and conflicts the mission lists as not
  built yet.
