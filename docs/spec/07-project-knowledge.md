# 07 — Project knowledge

How to test and watch a product belongs to that product. It lives in the project's repository as
skills and scripts that plain Claude Code can run, so an engineer who does not use LubbDubb uses the
same ones a supervisor does.

## Invariants

- **A check script reports that the changed path was not seen, as a field of its output, and never says `pass` with it at zero**, so the guard against a silent pass holds for an engineer running it by hand. → [§](#the-script-contract) · `test/projectSkillsScripts.test.ts`
- **`docs/project-skills/README.md` is the one list of what a project supplies: every starting-set skill has a section there, and every skill config key is named in it.** → [§](#the-starting-set) · `test/projectSkillsReadme.test.ts`
- **LubbDubb's own `.claude/skills/` holds every starting-set skill with no placeholder left, runs `record.mjs` and `smoke.mjs` byte for byte as the starting set ships them, and its `watch-release` and `lubbdubb-sources` scripts read a running instance's own database and never pass on nothing seen.** → [§](#lubbdubbs-own) · `test/ownProjectSkills.test.ts`

## What the project supplies

All optional, all in the project repository:

| Path                                  | What it is                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `.claude/skills/lubbdubb-supervisor/` | [The judgement skill](#the-judgement-skill)                                                                     |
| `.claude/skills/lubbdubb-signals/`    | The project's signals: where each is, how long it stays fresh, what to keep ([20](20-signals.md))               |
| `.claude/skills/lubbdubb-sources/`    | How to read each source, and `sources.json`, the scripts every harness loads ([26](26-source-reads.md#scripts)) |
| `.claude/skills/lubbdubb-priorities/` | What to weigh when ordering work, and where to find it ([14](14-priorities.md))                                 |
| `.claude/skills/lubbdubb-standup/`    | The style and content of the daily standup update ([17](17-standup.md))                                         |
| `.claude/skills/proof-plan/`          | How to write a proof plan for this product                                                                      |
| `.claude/skills/test-local/`          | How to start the product from a checkout and test a branch before merge                                         |
| `.claude/skills/preview/`             | Which pull requests are worth previewing locally, and what to show ([42](42-previews.md))                       |
| `.claude/skills/test-release/`        | How to test a release: environments, sign-in, steps                                                             |
| `.claude/skills/watch-release/`       | What to read after a release and what normal looks like                                                         |
| Scripts beside those skills           | The checks themselves ([the script contract](#the-script-contract))                                             |

A supervisor's turn runs in the project's root, so Claude Code loads these itself. Workers run in a
checkout of the same repository and get them the same way.

LubbDubb ships no product-specific test or watch logic, and no skill a project must install from
it. LubbDubb owns **when** a skill runs (before merge, after a release, on the watch timer) and the
**contract** it is called by: the skill's name and the shape of what it returns. The project owns
**how**: what the skill does, against which environment, and where its results go. A supervisor
names a project skill and a worker runs it. A project that supplies nothing still works: the supervisor falls back to the
built-in prompt, and its proof plan says what it cannot check: `proof_plan_write` refuses a plan
with an empty `cannotCheck` when the project has no `.claude/skills/proof-plan/SKILL.md`
([04](04-post-merge.md#the-proof-plan)). How good the fallback plan is stays judged by what an agent
does with the prompt, not by code.

## The starting set

LubbDubb uses its own: the starting set is the project skills of LubbDubb's own repository, run on
LubbDubb by its own fleet and by hand, so every example a team copies has worked on a real project
([LubbDubb's own](#lubbdubbs-own)).

A copyable starting set is kept in `docs/project-skills/`: the skills above, and four example
scripts that keep [the contract](#the-script-contract), `test-local/scripts/record.mjs` (start the
product on a free port and drive it in a recorded browser), `test-release/scripts/smoke.mjs` (one
HTTP check), `watch-release/scripts/reading.mjs` (one telemetry reading) and
`lubbdubb-sources/scripts/feature-usage.mjs` (a `lookup`, [26](26-source-reads.md#running-a-script)). A team copies the
folders it wants into its repository's `.claude/skills/` and replaces the placeholders, which are written
`<LIKE THIS>`; the folder's `README.md` says which to edit first.

That `README.md` is the implementer's one place to check: for each skill, who reads it, what it gets
the project, what happens without it, and advice on writing it, and every config key that names a
skill. `test/projectSkillsReadme.test.ts` fails when a folder or a skill key is added without it, and
a Claude Code `PostToolUse` hook (`.claude/hooks/project-skills-reminder.sh`) reminds an agent at the
edit that adds one the README does not yet list.

- The scripts are Node `.mjs` with no dependencies, so they run on the mix of machines a team has,
  Windows included. `record.mjs` drives a browser with the project's own Playwright, resolved from
  the working directory; where there is none its verdict is `unknown`. A video Playwright could not
  save (its ffmpeg missing) leaves `video` null; the pages are still checked and judged.
- `record.mjs` picks a free port, passes it in the variable the app reads (`--port-env`, default
  `PORT`), waits for `--ready`, visits each `--visit` path, checks each `--contains` text, and stops
  the app whatever happens. Its output adds `video` and `screenshot`, the files it saved under
  `--out`. A path that did not load is not counted in `seen`, so a run where nothing loaded is never
  a pass.
- `reading.mjs` reaches telemetry through one function, `runQuery()`, which the team replaces; a
  commented Azure Monitor / Log Analytics example is in the file. Until it is replaced, every
  reading is `unknown` with `seen` 0 and a summary saying the query is not configured.
- `reading.mjs` has one query for each thing an item looks for ([04](04-post-merge.md#what-an-item-looks-for)):
  `operation-health` (harm), `operation-effect` (effect: the failure rate since the release against
  the same span before it) and `operation-usage` (usage: runs and distinct users against an expected
  number).
- Where a hands-on engineer writes a proof plan, and where results are posted, are left as marked
  choices for the team.
- LubbDubb itself reads none of this folder. It is documentation a team copies, not code the harness
  runs.

### LubbDubb's own

`.claude/skills/` holds them all, filled in for LubbDubb. What a team would replace is replaced with
what LubbDubb is:

- **One environment, `instance`:** the operator's own running LubbDubb. A change is released when
  it merges to `v2` and reaches the instance when it restarts onto that commit, which `/api/state`
  shows as `build.standing.head`.
- **Before merge,** `test-local` records the cockpit with `npm run demo`, which takes its port from
  `PORT`; a server change's `local` item is `npm run check`.
- **Its telemetry is its own database.** `watch-release`'s `runQuery()` and the `lubbdubb-sources`
  scripts open the instance's SQLite read-only (`LUBBDUBB_DB`, else `.lubbdubb/lubbdubb-v2.sqlite`)
  with Node's built-in `node:sqlite`, and read the decision log, the tool calls and the error log:
  `action-health`, `errors` and `tool-usage`; `tool-usage` and `recent-errors` as lookups. `seen` is
  the decisions, pulses or calls that ran. A missing database is `unknown` with `seen` 0. Values reach
  a query quoted, never as SQL.
- **Its signals** are the mission, roadmap and finish list in the repository, and the two lookups.
  It has no customers' accounts and no release calendar, so no such signal.

`record.mjs` and `smoke.mjs` are run unchanged, so a change to either is made in both copies.

### Setting a project up

`/setup-lubbdubb` (`.claude/skills/setup-lubbdubb/SKILL.md`) is the guided way in, run with Claude
Code in a LubbDubb clone. It settles the target repository (an existing checkout, a clone, a new
private repository, or the mock), reads the repository and asks how the team works, then writes the
operator's `lubbdubb.config.json`, the team's `lubbdubb.project.json`, and the starting-set skills the
project has something of its own to say in, filled from what it read and never left with a
placeholder. It suggests an extension only where a shell command would not do. It is advice to an
agent, like every skill: it adds no behaviour, and the configuration checks on **Needs you** stay the
test of whether the result works ([v1 26](../v1/26-setup.md)). It lives outside `docs/project-skills/`
because it is for setting LubbDubb up, not a skill a project keeps.

## The judgement skill

`.claude/skills/lubbdubb-supervisor/SKILL.md` is the project's policy for its supervisors: what it
wants decided without asking, what must always be asked, when a conversation beats a card, how
cautious to be after a release. The supervisor prompt tells every supervisor to follow it when it is
present ([02](02-supervisor.md#the-prompt)).

`supervisor.skill` names a different skill ([09](09-configuration.md#supervisor)).

It is advice: nothing in it can widen what the harness allows ([01](01-overview.md#the-fence)).

## The script contract

Checks are scripts so that they return facts and can run with no agent at all, from a pipeline or by
hand. A check script, whether a release test or a reading, prints one JSON object and exits zero:

```json
{ "verdict": "pass", "seen": 4, "summary": "0 export errors, export ran 4 times", "rows": [] }
```

| Field     | Meaning                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `verdict` | `pass`, `fail` or `unknown`. `unknown` when the script could not tell, including when `seen` is `0`. |
| `seen`    | How many times the changed path was observed running. `0` when it was not.                           |
| `summary` | One line a person can read.                                                                          |
| `rows`    | The raw rows the verdict rests on.                                                                   |

A script never reports `pass` with `seen` at `0`: a path that did not run proves nothing. A non-zero
exit means the script itself failed (bad arguments, a query it does not know), and is recorded as
`unknown` with its output.

A worker that runs one records it with `evidence_record` ([04](04-post-merge.md#evidence)), passing
the object through as the detail.

A script the harness runs for a supervisor ([26](26-source-reads.md#running-a-script)) keeps this
contract as its `check` kind, and adds a `lookup` kind that answers rows. Both echo
`LUBBDUBB_CALL_ID` as `callId`. Such a script is local to one harness, under `scriptsDir`, until it is
promoted into `lubbdubb-sources`.

## Without LubbDubb

Nothing is built for an engineer who does not use LubbDubb, on purpose. Because the skills live in
the project's repository, plain Claude Code runs them as they are: `/test-local` on a branch,
`/test-release` after a deploy, `/watch-release` for a reading. Nothing of LubbDubb's has to be
installed, and where an engineer's results go is the project skill's choice.

A project adds a skill only for a step where it has something of its own: a script, an environment,
a standard. A step plain Claude Code already does well gets none.

A local scheduled task in the Claude Code desktop app can repeat the watch by hand; the starting
set's `README.md` has a prompt to paste. What such an engineer does not get is what the harness
adds: running the skill at the right moment, watching while the app is closed, and the guards
enforced in code.
