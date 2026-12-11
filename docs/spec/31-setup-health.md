---
summary: 'Four outcomes for `claude --version` instead of one `null`, resolved the way the launcher does'
owns:
  - src/setup/{agentCheck,probes}.ts
  - src/agents/resolveCommand.ts
---

# 31 — Setup's agent runtime check

v1's `agent` row ([26](../v1/26-setup.md#the-checks)) and its description of `SetupProbes` under
_The probes_ ([26](../v1/26-setup.md#the-probes)) collapsed every way `claude --version` can fail —
a cold start that is merely slow, a non-zero exit, a missing absolute path, a bare name off
`PATH` — into one `string | null`, and worded all of them as "not on PATH" with an `npm i -g`
fix. The probe also resolved `claudeCommand` with a plain `execFile`, so it could disagree with
`resolveExecutable` (`src/agents/resolveCommand.ts`), the thing a real dispatch actually resolves
the command through. This replaces that row and that section.

## Invariants

- **`SetupProbes.agentVersion` returns one of four outcomes, never a flattened `null`.** → [§](#the-four-outcomes) · `test/setup.test.ts`
- **`RealSetupProbes.agentVersion` resolves `claudeCommand` through the launcher's own `resolveExecutable` before running it.** → [§](#resolving-the-way-the-launcher-does) · `test/setup.test.ts`
- **A bare command name not found on `PATH` offers the npm install; an absolute path that does not exist offers a config fix instead.** → [§](#wording-each-outcome) · `test/setup.test.ts`
- **A timeout is `warn`, with no fix offered.** → [§](#wording-each-outcome) · `test/setup.test.ts`

## The four outcomes

`AgentVersionProbe` (`src/setup/probes.ts`):

```ts
type AgentVersionProbe =
  | { kind: 'ok'; version: string }
  | { kind: 'not-found'; bare: boolean }
  | { kind: 'timed-out'; afterMs: number }
  | { kind: 'failed'; detail: string };
```

## Resolving the way the launcher does

`RealSetupProbes.agentVersion` first calls `resolveExecutable(command)` — the same synchronous
resolver `StreamJsonSession` uses to launch a real agent, against the process's own `process.env`
rather than a launch's `spec.env` (today's launches only strip two credential keys from it, never
touch `PATH`, so this agrees with a real dispatch in practice). If it throws, that is `not-found`,
with `bare` read off `isBareCommandName` (`src/agents/resolveCommand.ts`) — the one predicate both
the resolver and `agentCheck` use to tell a name searched on `PATH` from a path, so the two can
never disagree about which it was.

Only once a real, executable file has been found does the probe run `<resolved> --version`, with a
timeout read from the constructor (`new RealSetupProbes({ agentVersionTimeoutMs })`), defaulting
to 20 seconds — up from the 5 seconds the folded check used, since this reading runs off the
cockpit's hot path and a genuinely cold binary deserves the extra wait before it is reported red.
A run the timeout killed — `killed`, or a signal with no `killed` flag — is `timed-out`; a run that
exits with nothing on `stdout` is `failed` with `'printed no version'`; any other failure is
`failed`, carrying the exit code and the first non-empty line of `stderr` where there is one.

## Wording each outcome

`agentCheck` (`src/setup/agentCheck.ts`) switches on `kind`:

| Outcome                        | Verdict | Fix                                                |
| ------------------------------ | ------- | -------------------------------------------------- |
| `ok`                           | `ok`    | none — the detail is the version itself            |
| `not-found`, bare name         | `bad`   | `shell`, copy `npm i -g @anthropic-ai/claude-code` |
| `not-found`, absolute/relative | `bad`   | `goto` Config                                      |
| `timed-out`                    | `warn`  | none                                               |
| `failed`                       | `bad`   | none — the remedy is to run it by hand             |

A `failed` or `timed-out` outcome offers no npm install: neither says the binary is missing, so
installing a second copy would not help.
