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

## The branch

v2 is built on the `v2` branch and merges into `main` once, when it replaces v1. Work for v2 branches
from `v2` and merges back into it.
