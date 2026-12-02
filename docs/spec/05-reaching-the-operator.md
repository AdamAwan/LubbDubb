# 05 — Reaching the operator

When a goal needs a person, its supervisor chooses how to reach them: a card for something answered
in one tap, a conversation for something that has to be talked through. When nothing needs a person
it says nothing.

> **Not yet built:** everything in this document. Paths in italics do not exist yet.

## Invariants

- **A conversation that no chat is listening for becomes a card**, so choosing a conversation can never lose the ask. → [§](#a-conversation) · _no test_
- **The operator's answer reaches the supervisor as an event**, never typed into a worker or left for a later dispatch to find. → [§](#the-answer) · _no test_
- **A goal holds at most three open supervisor cards**; a fourth is refused. → [§](#a-card) · _no test_
- **A conversation decides nothing by itself**: the session it opens acts only on the operator's word. → [§](#a-conversation) · _no test_

## Which one

The choice is the supervisor's and is recorded with its reason, like any other
([06](06-feed.md)). The prompt gives it this rule of thumb:

| Situation                 | Reach the operator by    | Example                                      |
| ------------------------- | ------------------------ | -------------------------------------------- |
| Nothing needs a person    | Nothing                  | A routine reading found nothing              |
| A one-tap answer          | A card                   | Should an empty account export an empty file? |
| Something to talk through | A conversation           | A release test failed; the watch regressed   |

A project's judgement skill can sharpen it ([07](07-project-knowledge.md#the-judgement-skill)).

## A card

`ask_operator { prompt, options?, recommend?, reason }` raises one escalation of type
`answer_question` on the goal, through the escalation inbox every other ask uses. It appears on Needs
you like any other ask.

- `options` are up to four short answers. `recommend` names the one the supervisor would choose.
- The escalation's context marks it as the supervisor's and carries the goal.
- A goal with three open supervisor cards is refused a fourth, with the three it has.

## A conversation

`open_conversation { why, skill?, reason }` sends one item to the listen loop
(`docs/v1/44-needs-you.md`), which opens a linked desktop session for it.

The item is a new `ListenItem` kind:

```
{ kind: 'goal', goal, why, skill, title }
```

- `skill` is the line the session runs. It defaults to `supervisor.conversationSkill` followed by the
  goal number, and to `/lubbdubb:ask <goal>` when that is empty. A supervisor passes its own to run a
  project skill, such as the one that reads a failed release test.
- `title` is `Talk through #<goal>`.
- `why` is given to the session as its opening context.

**If no chat is listening** (the listener reads `off`), nothing is sent. A card is raised instead,
with `why` as its prompt and a note that the supervisor wanted a conversation. The tool's answer says
which happened.

A goal item stands, and stays in the page's sent list, for a day or until the goal's supervisor
retires. The same goal is not sent twice while one stands.

This widens the listen loop beyond the page it was first wired to: the supervisor is a third sender,
beside the page's button and sending by itself.

## The answer

- **A card** answered or dismissed enqueues `operator_answered` with the answer. An escalation raised
  by a supervisor is never routed to a worker.
- **A conversation** ends by the operator's session leaving a note on the goal with the existing
  desktop tool for instructing a goal. That note is an `operator_answered` event. A conversation the
  operator closes without one tells the supervisor nothing, and it may ask again.
- **A proof plan or a verdict** decided by the operator enqueues `operator_answered`
  ([04](04-post-merge.md)).
