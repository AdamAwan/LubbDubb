---
name: test-release
description: Test a released change of this product against its proof plan — confirm the release is out in the target environment, run each `test` item, capture output, and report each result. Use after a deploy, when asked to "test the release" of a ticket, or when a LubbDubb brief names this skill.
argument-hint: '<ticket> [environment]'
---

# Testing a release

## Environments

| Name           | URL                     | How to sign in                                                    |
| -------------- | ----------------------- | ----------------------------------------------------------------- |
| `<ACCEPTANCE>` | `<YOUR ACCEPTANCE URL>` | `<WHERE THE TEST ACCOUNT COMES FROM — never write a secret here>` |
| `<PRODUCTION>` | `<YOUR PRODUCTION URL>` | `<...>`                                                           |

## 1. Find the proof plan

- **As a LubbDubb worker:** your brief carries the items to run. Run only those.
- **Hands-on:** read the plan from `<TEAM CHOICE: the pull request description / docs/proof/<ticket>.json>`.
  If the goal has none, stop and offer to write one with `/proof-plan`.

Run the `test` items. `watch` items belong to `/watch-release`.

## 2. Confirm the release is out

Check that the environment runs the commit that carries the change:

```sh
<COMMAND THAT PRINTS THE DEPLOYED VERSION, e.g.>
node .claude/skills/test-release/scripts/smoke.mjs --url <YOUR ACCEPTANCE URL>/version --contains <COMMIT>
```

If it is not out yet, run nothing and record nothing. Report what is deployed and stop.

## 3. Run each `test` item

Do what its `how` says. For a script, run it and keep its whole standard output. For manual steps
(a browser, an API call), write down what you did and what you saw.

A script prints one JSON object and exits 0:

```json
{ "verdict": "pass", "seen": 1, "summary": "GET … answered 200 in 84 ms", "rows": [] }
```

- `verdict` is `pass`, `fail` or `unknown`. `seen` is how many times the changed path was observed
  running; `0` means not at all. `rows` are the raw facts.
- A non-zero exit means the script itself failed: the item is `unknown`, with its output as the
  detail.
- Judge the item against its `passWhen`, not only the script's verdict. Never report `pass` with
  `seen` 0.
- Do not retry a failure until it passes. One failure is reported as one failure.

`scripts/smoke.mjs` is the example check: `--url` (or `SMOKE_URL`), `--expect <status>` (default
200), `--contains <text>`, `--timeout <seconds>`. Add the team's own scripts beside it, keeping the
same output.

## 4. Report

**As a LubbDubb worker:** call `evidence_record` once per item:

| Field         | Value                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `item`        | The item's `id`.                                                                                     |
| `verdict`     | `pass`, `fail` or `unknown`.                                                                         |
| `seen`        | The script's `seen`, or how many times you saw the changed path run.                                 |
| `summary`     | One line.                                                                                            |
| `detail`      | The script's JSON output, verbatim. For manual steps, what you did and saw. Never empty.             |
| `environment` | Where it ran, when there is more than one.                                                           |
| `capture`     | Optional: a screenshot's file name, saved first in the goal's validation directory your brief names. |

Then end with one line per item.

**Hands-on:** print a table — item, verdict, seen, summary — and offer to post it to
`<WHERE THE TEAM KEEPS RESULTS, e.g. a comment on the work item>`.
