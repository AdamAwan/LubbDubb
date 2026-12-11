---
name: whats-next
description: Say what to build or focus on next in LubbDubb, and keep the planning docs (finish list, ideas, roadmap, cockpit roadmap panel, feature timeline, spec markers) true. Use when asked "what's next", "what should I work on", "where are we", to park a new idea, when an item on the finish list is finished, or to sync/audit the docs. Not for writing the feature itself.
---

# What's next, and keeping the docs true

Three files decide focus. Read them before answering:

- [`docs/finish-list.md`](../../../docs/finish-list.md): the started work, in order, plus the
  **Done means** checklist. The answer to "what's next" always comes from here.
- [`docs/ideas.md`](../../../docs/ideas.md): the parking lot. Nothing on it starts while the finish list
  has items.
- [`docs/roadmap.md`](../../../docs/roadmap.md): the stages. It is also drawn in the cockpit from
  `web/src/console/roadmap.ts` ([roadmap](../../../docs/spec/roadmap.md)). Change both together.

The user wants short answers. Give one item, not a survey.

## 1. "What's next?"

1. **Audit first** (§4). If the specs show open work that is not on the finish list, add it in the
   right section, hardening items above building items, and say so.
2. **The item in progress wins.** It is the first unticked item. If any **Done means** box is false
   for it, the answer is that box.
3. Otherwise the answer is the next item in the list.
4. Reply in at most five lines: the item, why it is next, its spec, what "done" means for it, and
   the first concrete step (a file or a test to start from).

Never suggest something from `ideas.md` or a "Not started" roadmap stage while the finish list has
items. If the user wants to skip ahead, say what it would leave half-built, then do what they decide.

## 2. A new idea

Add one line to `docs/ideas.md` (the idea, and why it matters) and stop. Do not plan or build it. If
it is really a bug or a gap in something built, it goes **on the finish list**, above the item in
progress, instead.

## 3. An item is finished

Check every **Done means** box against the code, not memory. If one fails, it is not finished: say
which. When all hold, update in the same change:

1. **The spec**: "Not yet built" marker removed; every invariant it touches names its test.
2. **`docs/finish-list.md`**: delete the item and renumber; refresh the counts in the `_no test_` item.
3. **`docs/roadmap.md`**: the stage's text, and its status in the table if the stage moved.
4. **`web/src/console/roadmap.ts`**: the same change, so the panel matches (`test/roadmap.test.ts`).
5. **`docs/feature-timeline.md`**: one new row at the bottom. Never edit an old row.
6. **`docs/README.md`**: only if a document was added or removed.

When the finish list is empty, ask the user which roadmap item or idea comes next, and write it onto
the list with its spec first.

## 4. Audit (on request, and before every "what's next")

```sh
grep -rlz -i "not\s*yet\s*built\|not\s*built\s*yet" docs/spec  # -z: a marker can wrap a line
grep -c "_no test_" docs/spec/*.md | grep -v ":0"
grep -n "Status\|Done\|Started\|Not started" docs/roadmap.md | head -12
```

Report only mismatches:

- a marker or an untested invariant with no finish-list item;
- a finish-list item whose marker is already gone (it may be done: check §3);
- a roadmap status that disagrees with the finish list or with `web/src/console/roadmap.ts`;
- a **feature** in `web/src/console/roadmap.ts` marked `started` whose spec the finish list never
  cites (`test/roadmap.test.ts` fails on it). Read its spec: if something is unbuilt, put it on the
  list; if not, it is done. A feature marked `done` whose spec still has open work is the same
  mismatch the other way.

Fix what is plain bookkeeping. Ask before changing an order or a status.

## Before committing

```sh
npm run format:check
npm run test:build && node --enable-source-maps --test .testbuild/test/docsReferences.test.js .testbuild/test/roadmap.test.js
```

Run the full `npm run check` when code changed too.
