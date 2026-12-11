# Project skills: what your product supplies

This is the one place to check what LubbDubb wants **your product's repository** to supply: which
skills, what each one gets you, what happens without it, and how to write it well. Each skill below
has a copyable starting version in this folder. The specification is
[07 — Project knowledge](../spec/project-knowledge.md).

LubbDubb ships none of these skills and installs nothing in your repository: it decides **when**
each runs and what shape it must answer in; your project decides **how**. The folders here are
starting points to copy and change, not code LubbDubb runs.

To have an agent do this for you, run `/setup-lubbdubb` in a LubbDubb clone: it scouts your
repository, asks what it cannot find, and fills these in.

All of them are optional. A project with none still works: LubbDubb falls back to its built-in
prompts and says in each proof plan what it could not check. Every skill you add makes the fleet
know your product a little better. They live in your repository, not in LubbDubb, so a supervisor
and an engineer working by hand in Claude Code use the same ones.

| Folder                 | LubbDubb runs it when                         | It must give back                                                             |
| ---------------------- | --------------------------------------------- | ----------------------------------------------------------------------------- |
| `lubbdubb-supervisor/` | every supervisor wake                         | Advice only: your team's policy on what to decide and what to ask.            |
| `lubbdubb-signals/`    | the signals turn                              | Your signals: where each is, how long it stays fresh, what to keep.           |
| `lubbdubb-sources/`    | a supervisor reads a source                   | `sources.json` and scripts keeping [the script contract][contract].           |
| `lubbdubb-priorities/` | the priorities turn orders work               | Advice only: how much each signal counts.                                     |
| `lubbdubb-standup/`    | the daily standup                             | Advice only: the update's style and content.                                  |
| `lubbdubb-pr-answers/` | a described pull request gets a new head      | Advice only: how to answer the four questions for this product.               |
| `proof-plan/`          | a supervisor plans a goal                     | A proof plan, saying what it cannot check.                                    |
| `test-local/`          | a goal's branch is ready, before merge        | A verdict per check: `pass`, `fail` or `unknown`, with `seen` ([contract][]). |
| `test-release/`        | a release reaches an environment              | The same verdict shape, per release test.                                     |
| `watch-release/`       | the supervisor's watch timer, after a release | The same verdict shape, per reading; never `pass` with `seen` at `0`.         |

[contract]: ../spec/project-knowledge.md#the-script-contract

Suggested order if you add them one at a time: `lubbdubb-supervisor`, `proof-plan`, `test-local`,
`test-release`, `watch-release`, then `lubbdubb-signals`, `lubbdubb-priorities`, `lubbdubb-standup` and `lubbdubb-pr-answers`.

## The skills

### `lubbdubb-supervisor`

- **Who reads it:** every goal's supervisor, on every wake. Renamed with `supervisor.skill`.
- **What it gets you:** supervisors that decide the way your team would — what they settle alone,
  what they always ask, card or conversation, how cautious to be after a release. Fewer needless
  questions, and the risky ones always asked.
- **Without it:** the built-in prompt's general rules, the same for every product.
- **Advice:** start from the examples and delete any you disagree with. Name your hot paths
  (billing, permissions, migrations) under "Always ask". It is advice only: it can never widen what
  the harness allows, so do not write rules that need it to.

### `lubbdubb-signals`

- **Who reads it:** the signals turn that keeps short summaries of your slow-moving signals for the
  priorities and standup turns, and each feature and module supervisor, as where your sources are described,
  when `sources.tools` shares any with it. Renamed with `signals.skill`.
- **What it gets you:** customer impact, usage and company goals fetched once per freshness window
  instead of on every ranking, so ranking is cheaper and still informed.
- **Without it:** no signals are stored; ranking and standup work from the queue and the record alone.
- **Advice:** name each signal, the tool that reaches it and how long it stays fresh; those tools
  come from the MCP config in `sources.mcpConfig`, nothing else is loaded. Say what to keep in each
  summary, and how to narrow a query to one feature. No secrets and no personal customer details —
  summaries are stored.

### `lubbdubb-sources`

- **Who reads it:** feature and module supervisors choosing or writing a read, and every goal,
  feature and module supervisor registering a standing read ([source-reads](../spec/source-reads.md)). Its
  `sources.json` lists the project's scripts, which every developer's harness loads. Renamed with
  `sources.skill`; `sources.json` and its scripts are read from `sources.folder`, by default this
  skill's folder, and may sit anywhere in the repository.
- **What it gets you:** a source read the same way by every supervisor and every developer, with no
  model turn per reading; a script a supervisor wrote locally (under `scriptsDir`) can be promoted
  here by pull request.
- **Without it:** supervisors use queries on the environments' sources and the scripts they write
  locally.
- **Advice:** say what each source holds and how to narrow it to one feature. Keep each script a
  `.mjs` with no dependencies that echoes `LUBBDUBB_CALL_ID` and reports `seen`; mark one that may
  return a person's details `personal`.

### `lubbdubb-priorities`

