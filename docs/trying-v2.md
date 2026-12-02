# Trying v2

A short guide for running the `v2` branch beside an existing v1 install.

## Before you start

- **Stop v1 first.** v1 and v2 must not run at the same time against one tracker: both would act on
  the same watched tickets, and nothing detects it.
- **Your v1 data is safe.** v2 uses its own database file, `.lubbdubb/lubbdubb-v2.sqlite`, so it
  starts with no history and reads the tracker afresh. If your config or `LUBBDUBB_DB` sets `dbPath`
  explicitly, v2 uses what you set: point it somewhere new.
- **To go back:** stop v2, check out `main`, start as usual. Nothing v2 wrote is read by v1.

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

- On first boot every watched ticket gets a supervisor, and each wakes once to read its goal. Wakes
  are budgeted ([02](spec/02-supervisor.md#budget)), so a large backlog fills in over a while rather
  than all at once.
- Nothing is dispatched for a goal until its supervisor picks it. A goal that looks idle is either
  waiting on its supervisor's next wake or waiting on you.
- Outbound acts are authorized exactly as in v1. A supervisor cannot merge or reply by itself.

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
