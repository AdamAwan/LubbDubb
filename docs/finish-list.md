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

1. **Prove sources on a real `claude`.** Two `--mcp-config` files, and an unlisted tool refused
   under `--permission-mode dontAsk`, are tested only against a fake. Needs an environment with a
   logged-in `claude`. → [26](spec/26-source-reads.md), [07](spec/07-project-knowledge.md)

## 2 — Finish stage 4 (Owners at every level)

2. **Prove a suggested change to a feature's own ticket, title or acceptance criteria on a real
   `claude`.** Built: `suggest_change` takes the feature's own ticket and a title, description or
   acceptance criteria, tested against a fake. Left: one real feature supervisor suggesting one, and
   the write on a real tracker. Also one real module supervisor telling a goal with `notify_goal`.
   → [22](spec/22-feature-supervisor.md#suggesting-a-change), [24](spec/24-module-supervisor.md#telling-a-goal)

## 3 — Finish what is started in stages 3 and 5

3. **Prove gaps from conversations and declined plans on a real `claude`.** Built: `goal_instruct`
   and `label_gap` record a gap with its source, and `forward_question` takes a source, tested
   against fakes. Left: one real conversation and one real supervisor labelling a declined plan. → [25](spec/25-insights.md#from-a-conversation),
   [25](spec/25-insights.md#from-a-declined-plan), [25](spec/25-insights.md#where-it-should-have-come-from)
4. **Prove better matching on a real `claude`.** Built: a match turn judges which Later items
   belong with a goal, keeps its verdict in `matches.json`, and the goal page shows its reason,
   tested against a fake. Left: one real match turn. → [16](spec/16-inbox.md#the-match-turn)
5. **A resource missing on a goal** as a reason the fleet cannot reach a tool; only refused calls
   are counted now. → [25](spec/25-insights.md#not-built-yet)
6. **Insights actions with no cockpit control**: _let small asks be handled_, _split a goal_ and
   _add it to the module's document_. → [25](spec/25-insights.md#not-built-yet)
7. **Email into the inbox.** _Paused by the owner; picked up after the rest of this list._
   → [16](spec/16-inbox.md#not-built-yet)

## After this list

Only then: stage 3's _concerns and conflicts_ and _ideas_, then stage 6. Pick the next one from the
roadmap or [`ideas.md`](ideas.md), and write it here with its spec first.
