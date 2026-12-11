---
summary: 'One stream-JSON runtime; the terminal runtime removed'
area: core
owns:
  - src/agents/**
  - src/plugin/desk.ts
---

# The agent runtime

v2 has one way to run a model: a headless Claude Code process speaking stream-JSON. The terminal
runtime and the sentinel scanning that served it are gone.

## Invariants

- **There is one agent runtime, stream-JSON**; nothing in the tree depends on a terminal emulator. → [§](#one-runtime) · `test/oneRuntime.test.ts`
- **No test spawns a real `claude` binary**; workers are faked at the spawner seam and supervisors at the brain seam. → [§](#fakes) · `test/defaultTransport.test.ts`
- **A launch carries `--session-id` or `--resume`, never both**, for a supervisor's turn as for a worker. → [§](#sessions) · `test/supervisorRunner.test.ts`
- **A worker never races its own tool channel at launch**: `--permission-prompt-tool` is left off under `bypassPermissions`, and a launch with the channel waits for it. → [§](#the-tool-channel-at-launch) · `test/mcpChannel.test.ts`
- **A question answered while its worker was down is delivered when the worker is restored**, never asked again. → [§](#sessions) · `test/migrateFromV1.test.ts`
- **The operator's plugin is installed with `--yes`, not `--json`**, which the current `claude plugin install` does not take. → [§](#installing-the-operators-plugin) · `test/plugin.test.ts`

## One runtime

- The terminal runtime is removed: the PTY session, its escape-aware sentinel scanner, the `node-pty`
  dependency, the `raw` agent mode and the shell script that stood in for an agent. Every worker is a
  headless `claude` speaking stream-JSON, launched with `--session-id` or `--resume`, and so every
  worker is resumable.
- The keys that only the terminal runtime read are gone: `agentMode`, `agentPromptDelayMs`,
  `agentSubmitDelayMs` and `agentWaitingPatterns`. A file that still sets one boots and nothing reads
  the key ([configuration](configuration.md#old-keys)).
- A worker ends its run as it did under the stream runtime in v1: the done marker in its final
  message, or a clean exit. The marker vocabulary (`src/agents/sentinels.ts`) stays: it is read off
  the turn's text when its `result` arrives, not scanned out of a terminal.
- `StreamJsonSession.kill()` marks the session `killed` before it reaps and signals, so an exit that
  arrives synchronously is not read as a crash and auto-resumed.

## Fakes

- **Workers.** `FakeStreamSpawner` (`test/support/fakeStream.ts`) is the shared fake at the
  `streamSpawner` seam. It records each launch (command, args, cwd, env) and each message written to
  the child, the task prompt first, and lets a test emit assistant text, a tool use, a `result`, a
  rate-limit event or an exit; `print`, `wait` and `finish` end a turn the way a worker does, with the
  marker in its text. Every test builds its system through `buildSystem` in `test/support/system.ts`,
  which injects a fresh `FakeStreamSpawner` unless the test passes its own, so a test that only needs
  the system built names no agent option at all. A test that imports the product's `buildSystem`
  instead is refused by a structural test, because the product's default spawner launches a real
  `claude`. The supervisor side of the invariant is held by `test/supervisorGaps.test.ts`.
- **Supervisors.** A test injects a scripted `SupervisorBrain` ([supervisor](supervisor.md#the-turn)) as
  the `supervisorBrain` build option: `ScriptedBrain` (`test/support/scriptedBrain.ts`) runs the
  test's script against the tools built for the wake, calling their handlers directly. The real
  brain is tested on its own against a fake child at the `Spawner` seam. A system built without a
  scripted brain refuses to launch a supervisor's `claude` unless the caller names a
  `supervisorSpawner`, or nothing is faked and no test runner is present
  ([supervisor](supervisor.md#the-turn)); the real smoke names one ([development](development.md#the-supervisor-walk-and-smoke)).

On Windows the supervisor's channel is a named pipe, `\\.\pipe\lubbdubb-supervisor-<pid>`, as the
worker channel's is, and its `claude` is resolved and launched by the agent spawner workers use:
`PATHEXT` resolution, no shell, not detached. It does not carry `claudeArgs`, which are the workers'.

## The tool channel at launch

`claude` checks that the tool named by `--permission-prompt-tool` exists as it starts, and by default
it does not wait for MCP servers to list their tools first. The `lubbdubb` bridge takes most of a
second to connect, so the check often runs before `request_permission` is listed: the process exits
1 with no stream event, and the launch is lost (issue #1156). Two changes to v1's
[launch arguments](../v1/10-agent-runtimes.md#launch-arguments) close it:

- **Under `bypassPermissions` the flag is not passed.** `claude` never consults the backstop in that
  mode, so the flag could only add the race.
- **A launch that carries `--mcp-config` sets `MCP_CONNECTION_NONBLOCKING=false`** in the worker's
  environment, so `claude` waits for its MCP servers before it starts. Every other mode keeps the
  backstop, and this is what makes it safe to.

## Sessions

Workers launch, resume and are reaped as `docs/v1/10-agent-runtimes.md` describes for the stream
runtime.

One change to restoring a worker that was parked on a question when the harness went down (v1's
_Crash recovery_, which re-parked it): if that question was answered while the worker was an orphan —
the answer was `queued_for_dispatch`, since nothing was live to type it into — and nothing else is
open for the worker, the restored session is sent the newest such answer and runs, instead of parking
again and asking the operator a second time (`AgentParks.restoreWaiting`, `src/agents/agentParks.ts`).
It is what lets an operator answer a migrated worker's question before settling its run
([configuration](configuration.md#migrating-from-v1)).

A supervisor's turn ([supervisor](supervisor.md#the-turn)) uses the same transport, the same spawner
seam, the same session-flag function (`appendSessionFlags`), the same reading of usage and rate-limit
events, and the same reaping of the process subtree before the child is signalled. It differs in
four ways: it is one turn, ended by its first `result`; it has no task or agent row; it holds no
slot; and its tools come from its own channel.

## Installing the operator's plugin

[v1 11](../v1/11-mcp-tools.md#the-plugin) has `install()` run
`plugin install lubbdubb@lubbdubb --scope user --json --config url=… --config tokenFile=…`. The
current Claude Code CLI no longer takes `--json` there. `PluginDesk` (`src/plugin/desk.ts`) passes `--yes` in its
place. Everything else v1 says of `install()` is unchanged.
