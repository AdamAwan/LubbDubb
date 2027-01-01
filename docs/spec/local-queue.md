---
summary: 'One queue for the one local environment, its supervisor, hard limits and tab'
area: core
owns:
  - src/localQueue/**
  - src/system/systemLocalQueue.ts
  - src/store/localQueue.ts
  - src/store/schema/localQueue.ts
  - src/types/localQueue.ts
  - src/wire/localQueue.ts
  - src/server/routes/localQueue.ts
  - src/supervisor/tools/localQueueAdd.ts
  - src/mcp/tools/localQueue*.ts
  - src/localRun/ports.ts
  - src/dispatcher/rules/localQueueRun.ts
  - web/src/components/LocalQueue*.tsx
---

# The local queue

Without the queue, local testing runs through two paths that do not know about each other: a goal's
supervisor dispatching a `local` proof item itself ([post-merge](post-merge.md#local-items)), and
local validation's automatic press and `local-validation` rule
([validation](validation.md#the-automatic-press)). The second puts its validator on the goal's menu,
where it waits for a pick that might never come while the fleet sits idle. The queue replaces both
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
- **A run starts only on an environment the harness found free.** Before a `test` or `preview` starts, a local run, processes started in the local-run checkout, or anything already answering at `localQueue.url` is a holder: no worker is dispatched, the head entry is `blocked` with a reason that names the holder, the environment supervisor is told once, nothing else starts until it is free, and then the blocked entry goes back first. → [§](#before-a-run-starts) · `test/localQueueHolds.test.ts`
- **A stack nobody owns is taken down, or said to be up.** A local run settled at boot without being brought back has the stop instruction run in its checkout; Stop with nothing running takes down a v1 run or its checkout's processes that hold the environment; whatever still listens afterwards is an error the operator sees and a holder the queue names. → [§](#a-stack-nobody-owns) · `test/localQueueHolds.test.ts`
- **_App answering_ means this run's product answered, and is never forgotten.** It is recorded only for a run that found the environment free when it started, and read from the entry's `steps`, not the desk's memory, so a restart neither forgets it nor kills a run that had answered. → [§](#running-the-head) · `test/localQueueHolds.test.ts`
- **An item runs on the integration branch only once the work it tests has landed there.** An item that names its pull request's `branch` waits for that pull request; one that names none waits until the goal has no pull request open. → [§](#which-branch) · `test/localQueueHolds.test.ts`
- **`local_queue_add` queues only a proof plan's `local` items.** On a goal whose newest proof plan has none, or no plan, it refuses and queues nothing. → [§](#the-entry) · `test/localQueueHolds.test.ts`
- **`local_queue_add` never guesses a branch.** With more than one open pull request and none chosen it refuses, naming them; it never falls back to the integration branch for work that has not landed there. → [§](#which-branch) · `test/localQueueHolds.test.ts`
- **A run tests the goal's code with the latest integration branch merged in, and pushes nothing.** A branch that is behind is merged in the run's own detached checkout. A conflict blocks the entry and tells the goal's supervisor. → [§](#up-to-date) · `test/localQueue.test.ts`
- **Hard limits kill a run in code, never by a model's judgment.** Each kill names the limit that tripped and is written to the feed. → [§](#hard-limits) · `test/localQueue.test.ts`
- **An entry killed twice on the same commit is not run again until the operator puts it back.** → [§](#hard-limits) · `test/localQueue.test.ts`
- **The environment supervisor orders and drops entries; it never runs one, picks a goal's move or changes code.** Every change it makes to the order carries a one-line reason, which the page shows. → [§](#the-environment-supervisor) · _no test_
- **A goal has at most one open entry of each kind.** Asking again updates the open entry and keeps its place; a running entry keeps the items its worker was given. → [§](#the-entry) · `test/localQueue.test.ts`
- **A reading is an `evidence` event on the goal**, the same as any other proof item's, and gates nothing. The run ends only when its worker calls `local_queue_report`, or a limit or the operator ends it; a worker that ends without reporting leaves the entry `blocked`. → [§](#what-a-run-records) · `test/localQueue.test.ts`
- **A run's videos and screenshots are what its own capture folder holds, and only those are served.** The route takes a name, but serves it only if the folder's listing has it, and the listing holds only media, so nothing else in the goal's validation directory can be named. → [§](#what-a-run-records) · `test/localQueueCaptures.test.ts`
- **With `localQueue.on` set, nothing else starts the environment.** The automatic press and rule `local-validation` are not run, the old start route queues a `look`, and a local run already live when the queue came on is a holder the queue waits behind. → [§](#what-it-replaces) · `test/localQueueHolds.test.ts`
- **On Windows the port lister reads the process table only when a listening pid is new to it, or it is stale.** → [§](#the-port-lister-on-windows) · `test/localRunWatch.test.ts`

## The entry

_Table `local_queue`_. One row per request:

| Field         | What it holds                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal`        | The goal it tests.                                                                                                                                                |
| `kind`        | `test`: a worker runs the items. `preview`: a worker shows the change ([previews](previews.md)). `look`: the environment is brought up for the operator and held. |
| `items`       | The proof plan's `local` items to run. Empty for `look`.                                                                                                          |
| `ref`         | What to run: a pull request's branch, or the integration branch once the work it tests has landed ([which branch](#which-branch)).                                |
| `askedBy`     | `supervisor` (the goal's), `harness` or `operator`.                                                                                                               |
| `why`         | One line from whoever asked.                                                                                                                                      |
| `position`    | Its place in the queue.                                                                                                                                           |
| `orderReason` | The environment supervisor's one line on why it is in that place.                                                                                                 |
| `status`      | `queued`, `running`, `passed`, `failed`, `killed`, `skipped`, `blocked` or `dropped`.                                                                             |
| `commit`      | The commit the run tested, once it starts, with `head` and `integration`: the two it was made from.                                                               |
| `steps`       | The steps the worker has reported, each with its time and a line of detail.                                                                                       |
| `kills`       | How many times a hard limit has killed it on this commit.                                                                                                         |
| `show`        | For a `preview` the operator asked for: the flow to drive and record ([previews](previews.md#an-operators-recording)). Null otherwise.                            |

An entry is added three ways, and a preview a fourth ([previews](previews.md#running-it)):

- **By a goal's supervisor**, with the free move _`local_queue_add { items, pr?, reason }`_, whose `reason` is stored as the entry's `why`. It replaces
  `run_agent { readOnly: true }` for `local` items ([moves](moves.md#free-moves)). Its reply carries
  the `ref` it chose and a line saying why, which the supervisor is told to check. It is refused when
  the goal's newest proof plan has no `local` item: there is nothing to run, and an entry would hold
  the environment for nothing ([validation — The bar](validation.md#the-bar)).
- **By the harness**, for a goal whose work has landed on the integration branch
  ([environments](environments.md#recording-a-landing)) while its proof plan still has a `local` item
  with no passing reading whose own work has landed ([which branch](#which-branch)). This replaces the
  automatic press.
- **By the operator**, through `POST /api/local-queue { issue, kind?, ref?, show?, why? }`, or by
  starting a local run from the old _Running locally_ panel, which queues a `look`. `ref` defaults to
  the goal's open pull request's branch, else the integration branch; `show` is accepted only with
  kind `preview` ([previews](previews.md#an-operators-recording)).

A goal with an open entry (`queued` or `running`) of the same kind that asks again updates its `why`,
and while it is queued its items and `ref`. The entry keeps its place. A running entry keeps its items:
its worker's brief named them when it was dispatched, so new items would make the entry claim work its
worker was never asked to do, and its readings would be judged against the wrong list. Items wanted
after a run has started are asked for once it ends. A goal may have one open entry
of each kind. `local_queue_add` for another branch while the goal's `test` entry is running is refused;
while it is queued the entry moves, and the reply says from where.

## Which branch

A goal's work can be split across more than one pull request, landing one at a time. The proof plan
ties a `local` item to the part it tests by the item's `branch`: the branch of that pull request
([post-merge](post-merge.md#local-items)). The item's text is never read for it. A goal's pull requests
are those the work graph or the issue's link puts under it, open or merged; a closed, unmerged one
is no branch to test (`src/localQueue/goalPrs.ts`).

**The harness's own entries** take, of a goal's `local` items with no passing reading, only those
whose work is on the integration branch: an item with a `branch` once a pull request on that branch
has landed there, and an item with none once the goal has no pull request left open. The rest wait
for the goal's supervisor, who queues them on their pull request's branch. Queuing them on the
integration branch tested a branch without them, and the worker rightly reported the change absent.

**`local_queue_add`** chooses, in order: the open pull request named by `pr`, which must be one of
the goal's; else the one the items' `branch` names (or the integration branch when that pull request
has landed there); else the goal's only open pull request; else the integration branch, when some of
the goal's work has landed there. Items naming different branches, more than one open pull request
with none chosen, or a goal with nothing open or landed are refused, with the reason. It never falls
back to the integration branch for work that has not landed there.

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
  branch does, as for any `local` item ([post-merge](post-merge.md#local-items)).

## Before a run starts

Only one checkout can hold the environment, and the project's own tooling rightly refuses to start
over another checkout's stack. A worker dispatched into a held environment learns nothing the harness
could not have told it and ends `unknown`. So before a `test` or `preview` starts, the harness asks
what holds the environment, in this order:

1. **The local run** ([local-runs](local-runs.md)), while its row is live, including one that
   was live when the queue came on.
2. **Processes started in the local-run checkout** (`localRunRoot`) that are listening, which no row
   owns ([a stack nobody owns](#a-stack-nobody-owns)). The harness finds them as the local-run panel
   does, by `src/localRun/ports.ts`; where it cannot list them, it does not guess.
3. **Anything already answering at `localQueue.url`.** The harness cannot name it, and says so.

If something holds it, no worker is dispatched. The entry ends `blocked` with a reason naming the
holder, the end goes to the environment supervisor (once: the queue then holds, it does not block
entry after entry), and the goal's supervisor is told its run waits. What holds it is kept in
`localQueue.heldBy` and shown on the page. Each pulse the harness asks again; once nothing holds it,
the blocked entry is put back at the head and the queue goes on. Where the holder is the local run or
its checkout, the page's Stop takes it down. A `look` is not checked: it is the local run, whose start
stops what was there first.

When nothing holds it, the harness records the step _Environment free_ before _Check out_.

## A stack nobody owns

A local run that was live when the harness went and is not brought back
([local-runs](local-runs.md#coming-back-after-a-restart): no resume instruction, outside the resume
window, gone mid-stop, or its checkout missing) is settled. Settled and left alone, its stack would
hold the ports for days behind a row that said stopped, and every queued test after it would end
`unknown`.

- **Settled at boot is taken down.** The row still settles at once, and the configured stop
  instruction is then run in a fresh session in the run's checkout, as a stop with no session holding
  the run does. The outcome is added to the row's note. With no stop instruction, or no checkout, the
  note says that nothing could take it down.
- **Stop reaches it.** `LocalRunner.stop` with no live row looks for processes started in the
  local-run checkout that are listening, and runs the stop instruction there when it finds any. With
  the queue on and nothing running, the queue's Stop does the same when the environment is held by
  the local run or its checkout. At boot with no live row, the harness does it once.
- **Said where both can see it.** Whatever started in the checkout still listens after the stop is
  recorded as an error naming the checkout and the ports, for the operator, and is the holder the
  queue names to the environment supervisor ([before a run starts](#before-a-run-starts)).

## Running the head

Each pulse, when nothing is running, the queue is not paused and nothing holds the environment, the
harness starts the entry at position 1:

- **`test`** and **`preview`**: one read-only `code` worker under rule _`local-queue-run`_, at the commit above. Its
  brief names the project's local test skill, `localQueue.skill` ([project-knowledge](project-knowledge.md#the-starting-set)), and
  the entry's items. The skill says how to start and drive the product; it starts it on the port the
  project uses, since there is only ever one. The rule passes through
  ([moves](moves.md#pass-through)), ranked straight after `manual-job`, and takes a fleet slot like
  any worker, so the fleet's cap holds.
- **`look`**: the local run ([local-runs](local-runs.md)), brought up under
  `localRun.instruction` and held until the operator stops it or the run limit passes.

The page shows the run's steps as they happen: checkout, start, sign-in, driving the plan, report.
The harness records _Environment free_ and _Check out_ itself, and _App answering_ the first time
`localQueue.url` answers; the worker reports the rest with _`local_queue_step`_, so the page never
guesses. Because the harness found nothing answering when the run started, an answer since is this
run's product, and the page says so; a run with no _Environment free_ step (one started before the
check existed) is shown as answering but not confirmed as its own. Whether it answered is read from
the entry's steps, never held in the desk's memory: the harness restarts itself, and a fact kept in
memory was lost with it, after which the start limit killed a run that had answered. Nothing else
about a running entry is held only in memory; a start interrupted mid-way leaves the entry `queued`.

The brief ends with a section the harness appends, _What the checkout holds_: for an open pull
request's branch, that it is that pull request's and the change is expected in it; for the
integration branch after the goal's work landed, that the work has landed, the checkout contains it
and is the right thing to test; otherwise that the branch was named by whoever asked and whether it
holds the change is not known. A worker told only the ref refused a correct integration-branch
checkout because the project's skill says such a checkout never has the change. The worker ends the
run with _`local_queue_report { result, summary }`_ (`passed`, `failed` or `skipped`), which tells the
goal's supervisor with a `local_queue` event. Its origin is `issue:<goal>:local:<run id>`.

## Hard limits

The harness checks these every ten seconds while a run is live. None of them asks a model.

| Limit | Trips when                                                                     | Key                       |
| ----- | ------------------------------------------------------------------------------ | ------------------------- |
| Start | `localQueue.url` has not answered this long after the run began, by its steps. | `localQueue.startLimitMs` |
| Run   | The run has lasted this long.                                                  | `localQueue.runLimitMs`   |
| Stall | The worker has written no output and reported no step for this long.           | `localQueue.stallLimitMs` |

A kill stops the worker (or, for a `look`, the local run), so the port is free for the next entry.
The entry is set `killed`, its `kills` count goes up, and a feed row names the limit. The environment
supervisor gets a `local_queue` event naming the limit and whether it may put the entry back. A new
commit resets `kills`.

The environment supervisor may put a killed entry back once. A second kill on the same commit leaves
it `killed`, and only the operator can put it back, from the page's _Run again_.

## The environment supervisor

One more supervisor, like the fleet's ([fleet-supervisor](fleet-supervisor.md#one-more-supervisor)): woken,
budgeted, renewed and recorded as [supervisor](supervisor.md) says, under its own reserved goal. It is
never retired. Its prompt is the `PromptId` _`environment-supervisor`_.

**It owns the queue's order.** It reads the priorities ranking ([priorities](priorities.md)) and what each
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
- `ask_operator`, `card_withdraw`, `notes_write`, `timer_set` and `hold`, as every supervisor has.

**What it never does:** start or stop a run (the harness does both), pick a goal's move, write code,
or change the hard limits. Its job is judgment: which entry goes next, and whether a failure is the
environment's fault or the code's. When a kill looks like the environment's fault, for example the
seed script timing out, it says so in a note and asks the operator before running the entry again.

## What a run records

The worker reports each item with `evidence_record`, with its video and screenshot, as a `local`
item does today ([post-merge](post-merge.md#evidence)). The entry ends `passed`, `failed` or `skipped`
(nothing a user can see changed, as [validation](validation.md#nothing-to-see) allows for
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
names the key that turns it on. With the queue off, the tab's _Running locally_ button opens the running-locally panel instead. Each part is a card of its own, _Recent_ and _Supervisor notes_ in a narrower column beside the
rest. From top to bottom it shows:

- **Now running**: the goal, why it is there and who asked, the commit and whether the integration
  branch was merged in, the app's URL and whether it answers and whose answer it is, cost, the steps
  so far, and the step now running. Stop. Its videos and screenshots, as they are saved. With nothing
  running and the environment held, _Held by something else_: what holds it and since when, with Stop
  where the harness can take it down, and otherwise that it must be stopped by hand.
- **Record a flow**: a goal, an optional branch and a line saying what to record. It queues a
  `preview` asked by `operator` ([previews](previews.md#an-operators-recording)).
- **Up next**: the entries in order, each with its `orderReason`, its ref and who asked. Remove. A
  button asks the environment supervisor to reorder. Pause holds the queue.
- **Recent**: settled entries, and for a kill, the limit that tripped. _Run again_ on a killed or
  blocked one. Each run's videos and screenshots, folded behind a count (_Show 1 video · 3
  screenshots_).
- **Supervisor notes**: the environment supervisor's open questions and notes.

> **Not yet built:** the goal's page saying where the goal is in the queue, and a button there to
> add it.

A queue entry is never worded `waiting for a slot`: it is `queued`, drawn under **Up next** at its
position _n_. That phrase is a local validation's — the Validate pane's press, which the queue does not
take over — while it waits for an agent slot ([validation](validation.md#local-validation-in-the-cockpit)).

## What it replaces

With `localQueue.on`:

- The automatic press ([validation](validation.md#the-automatic-press)) and rule
  `local-validation` are not run. The harness's own entries take the press's place.
- A goal's supervisor queues `local` items instead of dispatching them
  ([post-merge](post-merge.md#local-items)).
- The one-at-a-time rule of [local-runs](local-runs.md#one-at-a-time) stands. Starting a run
  from the old route queues a `look` entry instead of swapping what is running.
- A local run already live when the queue is turned on is not adopted and not stopped by the queue: it
  is a holder ([before a run starts](#before-a-run-starts)), the queue waits behind it, and the
  operator stops it from the page.

With it off, none of this applies.

## Configuration

| Key                       | Default      | What it does                                                                                                                             |
| ------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `localQueue.on`           | `false`      | Turns the queue and its supervisor on.                                                                                                   |
| `localQueue.url`          | `''`         | Where the product answers once it is up. The start limit reads it.                                                                       |
| `localQueue.startLimitMs` | `300000`     | Five minutes for the product to answer.                                                                                                  |
| `localQueue.runLimitMs`   | `1200000`    | Twenty minutes for a whole run.                                                                                                          |
| `localQueue.stallLimitMs` | `300000`     | Five minutes with no output and no step.                                                                                                 |
| `localQueue.skill`        | `test-local` | The project's skill a run's brief names, a plain name or `plugin:skill` ([project-knowledge](project-knowledge.md#where-a-skill-lives)). |

## The port lister on Windows

The local environment's port lister runs every ten seconds. The listening sockets come from
`netstat -ano -p TCP` and `-p TCPv6`, which are native and fast; `Get-NetTCPConnection` outran the
command timeout on a busy machine. PowerShell reads only the process table, which `owners` needs for
command lines. A listening row is told by its remote end, `*:0`, not by its state column, which
Windows translates. A command killed by the timeout is recorded as having timed out, with the
timeout that killed it, rather than as the bare command line `execFile` reports.

`Win32_Process` is slow on a busy machine too, so **the process table is held** and read again only
when `netstat` shows a listening pid the held table does not know (`tableCovers`), or when it is five
minutes old. A new listener is a new pid, so it is never missed; a command line does not change while
its process lives, so a held row cannot go wrong except through pid reuse, which the age bound
limits. When PowerShell does run, it has thirty seconds; `netstat` keeps eight.
