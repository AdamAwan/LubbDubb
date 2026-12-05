---
name: lubbdubb-sources
description: How to read each of this project's sources — logs, usage, the customer database, transcripts — and the scripts that read them. Use whenever you are a LubbDubb supervisor choosing or writing a read, or an engineer running one of these scripts by hand.
---

# Reading LubbDubb's sources

LubbDubb's supervisors read your sources through reads the harness runs and records: a query on an
environment source, or a script listed below. This skill says what each source holds and how to ask
it; `sources.json` lists the scripts every developer's harness loads.

## The sources

| Source                  | What it holds                                                                     | How to narrow it to one feature                                   |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| The instance's database | Its decision log, the tool calls agents make, its error log                       | The tool names or error text the feature owns (`tool`, `match`)   |
| This repository         | `docs/mission.md`, `docs/roadmap.md`, `docs/finish-list.md`, and one spec per subsystem | The spec that owns the feature (`docs/README.md` says which) |

The database is the operator's running instance's: `LUBBDUBB_DB`, else `.lubbdubb/lubbdubb-v2.sqlite`
under the folder the script runs in. The scripts open it read-only with Node's built-in SQLite, so
they need Node 22.5 or later. Where it is not there, a script answers `seen` 0 and says so.

## The scripts

Each script in `sources.json` is a Node `.mjs` file under `scripts/`. It reads its arguments from
`LUBBDUBB_ARG_<NAME>`, the period from `LUBBDUBB_SINCE` and `LUBBDUBB_UNTIL`, prints one JSON object
echoing `LUBBDUBB_CALL_ID` as `callId`, and exits 0 within 30 seconds:

- a `check` prints `{ callId, verdict, seen, summary, rows }`, the proof-plan contract;
- a `lookup` prints `{ callId, seen, summary, rows }`, each row an item with its `text` and `link`
  where a question will read it.

`seen` is how much it looked at. Zero is _could not tell_, never _all well_.

Run one by hand: `LUBBDUBB_CALL_ID=x LUBBDUBB_ARG_TOOL=proof node scripts/tool-usage.mjs`, or
`LUBBDUBB_CALL_ID=x LUBBDUBB_ARG_MATCH= node scripts/recent-errors.mjs`. `scripts/db.mjs` is their
shared opener, not a script of its own.

## Rules

- A script that may return a person's details is marked `personal`: its rows are never stored.
- No secrets in a script: it runs with the credentials of the machine it runs on.
