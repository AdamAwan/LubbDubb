# CLAUDE.md — `test/`

Sharp edges for work under this directory, loaded when you read or edit a file here. It holds the
same genre as the root [`CLAUDE.md`](../CLAUDE.md) — what breaks **silently** — which keeps the
documentation rule, the conventions and the edges that can be tripped from anywhere.

## Tests

- **A test that dispatches a code agent must inject `worktrees`.** `config.repoRoot` defaults to
  `process.cwd()`, so without `FakeWorktreeManager` the test cuts a **real branch in your checkout**
  and nothing deletes it. Use the real manager only when git behaviour _is_ the subject, pointed at a
  throwaway repo from `test/support/gitRepo.ts`, and with `FakeSlotProcesses` — its default **kills** live processes.
  → [development](../docs/spec/development.md#why-a-test-must-not-dispatch-through-the-real-worktree-manager)
- **`upstream` is a fake only through the test door.** The product's default is the real `gh` CLI
  against **AdamAwan/LubbDubb**; `buildSystem` in `test/support/system.ts` injects `FakeUpstreamIssues`
  unless the test passes its own. A test that builds a system any other way files live issues and
  comments on LubbDubb's tracker (`POST /api/issues`, `POST /api/insights/upstream`) and reads it on
  every fleet look, and passes while doing it.
  → [integrations](../docs/spec/integrations.md)
- **A test that configures an environment with a `validate` block must inject `stateReader` _and_
  `tenants`.** The defaults are the real `CommandStateReader`, which spawns the project's own
  `validate.state.run` against a **deployed store**, and the real `CommandTenantKeeper`, which spawns
  its `ensureTenant` and `reseed` — a test that queries somebody's environment, or **provisions a
  tenant in it**, and passes while doing it. What saves an ordinary test is only that a config with no
  `validate` block declares no command to run; rely on that deliberately. Use `FakeStateReader` and
  `FakeTenantKeeper`, each of which records what it was asked for.
  → [remote-validation](../docs/spec/remote-validation.md#seams-and-why-the-fake-comes-first)
- **A test that reads the project config layer injects `projectConfigFile`, or points `repoRoot` at
  a temp directory.** `lubbdubb.project.json` is read from `repoRoot`, and this repo is itself a
  LubbDubb target — the day one is committed here every test on the default starts merging it.
  → [configuration](../docs/spec/configuration.md#the-project-layer)
- **A test touching `/api/plugin` injects `pluginCli` and a temp `desktopCredentialPath`**, or it installs into your own Claude Code. → [tool-channel](../docs/spec/tool-channel.md#the-plugin)
- **Build a `System` with `buildSystem` from `test/support/system.ts`, never from
  `src/system/system.ts`.** The product's default spawner launches a real `claude` with the task's
  prompt, in your checkout, on your login; the test door injects a `FakeStreamSpawner`
  (`test/support/fakeStream.ts`) unless the test passes its own. A test that drives a worker passes
  `streamSpawner: spawner.spawn` and scripts it — `print`, `wait`, `finish`, `exit`, `rateLimit`;
  `writes` holds each message sent to it, the task prompt first. `test/defaultTransport.test.ts`
  refuses a test that imports the product's `buildSystem`. → [runtime](../docs/spec/runtime.md#fakes)
- **A test that injects `signalsBrain` points `repoRoot` at a temp directory.** With a brain the signals
  desk runs every project script whose `sources.json` entry declares a `signal`, and this repo's own
  declares `live-bugs`: on the default `repoRoot` the test runs `recent-errors.mjs` against your real
  instance database and wakes supervisors from its rows. → [signals](../docs/spec/signals.md#a-signal-a-script-keeps)
- **Tests build a whole `System`** with fakes injected (`streamSpawner`, `sink`, `gitObserver`,
  `worktrees`, `errorMirror`) and `dbPath: ':memory:'`. Prefer that seam. New tests go in
  `test/*.test.ts`; do not edit unrelated test files.
