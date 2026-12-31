---
summary: 'Each time the operator had to step in: what counts, why it happened, what was done, and whether it came back'
area: fleet turns
owns:
  - src/supervisor/stepIns/**
  - src/store/stepIns.ts
  - src/store/schema/stepIns.ts
  - src/types/stepIns.ts
  - src/wire/stepIns.ts
  - src/server/routes/stepIns.ts
  - web/src/apiStepIns.ts
  - web/src/components/stepInList.tsx
---

# Step-ins

Supervisors stand where a senior, a lead and a product owner would, so a person having to step in is a
failure ([mission](../mission.md)): something was missing, or the harness went wrong. Each one is
recorded, its supervisor says why and mends the cause, and the operator sees whether that held.

The operator is never asked for the reason. They have already stepped in once; the supervisor it landed
on knows what it was working from, and is the one that can mend it.

## Invariants

- **An answer to a question, a note on a goal, words typed to an agent and a correction of a supervisor are each recorded once**, whichever way the operator reached them. → [§](#what-counts) · `test/stepIns.test.ts`
- **A sign-off is never a step-in**: a plan, a proof plan, a merge or a suggested change accepted is the oversight a person is there for. → [§](#what-counts) · `test/stepIns.test.ts`
- **A supervisor is asked why on every wake until it says, for fourteen days**, and only about its own. → [§](#the-cause) · `test/stepIns.test.ts`
- **A note or typed words on a goal are put to the feature's supervisor where one is live**, since it can mend the ticket and outlives the goal. → [§](#what-counts) · `test/stepIns.test.ts`
- **A cause is not taken without what was done about it**, unless nothing was missing. → [§](#the-cause) · `test/stepIns.test.ts`
- **Whether a fix held is judged by the harness, never by the supervisor that claims it**: the same cause again marks it as come back. → [§](#did-it-hold) · `test/stepIns.test.ts`

## What counts

| Kind             | The operator                                                                                   | Who has to say why                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `corrected`      | Put right something a supervisor said ([guidance](guidance.md#putting-it-right)), or its notes | The supervisor that said it                                                       |
| `answered`       | Answered a card that was a question                                                            | The last supervisor it passed, else the feature's above the goal, else the goal's |
| `answered_first` | Answered a question still with a supervisor, on its card or by typing to the agent             | The supervisor that had it                                                        |
| `note`           | Left a note on a goal, from the cockpit or a conversation                                      | The feature's above the goal, else the goal's                                     |
| `typed`          | Typed to an agent that had asked nothing                                                       | The feature's above the goal, else the goal's                                     |
| `declined`       | Turned down a plan or a proof plan                                                             | The goal's, by `label_gap` ([insights](insights.md#from-a-declined-plan))         |

A card is a question where it is an agent's `answer_question` or `resolve_ambiguity`, or a
supervisor's own `card`, conversation or shelved worker (`answeredCard`,
`src/supervisor/stepIns/record.ts`). One that carries a proposal or a permission, or that the harness
settled itself, is not. Neither is a card dismissed without an answer. Words typed to an agent while its question is on a card are
the answer to that card, counted once however it is then settled. Each correction of the same answer is its own.

Not counted: review comments and declined verdicts, which are [send-backs](insights.md#send-backs) with
reasons of their own; stopping, pausing or taking over work; and anything on no goal, or landing on the
fleet or environment supervisor, since nobody there owns a record to mend.

## The record

`step_ins` holds one row for each but `declined`: whose it is to explain, the goal, what was asked, what
the operator said, and later what was done about it. `subject` is unique. A declined plan is read from
its proposal or proof plan and has no row, so it carries a cause and no fix.

The cause is not kept here. It is a `gap` label use, and a `source`, on the same subject
([insights](insights.md#labels)), so a cause given anywhere else (when a question was passed on, or in
a conversation) is already its cause, and [the same gap](insights.md#findings) counts them all.

## The cause

The goal's, feature's and module's wake messages list what each has still to explain (`stepInSection`,
`src/supervisor/stepIns/causes.ts`): up to ten, newest first, of the last fourteen days. It is appended
to the message, never a template placeholder. A step-in is not itself a wake; all but `typed` already
wake a supervisor as an answer does; one on a goal under a feature is listed at the feature's next wake. A supervisor that has retired is not woken to explain one, so it
stays shown with no cause.

**`explain_step_in {step_in, label, line, source?, fix, reason}`** settles one:

- **what was missing**: a gap label. `harness` is for something written down that still went wrong.
  `nothing-missing` is for what only a person could have brought, such as a new wish; it takes no fix;
- **where it should have been written**: a [source](insights.md#where-it-should-have-come-from);
- **what was done**: `suggested`, a change to the ticket or document; `notes`, kept in its notes; or
  `operator`, where only they can close it, such as a source to connect or a fault in LubbDubb. A goal's
  own supervisor cannot suggest a change to a ticket or document, so it is told to use this for one.

A cause already given still asks for its fix. A label the harness filled in because nobody judged the
question (`by` `lubbdubb`) is not a cause.

## Did it hold

What a supervisor says it did is a claim. `cameBackAfter` tests it: where an earlier step-in with the
same gap label and source, for the same supervisor or goal, was said to be `suggested` or in `notes` before this one
happened, however long ago, this one **came back**. One left to the `operator` was never fixed, so it never counts. `other` and `nothing-missing` are never the same cause twice. The
supervisor is told so when it explains it, and to fix it somewhere it will hold.

## In the cockpit

**Step-ins** on the Sources tab ([inbox](inbox.md#the-sources-tab), `StepInList`) shows the last
twenty-eight days: how many by cause, then each one, newest first, with what the operator did, why it
was needed, where it should have been written and what was done. One is tagged **no cause yet**,
**came back**, or **needs you** where only the operator can close it.

`GET /api/step-ins` serves it ([http-api](http-api.md)).