- **Who reads it:** the priorities turn that orders the work waiting for a free agent. Renamed with
  `priorities.skill`.
- **What it gets you:** an order that follows your real signals — customer impact, live
  regressions, release dates — instead of tracker order alone.
- **Without it:** the built-in prompt's ordering rules.
- **Advice:** say how much each signal from `lubbdubb-signals` counts. The signals arrive with the
  queue; tools in `priorities.mcpConfig` are only for an optional live look-up. No secrets.

### `lubbdubb-standup`

- **Who reads it:** the standup turn that writes the daily update. Renamed with `standup.skill`.
- **What it gets you:** an update in your team's house style that people can paste straight into
  the standup thread.
- **Without it:** the built-in style: done / doing / blocked, short, true to the record.
- **Advice:** say who reads it and what they know. Any tool it reads from (chat, tracker) comes from the
  MCP config in `standup.mcpConfig`; nothing else is loaded. Fix the headings and a line limit. Ban harness
  words ("wake", "menu", "pick") so it reads to people who never open the cockpit.

### `lubbdubb-pr-answers`

- **Who reads it:** the read-only agent that answers the four questions on a described pull request
  the fleet watches, once per head commit ([pull-request-answers](../spec/pull-request-answers.md)). Renamed
  with `prAnswers.skill`.
- **What it gets you:** answers that know your product: which changes cannot be undone here (a
  migration, a message sent to a third party), how far a change in each place reaches, and where to
  look for what was asked.
- **Without it:** the built-in prompt's rules, the same for every product.
- **Advice:** list what is irreversible in your product and where it lives; say how to judge reach
  by path, and when each level (`stop`, `look`, `clear`) applies. The harness draws the light; the
  skill only says when each applies. No customer's or person's name: the answers are posted on the pull request.

### `proof-plan`

- **Who reads it:** a supervisor when it plans a goal; an engineer with `/proof-plan`. Renamed with
  `supervisor.proofPlanSkill`.
- **What it gets you:** every goal gets a plan saying how you will know it works — before merge,
  after release, and in telemetry — with a pass you can check and proof the changed path ran.
- **Without it:** the supervisor writes a generic plan and says what it could not check.
- **Advice:** fill in the `TEAM CHOICE` (where a hands-on engineer writes the plan). Keep the rules
  that every plan looks for good as well as harm, and every `watch` item says how it knows the path
  ran.

### `test-local`

- **Who reads it:** a worker whose brief names it, on the goal's branch before merge; an engineer
  with `/test-local`. Renamed with `localQueue.skill`.
- **What it gets you:** a broken change caught before merge, and a video a reviewer can watch.
- **Without it:** `local` proof-plan items are recorded `unknown`.
- **Advice:** fill in how your app installs and starts and the variable it reads its port from.
  Never a fixed port: other workers run beside it. `record.mjs` needs Playwright in your project.

### `preview`

- **Who reads it:** a goal's supervisor deciding whether an open pull request is worth previewing
  locally ([previews](../spec/previews.md)); an engineer with `/preview`. Renamed with
  `supervisor.previewSkill`.
- **What it gets you:** screenshots and a video of interface changes while the pull request is open,
  and a stated reason for every one that is not previewed.
- **Without it:** the supervisor uses the built-in guidance: preview what a person can see, skip
  what has nothing to see or needs something that does not run locally.
- **Advice:** fill in what your product can and cannot run from a checkout. Name the cloud pieces
  that only exist on a real environment, so a skipped preview says why.

### `test-release`

- **Who reads it:** a worker after a release reaches an environment; an engineer with
  `/test-release`.
- **What it gets you:** each `test` item of the proof plan run against the real environment, with
  its output kept as evidence.
- **Without it:** release tests are recorded `unknown`.
- **Advice:** list your environments, how to sign in (where the credential comes from, never the
  credential) and the command that tells what is deployed. It must refuse to test a release that
  is not out yet.

### `watch-release`

- **Who reads it:** a worker on the supervisor's watch timer; an engineer with `/watch-release` or a
  scheduled task.
- **What it gets you:** telemetry read after a release — harm, effect and usage — so a regression
  or a change nobody uses is noticed, not just a crash.
- **Without it:** `watch` items are recorded `unknown` and the goal cannot be proven in production.
- **Advice:** replace `runQuery()` in `scripts/reading.mjs` with your telemetry source and edit
  `QUERIES`, then the table in `SKILL.md`. One invocation is one reading: never loop or wait.

### Other skill settings

These name a skill line rather than a project skill, and default to one LubbDubb ships. Set them only
to run your own instead:

- `supervisor.conversationSkill` — the line a supervisor's conversation runs. Empty is
  `/lubbdubb:ask`.
- `listen.prSkill` — the line the listen loop talks a pull request through with. Empty is
  `/lubbdubb:pr`.

## Install

1. Copy the folders you want into your product repository's `.claude/skills/`.
2. Commit them. Everyone who opens the repository in Claude Code now has them.

### From a plugin instead

