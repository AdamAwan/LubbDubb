---
summary: 'The roadmap in the cockpit: stages, features, and why each exists'
area: cockpit
owns:
  - web/src/console/roadmap.ts
  - web/src/components/RoadmapPanel.tsx
---

# The roadmap panel

The cockpit carries the [roadmap](../roadmap.md) itself, so anyone using the harness can see where it
has been, where it is going, and why each feature exists, without leaving it. It is a panel behind
the bar's menu, read rather than worked on, like Record.

## Invariants

- **The panel and `docs/roadmap.md` name the same stages, in the same order, with the same status**; the document is the long form and the panel is its summary. → [§](#where-it-comes-from) · `test/roadmap.test.ts`
- **A feature's spec, where it names one, exists, and a started feature's spec is cited on [`docs/finish-list.md`](../finish-list.md)**, so a feature cannot read Started with none of its open work on the list. A feature not yet started may name none (`spec: null`); one built in v1 names its `v1/` spec, which neither check reads. → [§](#where-it-comes-from) · `test/roadmap.test.ts`
- **The panel reads nothing from the server**, so it draws the same in the demo cockpit and offline. → [§](#where-it-comes-from) · `test/roadmap.test.ts`

## Where it is

The bar's menu ([v1 17](../v1/17-cockpit.md#the-bars-menu)) has up to seven rows, in reading order (Env only when environments are configured):
Faults, Launch, Build, Env, Record, **Roadmap**, Config. v2 dropped v1's Signals row: nobody opened it, and
the [feed](feed.md) covers what it showed, and the panel went with it ([feed](feed.md#navigation)). Roadmap has no value and never
mutes. It opens the `roadmap` panel (`?panel=roadmap`).

## What it draws

- **A track of the six stages**, joined by a line that turns green through the done ones. Each stop
  shows its number (a tick once done), its title, and its status; the first stage not done reads
  **You are here** instead. Pressing a stop shows that stage; the panel opens on _You are here_.
- **The stage**: its title, status, how many of its features are built, one line on what the harness
  does at that stage, and why the stage exists.
- **Its features**, one row each with a status mark. Pressing a row opens what the feature is, why it
  exists, and the spec that owns it where there is one.

Pressing a stop or a feature logs `roadmap.expand`; opening and closing the panel log `roadmap.view`
and `roadmap.close`.

## Where it comes from

The stages and features are data in `web/src/console/roadmap.ts`, drawn by `RoadmapPanel`
(`web/src/components/RoadmapPanel.tsx`). A change to the roadmap is made in both `docs/roadmap.md`
and that file, in the same change; `test/roadmap.test.ts` fails when their stages, order or statuses
differ, when a feature names a spec `docs/spec/` lacks or a started feature's spec is not on the finish list, and when the panel's modules reach the server or the panel is given props to draw from.
