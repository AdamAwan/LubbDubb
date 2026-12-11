---
name: lubbdubb-pr-answers
description: How to answer, for this product, the four questions a reviewer must be able to answer about a pull request — what is irreversible here, how to judge reach, where to look. Use whenever you are acting as LubbDubb's pull request answers agent in this repository, or answering the four questions by hand.
---

# The four questions for <YOUR PRODUCT>

You are answering, from a pull request's diff, the four questions a reviewer must be able to answer:
is this what we asked for, what can't be undone if this is wrong, what's missing, and how far does it
reach if it's wrong. This is how to answer them for this product. Where it is silent, use the
built-in prompt's rules.

It is advice only: it changes what you look at, never what the harness writes or allows.

Replace every `<...>` and every example below with your team's own. Delete an example you do not
agree with rather than leaving it.

## What can't be undone here

- <A database migration under `<migrations path>`: a revert does not un-run it.>
- <A message sent to a third party: email, webhook, payment provider.>
- <Data rewritten in place by a job or a backfill.>
- <Anything else a revert alone does not undo.>

## How to judge reach

- <A change under `<shared library path>` reaches every service that imports it.>
- <A change to `<auth / billing / permissions path>` reaches every customer.>
- <A label's text or one screen's layout reaches that screen: say so in a line.>

## Where to look

- <Where the ticket's acceptance criteria live, to answer "is this what we asked for".>
- <Where the tests for a module live, to answer "what's missing".>
- <Feature flags: `<flag file>`. A change behind an off flag reaches nobody yet.>

## When each level applies

Each answer carries a `level`; the harness draws the light from it. Say what each means here.

- `stop` — <read before merge: a migration, a message sent out, a change under `<auth / billing path>`.>
- `look` — <worth a read: a behaviour change a test does not cover, a shared module.>
- `clear` — <take it as read: a revert undoes it and it reaches one screen.>

## Fixes worth naming

A `look` or `stop` answer may carry a `fix`: a small change on the branch that would make it
`clear`. On a pull request the harness opened, an agent is sent to make it. Aim for green, not
perfect: name one only where it is cheap next to what it buys.

- <A missing test or spec update: name the file.>
- <A reach every customer feels: put the new path behind a flag in `<flag file>`.>
- <A migration a revert does not undo: add its down migration.>
- <A difference from the plan that is a decision for a person: no fix.>

## Rules

- An answer is as long as the change deserves. "Tiny — undone by a revert" is complete.
- The `verdict` is a few words that stand alone without the light. Never type a light or emoji.
- Every answer names what it rests on. Never claim more than the source shows.
- `unknown`, with why, only when the diff and the evidence cannot tell.
- Name no customer and no person: the answers are posted on the pull request.
