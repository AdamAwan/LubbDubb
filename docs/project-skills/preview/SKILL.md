---
name: preview
description: Decide whether a pull request of this product is worth previewing locally — run from a checkout for screenshots and a video of the change — and what to show. Use when a LubbDubb supervisor asks whether to preview a pull request, or when asked "should we preview this?" or "get me screenshots for this PR".
---

# Previewing a pull request

A preview runs the change from a checkout, with the `test-local` skill, and keeps screenshots and a
video for whoever reviews and describes the pull request. It is quick and visual. It is **not**
proof: a change can look right locally and still be wrong on a real environment. Proof is the
`proof-plan` skill's job.

## What this product can run locally

| Runs locally                                                        | Does not run locally                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `<WHAT STARTS FROM A CHECKOUT, e.g. the web front end and the API>` | `<WHAT NEEDS A REAL ENVIRONMENT, e.g. cloud queues, a payment provider>` |

## Preview it when

- It changes something a person sees or clicks through: a page, a form, a flow, a message.
- The change can be reached with what runs locally (above).
- `<ANY RULE OF YOUR TEAM'S, e.g. every change under web/>`

## Skip it when

- Nothing a person sees changed: a refactor, a dependency bump, a server-only fix covered by tests.
- The changed path needs something that does not run locally. Say which, so the reason is useful.
- `<ANY RULE OF YOUR TEAM'S>`

## What to show

Name the pages and the flow, in the order a person would go through them, and the states worth a
screenshot: empty, filled, an error, the end. One or two sentences.

## Hands-on

Decide with the rules above, then run `/test-local` on the branch with `--out` pointing where you
want the captures, and attach what is worth seeing to the pull request description.
