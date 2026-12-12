---
name: lubbdubb-sources
description: How to read each of this project's sources — logs, usage, the customer database, transcripts — and the scripts that read them. Use whenever you are a LubbDubb supervisor choosing or writing a read, or an engineer running one of these scripts by hand.
---

# Reading <YOUR PRODUCT>'s sources

LubbDubb's supervisors read your sources through reads the harness runs and records: a query on an
environment source, or a script listed below. This skill says what each source holds and how to ask
it; `sources.json` lists the scripts every developer's harness loads.

Replace every `<...>` with your team's own.

## The sources

| Source | What it holds                        | How to narrow it to one feature            |
| ------ | ------------------------------------ | ------------------------------------------ |
| `logs` | <e.g. App Insights requests, traces> | <e.g. `where operation_Name has "export"`> |
| `<db>` | <e.g. accounts, tiers>               | <e.g. join on the feature flag table>      |

## The scripts

Each script in `sources.json` is a Node `.mjs` file under `scripts/`. It reads its arguments from
`LUBBDUBB_ARG_<NAME>`, the period from `LUBBDUBB_SINCE` and `LUBBDUBB_UNTIL`, prints one JSON object
echoing `LUBBDUBB_CALL_ID` as `callId`, and exits 0 within 30 seconds:

- a `check` prints `{ callId, verdict, seen, summary, rows }`, the proof-plan contract;
- a `lookup` prints `{ callId, seen, summary, rows }`, each row an item with its `text` and `link`
  where a question will read it.

`seen` is how much it looked at. Zero is _could not tell_, never _all well_.

Run one by hand: `LUBBDUBB_CALL_ID=x LUBBDUBB_ARG_FEATURE=export node scripts/feature-usage.mjs`.

## Rules

- A script that may return a person's details is marked `personal`: its rows are never stored.
- No secrets in a script: it runs with the credentials of the machine it runs on.
