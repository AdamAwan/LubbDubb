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

1. **Make the timing tests hold under a full run.** `test/insightsRoute.test.ts` ("counts agent
   time…", off by ~0.1 s) and `test/silencePark.test.ts` ("a long step is not a wedge…") fail now and
   then under `npm run check` and pass alone.
2. **The cockpit reads `pacesItself`.** The flag is sent and nothing reads it. → [23](spec/23-pulse.md#cadence)
3. **The built-in prompt says what a proof plan could not check** when the project supplies no skill.
   → [07](spec/07-project-knowledge.md#what-the-project-supplies)
4. **Prove sources on a real `claude`.** Two `--mcp-config` files, and an unlisted tool refused
   under `--permission-mode dontAsk`, are tested only against a fake. Needs an environment with a
   logged-in `claude`. → [26](spec/26-source-reads.md)

## 2 — Finish stage 2 (Decide how)

5. **Supervisor notes keep the evidence and never copy the ticket** — the prompt says so.
   → [02](spec/02-supervisor.md)
6. **The owner's case for the ranking** — a feature's and a module's case, weighed by Priorities.
   Unblocks item 7. → [14](spec/14-priorities.md#the-owners-case), [22](spec/22-feature-supervisor.md),
   [24](spec/24-module-supervisor.md)
7. **Reasons for an urgent ask come from the server**, not only demo fixtures.
   → [11](spec/11-needs-you.md)
8. **Without LubbDubb: the pane beside the chat, and results posted to one shared place.**
   → [07](spec/07-project-knowledge.md)

## 3 — Finish stage 4 (Owners at every level)

9. **Decide**: may a question wait up to an hour (30 min at the feature, 30 at the module) before
   it reaches the overseer? A decision, then a spec edit. → [24](spec/24-module-supervisor.md)
10. **A goal's proof can be its feature's standing read**, instead of inventing a watch item.
    → [26](spec/26-source-reads.md#proof-plans)
11. **A feature supervisor suggests a change to its own ticket**, and to a story's title and
    acceptance criteria, not only its description. → [22](spec/22-feature-supervisor.md#not-built-yet)
12. **A module supervisor tells a goal directly** where its work drifts from the module's
    conventions. Decide whether an accepted document change stays the operator's commit.
    → [24](spec/24-module-supervisor.md#not-built-yet)

## 4 — Finish what is started in stages 3 and 5

13. **Gaps from conversations and declined plans**, and _where it should have come from_ as its own
    field. → [25](spec/25-insights.md)
14. **The flaky-check finding** — needs each check's verdict stored with its head commit first.
    → [25](spec/25-insights.md#not-built-yet)
15. **Email into the inbox.** → [16](spec/16-inbox.md#not-built-yet)
16. **Better matching** — a model-judged match in place of word overlap.
    → [16](spec/16-inbox.md#not-built-yet)

## After this list

Only then: stage 3's _concerns and conflicts_ and _ideas_, then stage 6. Pick the next one from the
roadmap or [`ideas.md`](ideas.md), and write it here with its spec first.
