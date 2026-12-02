# 10 — Development

How a change to v2 is made and checked. The mechanics of `npm run check`, the guards and the test
seam are unchanged from v1 and are described in `docs/v1/19-development.md`; this document holds what
v2 changes.

## Invariants

- **A change to behaviour updates the document in `docs/spec/` that owns it, in the same change**; a document in `docs/v1/` is never edited. → [§](#where-a-change-is-specified) · _no test_
- **Every document in `docs/spec/` opens with `## Invariants`, each line linking its section and its test or saying `_no test_`.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **A backticked repository path in a specification exists; a path not yet written is in italics.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`

## Where a change is specified

- Behaviour this specification describes: change the document that describes it.
- Behaviour inherited from v1 that a change alters: add or extend a document here that states the new
  behaviour, and say in it which v1 section it replaces. Do not edit `docs/v1/`.
- An invariant gains its test in the change that makes it testable. `_no test_` on a built behaviour
  is a debt, and the "Not yet built" marker at a document's top is removed by the change that makes
  it false.

## What holds the documentation honest

`test/docsReferences.test.ts` checks `docs/spec/` and the `CLAUDE.md` files:

- every specification is listed in `docs/README.md`, and every listed one exists;
- every specification opens with a well-formed `## Invariants` list;
- every backticked repository path exists;
- every relative link in a `CLAUDE.md` resolves.

`docs/v1/` is outside those checks. Its paths go stale as v2 removes what they name, which is why it
is a record and not a reference.

## The supervisor walk and smoke

- `test/supervisorWalk.test.ts` is the regression net for the whole design: one goal walked from a new
  ticket to a verdict at the `buildSystem` seam, with the fake tracker, fake worker processes and a
  scripted brain, asserting the feed, the events delivered and the store at each step. A change to
  the wake, the menu, the tools or the post-merge path that breaks the walk breaks this test.
- `scripts/supervisorSmoke.ts` (`npm run smoke:supervisor`, flags `--model`, `--effort`,
  `--cycles`) runs the **real** brain — a headless `claude` per wake through the real channel — on a
  fake world of one clear ticket and one vague one, with workers faked at the `streamSpawner` seam
  and the operator's part (approving plans, accepting proof plans, merging) done promptly. It works
  in a temp directory it removes, and touches no `.lubbdubb/` and no tracker. It spends real usage:
  run it after a change to the prompt, the wake message or a tool's description, on a small model,
  and read the feed it prints.

## The branch

v2 is built on the `v2` branch and merges into `main` once, when it replaces v1. Work for v2 branches
from `v2` and merges back into it.
