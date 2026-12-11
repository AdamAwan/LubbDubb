---
summary: 'Whether a pull request is worth running locally for screenshots and a video, asked and recorded apart from proof'
area: integrations
owns:
  - src/types/previews.ts
  - src/store/schema/previews.ts
  - src/supervisor/tools/previewDecide.ts
  - .claude/skills/preview/**
---

# Previews

A proof plan ([post-merge](post-merge.md)) says how we will know a change works on the environments it
reaches. A **preview** answers a different, cheaper question: _what does it look like, and does the
flow make sense?_ It runs the change from a checkout, on the machine's one local environment
([local-queue](local-queue.md)), and keeps screenshots and a video for the person who reviews and
describes the pull request.

The two are kept apart on purpose. A preview is quick and visual and proves nothing about a real
environment: a change that talks to infrastructure nobody can run locally can look right in a
preview and still be wrong. A proof plan can come late, once all the parts have merged, but a
preview is wanted while the pull request is open. So a preview is not a proof plan item, and a proof
plan never waits on one.

Whether a change is worth previewing is the project's call. A product that runs whole on a laptop
previews most interface changes; one whose work is mostly cloud wiring previews little. The project
says which in its `preview` skill ([project-knowledge](project-knowledge.md#the-starting-set)); the harness asks
the question at the right moment and records the answer.

## Invariants

- **Every preview decision is recorded, yes or no, with its reason, against the pull request it is for, and written to the feed.** A pull request nobody previewed reads as _not previewed, because…_, never as nothing. → [§](#the-decision) · `test/previews.test.ts`
- **A goal's open pull request with no decision is named in every wake message as waiting for one**; one decided on an older head says so. → [§](#when-it-is-asked) · `test/previews.test.ts`
- **A preview proves nothing.** It is never a proof plan item, its run writes no `evidence` and tells the goal's supervisor nothing a verdict counts, and nothing waits on it. → [§](#what-it-is-not) · `test/previews.test.ts`
- **A _yes_ runs only on the local queue.** With `localQueue.on` unset the decision is recorded as not run, and says so. → [§](#running-it) · `test/previews.test.ts`
- **An operator's recording is a `preview` entry with its own `show`, on the branch the operator names**; it needs no decision and no pull request. → [§](#an-operators-recording) · `test/localQueueRecord.test.ts`
- **The decision is the goal's own pull request's:** `preview_decide` refuses a pull request that is not one of its goal's open ones. → [§](#the-decision) · `test/previews.test.ts`

## When it is asked

The question belongs to a goal's open pull request. Each wake message lists the goal's open pull
requests under _Previews_ ([supervisor](supervisor.md#the-wake)):

- **not decided**: the supervisor is asked to call `preview_decide` for it;
- **decided on an older head**: the newest decision, and that the branch has moved since. The
  supervisor decides again only if the push changed what a person would see;
- **decided**: the newest decision and, for a _yes_, where its run stands.

Nothing forces the answer on the turn the pull request opens. The line stays in every wake until it
is answered, so a goal that never decides is visible in every wake and on its page.

## The decision

_`preview_decide { pr, worth, show, reason }`_ is a free move of a goal's supervisor
([moves](moves.md#free-moves)).

| Field    | What it holds                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------ |
| `pr`     | The pull request it is for. Must be one of the goal's open pull requests.                        |
| `worth`  | `true` to preview it, `false` not to.                                                            |
| `reason` | One line: why it is or is not worth it, e.g. _needs a real Azure queue to run_. Stored as `why`. |
| `show`   | For a _yes_: what to show, in a sentence or two: the pages, the flow, the states.                |

The supervisor decides with the project's preview skill, `supervisor.previewSkill` (`preview` by default), when the project has one, and otherwise by
the built-in guidance: preview a change a person can see or click through; skip one with nothing to
see, or one whose changed path needs something the local environment cannot run.

_Table `previews`_, one row per decision, append-only; the newest row for a pull request is its
decision:

| Field     | What it holds                                                               |
| --------- | --------------------------------------------------------------------------- |
| `goal`    | The goal.                                                                   |
| `pr`      | The pull request.                                                           |
| `head`    | The pull request's head commit when it was decided, where the harness knew. |
| `worth`   | Yes or no.                                                                  |
| `why`     | The reason.                                                                 |
| `show`    | What to show; null for a _no_.                                              |
| `entry`   | The local queue entry it asked for; null for a _no_ or a _yes_ not run.     |
| `skipped` | Why a _yes_ was not run (the queue is off); otherwise null.                 |

Each decision writes an `action` feed row: _preview #12: yes — new settings page_, or _preview #12:
no — needs a real Azure queue_.

## Running it

A _yes_ asks the local queue ([local-queue](local-queue.md#the-entry)) for an entry of kind
`preview` on the pull request's branch, asked by `supervisor`, with the reason as its line. The
environment supervisor orders it with the rest; the harness runs it as it runs a `test` entry:
brought up to date with the integration branch, started only on an environment found free
([local-queue](local-queue.md#before-a-run-starts)), one read-only worker under rule `local-queue-run`,
held to the same hard limits.

The brief differs. It names the local test skill, `localQueue.skill`, for starting and driving the product, and the
decision's `show` for what to drive. The worker takes screenshots at each point worth seeing and
records a video of the flow, saved in the run's capture folder, and ends with `local_queue_report`:
`passed` when it showed what it was asked to, `failed` when the product would not show it (the page
errors, the flow breaks), `skipped` when there was nothing to see after all. It records no evidence:
the worker holds `evidence_record`, as every `local-queue-run` worker does, but the tool refuses a
worker whose run is a preview, during the run and after it.

With `localQueue.on` unset, a _yes_ is recorded with `skipped` saying the queue is off, and the
supervisor is told so. Nothing else starts the environment for it.

A goal has at most one open entry of each kind, so a preview waits beside a `test` entry for the
same goal rather than replacing it. Deciding _yes_ again while the preview is still queued updates
that entry's line and keeps its place.

## What it is not

- **Not proof.** A preview is never an item of the proof plan, writes no `evidence` row and counts
  toward no verdict ([post-merge](post-merge.md#the-verdict)). Its end reaches the goal's supervisor as a
  `local_queue` event, for information.
- **Not a gate.** Nothing waits on a preview: not the merge, not the proof plan, not the verdict.
- **Not posted.** The harness puts nothing on the pull request. The screenshots and video are for
  the person who describes it ([pull-request-descriptions](pull-request-descriptions.md)): they attach what they want.

## In the cockpit

The goal page's supervisor pane has a _Previews_ section beside the proof plan. One line per pull
request: _not decided_, or the newest decision, yes or no, with its reason and what it was asked to
show, and for a _yes_ where its run stands (queued at _n_, running, passed, failed, not run) with a
link to its videos and screenshots. The Local tab tags a `preview` entry _preview_.

## An operator's recording

The operator can ask for a preview directly: _spin up `main` and record the flow for applying a
workflow to book checkouts_. From the Local tab's _Record a flow_, or
`POST /api/local-queue { issue, kind: 'preview', ref?, show }`, it queues a `preview` entry asked by
`operator`:

- `issue` is the goal it is filed under, so its captures sit in that goal's validation folder and its
  report reaches that goal's supervisor. It needs no open pull request and no `preview_decide`.
- `ref` is any branch; left out, the goal's open pull request's branch, else the integration branch.
- `show` is stored on the entry and is what the worker drives, records and screenshots. A preview
  with a decision behind it reads its `show` from the decision when the entry has none.

It runs exactly as a supervisor's _yes_ does: same queue, same brief, same hard limits, no evidence.