A team that wants its skills used by developers who do not run LubbDubb can ship them as a Claude
Code plugin in its own marketplace instead of as folders ([project-knowledge](../spec/project-knowledge.md#a-skill-plugin)):

1. Put the skills in the plugin's `skills/` folder.
2. Declare the plugin in `lubbdubb.project.json`:
   `"skillPlugin": { "name": "acme-skills", "marketplace": "acme", "source": "acme/claude-plugins" }`.
3. Name each skill you moved as `plugin:skill` in its key, for example
   `"supervisor": { "proofPlanSkill": "acme-skills:proof-plan" }`. Every key named above takes either
   form.
4. Install it as the user LubbDubb runs as:
   `claude plugin marketplace add acme/claude-plugins` then `claude plugin install acme-skills@acme --scope user`.
   LubbDubb refuses to start until it is installed, and names the command.

Scripts `sources.json` lists are run from the repository, so keep `sources.folder` there, not in the
plugin.

The scripts need Node 18 or later and nothing else, so they run on Windows, macOS and Linux.
`record.mjs` also needs Playwright in your project (`npm i -D playwright`) to drive a browser.

## Edit first

Every placeholder is written `<LIKE THIS>`. Search for `<` and replace each one, in this order:

1. `test-local/SKILL.md` — how your app installs and starts, the variable it reads its port from.
2. `test-release/SKILL.md` — your environments, how to sign in, how to tell what is deployed.
3. `watch-release/scripts/reading.mjs` — `runQuery()` (your telemetry source; a commented Azure
   Monitor / Log Analytics example is in the file) and `QUERIES`. Then the table in
   `watch-release/SKILL.md`.
4. `preview/SKILL.md` — what your product can and cannot run from a checkout.
5. `proof-plan/SKILL.md` — where a hands-on engineer writes the plan (the `TEAM CHOICE`).
6. `lubbdubb-supervisor/SKILL.md` — your policy. Only LubbDubb reads it.
7. `lubbdubb-signals/SKILL.md` — your signals, where each is and how long it stays fresh. Only LubbDubb reads it.
8. `lubbdubb-priorities/SKILL.md` — how much each signal counts. Only LubbDubb reads it.
9. `lubbdubb-standup/SKILL.md` — how your team's standup update reads. Only LubbDubb reads it.
10. `lubbdubb-pr-answers/SKILL.md` — what cannot be undone in your product, and how to judge reach.

Write no secret in any of them. Name where a credential comes from instead.

## Two ways they are used

- **By LubbDubb.** A goal's supervisor runs in your repository's root, so Claude Code loads these
  skills. It follows `lubbdubb-supervisor`, writes a proof plan with `proof-plan`, and dispatches
  workers whose brief names `test-local` (before merge), `test-release` or `watch-release`. A worker records each result with
  `evidence_record`.
- **By hand.** An engineer runs `/proof-plan`, `/test-local`, `/test-release` and `/watch-release` in
  Claude Code.

## The script contract

A check script prints **one JSON object** and exits 0:

```json
{ "verdict": "pass", "seen": 4, "summary": "0 export errors, export ran 4 times", "rows": [] }
```

| Field     | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `verdict` | `pass`, `fail` or `unknown`. `unknown` when the script could not tell.     |
| `seen`    | How many times the changed path was observed running. `0` when it was not. |
| `summary` | One line a person can read.                                                |
| `rows`    | The raw rows the verdict rests on.                                         |

A script never says `pass` with `seen` 0. A non-zero exit means the script itself failed, and is
recorded as `unknown` with its output. Scripts run with no agent at all, from a pipeline or by hand.

## Hands-on, without LubbDubb

After a deploy, open the repository in Claude Code and run `/test-release <ticket>`. For a reading,
run `/watch-release <ticket>`.

To repeat the watch, create a **local** scheduled task in the Claude Code desktop app: choose
**Only on this computer** and this repository's folder, and a frequency — Hourly, Daily, Weekdays,
Weekly, or a custom cron expression. Nothing runs more often than hourly. The task runs only while
the app is open and the computer is awake; a run missed while it was not gets one catch-up run, not
one per miss. Cloud scheduled tasks do not suit this: they need the repository hosted on GitHub, so
they cannot reach one on Azure DevOps.

A task prompt to paste, with the placeholders filled in:

```text
Goal: <TICKET ID> — <ONE LINE: what changed>.
Run the watch-release skill for this goal's watch items, using the proof plan in <WHERE THE PLAN IS>.
Take one reading only. If the changed path was not seen, say so: that is not a pass.
Post the result table, with when to read next, to <WHERE THE TEAM KEEPS RESULTS>.
If every watch item has passed and been seen, say the watch is done, so this task can be deleted.
```

Delete the task when the watch is done. Nothing stops it for you.

What you do not get without LubbDubb:

- **Waking on the release itself.** You start the test, and the watch runs on a clock, not when the
  change reaches an environment.
- **Watching while the app is closed** or the computer is asleep.
- **Guards enforced in code:** no maximum watch, no refusal of a pass that was never seen, no
  operator sign-off. The skills ask for these; nothing enforces them.
