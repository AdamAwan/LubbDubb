# 09 — Configuration

What v2 adds to the configuration. Every key v1 had still means what `docs/v1/02-configuration.md`
says, except where this document says otherwise.

> **Not yet built:** every key in this document, and the new database default.

## Invariants

- **v2 never opens v1's database by default**, so trying v2 cannot migrate a schema that main still has to read. → [§](#the-database) · _no test_
- **No secret is a configuration key**, as in v1. → [§](#supervisor) · _no test_

## decider

`decider`: `"supervisor"` (the default) or `"rules"`. Restart-only.

- `supervisor`: a goal's supervisor chooses every move ([03](03-moves.md)).
- `rules`: the v1 rule pipeline decides, and no supervisor is created or woken.

## supervisor

| Key                             | Default                                              | Meaning                                                              |
| ------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| `supervisor.model`              | `"sonnet"`                                           | The model a supervisor's turn runs on.                               |
| `supervisor.effort`             | `"medium"`                                           | Its effort.                                                          |
| `supervisor.maxWakes`           | `2`                                                  | Turns that may run at once across the fleet.                         |
| `supervisor.wakesPerHour`       | `12`                                                 | Wakes one goal may have in any hour.                                 |
| `supervisor.turnsPerSession`    | `40`                                                 | Turns before a session is renewed from its notes.                    |
| `supervisor.skill`              | `"lubbdubb-supervisor"`                              | The project's judgement skill ([07](07-project-knowledge.md)).       |
| `supervisor.conversationSkill`  | `""`                                                 | The skill line a conversation runs ([05](05-reaching-the-operator.md)). |
| `supervisor.passThrough`        | `["set_work_item_state","respond_to_agent","no_op"]` | Action types executed without a supervisor ([03](03-moves.md#pass-through)). |
| `supervisor.maxWatchMs`         | 21 days                                              | The longest a goal may be watched ([04](04-post-merge.md)).          |
| `supervisor.feedRetentionDays`  | `30`                                                 | How long feed rows are kept ([06](06-feed.md)).                      |

All are read at boot. None carries a credential: a supervisor's turn uses the same Claude login the
workers do.

## The database

`dbPath` defaults to `.lubbdubb/lubbdubb-v2.sqlite`. v1's default was `.lubbdubb/lubbdubb.sqlite`.

v2 adds tables and migrates on boot. Run against v1's file, it would leave a schema that a checkout
of main might not read. A new file means a first boot of v2 starts with no history and reads the
tracker afresh.

An operator who sets `dbPath` or `LUBBDUBB_DB` explicitly gets what they set.

**v1 and v2 must not run at the same time against one tracker.** Both would act on the same watched
tickets. Nothing detects this.

## Retired

`agentMode` ([08](08-runtime.md#one-runtime)).
