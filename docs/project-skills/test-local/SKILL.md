---
name: test-local
description: Test a change on its branch before merge — start this product from the checkout on a free port, drive it in a recorded browser, and report each `local` proof-plan item with a video. Use when asked to "test this locally", "show it working before merge", or when a LubbDubb brief names this skill.
argument-hint: '<ticket>'
---

# Testing a change locally

## How this product starts

| What                  | Value                                                                             |
| --------------------- | --------------------------------------------------------------------------------- |
| Install               | `<COMMAND, e.g. npm ci>`                                                          |
| Start                 | `<COMMAND THAT STARTS THE APP, e.g. npm run dev>`                                 |
| Port variable         | `<THE ENV VARIABLE THE APP READS ITS PORT FROM, e.g. PORT>`                       |
| Ready when            | `<A PATH THAT ANSWERS ONCE IT IS UP, e.g. /health>`                               |
| Test data and sign-in | `<HOW TO SEED DATA AND SIGN IN LOCALLY — never write a secret here>`              |
| Needs                 | `<ANYTHING ELSE: a database container, a local queue — and the command for each>` |

## 1. Find the items

- **As a LubbDubb worker:** your brief carries the `local` items to run. Run only those.
- **Hands-on:** read the plan from `<TEAM CHOICE: the pull request description / docs/proof/<ticket>.json>`
  and run its `local` items.

You run in a checkout of the goal's branch; a LubbDubb brief names it. Test what is checked out;
never switch branch. If the checkout is the default branch, the change is not in it: record each
item `unknown`, saying the goal has no open pull request to test, and stop.

## 2. Install and start

Install first. Never start the app on a fixed port: other workers run beside you. The script below
picks a free port and passes it in the port variable. If you start anything else yourself, give it
a free port too, and stop everything you started before you finish.

## 3. Run each item, recorded

For a page or flow, run the recording script from the repository root:

```sh
node .claude/skills/test-local/scripts/record.mjs \
  --start "<START COMMAND>" --port-env <PORT VARIABLE> --ready <READY PATH> \
  --visit <PATH> [--visit <PATH> …] [--contains "<TEXT THE CHANGE SHOWS>"] \
  --out <CAPTURE DIRECTORY>/<ITEM ID>
```

It prints one JSON object — `verdict`, `seen`, `summary`, `rows`, and the `video` and `screenshot`
it saved — and exits 0. It needs Playwright in the project (`npm i -D playwright`); without it the
verdict is `unknown`. `--browser <path>` or `CHROMIUM_PATH` names a Chromium already installed.

For a flow the script cannot express (sign in, fill a form, click through), write a short
Playwright script of your own beside it that records video the same way
(`browser.newContext({ recordVideo: { dir } })`) and prints the same JSON. Keep it if it is useful
again.

- Judge the item against its `passWhen`, not only the script's verdict. Never report `pass` with
  `seen` 0: a page that never loaded proves nothing.
- Do not retry a failure until it passes. One failure is reported as one failure.

## 4. Report

**As a LubbDubb worker:** your brief names a folder to save captures in. Use
`--out <that folder>/<item id>` and call `evidence_record` once per item:

| Field     | Value                                                                              |
| --------- | ---------------------------------------------------------------------------------- |
| `item`    | The item's `id`.                                                                   |
| `verdict` | `pass`, `fail` or `unknown`.                                                       |
| `seen`    | The script's `seen`.                                                               |
| `summary` | One line.                                                                          |
| `detail`  | The script's JSON output, verbatim. Never empty.                                   |
| `capture` | The video's name, given the way your brief says: `<run>/<item id>/recording.webm`. |

Then end with one line per item.

**Hands-on:** print a table — item, verdict, seen, summary, video — and offer to attach the video to
`<WHERE THE TEAM KEEPS RESULTS, e.g. the pull request>`.
