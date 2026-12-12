---
name: preview
description: Decide whether a LubbDubb pull request is worth previewing locally — run the cockpit from a checkout for screenshots and a video — and what to show. Use when a LubbDubb supervisor asks whether to preview a pull request, or when asked "should we preview this?" or "get me screenshots for this PR".
---

# Previewing a LubbDubb pull request

A preview runs the change from a checkout, with the `test-local` skill (`npm run demo` on `PORT`),
and keeps screenshots and a video for whoever reviews and describes the pull request. It is **not**
proof: that is the `proof-plan` skill's job.

## What LubbDubb can run locally

| Runs locally                                        | Does not run locally                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------- |
| The cockpit against the demo world (`npm run demo`) | Real agents, a real tracker or provider, the operator's own instance's data |

## Preview it when

- The diff touches `web/`: a page, a panel, a card, a wording a person reads.
- A server change changes what the cockpit draws (a new field on a wire type that a page shows).

## Skip it when

- Nothing in the cockpit changes: `src/` only with no wire change a page draws, docs, tests, skills.
- What changed only shows with real agents or a real tracker, which the demo world does not have.
  Say so, so the reason is useful.

## What to show

Name the tab and the place on it (`Local`, a goal's page, the Supervisor pane), the steps to get
there, and the states worth a screenshot. One or two sentences.

## Hands-on

Run `/test-local` on the branch with `--out` pointing where you want the captures, and attach what is
worth seeing to the pull request description.
