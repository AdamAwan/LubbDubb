# 29 — Reusing a retired table's name

A table whose `CREATE TABLE IF NOT EXISTS` is deleted stays in every database from before the
deletion. v1 answered that with a drop on every boot and a rule that a retired name is never reused
([v1 14](../v1/14-persistence.md#retiring-a-table)). That rule was broken once without the drop: the
agents' `findings` table was retired with nothing to remove it, and Insights later named its own table
`findings`. On an older database the schema pass skipped the new table, because one by that name
existed, and the index over its `subject` column then stopped the store from opening. This replaces
the last paragraph of v1's _Retiring a table_; the rest of that section still holds.

## Invariants

- **A retired table's name is reused only behind a guarded drop**, which removes the old table before the schema pass when it has the old shape and leaves the new one alone. → [§](#the-guarded-drop) · `test/retiredTableDrop.test.ts`
- **A retired table nothing drops is a name nobody may take**, and a table retired from now on goes on a drop list in the same change. → [§](#what-is-still-in-the-field) · _no test_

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

These were retired without a drop and are still in older databases. Their names are taken:

- `connector_events` and `pr_review_intake`.
- The knowledge tables (`knowledge_facts`, `knowledge_asks`, `knowledge_contradictions`,
  `knowledge_corroborations`, `knowledge_graduations`, `knowledge_similarities`). They hold facts an
  operator vouched for, so v1 keeps them until the operator asks to reclaim them.
