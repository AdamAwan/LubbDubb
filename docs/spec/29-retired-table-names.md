---
summary: "A guarded drop before a retired table's name is reused; the old `findings` and `lessons` dropped"
owns:
  - src/store/migrate.ts
---

# 29 — Reusing a retired table's name

A table whose `CREATE TABLE IF NOT EXISTS` is deleted stays in every database from before the
deletion. v1 answered that with a drop on every boot and a rule that a retired name is never reused
([v1 14](../v1/14-persistence.md#retiring-a-table)). That rule was broken once without the drop: the
agents' `findings` table was retired with nothing to remove it, and Insights later named its own table
`findings`. On an older database the schema pass skipped the new table, because one by that name
existed, and the index over its `subject` column then stopped the store from opening. This replaces
the last two paragraphs of v1's _Retiring a table_ (it also drops the knowledge tables v1 kept); the rest
of that section still holds.

## Invariants

- **A retired table's name is reused only behind a guarded drop**, which removes the old table before the schema pass when it has the old shape and leaves the new one alone. → [§](#the-guarded-drop) · `test/retiredTableDrop.test.ts`
- **A table a build stops creating goes on a drop list in the same change; no retired table is left in an upgraded database.** → [§](#what-is-still-in-the-field) · `test/retiredTableDrop.test.ts`

## The guarded drop

A plain `dropRetiredTables` entry cannot serve a reused name: it runs on every boot, so it would drop
the new table each time. `dropRetiredShapes` (`src/store/migrate.ts`) drops a table only when its
columns match the old shape, so the new table is left alone. It runs in `migrate` (`src/store/store.ts`)
before the schema pass, so the schema pass creates the new table on the same boot.

`CLAIM_FOLD_RETIRED_SHAPES` drops the old `findings` (it has `agent_id` and no `subject`), and
`CLAIM_FOLD_RETIRED_TABLES` drops `lessons`, whose name nothing reuses. Both were copied into
`knowledge_facts` by the claim fold before they were retired, and nothing has read them since, so their
rows are derived.

## What is still in the field

Nothing. Every table a build stopped creating is now on a drop list. `UNDROPPED_RETIRED_TABLES`
(`src/store/store.ts`) drops the ones that were retired with no drop:

- `connector_events` and `pr_review_intake`, which nothing has read since they were retired.
- The knowledge tables (`knowledge_facts`, `knowledge_asks`, `knowledge_contradictions`,
  `knowledge_corroborations`, `knowledge_graduations`, `knowledge_similarities`). v1 kept these because
  they held facts an operator vouched for. The operator asked for them to go: nothing has read them
  since the claim store was retired, and a table left behind is a name a later table can collide with.
