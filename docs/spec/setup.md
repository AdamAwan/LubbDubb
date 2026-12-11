---
summary: 'The agent runtime check and its four outcomes, and where the harness points a new operator at `/setup-lubbdubb`'
area: core
owns:
  - src/setup/**
  - src/agents/resolveCommand.ts
  - .claude/skills/setup-lubbdubb/**
---

# Setup

What v2 specifies about setting the harness up ([v1 26](../v1/26-setup.md)): how the check that
`claude` runs reads its answer, and where the harness points a new operator at the setup skill.

## Invariants

- **`SetupProbes.agentVersion` returns one of four outcomes, never a flattened `null`.** → [§](#the-four-outcomes) · `test/setup.test.ts`
- **`RealSetupProbes.agentVersion` resolves `claudeCommand` through the launcher's own `resolveExecutable` before running it.** → [§](#resolving-the-way-the-launcher-does) · `test/setup.test.ts`
- **A bare command name not found on `PATH` offers the npm install; an absolute path that does not exist offers a config fix instead.** → [§](#wording-each-outcome) · `test/setup.test.ts`
- **A timeout is `warn`, with no fix offered.** → [§](#wording-each-outcome) · `test/setup.test.ts`
- **The skill is offered only from an install that carries it.** `setupSkillIn` (`src/setup/skill.ts`) answers null unless `.claude/skills/setup-lubbdubb/SKILL.md` is under the install root, so no surface names a skill that is not there to run. → [§](#where-it-runs) · `test/setupSkill.test.ts`
- **Boot names the skill only while there is no config file.** Once a file exists the line is gone; it is a first-run nudge, not a standing reminder. → [§](#at-boot) · `test/setupSkill.test.ts`
- **The `pointed` row opens the setup panel, the one place the link is drawn.** Its `sheet` fix routes the row to `openPanel('setup')`; every other setup check opens Config values. → [§](#in-the-cockpit) · `test/setupSkill.test.ts`
- **The offer is a link, never a gate.** Neither surface blocks a start, a pulse or the two-question setup beside it. → [§](#in-the-cockpit) · `test/setupSkill.test.ts`

## The agent runtime check

`claude --version` can fail in four ways that need different fixes: a cold start that is merely slow,
a non-zero exit, a missing absolute path, and a bare name off `PATH`. The probe resolves
`claudeCommand` through `resolveExecutable` (`src/agents/resolveCommand.ts`), the resolver a real
dispatch uses, so the two cannot disagree. This replaces v1's `agent` row
([26](../v1/26-setup.md#the-checks)) and its description of `SetupProbes` under _The probes_
([26](../v1/26-setup.md#the-probes)).

### The four outcomes

`AgentVersionProbe` (`src/setup/probes.ts`):

```ts
type AgentVersionProbe =
  | { kind: 'ok'; version: string }
  | { kind: 'not-found'; bare: boolean }
  | { kind: 'timed-out'; afterMs: number }
  | { kind: 'failed'; detail: string };
```

### Resolving the way the launcher does

`RealSetupProbes.agentVersion` first calls `resolveExecutable(command)` — the same synchronous
resolver `StreamJsonSession` uses to launch a real agent, against the process's own `process.env`
rather than a launch's `spec.env` (a launch strips only two credential keys from it and never
touches `PATH`, so the two agree). If it throws, that is `not-found`,
with `bare` read off `isBareCommandName` (`src/agents/resolveCommand.ts`) — the one predicate both
the resolver and `agentCheck` use to tell a name searched on `PATH` from a path, so the two can
never disagree about which it was.

Only once a real, executable file has been found does the probe run `<resolved> --version`, with a
timeout read from the constructor (`new RealSetupProbes({ agentVersionTimeoutMs })`), defaulting
to 20 seconds: this reading runs off the cockpit's hot path, and a genuinely cold binary deserves the
wait before it is reported red.
A run the timeout killed — `killed`, or a signal with no `killed` flag — is `timed-out`; a run that
exits with nothing on `stdout` is `failed` with `'printed no version'`; any other failure is
`failed`, carrying the exit code and the first non-empty line of `stderr` where there is one.

### The resolver

`resolveExecutable` (`src/agents/resolveCommand.ts`) turns `claudeCommand` into an absolute path
before an agent is spawned, because `child_process.spawn` fails _silently_ on a missing binary — an
async `error` event. Resolving up front turns that into one clear message at spawn time, and hands the
runtime a path so the child does not depend on inheriting a correct `PATH`.

A command with a separator in it is checked and returned as-is. A bare one is walked against `PATH`,
each directory tried with the base name first and then each `PATHEXT` extension — Windows finds
`claude.exe` from `claude` only that way.

**The env it reads is a spread copy, so both variables are looked up case-insensitively on Windows.**
Every caller hands it `{...process.env, ...spec.env}`, which is an ordinary object — `process.env`'s
case-insensitive proxy does not survive the spread. Windows reports the variable as `Path` when the
harness was launched down a native chain (`pwsh` → `npm` → `cmd` → `node`), so a plain `env.PATH` read
is `undefined` there: the walk would cover an empty list and **every** dispatch would fail
`Agent command 'claude' was not found on PATH` without a single filesystem check. Started from Git
Bash the same variable arrives as `PATH`, so without the fallback the same build, config and install
would work or die by how the server was started. The fallback scan is win32-only: POSIX environment
variables are genuinely case-sensitive, and a lower-cased `path` there is a different variable.

### Wording each outcome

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

## The setup skill

`/setup-lubbdubb` (`.claude/skills/setup-lubbdubb/SKILL.md`) is the guided way to set LubbDubb up,
run with Claude Code in a LubbDubb clone. What it does is in the skill and in
[project-knowledge](project-knowledge.md#setting-a-project-up). This section owns the two places the harness
itself points a new operator at it. Both add to v1's setup surface and change nothing in its checks.

### Where it runs

The skill runs in LubbDubb's own install, not in the project: it writes the operator's
`lubbdubb.config.json` there and reads the starting set from `docs/project-skills/`. So the folder
both surfaces name is `installRoot()` (`src/selfUpdate/buildStanding.ts`), never `repoRoot`. A
build that has no install root, or was installed without the skill, offers nothing.

### At boot

With no config file, `npm start` prints one line after the cockpit's address
(`setupBootLine`, `src/setup/skill.ts`):

```
[lubbdubb] no config file yet — for a guided setup, open Claude Code in <install> and run /setup-lubbdubb
```

### In the cockpit

The setup reading carries `setupSkill`, `{ folder, prompt }` or null, beside `prefill`. The
**Point it at a project** panel (`SetupPanel`, the console panel `setup`), which the `pointed` row
opens ([v1 26](../v1/26-setup.md)) — `configDestination` (`web/src/console/askRows.ts`) sends a
check whose fix is a `sheet` there rather than to Config values — draws it
above its two questions as a **Set it up with Claude Code** link: a deep link into the operator's
own Claude Code at that folder, with the prompt ready to send. The two questions stay; the link is
for an operator who would rather be walked through it.
