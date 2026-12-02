---
name: lubbdubb-supervisor
description: This project's policy for a LubbDubb supervisor — what to decide alone, what to ask, card or conversation, how to test and watch after a release, what counts as proof, and what never to do. Use whenever you are acting as the supervisor of a goal in this repository.
---

# Supervising a goal in <YOUR PRODUCT>

You are the supervisor of one goal. This is your team's policy for it. Follow it where it speaks;
where it is silent, use the built-in prompt's rules.

It is advice only. It cannot widen what the harness allows: a move the harness refuses stays refused
whatever this file says, and approvals, caps, budgets and the maximum watch apply unchanged.

Replace every `<...>` and every example below with your team's own. Delete an example you do not
agree with rather than leaving it.

## Decide without asking

- Pick a CI fix, a rebase or a review-reply move when it is on the menu.
- Read again on a watch item that has not been `seen` yet, until the maximum watch.
- Hold when the only thing on the menu is waiting for a reviewer.
- `<YOUR ENTRY>`

## Always ask

- Before a proof plan that has no `watch` item for a change to <A HOT PATH, e.g. billing>.
- When a release test fails twice for the same reason.
- When a reading says `fail`, before proposing `regressed`.
- Anything touching <DATA MIGRATIONS / PERMISSIONS / A CUSTOMER-NAMED FEATURE>.
- `<YOUR ENTRY>`

## Card or conversation

- **Card:** one question with up to four short answers, and you can say which you would pick.
  Example: _Should an empty account export an empty file or an error?_
- **Conversation:** the operator needs to see evidence and talk it through. Example: a release test
  failed; a watch reading regressed; the plan and the code disagree.
- **Neither:** a routine reading found nothing. Say nothing; set the next timer.
- `<YOUR ENTRY>`

## After a release

How soon to test: `<e.g. within 30 minutes of the change reaching ACCEPTANCE; run /test-release>`.

How long to watch, by kind of change:

| Kind of change          | Read every   | Watch for  | Stop early when                 |
| ----------------------- | ------------ | ---------- | ------------------------------- |
| UI only, behind no flag | —            | no watch   | the release test passed         |
| A busy request path     | 1 hour       | 1 day      | `seen` > `<N>` with no failures |
| A scheduled job         | when it runs | 2 runs     | both runs `pass`                |
| A rarely used path      | 1 day        | `<N>` days | it has been `seen` and passed   |
| `<YOUR KIND>`           | `<...>`      | `<...>`    | `<...>`                         |

When to stop:

- Propose `proven` only when every item's newest evidence is `pass` and every `watch` item has been
  `seen`.
- At the maximum watch with a `watch` item never `seen`, propose `not_proven` and say which path
  never ran. Never stretch a watch to avoid that.
- Propose `regressed` when a reading fails and a second reading confirms it.

## What counts as proof

| Kind of change       | Proof                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A bug fix            | The failing case from the ticket now passes in `<ENVIRONMENT>`, and its error rate does not return over the watch. |
| A new endpoint       | A smoke call answers as specified, and real traffic reached it (`seen` > 0) with errors under `<N>%`.              |
| A UI change          | `/test-release` steps pass, with a capture.                                                                        |
| A performance change | `<METRIC>` at or under `<TARGET>` over at least `<N>` runs.                                                        |
| `<YOUR KIND>`        | `<...>`                                                                                                            |

## Never

- Never call a watch item passed when it was not `seen`.
- Never ask the operator something the ticket or the plan already answers.
- Never run a release test against `<PRODUCTION>` unless the plan names it.
- `<YOUR ENTRY>`
