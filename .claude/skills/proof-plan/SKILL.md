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
| `environment` | Where, when there is more than one. LubbDubb has one, `instance`, so leave it out.                           |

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

A goal that makes the decision log refuse a malformed `dispatch_agent` before it reaches the
executor, and shows the refusal in the Feed:

```json
{
  "items": [
    {
      "id": "feed-local",
      "kind": "local",
      "looksFor": "effect",
      "what": "On the branch, the demo cockpit's Feed shows a rejected dispatch with its reason.",
      "how": "/test-local, visit / with --contains 'rejected'",
      "passWhen": "the page loads and shows the rejected decision's reason"
    },
    {
      "id": "dispatch-check",
      "kind": "local",
      "looksFor": "harm",
      "what": "The suite still passes, with a buildSystem test for the malformed action.",
      "how": "npm run check",
      "passWhen": "all six steps green, and the new test among those run"
    },
    {
      "id": "instance-up",
      "kind": "test",
      "looksFor": "harm",
      "what": "The operator's instance runs the merge commit.",
      "how": "/test-release, the release check",
      "passWhen": "/api/state answers 200 and its build.standing.head is the merge commit"
    },
    {
      "id": "dispatch-rejections",
      "kind": "watch",
      "looksFor": "harm",
      "what": "Well-formed dispatches are not rejected by the new check.",
      "how": "node .claude/skills/watch-release/scripts/reading.mjs action-health --since <RELEASE TIME> --param action=dispatch_agent",
      "passWhen": "rejected at or under 5% of dispatch_agent decisions",
      "seenWhen": "at least 10 dispatch_agent decisions since the release"
    },
    {
      "id": "dispatch-errors",
      "kind": "watch",
      "looksFor": "effect",
      "what": "The executor stops logging the crash the malformed action used to cause.",
      "how": "node .claude/skills/watch-release/scripts/reading.mjs errors --since <RELEASE TIME> --param match=dispatch_agent",
      "passWhen": "no error containing dispatch_agent",
      "seenWhen": "at least 20 pulses decided something since the release"
    }
  ],
  "doneWhen": "The branch showed the refusal, the instance runs the commit, and over 10+ dispatches none was wrongly rejected and the crash did not return."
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
- **Hands-on:** write it to the pull request description's "Proof plan" section, as JSON with the
  same fields, so `/test-release` and `/watch-release` find it.
