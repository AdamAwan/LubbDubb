---
summary: 'What v2 changes, the three parts, the fence, what is inherited'
area: core
owns:
  - src/system/system.ts
  - src/system/systemFoundation.ts
  - src/system/systemDesks.ts
---

# Overview

LubbDubb v2 changes who decides. In v1 a pipeline of rules decided every step of a goal. In v2 **one
supervisor per goal decides**, the harness keeps every guard it had, and the knowledge of how to test
and watch a product lives in that product's own repository.

## Invariants

- **Nothing is dispatched, proposed or raised for a goal unless that goal's supervisor chose it**, except the pass-through acts the configuration names and a goal's plan, which always goes straight to the operator's card ([moves](moves.md#a-plan-goes-straight-to-the-operator)). → [§](#who-decides) · `test/supervisorMoves.test.ts`
- **The supervisor only ever chooses; the harness validates, ranks, authorizes and records** so a wrong choice costs one refused or wasted attempt and never an unguarded act. → [§](#the-fence) · `test/supervisorMoves.test.ts`
- **`docs/v1/` is a frozen record and is never edited**; where it disagrees with `docs/spec/` or with the code, it is the one that is wrong. → [§](#what-v2-inherits) · `test/v1Frozen.test.ts`
- **A table v2 removed is dropped on boot**, `ejections` among them. → [§](#removed) · `test/retiredTableDrop.test.ts`

## The problem v2 answers

Three things the rule pipeline could not do:

- **Post-merge work cannot be written as rules.** What to test and what to watch after a release
  depends on the product and on the goal itself. A fixed watch window learns nothing on a path that
  runs once a week.
- **A rule only handles the case it was written for.** Everything else did nothing or became an ask,
  and throughput is bounded by how fast one person answers asks.
- **Not everyone on a team runs LubbDubb.** Engineers who prefer to work hands-on still need the
  automated testing and release monitoring.

## The three parts

1. **The project knows.** Skills and scripts in the project repository say how to test and watch
   that product. Each goal's proof plan names what proves it. → [project-knowledge](project-knowledge.md)
2. **The supervisor decides.** One saved conversation per goal. It wakes on news, picks from the
   moves the harness offers or makes one of its own, and sleeps. → [supervisor](supervisor.md),
   [moves](moves.md), [post-merge](post-merge.md)
3. **The harness delivers and guards.** It wakes supervisors, validates and ranks what they choose,
   reaches the operator as a card or a conversation, and streams every decision to the cockpit.
   → [reaching-the-operator](reaching-the-operator.md), [feed](feed.md)

LubbDubb is the orchestrator and the poker. It holds no product knowledge: how to test and watch a
product is read from the project's own skills and scripts, never written into the harness. No test
can decide that the harness's code knows nothing about a product, so this is a rule for review rather
than an invariant ([project-knowledge](project-knowledge.md#what-the-project-supplies)).

## Who decides

The supervisor always decides ([configuration](configuration.md#decider)). The rule
pipeline still runs every cycle, but what it produces is a **menu** of legal moves per goal and not a
plan to execute. A move is executed only once the goal's supervisor has picked it
([moves](moves.md#the-menu)). The supervisor can also make moves no rule offers
([moves](moves.md#free-moves)), which is how post-merge work is done.

The v1 `rules` mode, where the pipeline decided with no supervisors, is removed.

## The fence

What a supervisor cannot do, whatever it decides:

| Guard                      | Where                                                                                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A bounded set of moves     | [moves](moves.md#validation)                                                                                                                                                                             |
| The operator's approval    | Outbound acts are authorized as in v1 (`docs/v1/09-execution.md`)                                                                                                                                        |
| Attempt caps and cooldown  | The menu is built by the rules, cooldown included                                                                                                                                                        |
| A wake budget              | [supervisor](supervisor.md#budget)                                                                                                                                                                       |
| Silence is never a pass    | [post-merge](post-merge.md#the-verdict)                                                                                                                                                                  |
| A maximum watch            | [post-merge](post-merge.md#the-maximum-watch)                                                                                                                                                            |
| A record of every choice   | [feed](feed.md)                                                                                                                                                                                          |
| No owner above a goal acts | The fleet's, features' and modules' supervisors never dispatch or pick ([fleet-supervisor](fleet-supervisor.md), [feature-supervisor](feature-supervisor.md), [module-supervisor](module-supervisor.md)) |
| Sources are read only      | A feature's or module's supervisor may call only the project tools `sources.tools` lists ([feature-supervisor](feature-supervisor.md#sources))                                                           |

## What v2 inherits

Everything this specification does not describe behaves as v1 specified it: the world model, the
providers, persistence, the worktree pool, the worker agents, the tool channel, asks, the cockpit,
validation and environments. That specification is preserved, frozen, in `docs/v1/`.

- A source comment that cites a numbered spec file (`docs/spec/NN-…`) is citing v1: read the file
  of that name in `docs/v1/`. v2's specs are named by slug.
- `docs/v1/` is not maintained. A change to inherited behaviour is specified by adding or extending
  a document here, never by editing the frozen one.
- The directory notes (`CLAUDE.md` beside the code) stay authoritative for sharp edges.

## Removed

What v1 had and v2 does not, one line each.

- **Ejection** ([v1 35](../v1/35-ejection.md), all of it): the agent drawer's **Eject…** button and
  dialog; the `/api/agents/:id/eject` and `/api/ejections/:id/settle` routes; the `ejection_read`,
  `ejection_note` and `ejection_settle` desktop tools and the plugin's `eject` skill; its holds on the
  dispatcher, executor, job briefs, worktree pool and retention sweep; the pulse's `ejectionExpiries`
  pass; `ejections` and `config.ejectionEnabled` on `/api/state`; the `ejection.*` config keys, which
  boot and are read by nothing ([configuration](configuration.md#old-keys)); the `ejection.*` usage events;
  and the `ejections` table, dropped on boot ([store](store.md#retiring-a-table)). Kill,
  interrupt and the plan and pull-request reviews are what remain for an agent going the wrong way.

## What is built

Each document marks, at its top, anything it describes that is not yet built. An unmarked statement
is a claim about running code.
