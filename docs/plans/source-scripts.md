# Build plan — source reads ([26](../spec/26-source-reads.md))

Builds [`proposals/source-scripts.md`](../proposals/source-scripts.md). Deleted by the change that
lands the last stage, with the proposal. Each stage lands with its spec update (markers removed),
tests at the `buildSystem` seam, and a green `npm run check`.

Settled for the proposal's open questions, and not reopened here:

- No operator approval for a standing read: every one is in the cockpit, and the operator can stop any.
- Caps, each a config key: 10 standing reads per owner, 20 reads run per pulse (oldest due first,
  deferred rather than dropped), a cadence of at least 15 minutes.
- Promotion is a manual operator press only.
- The fleet supervisor gets no sources: it hears only of a read failing (three `unknown` in a row)
  whose owner is not live.
- A read handed up to a feature stops when that feature's supervisor retires.
- Script-backed signals are out of scope.
- A goal's supervisor may register standing reads; only feature and module supervisors get
  `read_try`, `script_write` and `question_ask`.

## Stage 1 — Scripts and reads now

1. **Config.** `scriptsDir` (default `.lubbdubb/scripts`, resolved against `repoRoot`) — 09 and 26.
2. **The library** (`src/sources/library.ts`): local scripts under `scriptsDir` (`<name>.mjs` and
   `<name>.json`), project scripts listed in `.claude/skills/lubbdubb-sources/sources.json`; a
   project script replaces a local one of its name.
3. **Running a read** (`src/sources/reads.ts`): a query against a declared environment source,
   through the existing `EnvironmentObserver` (so `{since}`, the id echo and the 30-second kill are
   v1's), with a presence query beside it; or a script, run with `node`, its arguments as
   `LUBBDUBB_ARG_<NAME>`, a call id in `LUBBDUBB_CALL_ID` that must come back, killed after 30
   seconds. Any refusal or failure is `unknown`; nothing seen is `unknown`.
4. **The record**: table `read_runs`, one row per run, rows dropped for a `personal` script; who
   wrote each local script and why is in its manifest. `freshMinutes` reuse from the record.
5. **Tools** on feature and module supervisors: `script_write`, `read_try`. 02's _never runs commands_
   becomes _only through its tools_. Tests: `test/sourceReads.test.ts`.

## Stage 2 — Standing reads

1. Table `standing_reads`; tools `read_register`, `read_change`, `read_stop` for goal, feature and
   module supervisors. A dry run passes or registration is refused. Caps as config keys
   `sources.readsPerOwner`, `sources.readsPerPulse`, `sources.minEveryMinutes`.
2. Conditions are data and arithmetic (`src/sources/condition.ts`, pure): `always`, `changed`,
   `verdict`, or a number field against a number. `unknown` matches nothing.
3. Episodes: a condition that keeps matching enqueues once per episode, and again after it clears.
4. `deliver: wake | next`: a held event (`supervisor_events.held`) is claimed by the owner's next
   wake and causes none (02 changes).
5. `StandingReadDesk`, a pulse desk after `supervisorAppErrors`, never awaited by the cycle.
6. Health: three `unknown` in a row is `read_failing` for a live owner, else the fleet supervisor.
7. Every owner's wake message lists its standing reads with their last reading.

## Stage 3 — Prompts

1. `question_ask { read, question, reason }` (feature and module): the read runs, then one reading
   turn (`src/agents/readingTurn.ts`, the signals model) over the rows' text, answering yes or no
   with quotes and links; `question_answered` when ready; the same question over the same items is
   answered from the store.
2. A standing read may carry a `prompt`: its condition is the prompt's yes.
3. The `inbox` read: shared inbox entries only. A `personal` script may be neither asked over nor
   stood up.

## Stage 4 — Proof plans

1. A `watch` item whose `how` names a `check` script is run by `StandingReadDesk`; each reading is
   evidence recorded by the harness (04's invariant changes).
2. `read_hand_up`: a goal whose verdict is signed off hands a standing read to its live feature.

## Stage 5 — Cockpit and promotion

1. `GET /api/source-reads`, `POST /api/source-reads/:id/stop`; the Orchestrator tab's **Reads**
   view: scripts with author, reason, runs and `unknown` rate; standing reads with owner, reason,
   cadence, last reading and **Stop**.
2. **Promote**: `POST /api/source-scripts/:name/promote` queues a job whose worker copies the script
   into `.claude/skills/lubbdubb-sources/` with its manifest entry and opens a pull request.

Then: move what still matters from the proposal into 26, delete this plan and the proposal, update
`docs/README.md` and `docs/roadmap.md`.
