# 04 — After the merge

What a change must be shown to do once it is released depends on the product and on the goal. So the
supervisor writes a proof plan for its goal, has it run using the project's own skills, watches on
timers it sets itself, and proposes a verdict only when there is evidence.

> **Not yet built:** everything in this document except the tables `proof_plans`,
> `supervisor_timers` and `goal_evidence`, and the worker tool `evidence_record`, which is registered
> under `supervisor-run` with its final input schema and answers "not built yet". Paths in italics do
> not exist yet.

## Invariants

- **A verdict of `proven` is refused unless every item of the accepted proof plan has evidence that passed and saw the changed path run**; silence is never a pass. → [§](#the-verdict) · _no test_
- **A supervisor cannot record evidence**; evidence is recorded by a worker, with the raw output it rests on. → [§](#evidence) · _no test_
- **Evidence is append-only**; a later reading never overwrites an earlier one. → [§](#evidence) · _no test_
- **No timer is set past the goal's maximum watch**, and at the limit the supervisor must propose a verdict or ask. → [§](#the-maximum-watch) · _no test_
- **A verdict closes nothing**; the operator signs it off and the ticket stays theirs to close. → [§](#the-verdict) · _no test_
- **An arrival is a supervisor event and never a `WorldEvent`**, which would un-park the goal. → [§](#arrival) · _no test_

## The proof plan

`proof_plan_write { items, doneWhen, reason }` proposes the plan. An item is:

| Field         | Meaning                                                                    |
| ------------- | -------------------------------------------------------------------------- |
| `id`          | A short slug, unique in the plan.                                          |
| `kind`        | `test` (run once after release) or `watch` (read repeatedly).              |
| `what`        | What is being shown, in one sentence.                                      |
| `how`         | The project skill or script that shows it ([07](07-project-knowledge.md)). |
| `passWhen`    | What counts as a pass.                                                     |
| `seenWhen`    | What counts as the changed path having run. Required for a `watch`.        |
| `environment` | Where, when the project has more than one.                                 |

Table `proof_plans`: goal, version, the items, `doneWhen`, a status (`proposed`, `accepted`,
`sent_back`) and the operator's note.

- A proposed plan raises one card for the operator: accept, or send back with a note. The answer is
  an `operator_answered` event.
- A new `proof_plan_write` is a new version. Only the newest counts.
- The supervisor is told to write the plan when the goal's work is planned, so the operator reads
  both together. Nothing enforces when.

## Arrival

When the environments desk records that a goal's merged work reached an environment
(`docs/v1/24-environments.md`), an `arrived` event is enqueued for the goal, keyed on the goal and
the environment so it is raised once.

A project with no environments configured gets no `arrived` event. Its supervisor learns of the merge
from the `world` event and asks the project's own skill whether the release is out.

## Evidence

Table `goal_evidence`, append-only: goal, the proof-plan item, the environment, a verdict (`pass`,
`fail`, `unknown`), `seen` (how many times the changed path was observed running; `0` when it was
not), a summary, the raw detail (the script's output, at most 64 KB), a capture file name where there
is one, the worker that recorded it, and when.

Evidence is recorded by the worker tool `evidence_record`, available under `supervisor-run`
([03](03-moves.md#free-moves)):

- The goal is the calling worker's own, read from its task. It is never an argument.
- `detail` is required and may not be empty. A reading with nothing under it is refused.
- A capture must already be a file in the goal's validation directory.
- Each recording enqueues an `evidence` event.

The supervisor reads evidence with `goal_read`. It has no tool that writes it.

## Timers

`timer_set { inMinutes, note, reason }` enqueues a `timer` event when it comes due.

- At least 5 minutes ahead and at most 14 days.
- At most 5 pending per goal.
- Not past [the maximum watch](#the-maximum-watch).

A timer is how a watch reads again: the supervisor wakes, runs the reading with `run_agent`, sleeps,
wakes on the `evidence` event, and decides whether to read again, and when. The cadence is the
supervisor's, so a busy path can be read hourly and a weekly job on the day it runs.

`TimerDesk` (_src/supervisor/timers.ts_) fires due timers each cycle. A timer that came due while the
harness was down fires on the first cycle after boot.

## The maximum watch

The watch on a goal starts at its first `arrived` event, or at its merge where there is none, and
lasts at most `supervisor.maxWatchMs` ([09](09-configuration.md#supervisor)).

- A timer that would fire past the limit is refused, saying when the limit is.
- At the limit a `watch_limit` event is enqueued, once.
- After it, `timer_set` is refused. The supervisor proposes a verdict or asks the operator.

## The verdict

`verdict_propose { outcome, summary, reason }`, where `outcome` is `proven`, `not_proven` or
`regressed`.

`proven` is refused unless:

1. the goal has an accepted proof plan, and
2. for every item, the newest evidence is `pass`, and
3. for every `watch` item, some evidence in the watch has `seen` above zero.

The refusal names each item that falls short. `not_proven` and `regressed` are never refused.

A proposed verdict raises one operator task of kind `outcome` carrying the summary and the evidence.
The operator signs it off or sends it back. Nothing is closed by a verdict: the close-out task and the
ticket behave as in v1.

## Beside the v1 machinery

The v1 validation and watch machinery (`docs/v1/20-validation.md`, `docs/v1/29-post-deploy-watch.md`,
`docs/v1/36-remote-validation.md`) is not removed. Where an operator has configured it:

- Its rules appear on the goal's menu like any other, and run only when picked.
- The watch desk keeps reading the windows it opened.

So a goal can be proven both ways while the two are compared. A project that configures neither gets
the proof plan alone.
