---
name: proof-plan
description: Write the proof plan for a goal in this product — the tests to run on its branch before merge and once after release, and the readings to watch, each with what counts as a pass and how we know the changed path ran. Use when a goal's work is planned, or when asked "how will we know this works in production?".
argument-hint: '<ticket>'
---

# Writing a proof plan

A proof plan says what will show that a goal's change works, on its branch before merge and once
it is released. Write it when the
work is planned, so it is read together with the plan.

## Items

Each item has exactly these fields:

| Field         | What to put                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`          | A short slug, unique in the plan: `export-smoke`, `export-errors`.                                           |
| `kind`        | `local` (run once on the branch before merge), `test` (run once after release) or `watch` (read repeatedly). |
| `looksFor`    | `harm` (nothing went wrong), `effect` (the good it should do is seen) or `usage` (how much it is used).      |
| `what`        | What is being shown, in one sentence.                                                                        |
| `how`         | The skill or script that shows it: `/test-local`, `/test-release`, `/watch-release`, or a script path.       |
| `passWhen`    | What counts as a pass, measurable.                                                                           |
| `seenWhen`    | What counts as the changed path having run. **Required for every `watch` item.**                             |
| `environment` | Where, when there is more than one: `<ACCEPTANCE>`, `<PRODUCTION>`. Never on a `local` item.                 |

And one field for the whole plan:

- `doneWhen` — when the goal is proven, in one sentence. Usually: every item passed, and every
  `watch` item was seen.

## Rules

- Look for good as well as harm. Every plan has at least one `effect` or `usage` item: errors alone
  cannot say whether a change landed well or is used. A `usage` item is a `watch`, and its
  `passWhen` names the use expected (`≥ 20 distinct users a day`); a fail there means unpopular, not
  broken.
- Every `watch` item says in `seenWhen` how we will know the changed path actually ran. A reading of
  a path that never ran proves nothing, and is never a pass.
- `passWhen` and `seenWhen` name a number or an observable fact, not "looks fine".
- `how` names something in this repository that exists. If nothing can check an item, say so in
  `what` and keep it: the operator decides whether that is acceptable.
- Prefer one good `watch` item over three vague ones.
- Add a `local` item when the change can be seen running from a checkout: it catches a broken
  change before merge, and its video lets a reviewer see it working.
- Our environments and telemetry are listed in the `test-release` and `watch-release` skills. Use
  their names.

## Good

```json
{
  "items": [
    {
      "id": "export-local",
      "kind": "local",
      "looksFor": "effect",
      "what": "On the branch, an empty account's export page offers a download instead of an error.",
      "how": "/test-local, visit /accounts/empty/export",
      "passWhen": "the page loads and shows 'Download CSV'"
    },
    {
      "id": "export-smoke",
      "kind": "test",
      "looksFor": "effect",
      "what": "An empty account's export downloads an empty CSV instead of a 500.",
      "how": "/test-release, step 'export empty account'",
      "passWhen": "HTTP 200 and a CSV with only the header row",
      "environment": "<ACCEPTANCE>"
    },
    {
      "id": "export-errors",
      "kind": "watch",
      "looksFor": "harm",
      "what": "Exports stop failing in production.",
      "how": "node .claude/skills/watch-release/scripts/reading.mjs operation-health --since <RELEASE TIME> --param operation=ExportAccount",
      "passWhen": "failures at or under 1% of runs",
      "seenWhen": "ExportAccount ran at least 20 times since the release",
      "environment": "<PRODUCTION>"
    },
    {
      "id": "export-usage",
      "kind": "watch",
      "looksFor": "usage",
      "what": "People use the export now that it works for empty accounts.",
      "how": "node .claude/skills/watch-release/scripts/reading.mjs operation-usage --since <RELEASE TIME> --param operation=ExportAccount --param expect=50",
      "passWhen": "at least 50 distinct users exported in the first week",
      "seenWhen": "ExportAccount ran at least once since the release",
      "environment": "<PRODUCTION>"
    }
  ],
  "doneWhen": "The branch showed the download, the smoke passed, 20+ production exports ran with failures at or under 1%, and we know how many people export."
}
```

## Bad

```json
{
  "id": "check-prod",
  "kind": "watch",
  "what": "Make sure nothing breaks.",
  "how": "Look at the dashboards",
  "passWhen": "No errors"
}
```

No `seenWhen`: silence would look like a pass. "Nothing breaks" names no path, "the dashboards" is
not something a worker can run, and "no errors" is not a threshold.

## Where the plan goes

- **As a LubbDubb supervisor:** propose it with your `proof_plan_write` tool (`items`, `doneWhen`,
  `reason`). The operator accepts it or sends it back with a note. A new call is a new version.
- **Hands-on:** write it to `<TEAM CHOICE: the PR description's "Proof plan" section / docs/proof/<ticket>.json>`,
  with the same fields, so `/test-release` and `/watch-release` find it.
