# 37 — The local queue

Before the queue, local testing ran through two paths that did not know about each other: a goal's
supervisor dispatching a `local` proof item itself ([04](04-post-merge.md#local-items)), and v1's
automatic press and `local-validation` rule ([v1 32](../v1/32-local-validation.md#the-automatic-press)).
The second put its validator on the goal's menu, where it waited for a pick that might never come,
and the cockpit called that `waiting for a slot` while the fleet sat idle. The queue replaces both
while `localQueue.on` is set.

The machine has **one** dev environment. Running two copies of the product at once is too slow, and
its sign-in does not survive a second port. So local testing is a queue in front of that one
environment. The queue has an owner, **the environment supervisor**, and a page of its own in the
cockpit. A goal asks for a test, the environment supervisor puts the request in order, and the
harness runs the head of the queue, kills a run that breaks a hard limit, and records what it saw.

It does not matter whether the test runs before the merge or after it. **A reading counts when the
commit it ran on contained the tip of the integration branch at the time it ran.**

## Invariants

- **One run at a time.** The harness starts the head of the queue only when nothing is running and the queue is not paused, and it is the only thing that starts a queued run. → [§](#running-the-head) · `test/localQueue.test.ts`
- **A run tests the goal's code with the latest integration branch merged in, and pushes nothing.** A branch that is behind is merged in the run's own detached checkout. A conflict blocks the entry and tells the goal's supervisor. → [§](#up-to-date) · `test/localQueue.test.ts`
- **Hard limits kill a run in code, never by a model's judgment.** Each kill names the limit that tripped and is written to the feed. → [§](#hard-limits) · `test/localQueue.test.ts`
- **An entry killed twice on the same commit is not run again until the operator puts it back.** → [§](#hard-limits) · `test/localQueue.test.ts`
- **The environment supervisor orders and drops entries; it never runs one, picks a goal's move or changes code.** Every change it makes to the order carries a one-line reason, which the page shows. → [§](#the-environment-supervisor) · _no test_
- **A goal has at most one open entry of each kind.** Asking again updates the items on the open entry and keeps its place. → [§](#the-entry) · `test/localQueue.test.ts`
- **A reading is an `evidence` event on the goal**, the same as any other proof item's, and gates nothing. The run ends only when its worker calls `local_queue_report`, or a limit or the operator ends it; a worker that ends without reporting leaves the entry `blocked`. → [§](#what-a-run-records) · `test/localQueue.test.ts`
- **A run's videos and screenshots are what its own capture folder holds, and only those are served.** The route takes a name, but serves it only if the folder's listing has it, and the listing holds only media, so nothing else in the goal's validation directory can be named. → [§](#what-a-run-records) · `test/localQueueCaptures.test.ts`
- **With `localQueue.on` set, nothing else starts the environment.** The automatic press and rule `local-validation` are not run. → [§](#what-it-replaces) · _no test_

## The entry

_Table `local_queue`_. One row per request:

| Field         | What it holds                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal`        | The goal it tests.                                                                                                                                             |
| `kind`        | `test`: a worker runs the items. `preview`: a worker shows the change ([42](42-previews.md)). `look`: the environment is brought up for the operator and held. |
| `items`       | The proof plan's `local` items to run. Empty for `look`.                                                                                                       |
| `ref`         | What to run: the goal's open pull request's branch, or the integration branch once the work has merged.                                                        |
| `askedBy`     | `supervisor` (the goal's), `harness` or `operator`.                                                                                                            |
| `why`         | One line from whoever asked.                                                                                                                                   |
| `position`    | Its place in the queue.                                                                                                                                        |
| `orderReason` | The environment supervisor's one line on why it is in that place.                                                                                              |
| `status`      | `queued`, `running`, `passed`, `failed`, `killed`, `skipped`, `blocked` or `dropped`.                                                                          |
| `commit`      | The commit the run tested, once it starts, with `head` and `integration`: the two it was made from.                                                            |
| `steps`       | The steps the worker has reported, each with its time and a line of detail.                                                                                    |
| `kills`       | How many times a hard limit has killed it on this commit.                                                                                                      |
| `show`        | For a `preview` the operator asked for: the flow to drive and record ([42](42-previews.md#an-operators-recording)). Null otherwise.                            |

An entry is added three ways, and a preview a fourth ([42](42-previews.md#running-it)):

- **By a goal's supervisor**, with the free move _`local_queue_add { items, why }`_. It replaces
  `run_agent { readOnly: true }` for `local` items ([03](03-moves.md#free-moves)).
- **By the harness**, for a goal whose work has landed on the integration branch
  ([v1 24](../v1/24-environments.md#recording-a-landing)) while its proof plan still has a `local` item
  with no passing reading. This replaces the automatic press.
- **By the operator**, through `POST /api/local-queue { issue, kind?, ref?, show?, why? }`, or by
  starting a local run from the old _Running locally_ panel, which queues a `look`. `ref` defaults to
  the goal's open pull request's branch, else the integration branch; `show` is accepted only with
  kind `preview` ([42](42-previews.md#an-operators-recording)).

A goal with an open entry (`queued` or `running`) of the same kind that asks again updates its items
and `why`. The entry keeps its place. A goal may have one open entry of each kind.

## Up to date

Before a `test` run starts, the harness fetches and, if `ref` does not already contain the
integration branch's tip, makes a merge commit of the two with `git merge-tree` and `commit-tree`.
That commit is on no ref: nothing is pushed and no checkout moves. The goal's branch is the goal's.
The worker is then dispatched read-only, detached at that commit.

- A merge that conflicts sets the entry `blocked` and sends the goal's supervisor a `local_queue`
  event saying so. The goal's own work brings the branch up to date, and a new request
  queues it again.
- The commit the run records is the merged one, with the branch head and integration tip it came
  from. A later move of the integration branch does not void the reading. A later push to the goal's
  branch does, as for any `local` item ([04](04-post-merge.md#local-items)).

## Running the head

Each pulse, when nothing is running and the queue is not paused, the harness starts the entry at
position 1:

- **`test`** and **`preview`**: one read-only `code` worker under rule _`local-queue-run`_, at the commit above. Its
  brief names the project's local test skill, `localQueue.skill` ([07](07-project-knowledge.md#the-starting-set)), and
  the entry's items. The skill says how to start and drive the product; it starts it on the port the
  project uses, since there is only ever one. The rule passes through
  ([03](03-moves.md#pass-through)), ranked straight after `manual-job`, and takes a fleet slot like
  any worker, so the fleet's cap holds.
- **`look`**: the v1 local run ([v1 23](../v1/23-local-runs.md)), brought up under
  `localRun.instruction` and held until the operator stops it or the run limit passes.

The page shows the run's steps as they happen: checkout, start, sign-in, driving the plan, report.
The harness records _Check out_ itself, and _App answering_ the first time `localQueue.url` answers;
the worker reports the rest with _`local_queue_step`_, so the page never guesses. The worker ends the
run with _`local_queue_report { result, summary }`_ (`passed`, `failed` or `skipped`), which tells the
goal's supervisor with a `local_queue` event. Its origin is `issue:<goal>:local:<run id>`.

## Hard limits

The harness checks these every ten seconds while a run is live. None of them asks a model.

| Limit | Trips when                                                           | Key                       |
| ----- | -------------------------------------------------------------------- | ------------------------- |
| Start | `localQueue.url` has not answered this long after the run began.     | `localQueue.startLimitMs` |
| Run   | The run has lasted this long.                                        | `localQueue.runLimitMs`   |
| Stall | The worker has written no output and reported no step for this long. | `localQueue.stallLimitMs` |

A kill stops the worker (or, for a `look`, the local run), so the port is free for the next entry.
The entry is set `killed`, its `kills` count goes up, and a feed row names the limit. The environment
supervisor gets a `local_queue` event naming the limit and whether it may put the entry back. A new
commit resets `kills`.

The environment supervisor may put a killed entry back once. A second kill on the same commit leaves
it `killed`, and only the operator can put it back, from the page's _Run again_.

## The environment supervisor

One more supervisor, like the fleet's ([19](19-fleet-supervisor.md#one-more-supervisor)): woken,
budgeted, renewed and recorded as [02](02-supervisor.md) says, under its own reserved goal. It is
never retired. Its prompt is the `PromptId` _`environment-supervisor`_.

**It owns the queue's order.** It reads the priorities ranking ([14](14-priorities.md)) and what each
entry is for, and puts the queue in order. A customer escalation goes before a merged goal nobody is
waiting on.

**It is woken by:** an entry added or updated, a run ending, a kill, an answer to its own card, and
its own timer.

**Its tools:**

- _`local_queue_read`_ reads the queue, the running entry and the priorities ranking.
- _`local_queue_order { entries: [{ id, reason }] }`_ sets the order, with a reason for each.
- _`local_queue_drop { id, reason }`_ removes an entry and tells the goal's supervisor why.
- _`local_queue_requeue { id, reason }`_ puts a killed entry back, within the limit above.
- `notify_supervisor`, to tell a goal's supervisor something about its entry.
- `ask_operator`, `notes_write`, `timer_set` and `hold`, as every supervisor has.

**What it never does:** start or stop a run (the harness does both), pick a goal's move, write code,
or change the hard limits. Its job is judgment: which entry goes next, and whether a failure is the
environment's fault or the code's. When a kill looks like the environment's fault, for example the
seed script timing out, it says so in a note and asks the operator before running the entry again.

## What a run records

The worker reports each item with `evidence_record`, with its video and screenshot, as a `local`
item does today ([04](04-post-merge.md#evidence)). The entry ends `passed`, `failed` or `skipped`
(nothing a user can see changed, as [v1 32](../v1/32-local-validation.md#nothing-to-see) allows for
`auto` rows). The goal's supervisor gets the reading as an `evidence` event and decides what to do.

### Videos and screenshots

Each run has its own capture folder, `<run id>/` inside the goal's validation directory. The brief
tells the worker to save each item's video and screenshots in `<run id>/<item id>/` (the
`test-local` script's `--out`), and to take a screenshot at each point worth seeing, not only the
end. The item's video is also passed to `evidence_record` as its `capture`, so the goal's page shows
it too.

The Local tab lists every video and screenshot in that folder, up to three folders deep and sixty
files, labelled by the subfolder (the item) it sits in. Anything that is not a video (`.webm`,
`.mp4`) or an image (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`) is not listed. Each is served from
`GET /validation-captures/local/:entry/:name`, signed per entry where the deployment has an artifact
key, and only when the listing has that name.

A failure on the integration branch, after the merge, dispatches no fix by itself. What fails there
may not be this goal's, so the goal's supervisor decides.

## In the cockpit

The queue page is a tab of its own, _Local_, always in the top nav; with the queue off it says so and
names the key that turns it on. While the queue is on, the header's _Local_ chip opens it instead of
the _Running locally_ modal. From top to bottom it shows:

- **Now running**: the goal, why it is there and who asked, the commit and whether the integration
  branch was merged in, the app's URL and whether it answers, cost, the steps so far, and the step
  now running. Stop. Its videos and screenshots, as they are saved.
- **Record a flow**: a goal, an optional branch and a line saying what to record. It queues a
  `preview` asked by `operator` ([42](42-previews.md#an-operators-recording)).
- **Up next**: the entries in order, each with its `orderReason`, its ref and who asked. Remove. A
  button asks the environment supervisor to reorder. Pause holds the queue.
- **Recent**: settled entries, and for a kill, the limit that tripped. _Run again_ on a killed or
  blocked one. Each run's videos and screenshots, folded behind a count (_Show 1 video · 3
  screenshots_).
- **Supervisor notes**: the environment supervisor's open questions and notes.

A chip in the header (_Local: #n · 3 waiting_) opens the tab from anywhere.

> **Not yet built:** the goal's page saying where the goal is in the queue, and a button there to
> add it.

The word `waiting for a slot` is not used. An entry is `queued`, at position _n_.

## What it replaces

With `localQueue.on`:

- The automatic press ([v1 32](../v1/32-local-validation.md#the-automatic-press)) and rule
  `local-validation` are not run. The harness's own entries take the press's place.
- A goal's supervisor queues `local` items instead of dispatching them
  ([04](04-post-merge.md#local-items)).
- The one-at-a-time rule of [v1 23](../v1/23-local-runs.md#one-at-a-time) stands. Starting a run
  from the old route queues a `look` entry instead of swapping what is running.

With it off, all of these behave as before.

## Configuration

| Key                       | Default      | What it does                                                                                                                 |
| ------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `localQueue.on`           | `false`      | Turns the queue and its supervisor on.                                                                                       |
| `localQueue.url`          | `''`         | Where the product answers once it is up. The start limit reads it.                                                           |
| `localQueue.startLimitMs` | `300000`     | Five minutes for the product to answer.                                                                                      |
| `localQueue.runLimitMs`   | `1200000`    | Twenty minutes for a whole run.                                                                                              |
| `localQueue.stallLimitMs` | `300000`     | Five minutes with no output and no step.                                                                                     |
| `localQueue.skill`        | `test-local` | The project's skill a run's brief names, a plain name or `plugin:skill` ([07](07-project-knowledge.md#where-a-skill-lives)). |
