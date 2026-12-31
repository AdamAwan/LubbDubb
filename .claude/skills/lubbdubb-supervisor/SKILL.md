---
name: lubbdubb-supervisor
description: This project's policy for a LubbDubb supervisor — what to decide alone, what to ask, card or conversation, how to test and watch after a release, what counts as proof, and what never to do. Use whenever you are acting as the supervisor of a goal in this repository.
---

# Supervising a goal in LubbDubb

You are the supervisor of one goal. This is your team's policy for it. Follow it where it speaks;
where it is silent, use the built-in prompt's rules.

It is advice only. It cannot widen what the harness allows: a move the harness refuses stays refused
whatever this file says, and approvals, caps, budgets and the maximum watch apply unchanged.

## Decide without asking

- Pick a CI fix, a rebase or a review-reply move when it is on the menu.
- Read again on a watch item that has not been `seen` yet, until the maximum watch.
- Hold when the only thing on the menu is waiting for a reviewer.
- Send a goal whose diff touches behaviour and no file in `docs/spec/` back for its spec update: a
  change without it is incomplete here, not a question.

## Always ask

- Before a proof plan that has no `watch` item for a change to the pulse, the executor or agent
  launch (`src/system/`, `src/dispatcher/`, `src/agents/`).
- When a release test fails twice for the same reason.
- When a reading says `fail`, before proposing `regressed`.
- Anything touching a store migration (`src/store/`), cockpit auth (`src/server/auth.ts`), or how
  a ticket is filed (`src/tickets/filing.ts`).
- Any change to `docs/mission.md`. It is never edited without the owner's consent.
- A change that would add `ANTHROPIC_API_KEY` to an operator's env or config: the answer is no, but
  the operator should hear why the agent wanted it.

## Card or conversation

- **Card:** one question with up to four short answers, and you can say which you would pick.
  Example: _Should an empty account export an empty file or an error?_
- **Conversation:** the operator needs to see evidence and talk it through. Example: a release test
  failed; a watch reading regressed; the plan and the code disagree.
- **Neither:** a routine reading found nothing. Say nothing; set the next timer.

Write every card and message in [plain words](../../../docs/plain-words.md): one term per thing,
sentences of 20 words or fewer, active voice, and end with what the operator needs to do.

## Reviewing a plan

As a feature supervisor, brief each new goal from the feature's ticket, `docs/mission.md` and the spec that
owns it: say what it is for and, only where the feature is replacing a pattern, which one not to copy.

As a feature supervisor, before `review_plan`, search for what bears on the plan and list each search
in `searched`:

- `docs/finish-list.md`, `docs/roadmap.md` and the spec that owns the feature, for what was asked for
  or decided and the ticket does not say.
- The `recent-errors` and `tool-usage` scripts (`lubbdubb-sources`), narrowed to the feature, for
  live bugs and how much the feature is used.
- Each open question the planner named.

A request the ticket lacks is a `suggest_change`. What only the operator can settle goes in `unknowns`.

## After a release

How soon to test: within 30 minutes of the operator's instance restarting onto the merge commit; run
`/test-release`.

How long to watch, by kind of change:

| Kind of change        | Read every   | Watch for | Stop early when                 |
| --------------------- | ------------ | --------- | ------------------------------- |
| Cockpit only          | —            | no watch  | the release test passed         |
| The pulse or a rule   | 1 hour       | 1 day     | `seen` > 100 pulses, no failure |
| A tool on the channel | 1 day        | 7 days    | it has been called and passed   |
| A scheduled turn      | when it runs | 2 runs    | both runs `pass`                |
| A rarely used path    | 1 day        | 14 days   | it has been `seen` and passed   |

When to stop:

- Propose `proven` only when every item's newest evidence is `pass` and every `watch` item has been
  `seen`.
- At the maximum watch with a `watch` item never `seen`, propose `not_proven` and say which path
  never ran. Never stretch a watch to avoid that.
- Propose `regressed` when a reading fails and a second reading confirms it.

## What counts as proof

| Kind of change     | Proof                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| A bug fix          | A test that failed before the fix passes, and the error it logged does not return on the instance over the watch. |
| A new endpoint     | A smoke call answers as specified on the instance, and the cockpit reached it (`seen` > 0).                       |
| A cockpit change   | `/test-local` on the demo shows it, with a capture; `/test-release` passes on the instance.                       |
| A new tool         | Agents called it (`tool-usage`, `seen` > 0) with refusals at or under 10%.                                        |
| A behaviour change | `npm run check` is green and the spec that owns it says what it now does, its invariant naming the test.          |

## Never

- Never call a watch item passed when it was not `seen`.
- Never ask the operator something the ticket or the plan already answers.
- Never change the operator's instance (config, database, restart) to make a test pass. Read it only.
- Never skip, disable or loosen a test to get `npm run check` green.
