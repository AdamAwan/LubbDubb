# Trying v2

A short guide for running the `v2` branch beside an existing v1 install.

## Before you start

- **Stop v1 first.** v1 and v2 must not run at the same time against one tracker: both would act on
  the same watched tickets, and nothing detects it.
- **Your v1 data is safe.** v2 uses its own database file, `.lubbdubb/lubbdubb-v2.sqlite`, so it
  starts with no history and reads the tracker afresh. If your config or `LUBBDUBB_DB` sets `dbPath`
  explicitly, v2 uses what you set: point it somewhere new.
- **To go back:** stop v2, check out `main`, start as usual. Nothing v2 wrote is read by v1.
- **Starting fresh is the default.** To have v2 carry on with what v1 has in flight instead, see
  [Migrating in-flight work from v1](#migrating-in-flight-work-from-v1) before the first start.

## Run it

```
git fetch origin && git checkout v2
npm ci
npm start
```

Your existing `lubbdubb.config.json` is used as it is. Two keys matter on day one
([09](spec/09-configuration.md)):

| Key                | Default        | What it does                                                    |
| ------------------ | -------------- | --------------------------------------------------------------- |
| `decider`          | `"supervisor"` | `"rules"` gives you v1's behaviour back, with no supervisors.   |
| `supervisor.model` | `"haiku"`      | The model each supervisor turn runs on. Uses your Claude login. |

## What to look at

1. **The Feed tab.** Every supervisor writes here as it wakes: why it woke, what it chose and why,
   and when it will look again. This is the fastest way to judge whether it is making good calls.
2. **A goal's Supervisor pane** (open a goal). Its status, what it has picked, its proof plan and the
   evidence. What the rules offer and it has not yet chosen is not drawn there yet.
3. **Needs you.** Cards a supervisor raised look like any other ask. A proof plan arrives as a card
   to accept or send back.

## What to expect

- A watched ticket gets a supervisor the first time the rules offer a move for it, and it wakes then
  to read its goal. A ticket whose next step is yours or a running worker's (a pull request in
  review, a close-out) gets one later, when a move is offered. Wakes are budgeted
  ([02](spec/02-supervisor.md#budget)), so a large backlog fills in over a while rather than all at
  once.
- Nothing is dispatched for a goal until its supervisor picks it. A goal that looks idle is either
  waiting on its supervisor's next wake or waiting on you.
- Outbound acts are authorized exactly as in v1. A supervisor cannot merge or reply by itself.

## Migrating in-flight work from v1

v2 can start on a copy of v1's database and carry on from where v1 stopped
([09](spec/09-configuration.md#migrating-from-v1)). Tested on a v1 database with goals at every
stage (`test/migrateFromV1.test.ts`):

1. **Stop v1 with Ctrl-C** and let it finish shutting down. Its running workers are stopped and
   marked interrupted, to be resumed later.
2. **Copy the database:** `git checkout v2 && npm ci && npm run migrate:v1`. It copies
   `.lubbdubb/lubbdubb.sqlite` to `.lubbdubb/lubbdubb-v2.sqlite`, and refuses if v1 still has the file
   open (or crashed: start and stop v1 once), or if a v2 database is already there. If your config
   sets `dbPath`, pass `--from <v1 file> --to <new file>` and point `dbPath` at the new one. v1's file
   is only read.
3. **Add `"startPaused": true` to `lubbdubb.config.json`**, then `npm start`. Pressing Pause after
   boot is not enough: the pause is not stored, and the first cycle runs before you can press it.
4. **Settle the orphaned runs first.** Every worker v1 was running is listed in the cockpit as
   orphaned by a restart, and **nothing moves — no cycle, no supervisor — until each is restored,
   requeued or removed.** Restore resumes the worker's own Claude session in its worktree. A worker
   from v1's `raw` mode has no session and can only be requeued (a fresh worker on the same branch)
   or removed. Settle a run before answering its worker's question if you can; an answer given first
   is still delivered when the run is restored, but is lost if the run is requeued or removed.
5. **Read the Feed.** Supervisors wake for goals with a move on offer and pick while paused; nothing
   is dispatched. Answer any open asks; plan approvals and worker questions from v1 still work.
6. **Press Resume**, and remove `startPaused` from the config.

What to expect:

- Goals pick up mid-flight: a plan awaiting approval stays awaiting it, a part already in review is
  not redone, and the next unstarted part is what gets offered.
- A goal with nothing to decide now — a part in review, a close-out waiting on you — has no
  supervisor until a move is offered for it. A goal v1 already merged gets no post-merge proof plan;
  v1's assessment of it stands.
- Requeued runs and other work with no goal run without asking a supervisor, as they do in v2 anyway.
- **Going back:** v1's original file is untouched, so checking out `main` and starting v1 resumes from
  where you copied it; anything done under v2 is not in it.

## Post-merge proof

A supervisor can write a proof plan and gather evidence with no setup, but it does this far better
when the project tells it how. Copy [`project-skills/`](project-skills/README.md) into your product
repository's `.claude/skills/` and edit the placeholders. The same skills work hands-on in Claude
Code for teammates who do not run LubbDubb.

## Conversations

A supervisor opens a conversation only when a Claude chat is running the listen loop
(`/lubbdubb:listen`). With none listening it raises a card instead, so nothing is lost
([05](spec/05-reaching-the-operator.md)).

## If something looks wrong

- **A supervisor is not waking:** the Feed shows an `ERROR` row with why, and after three failures a
  card says so.
- **It is spending too much:** lower `supervisor.fleetWakesPerHour` (60 by default, across every
  goal) or `supervisor.wakesPerHour` (12 per goal). A feed row
  with no goal saying _wakes held_ means the fleet's hourly budget is spent and events are waiting.
- **Its choices look poor:** set `supervisor.model` to `"sonnet"`. It judges better and costs roughly
  ten times the usage per wake.
- **You want v1 behaviour now:** set `decider` to `"rules"` and restart.
