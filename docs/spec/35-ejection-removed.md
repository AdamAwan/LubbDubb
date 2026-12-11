---
summary: "v1's ejection, its holds, routes, tools, table and config keys, gone"
owns: []
---

# 35 — Ejection is removed

v1's ejection ([v1 35](../v1/35-ejection.md)) let an operator stop a running agent, take its worktree
into their own Claude Code, and hold the goal off the fleet until they settled it. Nobody used it, and
the only place to settle a hold was a row on the overview, which v2 had already taken off the
navigation and has since removed ([06](06-feed.md#navigation)). The operator asked for it to go. This
replaces all of v1 35.

## Invariants

- **The `ejections` table is dropped on boot.** Nothing creates it, and a table left behind is a name a later table can collide with ([29](29-retired-table-names.md)). → [§](#what-went) · `test/retiredTableDrop.test.ts`

## What went

- The agent drawer's **Eject…** button and its dialog, and the `/api/agents/:id/eject` and
  `/api/ejections/:id/settle` routes.
- The `ejection_read`, `ejection_note` and `ejection_settle` tools on the operator's desktop channel,
  and the plugin's `eject` skill.
- The holds: an ejection no longer keeps an origin off the dispatcher, a branch off the executor or a
  job brief, a slot in the worktree pool, or a task's history from the retention sweep.
- The pulse's `ejectionExpiries` pass, and `ejections` and `config.ejectionEnabled` on `/api/state`.
- The `ejection.*` config keys (`enabled`, `expiryHours`, `contactGraceMinutes`). A file that still
  sets them boots and nothing reads them ([09](09-configuration.md#old-keys)).
- The `ejection.*` usage events.

Kill, interrupt and the plan and pull-request reviews are what remain for an agent going the wrong way.
