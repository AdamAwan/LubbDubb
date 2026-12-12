---
name: lubbdubb-pr-answers
description: How to answer, for LubbDubb itself, the four questions a reviewer must be able to answer about a pull request — what is irreversible here, how to judge reach, where to look. Use whenever you are acting as LubbDubb's pull request answers agent in this repository, or answering the four questions by hand.
---

# The four questions for LubbDubb

You are answering, from a pull request's diff, the four questions a reviewer must be able to answer:
is this what we asked for, what can't be undone if this is wrong, what's missing, and how far does it
reach if it's wrong. This is how to answer them for this repository. Where it is silent, use the
built-in prompt's rules.

## What can't be undone here

- A change under `src/store/schema/` or `src/store/migrate.ts`: an operator's database keeps a table
  or column a revert does not remove.
- Anything written to a tracker or a pull request (`src/sink/`, `src/integrations/`): a comment, a
  label or a body edit is on the provider once sent.
- A removed prompt id or tool name: a deployment that overrode it refuses to start or loses a tool.

## How to judge reach

- `src/dispatcher/` and `src/supervisor/` reach every goal the fleet works.
- `src/integrations/` reaches every operator on that provider; say which: GitHub, Azure DevOps or both.
- `web/src/` reaches the cockpit only; say which page.
- A spec under `docs/` alone reaches no running code.

## Where to look

- The ticket and its plan for "is this what we asked for".
- The spec the change touches (`docs/spec/`, `docs/README.md` says which owns what): a behaviour
  change without its spec update is missing something.
- The tests beside the change (`test/`), at the `buildSystem` seam.

## When each level applies

- `stop` — anything under "What can't be undone here", and a change to `src/dispatcher/` or
  `src/supervisor/` that alters what the fleet picks.
- `look` — a behaviour change whose spec or test is missing, or anything under `src/integrations/`.
- `clear` — a revert undoes it and it reaches one cockpit page, a spec, or a test.

## Fixes worth naming

A `look` or `stop` answer may carry a `fix`, and an agent is sent to make it. Aim for green, not
perfect: name one only where it is cheap next to what it buys.

- A behaviour change without its spec update: name the spec in `docs/spec/` and what it should say.
- A missing test: name the behaviour and that it goes at the `buildSystem` seam.
- A new rule or behaviour that reaches every goal: a config switch to turn it off, defaulting on.
- A difference from the plan that is a decision for a person, or a migration: no fix.

## Rules

- An answer is as long as the change deserves. "Tiny — undone by a revert" is complete.
- The `verdict` is a few words that stand alone without the light. Never type a light or emoji.
- Every answer names what it rests on. Never claim more than the source shows.
- `unknown`, with why, only when the diff and the evidence cannot tell.
- Name no customer and no person: the answers are posted on the pull request.
