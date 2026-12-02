# 08 — The agent runtime

v2 has one way to run a model: a headless Claude Code process speaking stream-JSON. The terminal
runtime and the sentinel scanning that served it are gone.

> **Not yet built:** [one runtime](#one-runtime). Until it lands, `src/pty/` and `agentMode: "raw"`
> still exist and behave as `docs/v1/10-agent-runtimes.md` says.

## Invariants

- **There is one agent runtime, stream-JSON**; nothing in the tree depends on a terminal emulator. → [§](#one-runtime) · _no test_
- **No test spawns a real `claude` binary**; workers are faked at the spawner seam and supervisors at the brain seam. → [§](#fakes) · `test/supervisorGaps.test.ts`
- **A launch carries `--session-id` or `--resume`, never both**, for a supervisor's turn as for a worker. → [§](#sessions) · `test/supervisorRunner.test.ts`

## One runtime

- `src/pty/`, `node-pty`, the `raw` agent mode and `scripts/mock-agent.sh` are removed.
- `agentMode` is retired as a configuration key: a file that still sets it boots, and the value is
  ignored with one line in the log.
- A worker ends its run as it did under the stream runtime in v1: the done marker in its final
  message, or a clean exit.

## Fakes

- **Workers.** Not yet built: `FakeStreamSpawner` (_test/support/fakeStream.ts_), the shared fake at
  the `streamSpawner` seam; each test that needs one defines its own fake child today. It records what was written to each child and lets a test emit an assistant
  message, a result, a rate-limit event or an exit. A test that only needs the system built passes it
  and touches it no further.
- **Supervisors.** A test injects a scripted `SupervisorBrain` ([02](02-supervisor.md#the-turn)) as
  the `supervisorBrain` build option: `ScriptedBrain` (`test/support/scriptedBrain.ts`) runs the
  test's script against the tools built for the wake, calling their handlers directly. The real
  brain is tested on its own against a fake child at the `Spawner` seam. A system built without a
  scripted brain refuses to launch a supervisor's `claude` unless the caller names a
  `supervisorSpawner`, or nothing is faked and no test runner is present
  ([02](02-supervisor.md#the-turn)); the real smoke names one ([10](10-development.md#the-supervisor-walk-and-smoke)).

On Windows the supervisor's channel is a named pipe, `\\.\pipe\lubbdubb-supervisor-<pid>`, as the
worker channel's is, and its `claude` is resolved and launched by the agent spawner workers use:
`PATHEXT` resolution, no shell, not detached. It does not carry `claudeArgs`, which are the workers'.

## Sessions

Workers launch, resume and are reaped as `docs/v1/10-agent-runtimes.md` describes for the stream
runtime.

A supervisor's turn ([02](02-supervisor.md#the-turn)) uses the same transport, the same spawner
seam, the same session-flag function (`appendSessionFlags`), the same reading of usage and rate-limit
events, and the same reaping of the process subtree before the child is signalled. It differs in
four ways: it is one turn, ended by its first `result`; it has no task or agent row; it holds no
slot; and its tools come from its own channel.
