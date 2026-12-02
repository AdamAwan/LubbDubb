# 08 — The agent runtime

v2 has one way to run a model: a headless Claude Code process speaking stream-JSON. The terminal
runtime and the sentinel scanning that served it are gone.

> **Not yet built:** [one runtime](#one-runtime). Until it lands, `src/pty/` and `agentMode: "raw"`
> still exist and behave as `docs/v1/10-agent-runtimes.md` says.

## Invariants

- **There is one agent runtime, stream-JSON**; nothing in the tree depends on a terminal emulator. → [§](#one-runtime) · _no test_
- **No test spawns a real `claude` binary**; workers are faked at the spawner seam and supervisors at the brain seam. → [§](#fakes) · _no test_
- **A launch carries `--session-id` or `--resume`, never both**, for a supervisor's turn as for a worker. → [§](#sessions) · _no test_

## One runtime

- `src/pty/`, `node-pty`, the `raw` agent mode and `scripts/mock-agent.sh` are removed.
- `agentMode` is retired as a configuration key: a file that still sets it boots, and the value is
  ignored with one line in the log.
- A worker ends its run as it did under the stream runtime in v1: the done marker in its final
  message, or a clean exit.

## Fakes

- **Workers.** `FakeStreamSpawner` (_test/support/fakeStream.ts_) is the shared fake at the
  `streamSpawner` seam. It records what was written to each child and lets a test emit an assistant
  message, a result, a rate-limit event or an exit. A test that only needs the system built passes it
  and touches it no further.
- **Supervisors.** A test injects a scripted `SupervisorBrain`
  ([02](02-supervisor.md#the-turn)), which calls the supervisor's tool handlers directly.

## Sessions

Workers launch, resume and are reaped as `docs/v1/10-agent-runtimes.md` describes for the stream
runtime.

A supervisor's turn ([02](02-supervisor.md#the-turn)) uses the same transport and the same
session-flag function, and differs in four ways: it is one turn, it has no task or agent row, it
holds no slot, and its tools come from its own channel.
