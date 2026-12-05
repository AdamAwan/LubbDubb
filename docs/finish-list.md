# Finish list

The work already started, in the order it gets finished. **One item is in progress at a time.**
Nothing new starts, from [`ideas.md`](ideas.md) or the [roadmap](roadmap.md), until this list is
empty.

## Done means

An item is ticked only when every box is true:

- [ ] Its spec says what it does, and its "Not yet built" marker is gone.
- [ ] Each invariant it adds or touches names a test, not `_no test_`.
- [ ] A test at the `buildSystem` seam (or a unit test for a pure function) covers it.
- [ ] It has run once on a real `claude`, not only the fake spawner, where an agent is involved.
- [ ] It shows in the cockpit, where the overseer is meant to see it.
- [ ] `npm run check` is green.
- [ ] The [roadmap](roadmap.md) and [`feature-timeline.md`](feature-timeline.md) say it landed.

## Hardening rules

- **Harden before building.** What is built and unproven comes before anything unbuilt.
- **The specs are the to-do list.** Every "Not yet built" marker and every `_no test_` is open work.
  Neither count may go up without an item on this list.
- **A gap found later goes on this list first**, above the item in progress, not into a new branch.

## 1 — Harden what is built

1. **Prove `cannotCheck` on a real `claude`.** Built: `proof_plan_write` refuses a plan with no
   `cannotCheck` when the project has no `proof-plan` skill, tested against a fake. Left: one real
   supervisor reading the refusal and writing a plan that says what it cannot check.
   → [04](spec/04-post-merge.md#the-proof-plan)
2. **Prove sources on a real `claude`.** Two `--mcp-config` files, and an unlisted tool refused
   under `--permission-mode dontAsk`, are tested only against a fake. Needs an environment with a
   logged-in `claude`. → [26](spec/26-source-reads.md)

## 2 — Finish stage 2 (Decide how)

3. **Prove urgent asks and the owner's case on a real `claude`.** The priorities turn marks urgent
   asks and ranks from the cases feature and module supervisors write with `case_write`; both are
   tested only against fakes. → [14](spec/14-priorities.md#urgent-asks),
   [14](spec/14-priorities.md#the-owners-case)
4. **Without LubbDubb: results saved in the project repository.** `/test-local`, `/test-release`
   and `/watch-release` save their result where the harness reads it too. Decide where and in what
   form first. No new skills. → [07](spec/07-project-knowledge.md#without-lubbdubb)
5. **Without LubbDubb: the pane beside the chat** showing what is watched and the last reading.
   → [07](spec/07-project-knowledge.md#without-lubbdubb)

## 3 — Finish stage 4 (Owners at every level)

6. **Show waiting questions, and let the overseer answer early.** Decided: a question may wait up to
   an hour (30 min at the feature, 30 at the module), as long as each waiting question shows in the
   cockpit — where it waits and for how long — and the overseer can answer it there. Today the cards
   show only a count. → [24](spec/24-module-supervisor.md#not-built-yet)
7. **A goal's proof can be its feature's standing read**, instead of inventing a watch item.
   → [26](spec/26-source-reads.md#proof-plans)
8. **A feature supervisor suggests a change to its own ticket**, and to a story's title and
   acceptance criteria, not only its description. → [22](spec/22-feature-supervisor.md#not-built-yet)
9. **A module supervisor tells a goal directly** where its work drifts from the module's
   conventions. Decide whether an accepted document change stays the operator's commit.
   → [24](spec/24-module-supervisor.md#not-built-yet)

## 4 — Finish what is started in stages 3 and 5

10. **Gaps from conversations and declined plans**, and _where it should have come from_ as its own
    field. → [25](spec/25-insights.md)
11. **The flaky-check finding** — needs each check's verdict stored with its head commit first.
    → [25](spec/25-insights.md#not-built-yet)
12. **Email into the inbox.** → [16](spec/16-inbox.md#not-built-yet)
13. **Better matching** — a model-judged match in place of word overlap.
    → [16](spec/16-inbox.md#not-built-yet)

## After this list

Only then: stage 3's _concerns and conflicts_ and _ideas_, then stage 6. Pick the next one from the
roadmap or [`ideas.md`](ideas.md), and write it here with its spec first.
