---
summary: 'The stream-JSON runtime: sessions, sentinels, launch arguments, permissions, parks, re-dispatch, crash recovery, usage'
area: core
owns:
  - src/agents/**
---

# The agent runtime

LubbDubb runs a model one way: a headless Claude Code process speaking stream-JSON, one per live
agent. `AgentManager` owns that fleet — spawn, stream, park, answer, kill, reap — and the recovery desk
decides what happens to the agents a restart orphaned.

## Invariants

- **There is one agent runtime, stream-JSON**; nothing in the tree depends on a terminal emulator. → [§](#one-runtime) · `test/oneRuntime.test.ts`
- **No test spawns a real `claude` binary**; workers are faked at the spawner seam and supervisors at the brain seam. → [§](#fakes) · `test/defaultTransport.test.ts`
- **An agent never inherits the cockpit bearer or the desktop credential, and no spawn site spreads `process.env` wholesale.** The escape is over the network, so no type check sees it. → [§](#what-an-agent-does-not-inherit) · `test/spawnEnv.test.ts`
- **A launch carries `--session-id` or `--resume`, never both, and the protocol prompt is re-appended on resume.** `claude` refuses `--session-id` on an id that already has a transcript, which reads as a process dying for no reason. → [§](#launch-arguments) · `test/agentProtocol.test.ts`
- **Every harness path that stops an agent reaps its process subtree before signalling the root, and the reap never throws.** A shell left holding the worktree as cwd fails every later dispatch onto that branch with `EBUSY`. → [§](#reaping-the-process-subtree) · `test/agentSubtreeReap.test.ts`
- **A mid-run crash re-attaches through `resume` only after dropping the session, disposing its spool and releasing its MCP credential.** Otherwise a bearer credential is left bound and live with nothing to revoke it, and the agent visibly comes back either way. → [§](#auto-resume-on-a-mid-run-crash) · `test/streamResume.test.ts`
- **A re-dispatch inherits a conversation through `spawn`'s `resumeSessionId` on a new agent row, never through `resume`.** Two agent rows sharing one `sessionId` is the correct shape; a cwd that differs from the previous agent's drops the inheritance. → [§](#inheriting-a-conversation-on-re-dispatch) · _no test_
- **While any orphan awaits a verdict the whole pulse is held, before the world is fetched.** With undecided orphans every verdict a pulse reaches is reached against a fiction of the fleet. → [§](#the-hold) · `test/crashRecovery.test.ts`
- **A usage-window reading is observation only and never parks, and the freshest reading wins by `capturedAt`, not by arrival.** `rate_limit_event` fires on every ordinary turn, so a reading folded into the park is one edit from parking the fleet. → [§](#the-account-usage-windows) · `test/rateLimitReading.test.ts`
- **A supervisor's turn carries `--session-id` or `--resume`, never both, as a worker's launch does.** → [§](#a-supervisors-turn) · `test/supervisorRunner.test.ts`
- **A worker never races its own tool channel at launch**: `--permission-prompt-tool` is left off under `bypassPermissions`, and a launch with the channel waits for it. → [§](#the-tool-channel-at-launch) · `test/mcpChannel.test.ts`
- **A question answered while its worker was down is delivered when the worker is restored**, never asked again. → [§](#the-three-verdicts) · `test/migrateFromV1.test.ts`

## One runtime

- Every worker is a headless `claude` speaking stream-JSON, launched with `--session-id` or
  `--resume`, so every worker is resumable. No PTY, no terminal emulator and no shell script stands in
  for an agent; the keys a terminal runtime would read boot and are read by nothing
  ([configuration](configuration.md#old-keys)).
- A worker ends its run with the done marker in its final message, or a clean exit. The marker
  vocabulary (`src/agents/sentinels.ts`) is read off the turn's text when its `result` arrives
  ([below](#the-sentinel-protocol)).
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

## What an agent does not inherit

An agent is launched with the harness's own environment — that is what lets it reach `gh`, the
provider, and its own MCP socket. Four keys are **stripped** from what it inherits, in
`src/agents/spawnEnv.ts`, applied at both spawn seams:

`LUBBDUBB_TOKEN` is the cockpit bearer, and every operator-only route answers to it. An agent holding
it can `curl` the cockpit and act as the operator on every route. The escape is **over the network
rather than through an import**, so the type system cannot see it. A deny-list at the spawn seam is
what closes it, and `test/spawnEnv.test.ts` asserts both that the keys are stripped and that neither
spawn site has gone back to spreading `process.env` wholesale.

`LUBBDUBB_DESKTOP_CREDENTIAL` is a credential of the same kind, which no agent has any reason to
hold.

This strips what is **inherited**. Anything the harness deliberately hands a session through its own
spec still arrives, because the spec is spread after — which is how `LUBBDUBB_MCP_TOKEN`,
`LUBBDUBB_TASK_ID` and the rest reach the agent that is meant to have them.

It is the same genre as the standing rule that `ANTHROPIC_API_KEY` is never added to the spawn
environment: what an agent's environment carries is a decision, not a default.

## The session contract

`src/agents/session.ts` defines `AgentSession`, which `StreamJsonSession` implements. `AgentManager`,
the `Hub` and the cockpit hold the interface, never the class.

```ts
interface AgentSession extends EventEmitter {
  readonly status: 'starting' | 'running' | 'waiting' | 'done' | 'killed' | 'failed';
  readonly pid: number | null;
  start(): void;
  send(text: string): void;
  sendRaw(data: string): void; // no framing, for control chars
  kill(signal?: string): void;
}
```

Events: `output(delta)`, `waiting(reason)`, `stalled(lastWords)`, `silent(ms)`, `limited(park)`,
`done()`, `failed()`, `status(status)`, `exit(code)`, `activity()`, `flag(ParsedFlag)`,
`usage(AgentUsage)` at each turn end, `limits(AccountRateLimits)` whenever `claude` reports the
account's usage windows, and `apiError` when a turn ends on an API error.

`activity` is the runtime's own statement that the agent **did** something — one per message carrying
a tool call. It exists because parking is only ever a _request_: the `escalate` tool returns at once,
so an agent that carries on leaves the harness saying `waiting` against an alert nobody is waiting on.
Two properties are load-bearing:

- **It is not derived from `output`**, because only the runtime knows whether its own output is
  model-produced. It is emitted off `tool_use` blocks.
- **It is narrowed to tool calls, not any block.** Prose after an escalation is usually the agent
  explaining that it is waiting, and reading that as work would mark alerts stale that need answering.

**Each `activity` is also counted onto the agent row, as `Agent.steps`.** `recordAgentUsage` lands only
on a `result` event, which closes a turn — so `costUsd` and `numTurns` say nothing at all about a run
still inside its first long turn, which is the run most worth watching. A step count ticked as the
steps happen is the one measure of what an agent is doing that does not wait for it to stop doing it,
and it is what lets the burn watch see a runaway mid-turn
([observability](observability.md#three-axes-because-money-alone-cannot-see-a-cheap-runaway)).

`SessionFactory` builds one from an `AgentSessionSpec` (`command`, `args`, `cwd`, `env`, `sessionId`,
`resume`).

## The sentinel protocol

`src/agents/sentinels.ts` defines the protocol strings in exactly one place:

| Sentinel                        | Meaning                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `@@LUBBDUBB_DONE@@`             | The task is completely finished.                            |
| `@@LUBBDUBB_WAITING:<reason>@@` | The agent needs a human and has stopped.                    |
| `@@LUBBDUBB_FLAG:<payload>@@`   | An artifact/link to surface. Carries **no** status meaning. |

These are reserved control strings: they are detected for status transitions **and** stripped from
displayed output, so they never leak into a transcript.

Pure helpers: `stripSentinels`, `stripFlags`, `extractWaitingReason`, `parseFlag`, `extractFlags`.
`stripDelimited` leaves an _unterminated_ trailing fragment in place, so a caller streaming across
chunk boundaries can withhold it. On the line-delimited stream-JSON transport a sentinel always
arrives whole inside one text block, so that is sufficient there.

The protocol is injected as an appended system prompt (`PROTOCOL_SYSTEM_PROMPT`,
`src/agents/agentProtocol.ts`) on every launch — a live `claude` emits none of it on its own. Tool
permission prompts are a separate CLI concern, handled by `--permission-mode` and the permission
model below, never by scraping output.

Alongside the two sentinels it states one prohibition, because the commonest way an agent goes
missing is not a forgotten sentinel: **do not end a turn waiting for something you started** — a
build, a test run, a CI check, a long command. Nothing wakes an agent when one finishes, and the
WAITING sentinel is for a _person_. A turn ending with neither sentinel is an
[unannounced stop](#the-unannounced-stop).

It also asks every agent to **run the `/simplify` skill before pushing work that opens a pull
request**, and commit what it fixes. It sits here rather than with `open_pr` because an agent
without the MCP channel, or whose `open_pr` is unavailable, opens its pull request by hand and never
reads that tool. It is an instruction, not a gate: nothing checks it ran. `Skill` is in the default
`agentAllowedTools`; a list without it makes the step a no-op.

### The flag payload

A bare ref (a worktree-relative path or an `http(s)` URL) or a JSON object
`{kind?, label?, ref}`. `ref` is required. A missing `kind` defaults to `link` for URLs and `artifact`
otherwise; a missing `label` defaults to the ref's basename. A payload that starts with `{` but is not
valid JSON is rejected rather than treated as a path. `extractFlags` boundary-guards the prefix (start
of buffer or whitespace) so an echoed sentinel mid-token does not fire.

## Launch arguments

`src/agents/agentProtocol.ts` builds the argv. There is **one** builder —
`buildClaudeStreamArgs` — because there is one runtime that launches a model.

```
-p --input-format stream-json --output-format stream-json --verbose
--append-system-prompt <protocol [+ tool addendum]>
(--session-id <id> | --resume <id>)
[--settings <file-events + permissions fragments>]
[--mcp-config <path> --allowedTools <names> [--permission-prompt-tool <name>]]
[--permission-mode <mode>]
[--model <model>]
[--effort <level>]
[...claudeArgs]
```

Points that are load-bearing:

- The protocol prompt is **re-appended on resume**. `--resume` replays the conversation but does not
  retain the original invocation's appended system prompt, so detection would otherwise break.
- `--session-id` and `--resume` are mutually exclusive, and every launch carries one of the pair, which
  is what lets the recovery desk offer `restore`. Exclusivity is not house style: `claude` **refuses** `--session-id` on an
  id that already has a transcript, exiting 1 with a plain-stderr `Session ID … is already in use.`
  and no stream event — so a relaunch that carried the stored id down the mint arm would look to the
  harness like a process that died for no reason. `appendSessionFlags` is the one place either flag is
  written, and `test/agentProtocol.test.ts` asserts the launch emits exactly one of them.
- **Headless resume is a verified property, not an assumption** (probed against `claude` 2.1.223): a pinned id is honoured under `-p` and echoed on every event, its transcript lands at
  `~/.claude/projects/<slugified-cwd>/<id>.jsonl`, `--resume` re-opens _that_ file and appends rather
  than forking, the resumed session stays alive across turns exactly as a fresh one does, and a
  SIGKILL mid-assistant-turn still resumes off the half-written transcript. It also **replays
  nothing** — a resume emits `system`/`init`, the assistant turn for the new input, then `result` —
  so `StreamJsonSession` needs no swallow and the drawer's transcript continues instead of doubling.
  (`system`/`init` is emitted at the start of _every_ turn, fresh or resumed, so nothing may key off
  it as a resume marker.) `--resume` on an id with no transcript fails cleanly: exit 1, and a
  well-formed `result` of subtype `error_during_execution` on stdout.
- `--settings` has no array form, so the file-events and `permissions` fragments are **merged into
  one JSON object** (`collectSettings`) — disjoint top-level keys, so the merge is lossless. The two
  halves of `permissions` (`allow` and `additionalDirectories`) are built into one object rather than
  assigned twice, or whichever was written first would be dropped.
- Operator `claudeArgs` are appended last, so an explicit flag there has the last word.
- `PostToolUse` hooks fire headless, so file-events capture rides `--settings` here.
- `mcpConfigPath` is **per-launch** (minted by `AgentManager`, not fixed at wiring time) and is
  threaded through the `ArgsBuilder` in `src/system/system.ts` — without that, `--mcp-config` (and the
  permission-prompt tool that lives on that server) never reach the agent.
- `--model` is per-launch for the same reason and carries the same trap. It is the
  **task's own** model: resolved from the operator's `agentModels` policy at _dispatch_ — not here —
  and stored on the row, so `AgentManager` forwards a string and knows nothing about rules or
  profiles. That is what makes a boot-`resume` re-launch on the model the conversation started on
  rather than on whatever config says by then. Absent (no policy, or a rule the policy does not
  cover), the flag is omitted entirely and argv is byte-identical to a build without the feature.
  Pushed **before** `claudeArgs`, so an operator's own `--model` there still wins. The value is never
  validated by the harness — only the installed `claude` knows the valid set, so a bad alias surfaces
  as a failed agent at spawn. The policy the value is resolved from has three levels — a pin on the
  goal, then the rule, then the fleet default — and the pin is keyed on the dispatch's _origin_, never
  on the run, so a retry and a re-dispatch resolve what the first attempt resolved.
  → [runtime](runtime.md#model-assignment-by-rule), [issue-pickup](issue-pickup.md#pinning-one-goal-to-a-profile)
- **`--permission-mode` is per-launch too, and for a reason `--model` does not have: the two are one
  decision.** The fleet-wide `agentPermissionMode` is the value unless the task's profile named its
  own, in which case the profile's wins — resolved at _dispatch_ beside the model and stored on the
  row, so a boot-`resume` re-launches under the posture the conversation started on. It is a profile
  field because a mode is a per-model fact: the default is `auto`, the smallest models do not take it,
  and `claude` answers a mode it will not accept the way it answers a re-used `--session-id` — exit 1,
  no stream event, an agent that reads as having died for no reason.
  → [runtime](runtime.md#model-assignment-by-rule)
- When a launch carries the tool channel, `MCP_PROTOCOL_ADDENDUM` is appended too — see
  [tool-channel](tool-channel.md).

`buildInitialMessage(task)` is the task prompt. `buildResumeMessage()` is the nudge typed into a
resumed agent that was mid-work.

### The tool channel at launch

`claude` checks that the tool named by `--permission-prompt-tool` exists as it starts, and by default
it does not wait for MCP servers to list their tools first. The `lubbdubb` bridge takes most of a
second to connect, so the check often runs before `request_permission` is listed: the process exits
1 with no stream event, and the launch is lost. Two rules close it:

- **Under `bypassPermissions` the flag is not passed.** `claude` never consults the backstop in that
  mode, so the flag could only add the race.
- **A launch that carries `--mcp-config` sets `MCP_CONNECTION_NONBLOCKING=false`** in the worker's
  environment, so `claude` waits for its MCP servers before it starts. Every other mode keeps the
  backstop, and this is what makes it safe to.

### Resolving the command

`claudeCommand` is turned into an absolute path by `resolveExecutable` before the transport spawns,
so a missing binary is one clear message at spawn time rather than an async `error` event; how it
walks `PATH` is [setup](setup.md#the-resolver)'s.

### Nothing is injected fleet-wide

The appended system prompt is the protocol and, where the tool channel is wired, the tool addendum.
There is no third part.

**The placement rule is the reason.** A
system-prompt append is **identical across every agent in the fleet**, so it is a cached prefix paid
once; everything `recordDispatchTask` appends is per-goal and variable, so it is fresh input tokens on
every dispatch. Anything that churns per dispatch belongs in the task prompt — and everything the
harness tells an agent about its goal's own history — the previous agent's note, an operator's
instructions, a released block's reason — is per goal, so it is per dispatch by construction
([execution](execution.md#nothing-fleet-wide-is-appended)).

**Blanket context is the wrong instrument, not merely the wrong place.** A block every agent reads
before it reads any code is skimmed rather than read at the sizes this harness runs against, and each
line added to one makes every line already in it worth less.

**`agentProtocol.ts` reads no store, and that is structural rather than a habit.** It composes the
protocol from its own constants; anything else an agent must read is appended by the executor, at the
one place every dispatch passes through. A launch path that could reach a store is a launch path that
can put something in front of the whole fleet without anything ranking or gating it.

### Model assignment by rule

Planning an issue and triaging a red CI check are not the same problem, and `claudeArgs` is
fleet-wide and all-or-nothing. `agentModels` (`src/agents/modelPolicy.ts`) assigns a model per _kind_
of work:

```json
{
  "agentModels": {
    "profiles": {
      "fast": {
        "model": "haiku",
        "permissionMode": "acceptEdits",
        "autoApprove": true,
        "rank": 1,
        "description": "Mechanical, well-specified work."
      },
      "standard": { "model": "sonnet", "effort": "medium", "rank": 2, "description": "Ordinary feature and bug work." },
      "deep": { "model": "opus", "effort": "medium", "rank": 3, "description": "Work whose shape is unclear." }
    },
    "default": "deep",
    "byRule": {
      "pr-ci-gate": "fast",
      "issue-retro": "fast",
      "issue-assess": "standard",
      "pr-base-update": "fast",
      "pr-base-update-conflict": "deep"
    }
  }
}
```

- **The key is a `DISPATCH_RULES` id.** That id is already persisted on `Task.rule` and is already the
  axis spend and the decision log group work by, so config, spend and the decision log share one
  vocabulary rather than growing a second. → [dispatch](dispatch.md#the-rule-book)
- **The rule id is the whole grain, so a rule with two costs is two rules.** The last pair in the
  example is the case: `pr-base-update` merges a base the provider has already called clean, and
  `pr-base-update-conflict` resolves a conflict by hand. As one id over one predicate's two arms,
  with one profile, a deployment that wants a deep model on conflicts would buy one for routine base
  merges too. On a provider with no `update_pr_branch` endpoint (Azure DevOps has none) that is not
  hypothetical: the cheap arm dispatches an agent as well. Splitting the id is the mechanism this file offers for that; the two still share one
  cooldown origin, because the split is about price, not about accounting.
  → [dispatch](dispatch.md#pr-base-update--two-arms)
- **A rule points at a named profile, and a profile is a model, the depth it runs at, and the
  permission posture it launches under.** The indirection buys a name (`deep`, `fast`) that survives a
  model being replaced: when a new model ships, one profile value changes and every rule pointing at it
  follows. A profile carries nothing beyond those fields — no extra args. `claudeArgs` stays the single
  global escape hatch, which structurally removes the risk of a profile's args clobbering the
  `--allowedTools` MCP grants; every field a profile does carry is either a flag the harness emits
  itself or a posture the harness reads, which is what keeps them out of that argument.
- **The two fields resolve together, as one profile.** A lookup that fell back for the model and not
  the effort could pair a cheap model with a depth chosen for an expensive one, so `resolveAgentProfile`
  returns a whole profile or nothing.
- **A profile also carries a `rank` and a `description`, and both are required.** Neither reaches the
  command line, so neither widens the one-escape-hatch property above. `rank` orders the profiles
  cheapest-first and must be unique: it is what lets the goal-profile gate say whether a proposal is
  _cheaper_ or _deeper_ than what is standing, and what orders the cockpit's dropdowns. Declaration
  order was the alternative and is not one — a key's position in a JSON object is not a value, and
  reordering the block would silently re-rank the fleet. `description` is the whole of what the
  appraiser is told about a deployment's profiles when it proposes one, so it is written as
  instructions to an agent about when to pick this profile rather than as a note to the operator.
- **`permissionMode` is optional, and it is there because a permission posture is a per-_model_ fact.**
  `agentPermissionMode` is fleet-wide and its default is `auto`, which the smallest models do not
  support — so a profile that pins such a model would launch on a mode it cannot take, and `claude`
  answers that with exit 1 and no stream event, which reads to the harness as a process that died for
  no reason ([10](#launch-arguments)). Set on a profile, it replaces
  `agentPermissionMode` for that profile's launches and nothing else; omitted, the profile launches on
  `agentPermissionMode`. It is resolved and stored with the model and the effort, on the same task row
  and for the same reason: a boot-`resume` re-launches under the posture the conversation started on.
- **`autoApprove` is optional, defaults to `false`, and it is the one field that removes a person from
  the loop.** It is there because the same models that cannot take `auto` fall back to `acceptEdits`,
  which auto-accepts file edits and nothing else — so on a `fast` profile every `git`, `gh` or `npm`
  call the allow-list does not name reaches the backstop and blocks on the operator, which on a
  mechanical profile is most of the work ([permission model](#permission-model)). Set
  on a profile, `PermissionDesk.request` answers `allow` for that profile's agents itself, raising no
  escalation. It is resolved at dispatch and stored on the task row beside the mode, so a
  boot-`resume` keeps the posture the conversation started on and a profile edited mid-run does not
  change what a live agent may do.
- **What `autoApprove` grants is not what the allow-list grants, and the difference is the point.**
  The allow-list names commands; this names an agent and allows it whatever it asks for, in a worktree
  of the real repo with the operator's shell environment inherited — so it is `bypassPermissions` in
  everything but the root refusal, scoped to one profile. It belongs on a profile whose work is
  mechanical and whose model is cheap, and the reason it is per profile rather than fleet-wide is that
  the deep profiles, which write the code that matters, keep the person at the desk.

- **`effort` is optional, and omitting it is not the middle setting.** `claude --effort` takes
  `low`/`medium`/`high`/`xhigh`/`max`, and the CLI's own default is the top of that ladder — so an
  unassigned rule is the _expensive_ one, not the neutral one. This is the argument for setting
  `default`: a policy that covers only some rules leaves the rest at the CLI's default depth.
  A profile that omits `effort` passes no flag, which is what the smallest models need — they refuse
  the flag outright, so a cheap model and a shallow depth are alternative levers, not composable ones.
- **The model string, the effort level and the permission mode are unvalidated as _values_.** Only
  the installed `claude` knows which models exist, which of them accept `--effort`, and which modes
  each will take, so one being wrong fails at _spawn_ — as a failed agent — rather than at boot. The
  mode is deliberately not checked against a list of known modes: the CLI gains modes, and an enum
  here would refuse one the moment it ships.
- **`default` covers every rule with no `byRule` entry, and every run dispatched outside a rule.** An
  operator who sets only this has moved the whole fleet with one line. Omitted, an unassigned rule
  carries neither flag.
- **The whole block is optional.** Omitted, neither flag is ever passed.
- **It merges whole**, not field by field like the policy blocks: an override that sets `agentModels`
  replaces it, which is what lets one _remove_ an assignment rather than only add to it. It also means
  a partial block is the whole policy — an operator who writes only `profiles` and `default` has
  cleared every `byRule` entry they were copying from, rather than adding to them.

Every rejection at load is by `validateAgentModels`, in `src/agents/modelPolicy.ts` — a pure function called
from `loadConfig` (not only `loadDeploymentConfig`, or no test could reach it):

- a profile written as a bare model string. Accepting both shapes would leave one config key with two
  spellings, which is the drift the named profile exists to
  end; refusing it by name stops a deployment on the old shape at boot, with the fix in the message,
  rather than starting it with a profile the resolver reads as having no model;
- an `effort` that is not one of the five levels, which would otherwise reach the CLI as a flag value
  it rejects — at spawn, per agent, rather than once at boot;
- a `permissionMode` that is present but not a non-empty string. Only its _shape_ is checked, for the
  reason above: the set of modes lives in the installed CLI, not here;
- a missing or non-numeric `rank`, a missing or empty `description`, or two profiles sharing a rank.
  The first two are refused rather than defaulted because both have a _silent_ wrong answer available:
  an inferred rank reads as a deliberate ordering, and an empty description makes every appraisal proposal
  a guess that looks exactly like a judgement. A shared rank is refused because "deeper or cheaper
  than what is standing" then has no answer;
- a `default` or `byRule` value naming a profile that is not in `profiles`, which would otherwise
  launch with no flag and read as working;
- a `byRule` key that is not a **pipeline** rule id. Validated against `DISPATCH_PIPELINE` rather than
  the whole registry: the `admission` and `terminal` entries (`cooldown-escalate`, `idle`) never reach
  `action.rule`, so accepting one as a key would make the typo check weaker than it looks. A key that
  can never match is the failure class the config rejections exist to prevent.

#### No policy ships, and unset is not a default model

The harness ships **no `agentModels` block**. `lubbdubb.config.example.json` carries a worked one —
that file is the discovery surface for every other knob, and a mechanism nobody is told about is a
defect — but it is an example to copy and edit, not a default in force.

The reason is that a shipped default would have to name model strings, and the harness cannot check
one: only the installed `claude` knows which models this deployment has. A wrong alias in a shipped
default fails at **spawn**, as a failed agent on a deployment that configured nothing and changed
nothing — precisely the invisible failure class the rest of this document exists to avoid. An
operator who copies the example is choosing those strings, and owns them.

So `resolveAgentProfile` returning `null` is a **meaningful value**, and it is not "the default
model". It means _pass no flag_, and leave the choice to the CLI. The two are different in a way that
matters for cost: the CLI's own effort default is the top of the ladder, so an unconfigured fleet is
not sitting in the middle of the range — it is at the expensive end of it, which is the observation
that motivates configuring the block at all.

Resolution happens **once, at dispatch** (`ActionExecutor.recordDispatchTask`), and the resolved
_strings_ are stored on the task as `model` and `effort`, beside the `profile` name they came from and
the `profileSource` that names which level of the chain below answered — see
[10](#launch-arguments) and [store](store.md).

## Permission model

`agentPermissionMode: 'acceptEdits'` — what a profile on a model that cannot take `auto` falls back
to — auto-accepts **file edits only**, so a headless
agent, with no human at the permission prompt, hangs the moment it runs `npm run check`, `git` or `gh`.
`bypassPermissions` removes _every_ gate at once in a worktree of the real repo with the operator's
shell environment inherited, and is refused under root. Two mechanisms stand in its place, on an
"authorise the routine, ask about the rest" split:

- **The allow-list (`agentAllowedTools`).** A `permissions.allow` fragment merged into `--settings`,
  pre-approving the mechanical validate/commit/push commands (the JS toolchain, `git`, `gh`) so the
  default config takes an issue to an opened PR unattended. It names the gated **non-Bash** tools too
  — `Read`, `Glob`, `Grep`, `Skill`, `WebFetch`, `WebSearch` — because the permission mode is not a
  backstop the allow-list can lean on: what the mode declines reaches `request_permission`, which
  blocks on a person. `Skill` is the one that shows why the default must be wide. A slash command is
  a gated tool call, so an allow-list without it parks every agent that invokes one, for the 1800s Claude Code waits on
  an MCP call and then aborts the turn — and a CLI upgrade that gates a new tool stops a working fleet
  with nothing connecting the two. A tool the CLI
  gates and the routine path needs belongs here, named, rather than left to the mode. It rides in `--settings`, deliberately
  **not** `--allowedTools`: that flag carries the `mcp__lubbdubb__*` grants, and mixing a Bash rule
  into it risks silently dropping them (the drift `src/mcp/names.ts` guards against). Two flags, two
  concerns — the operator cannot lose the MCP grants by adjusting Bash access, by construction.
  `--allowedTools` carries the **whole** `mcp__lubbdubb__*` set on every launch, and it is deliberately
  wider than what that agent's `tools/list` advertises
  ([tool-channel](tool-channel.md#which-tools-an-agent-is-advertised)): the grant is argv the operator never sees
  and costs no context, while the advertised set is prose in every turn's window. Narrowing the grant to
  match would buy nothing and would reintroduce the three-way drift `src/mcp/names.ts` exists to refuse.
- **The backstop (`--permission-prompt-tool`).** On every launch but one under `bypassPermissions`,
  which never consults it ([above](#the-tool-channel-at-launch)). Claude Code evaluates
  allow rules _before_ the permission-prompt tool, so an allowlisted command never reaches it and the
  unattended path stays synchronous; the backstop fires only for what the allow-list misses. See
  [tool-channel](tool-channel.md#request_permission) for the `request_permission` tool, the blocking
  `PermissionDesk`, and how the operator's Allow/Deny reaches the same live agent.

A third mechanism sits above both, off by default: **a profile may mark itself `autoApprove`**, and
`PermissionDesk.request` then answers `allow` for that profile's agents without raising an escalation
at all. It exists for the profiles that cannot take `auto`: they fall back to `acceptEdits`, which
auto-accepts file edits and nothing else, so everything the allow-list misses reaches the backstop and
parks on a person — on a mechanical profile, most of a run. The flag is resolved at dispatch beside the
model and the mode and stored on the task row (`tasks.permission_auto_approve`), so a boot-`resume`
keeps the posture the conversation started on, a live agent's grant cannot change under it, and the
row says afterwards which dispatches were never gated. Null on that column is off.

**It is `bypassPermissions` scoped to one profile, and reads no allow-list.** The allow-list names
commands; this names an agent and allows it whatever it asks for, in a worktree of the real repo with
the operator's shell environment inherited. Being per profile is the whole of the containment: the
cheap, mechanical profiles run unattended, and the deep ones — the ones writing the code that
matters — keep the person at the desk. → [runtime](runtime.md#model-assignment-by-rule)

`agentPermissionMode` is available, root-refusal caveat included. Its **default is `auto`**,
which leaves both mechanisms above exactly as they are: the allow-list is evaluated first either way,
and what `auto` declines to take on itself still reaches the backstop rather than a prompt nobody is
at. A profile may override the mode for its own launches — the model and the posture it can launch
under are one decision → [runtime](runtime.md#model-assignment-by-rule).

### Reading outside the worktree

Every launch also carries `permissions.additionalDirectories: [attachmentRoot]`, in the same
`--settings` fragment as the allow-list and for the same reason it is not on `--allowedTools`.

It exists because a brief's attachments are stored **once**, outside every worktree —
see [execution](execution.md#an-operators-attachments-reach-the-agent) — so the absolute path the prompt
names is one the agent could not otherwise open. It is a **standing grant for the life of the launch**
and it is not per-goal: an agent working an unrelated issue can read another goal's attachments. That
is a real widening, and the mitigations are that the root is the harness's own directory (nothing else
writes there), that it is config'd (`attachmentRoot`), and that stored filenames never come from a
client.

## `StreamJsonSession`

`src/agents/streamJsonSession.ts`. Real `claude` over headless stream-JSON: no TUI, structured
events, and it stays alive across turns so the waiting/answer loop works.

Each `result` event carries **cumulative** `total_cost_usd`, `usage` and `num_turns`, which become a
`usage` session event.

### Reading the event stream

Each stdout line is one JSON event, and `claude` is **not the only writer on that pipe**. Anything that
writes to it without a trailing newline lands on the **front of the next event**: a `Stop` hook
returning a `terminalSequence` is one, since the OSC title escape it emits carries no newline, so the
`result` closing the turn arrives as `\x1b]2;…\x07{"type":"result"…}`.

Dropping such a line makes it a **turn end that never happened**. Done, waiting and the
unannounced stop are all decided on `result` ([below](#a-result-is-the-end-of-a-turn-not-of-the-session)),
so an agent that had printed `@@LUBBDUBB_DONE@@` and finished would simply go quiet — session still
live, worktree lease still held, still accepting messages — and read identically to one still working.

`parseEventLine` therefore retries a line from **each `{` in it**, taking the first that parses. The
junk is always a prefix and an event is always an object, so an event is always a suffix; a whole JSON
object glued on (a hook printing its own) does not hide the one behind it. Recovery cannot invent an
event — a line with no parseable object returns null and is logged, not counted — and no escape
flavour has to be enumerated, which is the point: the next writer to do this will not be a hook.

Tests: `test/streamLineNoise.test.ts`.

### A launch that fails after `spawn` returns

**A child that fails after `spawn` returns fails its agent, never the server.** `child_process.spawn`
reports some launch failures — `ENOENT` on a file it could not execute — as an `error` event on the
child, after it has returned. Unlistened, `EventEmitter` throws that event, and one agent's bad launch
took down the whole harness with every other agent in it. `StreamJsonSession` listens for it and turns
it into the ordinary failure path: `Failed to launch <command>: <reason>` goes on the transcript as
output, then an exit with code 1. An `error` arriving once the session has already ended — a failed
signal on a child that exited — is ignored, and the session announces **one** `exit` however many
the child reports, so a real `exit` after a launch error cannot announce a second.

**A write to a child that has gone is a transcript line, never a throw.** The initial message is
written the moment `start()` returns, so a child that dies before reading its stdin fails that write
`EPIPE` — an `error` on `child.stdin` that, unlistened, is the same server-wide crash. The session puts
`Could not write to <command>: <reason>` on the transcript and leaves the outcome to the child's exit,
which carries the real code. `HeadlessTurns` listens for both events and settles its turn `failed`.

**A headless turn can be told the tools it needs.** `HeadlessTurns.run`'s `needs` lists tools the
turn must have. A tool counts once the init event lists it or the turn calls it; at a `result` that
would otherwise be `ok`, one still missing settles the turn `failed`, naming it. An error, limited
or refused-login result keeps its own outcome.
The [Teams scan](inbox.md#teams) passes its `readTools`; every other turn passes none.

**A launch failure on a resumable runtime is retried like a crash.** It is the ordinary `failed`
path, so [auto-resume](#auto-resume-on-a-mid-run-crash) relaunches it up to `agentResumeAttempts`
times before the agent settles `failed`; a binary missing outright never gets that far, because
[resolving the command](#resolving-the-command) refuses it synchronously.

Tests: `test/streamJsonSession.test.ts`, `test/agentSpawnFailure.test.ts`.

### A `result` is the end of a turn, not of the session

Turn end is where done-vs-waiting-vs-stopped is decided, so which `result` counts as one matters. `pendingTurns`
counts the messages written to stdin that have not yet ended in a `result`: `send` raises it, each
`result` lowers it, and only the `result` that leaves **nothing queued** is scanned for sentinels. The
others emit their `usage`, drop the turn's text, and return.

The two come apart whenever a message is sent into a turn that is still running, and the `escalate`
tool makes that ordinary rather than exotic: it parks the agent **mid-turn** and returns at once
([Waiting](#waiting)), so the answer — a human's, or a `whitelistedApprovals` rule's, both of which
reach `respond` — routinely lands before the turn it interrupted has ended. `claude` queues that
message and runs it as the next turn. Judging the interrupted turn's `result` would park an
agent that is already working on the answer, under a question nobody asked (an
[unannounced stop](#the-unannounced-stop)), and — because `respond` has just released the park latch — file a second
escalation for it: an inbox item that contradicts the transcript, and an answer to it would type a
stray message into a working agent.

Each turn is judged on **its own** text: the text is taken and cleared before the queued-turn check,
so a sentinel printed in the interrupted turn cannot be read again at the end of the queued one.

**`@@LUBBDUBB_DONE@@` is the exception, and it is decided _above_ the queued-turn check.** Skipping the
interrupted turn is right for a question, because the message queued behind it is usually the answer
and re-parking would ask again — but nothing anyone types makes "I finished" untrue. Honoured only
when the queue happened to be empty, a done is one lost to a race: the agent announces it, the harness
hears nothing, and the session it should have torn down sits holding a worktree lease, on the glass
indistinguishable from an agent that stopped without saying why. `send` therefore does **not** clear
`turnText` either; every `result` clears it, so it never spans two turns anyway, and clearing it on
`send` would erase a sentinel already printed into the turn the message was landing in.

A path that never calls `send` (a resume delivering no first message) leaves the count at zero and is
judged on its one `result`.

### The unannounced stop

A turn that comes to rest with **neither** sentinel in it is the third case, and it is not a question.
The runtime reports it as its own event — `stalled`, carrying the turn's text with the sentinels
stripped — rather than as `waiting`, and the session status moves to `waiting` because the session
really has stopped. What the stop _means_ is `AgentManager`'s to decide, below.

It is not treated as a question, and the population is why. Two things dominate it, and neither has
anything for a person to answer:

- an agent that **finished** the work and narrated it instead of printing `@@LUBBDUBB_DONE@@` — the
  sentinel is stated once in the system prompt, thousands of tokens before the moment it matters
  ([tool-channel](tool-channel.md#the-finish-reminder-on-a-terminal-tool) covers the terminal-tool half of this);
- an agent that started a **build, a test run or a CI check** and stopped as though something would
  wake it when that finished. Nothing does — and the two halves of that have different right answers,
  which the wording below is careful to separate: a command the agent started is one it can wait for,
  while CI on a pushed pull request is the **harness's** to watch. The pulse dispatches a fresh agent
  at `pr-ci-failing` when it turns red ([dispatch](dispatch.md#the-rule-book)), so an agent holding a
  worktree lease to poll it is doing worse, for a scarce slot, what happens for free. The cockpit
  draws that PR as `elsewhere` — "CI is still running" ([pull-requests](pull-requests.md)) — which is
  the point: it is _visible_, and it is nobody's turn.

Filed in the inbox as one fixed sentence — "Agent ended its turn without finishing" — both would name
neither the agent's situation nor which of the two it was, so answering one would begin by opening the
transcript. Items cheap to file and expensive to read are the ratio that makes an inbox stop being
read.

`PROTOCOL_SYSTEM_PROMPT` states the rule against the second case directly — never end a turn to wait:
wait for what you started, finish for what is on the world's clock, and keep the WAITING sentinel for
what a _person_ must decide — and the two mechanisms below deal with the stops that happen anyway.

#### The nudge

`AgentParks.handleStalled` asks the agent before it asks the operator. Up to `agentStallNudges`
times (default 2) it types `STALL_NUDGE` (`src/agents/agentProtocol.ts`) into the session, which
states the three exits — you are done (a pushed PR waiting on CI or review included), a _person_ is
what you are blocked on, or you are still working and should go and check that build yourself — and
picks none of them. Guessing is the thing the harness cannot do and the agent can: an agent told "carry on" that had
genuinely finished invents work, and one told "you are done" that had not abandons it.

- **The budget is per agent, for its whole life**, not per stop. A counter reset by intervening work
  reads better and has no ceiling: an agent that made one tool call between every stop would be nudged
  for as long as it kept doing that, spending tokens with nothing to show and nobody told. It is held
  in memory, so a resume starts it over — the same fresh start the agent itself gets.
- **An agent already parked is never nudged.** The `escalate` tool parks mid-turn and returns at once,
  so the turn that asked ends with no sentinel in it — a stop by the letter of it, a real question in
  fact. Nudging there types "carry on" into an agent waiting on a person.
- **A dead process is not nudged**, because it cannot answer; the stop is all there is, so it parks.
- **The nudge is written to the transcript** as a sent message, through the same `noteSent` every
  other sent message goes through ([above](#messages-sent-to-the-agent)), before it goes out. It is
  the harness taking a turn in the agent's conversation, and a transcript showing the agent
  apparently answering a question nobody asked is the same unexplained gap moved.

`agentStallNudges: 0` parks at once.

#### What the park says when it happens anyway

A stop that survives the budget goes through `handleWaiting` like any other park, with a reason built
by the pure `stallReason(lastWords)`: a headline saying the agent stopped without saying why, a blank
line, and then a quote of the **end** of its last turn (capped at 240 characters, elided from the
front). "Blocked until CI goes green on PR #412" is the whole diagnosis, and it is always the last
thing said rather than the first. The blank line is load-bearing — the cockpit's escalation card
splits a prompt on the first one into a headline and a body ([cockpit](cockpit.md)), so the quote reads
as evidence under the claim rather than as part of it.

#### When nobody answers the stop

The park is filed, and it is **counting down**. `agentStallParkMs` after it is raised (five minutes by
default) the harness settles the agent itself, through the very `complete` the operator's own button
calls — task `done`, worktree slot released, the escalation dismissed on the way out with "nobody
answered the stop, so the harness recorded the work complete".

This is not the harness deciding the stop was a finish. It is the harness reading the cost of being
wrong in each direction and defaulting to the cheap one:

- The population has not changed since the nudge was written. A stop that survived being asked
  directly, three exits stated, is overwhelmingly an agent that finished and did not say so — and the
  operator's answer to nearly every one of these cards is the Mark work done button.
- **Nothing about settling one is irrecoverable.** `complete` keeps the branch, its commits and its
  pull request; it releases the worktree _lease_ rather than deleting the checkout
  ([worktrees](worktrees.md#the-lease)); and the harness is world-driven, so if there is more to do the
  world still says so and the pulse dispatches for it again.
- Standing there unanswered is not free. A parked agent counts as live, so it holds a slot against the
  cap the entire time — an hour of nobody looking is an hour of the fleet being one agent smaller,
  with a fee-paying process sitting in the worktree.

So the countdown is the operator's window to _disagree_, not the harness's confidence, and it is short
for exactly that reason: nothing about an idle agent gets surer with time. What they disagree with it
in is **Extend** (`POST /api/agents/:id/extend-stall`), which adds `agentStallExtendMs` — a quarter of
an hour — from _now_ rather than from the deadline, because the operator is making a claim about their
own clock and not about the agent's. Two presses a minute apart are fifteen minutes from the second,
not thirty from the first.

Three things about which parks count down:

- **Only the unannounced stop.** A park an agent _asked_ for — the `escalate` tool, the WAITING
  sentinel — is a real question, and a question that answers itself after five minutes is worse than
  no question at all. `handleStalled` arms the clock, and only after `handleWaiting` has actually
  parked: a whitelisted auto-answer left the agent running, and an agent already parked on a question
  of its own keeps that park.
- **Nor a limit park** — and the exclusion holds **however the two arrive in order**. That park has its
  own ending, the window turning over, and settling it `done` would throw away a conversation the
  account will be able to continue in an hour. `handleStalled`'s arm-time check is the cheap case and
  not the only one: `handleLimited` drops the clock when the account runs out _after_ it was armed,
  and `completeExpiredStalls` re-checks `limited` before settling anything, so a park added later
  inherits the exclusion rather than having to remember it.
- **A park that has ended takes its clock with it.** `respond` and `releasePark` already do this — an
  answered stop and a dismissed one stop counting down — and `resumeParked` does it on the same terms:
  the agent is working again, so there is no unanswered stop left to settle. Without it a resumed,
  demonstrably live agent is killed mid-turn when the old clock fires.
- **And a park that has not ended, but is visibly working, has its clock pushed out.** A tool call
  from a parked agent (`noteResumed`) is the one thing that contradicts the deadline: whatever the
  park says, this agent is doing something, and settling it under its own hands is the outcome the
  countdown must not have. Pushed rather than dropped — an agent that works for one more minute and
  then goes quiet for good would otherwise stand parked forever, which is the state this exists to
  end — and never pulled in, so an operator's Extend outlives it. What it is pushed by is the clock's
  `grace`, which is where the two parks differ: an unannounced stop gets its own window back, and a
  silence park gets its silence window, which is the span that agent has just proved is longer than
  its work goes between words.
- **In memory, like `limited`**, because it describes a park _this process_ is holding. A restart
  drops every one of them, at which point the same rows are the recovery desk's question and its
  verdicts are the ones on offer.

It runs off the pulse, in `AgentManager.completeExpiredStalls`, immediately below `resumeExpiredParks`
and above the reads the dispatcher decides from — the sibling ordering argument in reverse: an agent
this settles must _stop_ counting as live for the rest of the pulse, so the slot it was holding is one
the same cycle's dispatch can use. `agentStallParkMs: 0` turns the whole thing off: the park stands until
somebody acts on it.

The cockpit draws the clock as a `done in 4m 12s` chip on the escalation card, off the wire's
`stallParks` — the agent id and the deadline, asked of the fleet rather than read off the row's
sentence, for the reason `parkedOnLimit` is ([cockpit](cockpit.md)). The card carries both verbs beside
the transcript link: Mark work done, which is the countdown reaching zero now, and Give me 15 minutes,
which is not.

Tests: `test/stallNudge.test.ts` (the nudge, the budget, the quoted park, the parked-agent guard, the
countdown settling itself, the extend, and the two parks that never count down),
`test/streamJsonSession.test.ts` and `test/streamQueuedTurn.test.ts` (the runtime's half — which event
a turn end produces, and on whose text).

### The wedge: an agent that never reaches a turn boundary

Everything above — the done sentinel, the waiting one, the unannounced stop — is read off a turn
_ending_. So none of it reaches the agent that stops **inside** a turn: a Bash tool whose command
never returns, a command sitting at a prompt for input nobody will type, a fetch that hung. It emits
no `result`, so it emits no stop, so no nudge is sent and no clock is armed. It holds a worktree lease
and a slot against the cap until a person notices — which on a fleet nobody is watching means until
the next restart.

Nothing is red for any of it, and that is the whole difficulty: from outside, an agent wedged and an
agent thinking look identical.

The only observable a wedged agent has is that it says nothing, so that is what the runtime watches.
`StreamJsonSession` arms a timer for `agentSilenceParkMs` and re-arms it on every byte of stdout, on
every message written in, and on every transition back to `running`; when it runs out it emits
`silent`. It is not `stalled`, and the difference is what the manager does about it.

**The wedge is told, not asked.** `AgentParks.handleSilent` goes straight to the park, skipping the
nudge budget entirely. A nudge is a message written to stdin, and `claude` reads it at the end of the
turn it is in — an agent that has not produced a byte has not reached that end and is not going to, so
the nudge would sit in the pipe of a process nobody will hear from again while the budget was spent
asking. A stop at a turn boundary can be asked something. This one can only be told about.

From there it is the same park and the same countdown, settled the same way — which matters more here
than it does for a stop, because `complete` calls `session.kill()` and that reaps the process
_subtree_ ([below](#reaping-the-process-subtree)). The wedged tool call's own children are exactly
what hold the worktree open, so the settle is what actually frees the slot rather than just relabelling
it.

Three things about the window, all of which follow from it being a wall clock rather than a reading:

- **It is long, for the opposite reason `agentStallParkMs` is short.** That one is an operator's
  window to disagree; this one is the longest a _legitimate_ step may take without a word — a cold
  install, a full test run, a slow fetch. Thirty minutes by default, which is minutes rather than the
  seconds a screen's silence would have warranted: a protocol that says nothing during a tool call
  means only that a tool call is running.
- **It is off for every status that is legitimately silent.** Arming runs through `setStatus`, which
  is the one place every transition passes, so a session parked on a question, on a spent limit, or
  ended has no clock at all — an agent waiting on a person may wait all night. `handleSilent` checks
  the manager's own latch for the same reason: silence is only evidence about an agent nobody is
  already waiting on.
- **A kill clears it first, before anything that can throw.** The timer is the harness's, not the
  process's, and one left armed by a kill that found nothing to signal outlives the session and parks
  an agent nobody is running any more.

`agentSilenceParkMs: 0` turns it off, and a wedge then stands until somebody acts.

Tests: `test/silencePark.test.ts` (the park and the nudge it does not send, the settle and the reap,
the long step that is not a wedge, the working agent that is never settled under its own hands, and
the two exclusions).

### Transcript legibility

The raw event stream is never dumped. Each message's content blocks go through the pure `renderBlocks`
(`src/agents/streamTranscript.ts`):

- assistant text passes through with sentinels stripped — and a `done` or a `waiting` leaves a
  **marker** where its token was (`✓ announced done`, `⏸ asked for a person · <reason>`);
- a `tool_use` becomes a labelled line with a one-line input summary (capped at 140 chars);
- a `tool_result` (which arrives as a `user` event) is sanitised — ANSI and control characters removed
  — and truncated to `MAX_RESULT_LINES` (200) with a `+N more lines` marker;
- a `human` block renders injected/human messages.

**A stripped sentinel leaves a marker, because a strip that leaves nothing is a record that says
nothing.** The token is removed so the protocol never leaks into the reading, and without a marker a
turn announcing `done` and a turn that simply stopped would be byte-identical on the glass. That is
not cosmetic: an operator who cannot see the announcement asks the agent whether it forgot to finish,
and the agent — which can consult only its own memory of the turn — answers that it did not and prints
the token again, which is stripped again. Neither party can reach the one thing that would settle it.
The marker is written from the **same bytes with the same helpers** the runtime judges the turn with,
so it can neither claim a sentinel the runtime did not see nor stay silent about one it did. A `flag`
gets none: it carries no status meaning and already surfaces as its own artifact. A `human` block gets
none either, whatever it quotes — `STALL_NUDGE` names both sentinels at the agent verbatim, and marking
that would put an "announced done" in the transcript for the harness asking whether there was one.

**Every labelled line is stamped** with a dim local `[HH:MM:SS]`: a tool call and a sent message
carry it in front of the label, a result carries it _after_ the label and before the count. That
asymmetry is deliberate — the cockpit matches a result by `^  ↳` and folds everything past the label
into the collapsed summary, so a stamp in front would break the match and be thrown away, while one
behind it puts the moment a call was made and the moment it returned on the one line an operator
reads collapsed. The question it answers is one the pane cannot answer otherwise: whether a
run is working or stopped an hour ago. Prose is never stamped — the pane is read for the reasoning,
and a time down its left edge turns it into a log file.

**A stamp is a time the block came with, never a reading of the clock at render.** `renderBlocks`
takes the time as an argument and stays pure; the stream runtime passes one reading per message,
because on that transport an event is read as it happens rather than replayed. A block that carries
its own time (`ContentBlock.at`) still wins over the argument, which is what keeps `renderBlocks`
usable by anything that replays rather than watches — a clock read at render would date a whole
finished session to the second it was reopened, making an agent idle since lunch and one still
working read identically.

A result's label is `↳ result` (or `↳ error`) followed by the stamp and a dim `· N lines` suffix
giving the **pre-truncation** total, the count omitted when the result is a single line. The cockpit folds that suffix into
the collapsed summary of the tool call ([cockpit](cockpit.md)), and the server is the only side that
still knows what was cut. The cap can be this high because the drawer hides result bodies by default:
a collapsed block is only worth opening if the whole result is inside it.

Labels carry SGR colour, which the cockpit's drawer renders through the pure parser in
`web/src/components/ansi.ts`. `stripAnsi` is applied by the `Hub` before the compact fleet-card tail,
so escapes never show as literal text there.

**Detection still scans the raw turn text**, so the raw-vs-display split must stay intact.

#### Messages sent to the agent

A transcript that shows only what comes back is half a conversation. **Every message the harness or
the operator sends into a live agent is written to that agent's transcript as a `human` block**
(`AgentManager.noteSent`), rendered by the same `renderBlocks` as a green `▸ sent` label with the
message indented under it, and emitted on the `output` event so an open drawer shows it at once.

The runtime renders the protocol's own events, and the protocol only ever carries what the agent says,
so without this an answer typed into the drawer would leave **no trace at all** — and the cockpit
deliberately does not refetch after one ([cockpit](cockpit.md)), so the pane would sit unchanged until
the agent next spoke. It would read exactly like a box that does nothing.

- **The echo goes out only where the message did.** `respond` on an agent with no live session
  refuses, and refuses before it writes: a transcript claiming a message was sent to a session that
  is gone is worse than silence.
- **The first message of a dispatch is not echoed.** A task prompt is kilobytes and no cockpit
  surface reads one ([http-api](http-api.md)); the transcript is the agent's working record, not a copy
  of its brief. A **resume**'s carry-on message _is_ echoed — it is a sentence, sent into a
  conversation the operator has already been reading.

That covers the operator's answer, a permission rule's canned response, the stall nudge, and the
sentence that ends a usage-limit park.

Tests: `test/sentMessages.test.ts`.

### The usage-limit park

A turn can end for a reason that is neither a sentinel nor a fault: the **account** ran out. `claude`
says so in structure rather than prose — a `rate_limit_event` carrying `rate_limit_info`, whose
`status` and `overageStatus` are the enum `allowed | allowed_warning | rejected`, with `resetsAt` in
whole unix seconds and `rateLimitType` one of `five_hour`, `seven_day`, `seven_day_opus`,
`seven_day_sonnet`, `seven_day_overage_included`, `overage`. (Verified against the 2.1.223 payload
schema, the binary this deployment launches; every field but `status` is optional there, so a park
must survive a reading that names neither window nor reset.)

`rejected` is the only spelling of "spent". `allowed_warning` is the near-the-line warning and parks
nobody — an account with room left must keep working. An account **on overage** reports
`status: "allowed"` with the exhaustion in `overageStatus`, so both are read. The latest reading wins,
including one that says the limit came back: a five-hour window can turn over mid-run, and a stale
rejection would park an agent that is allowed to work.

Nothing is announced when the event lands, because the exhaustion rides _beside_ the turn. The park is
declared at the **turn end** — after the done sentinel, so an agent that finished the work and then
hit the limit is `done` and not resurrected as a park — or, if `claude` gives up first, at **process
exit**, which is what makes this not a crash: an exit code alone would be `failed`. Either way it is
announced once, as `limited`(`RateLimitPark`), and never as `waiting` or `failed`.

`RateLimitPark` is `{limitType, resetsAt, overage}` — facts, not wording. The sentence an operator
reads is composed in `AgentManager` ([below](#the-limit-park)), where the rest of the harness's rows
are worded. The enum members are carried as plain strings rather than re-declared unions: this is
someone else's wire format, and a narrower type here would read a value the CLI adds tomorrow as "not
exhausted".

The same event carries the account's usage _windows_ beside the exhaustion — read separately, and by a
function that cannot park anything; see [the account usage windows](#the-account-usage-windows).

## `AgentManager`

`src/agents/agentManager.ts` owns the live fleet. It maps session events onto store updates and
re-emits them for the server to broadcast. It is composed, not layered: `AgentManager` owns the
session lifecycle (spawn, resume, kill, lift, complete, terminal and reap) and the maps that share it —
`sessions`, `exitCodes`, `exited`, `terminals` — privately, and holds three collaborators, each with
private state and a narrow way back in:

- `AgentParks` (`agentParks.ts`) owns the park state — `parked`, `limited`, `nudges`, `stalled` — and
  the waiting, stall, silence and usage-limit handling. It reaches the session side only through a host
  of four closures (`hasExited`, `noteSent`, `respond`, `shedSession`), so no session map leaves the
  manager.
- `AgentToolDesk` (`agentToolDesk.ts`) is the tool channel's records and verdicts, and owns
  `withCaller` privately ([tool-channel](tool-channel.md#identity)); the verdict bodies are plain functions in
  `agentVerdicts.ts`. `AgentManager` still satisfies
  `AgentToolTarget` by forwarding to it, so the MCP seam and every caller keep one `agents` object.
- `AgentChannels` (`agentChannels.ts`) is the file-events spool and MCP credential bookkeeping, and opens
  each launch's session with its events dir and token.

The options and event contract they share is `agentContract.ts`.

### Spawn

1. Mint a session id (`randomUUID`). A spawn handed a
   `resumeSessionId` takes that id instead of minting one: see
   [Inheriting a conversation on re-dispatch](#inheriting-a-conversation-on-re-dispatch).
2. Mint a file-events spool key — independent of the session id, and minted per spawn either way.
3. Mint an MCP credential (`mcp.open()`), before the session, so the launch config exists to point
   `--mcp-config` at.
4. Build the session with env `LUBBDUBB_PROMPT`, `LUBBDUBB_TASK_ID`, plus `LUBBDUBB_EVENTS_DIR` when
   wired.
5. Create the agent row (`starting`), bind the credential to it, set the task `running`.
6. `wireSession(...)`, then `session.start()`.
7. Deliver the initial message, down the stdin that is ready the moment the process spawns.

A synchronous spawn failure calls `failSpawn`: the session is dropped, the error message is written to
the transcript and flushed, agent and task are marked `failed`, the failure is recorded, and the throw
is re-raised so the executor audits it as a rejected dispatch rather than leaving a mystery agent stuck
in `starting`.

### Inheriting a conversation on re-dispatch

`spawn(task, cwd, resumeSessionId?)` re-dispatches an origin **into the conversation its last agent
had** rather than a cold one. The cooldown allows three attempts per origin, and a fresh session id
for each would have attempt two re-read the repository and `CLAUDE.md` to re-derive what attempt one
had already worked out. Which origins qualify is
[the dispatcher's](dispatch.md#a-re-dispatch-inherits-the-last-agents-conversation) — this is
only the launch.

The launch differs from a cold one in exactly three places: the session id is the inherited one rather
than a minted one, `resume` is true so `appendSessionFlags` writes `--resume` and not `--session-id`,
and — nothing else. The spool key and the MCP credential are minted per spawn as always, and the
initial message is the task's prompt as always, because the retry note **is** the prompt the executor
stored on the row.

A manager built without resume ignores the argument and launches cold, which is what makes it safe to
pass unconditionally. The caller learns what happened by reading `sessionId` back off the returned
row rather than by asking whether it asked.

**This is `spawn`, not [`resume`](#auto-resume-on-a-mid-run-crash), and the difference is why it is
here.** `resume` reuses the agent row, so `sessions`, `eventsKeys` and `mcpTokens` already hold
entries under that id and a caller must tear the dead launch down first or leak a spool directory and
leave an MCP bearer token bound with nothing to revoke it. A retry gets a **new agent row**: all three
maps are keyed by agent id, so there is nothing to write over and nothing to tear down, and the
previous agent's teardown already ran when it was reaped.

Two agent rows then share one `sessionId`. That is correct rather than tolerated — `--resume` appends
to that transcript instead of forking a new id, so the id names the _conversation_ and the rows name
the _attempts_ that spoke into it. Nothing keys on the id being unique per agent, and the one place
that could collide cannot: `isRecoveryCandidate` gates on the task being outstanding, and attempt
one's is settled before attempt two exists.

The launch cwd is load-bearing and is checked, not assumed. `claude --resume` resolves the transcript
inside the launch directory's project dir, so a retry that lands anywhere else finds nothing to
re-attach to — and fails as a run that died for no visible reason. The executor compares the resolved
cwd against the previous agent's and drops the inheritance if they differ.

### Handing a conversation to the next stage

The same `spawn` argument carries a **third** kind of inheritance, and the only one that crosses
origins: the planner is launched into the **goal appraiser's** conversation rather than a cold one
(`handoverResumeFor`, `src/executor/handoverResume.ts`). The two stages read the same ticket against
the same repository one after the other, so the second read is bought and paid for; what the split
buys instead is the pricing gate, which is
[the dispatcher's argument](dispatch.md#the-rules-in-evaluation-order) rather than this one.

Everything above about a re-dispatch holds unchanged — new agent row, two rows on one `sessionId`,
nothing to tear down. Three things are this case's own:

- **Which pairs may hand over is declared**, in `HANDOVERS` in `src/issueOrigins.ts`, beside the
  families themselves and for the same reason: a pair built at a call site is in no declaration. Only
  `plan` inherits, and only from `appraisal`.
- **The previous agent is reached through the _verdict_, never through a scan of the origin.**
  `IssueAppraisal.agentId` is the agent that wrote the appraisal; an agent that merely ran on
  `issue:<n>:appraisal` is not evidence that this is the conversation in which the goal was read.
- **Every uncertainty starts the planner cold**, and it is the ordinary posture rather than a
  concession: no verdict, an `unclear` one, an operator's own confirmation (which has no agent), a
  killed or crashed appraiser, a goal whose text has changed since — `goalFingerprint` again, because a
  transcript that read other text is worse than no transcript — a planner that already has an agent of
  its own, and a slot that is not the one the appraiser sat in. The last is the cwd rule above, and it
  bites here: two read-only checkouts of one ref are usually the **same warm slot**
  ([worktrees](worktrees.md#the-read-only-checkout)), but "usually" is not "always", and a `--resume` into
  a directory holding no transcript is the silent death this section opens with.

Because the inheritance can be dropped at the slot, the note that tells the agent it has a memory is
decided **after** the working directory is resolved and not before — a cold agent told that everything
in its conversation is its own earlier work is being lied to about an empty transcript. That is why
the executor resolves the slot ahead of writing the task row, and why a dispatch that fails to get one
still writes the row it was going to run before abandoning it.

### Lifting a live run to another profile

A profile is chosen when work is dispatched, from the rule that raised it and whatever pin stands over
it ([dispatch](dispatch.md#prompt-templates), [configuration](configuration.md)) — and the thing that most
reliably says a job was priced wrong is **watching it being worked**. A CI conflict that reads as a
mechanical rebase and turns out to be two features disagreeing is the standing case: by the time an
operator can see it, a `fast` agent is an hour into it. The **burn watch** is what shortens that "by
the time": it flags the run on spend, steps or runtime and names the rung above its profile in the
notice ([observability](observability.md#the-burn-watch)). It never lifts anything itself — a lift throws away
the work in flight and spends more to redo it, which is not a call a threshold can make. `AgentManager.lift(agentId, profile)`, reached
through [`POST /api/agents/:id/profile`](http-api.md#post-apiagentsidprofile), moves that run onto
another profile without giving up what it has learnt.

It is a **re-dispatch the operator asks for by hand**, and every rule of
[the section above](#inheriting-a-conversation-on-re-dispatch) holds unchanged: a new task row, a new
agent row, one `sessionId` across both, `--resume` and never `--session-id`, the same `cwd` because
`claude --resume` resolves the transcript inside the launch directory's project dir. The successor row
copies the task it succeeds — kind, title, branch, origin, rule, CI checks, extra MCP servers — and
takes its `model`, `effort`, `permissionMode` and `autoApprove` from the new profile, resolved against
that same rule so the lift is priced exactly as a dispatch on that profile would have been. Its
`profileSource` is `pin`, because that is what it is: a person naming this profile over the rule's.

Three things are this case's own.

**The successor task row is written _before_ the old agent is killed.** Worktree release hangs off
`reaped` and skips a branch that an active task still holds
([above](#terminal-exit-and-reap), `src/system/system.ts`); the successor row, `queued`, is what holds it. In
the other order the slot is released between the two halves of one operation and the worktree the lift
exists to carry on in is wiped from under the agent resuming into it — `--resume` into a directory
holding no transcript, which is the silent death this page keeps returning to.

**A run with no session id is refused, not lifted cold.** Without one the "lift" would be a fresh agent starting the concern from nothing while the cockpit reported a
carried-on conversation. So is a lift to the profile the run is already on: both refusals are the
manager's own sentence, surfaced as a 409.

**The note is adversarial, and that is the point.** A model handed a transcript treats it as its own
memory and carries on from where it stops — which is precisely the reasoning that had to be replaced.
`liftNote` (`src/agents/profileLift.ts`) is prepended to the concern and says, in these terms: the
conversation above is somebody else's and it did not work; an operator judged the concern beyond that
profile rather than merely unlucky; every conclusion in it is unverified; its **observations** (a
command run, the output it got) are worth keeping and its **conclusions** are not; the approach in
flight is the approach that was not working, so do not resume it by default, and if you land on it
anyway say what you now know that makes it right. It closes by asking for a line on what is actually
going on and where the earlier run went wrong, before any work — a cheap forcing function that is hard
to answer while merely continuing. The worktree is described as it is: commits on the branch,
uncommitted work still in the tree, sound or not, read it back before building on it.

The old agent is killed the way `kill` kills any agent — process subtree first
([below](#reaping-the-process-subtree)) — so its shells do not keep the worktree as cwd while the
successor is launched into it. Its task settles `interrupted`, its escalations are dismissed, and the
lift is audited under `human:<agent id>` naming both profiles, both agent ids and both task ids, since
a run that changed models mid-flight is one an operator reading the spend later needs to be able to
see.

### Events emitted

`output`, `waiting`, `autoAnswered`, `done`, `reaped`, `status`, `usage`, `flag`, `finding`,
`progress`, `files`, `resumed`, `limited`, `responded` (an answer was typed to it) — all typed via `emit`/`on` overrides.

### Waiting

`handleWaiting(agentId, task, reason, ask?)` is the convergence point for the two ways an agent asks —
the `escalate` MCP tool and the WAITING sentinel — and for the one way it does not ask at all: an
[unannounced stop](#the-unannounced-stop) whose nudges are spent arrives here too, carrying a reason
built from the agent's own last words rather than a question it asked.

- The `parked` set is the latch. An agent already parked is **not** parked again: re-running the
  whitelist would auto-answer the same prompt twice, and re-emitting `waiting` would race the inbox's
  own per-agent dedup.
- File events are drained here, because the escalation often _is_ "review the file I just wrote", and
  a waiting agent reaches no terminal drain.
- A matching `whitelistedApprovals` rule auto-answers via `respond` and emits `autoAnswered` — no
  latch, because the agent is running again and its next question is a fresh park.
- Otherwise the agent goes to `waiting` with its reason, the task goes to `waiting`, and `waiting` is
  emitted with the optional structured `ask`.

The tool arm parks the agent **mid-turn** — the tool returns at once — so the park and the end of the
turn that raised it are two separate events, and an answer can land between them. That is why the
stream runtime does not judge a turn with a message queued behind it
([above](#a-result-is-the-end-of-a-turn-not-of-the-session)).

`src/system/system.ts` listens for `waiting` and puts a structured `ask` to the supervisor above the goal first
([guidance](guidance.md#an-agents-question)). Otherwise it creates the escalation, idempotently per agent (an agent has
at most one open escalation), enriched with the task title, the origin ref, a tail of recent output,
and — when the park came through the tool — the answer `options` and `detail`.

`notify` does not reach a parked agent. `tell` is `notify` that keeps the words for one, and `respond` sends
them ahead of its answer (`holdWord`, `withHeld` in `src/agents/agentParks.ts`). They are held in memory, so a
restart loses them.

### Resumed while parked

`noteResumed` folds the session's `activity` event onto the agent row as `resumedAt` — but **only for
a parked agent**, and it deliberately does not un-park one. Flipping the row back to `running` would
desynchronise it from the runtime's own session status (which is still `waiting`), letting the next
turn-end file a _second_ escalation on top of the one the mark is meant to cast doubt on. The park is
the harness's model of the session; `resumedAt` is the evidence that model is out of date, and the
human settles the disagreement by answering or dismissing. Repeated tool calls just refresh the stamp.

It is cleared wherever the park ends or restarts — `respond` (answered), `handleWaiting` (a fresh
question must not arrive already looking stale), and `releasePark` (dismissed). Nothing in the
dispatcher reads it; the cockpit joins it to an open escalation by `agentId` and marks the card, and
`Hub` turns `resumed` into a plain `dirty` because the value already rides on the agent row.

`releasePark(agentId)` drops the latch without typing anything into the agent — what
`POST /api/escalations/:id/dismiss` calls. Releasing it is the point rather than a detail: while it is
held `handleWaiting` early-returns, so an agent whose alert was dismissed could never raise another.

### The limit park

`handleLimited(agentId, task, park)` is the other park: the account ran out, not the agent
([above](#the-usage-limit-park)). It is the same latch and the same three store writes as
`handleWaiting`, and deliberately **not** the same event.

- The row's `waitingReason` becomes a sentence naming what ran out and when it resets —
  `Parked on a usage limit: this account's five-hour usage limit is spent, and it resets at …`. An
  unknown window name is printed verbatim rather than dropped: a park that names no limit is the
  failure the wording exists to prevent.
- **No escalation.** `waiting` is what `src/system/system.ts` turns into an inbox item, and an inbox item is a
  question put to a human; this one has no answer. It would sit in the queue as a message nobody can
  reply to, under a heading that says somebody must. The park is drawn on the _agent_ instead — the
  fleet row, the drawer, and a `limit` row in "Needs you" built from the fleet rather than from an
  escalation ([cockpit](cockpit.md#the-ask-queue)).
- An agent that had **already** parked on a question keeps that question on its row. The escalation it
  raised is still open and still the thing a human must answer; overwriting the reason would leave that
  inbox row pointing at a sentence about a limit.
- **Nothing is settled.** The row keeps its session id, `endedAt` stays null, the task stays `waiting`
  (outstanding, so the work is neither lost nor re-dispatched on top) and the worktree stays on disk.
  All three are what the resume needs, and all three are what recording this as `failed` threw away.

The park is held in memory (`limited`, agentId → reason), because it describes a park _this process_ is
holding. A restart drops it, at which point the same rows — `waiting` agent, outstanding task — are
ordinary orphans and the recovery desk asks the wider question.

When the process exits under a park, `shedLimitedSession` gives back what the launch held — the spool,
the MCP credential, the session map entry, the pid — **without** a terminal transition. Leaving the
credential bound would keep a live bearer token for the length of a park, which can be hours. The
`exited`/`exitCodes` entries are dropped for `kill`'s reason: no reap is owed for a process whose work
is unfinished, and a stale `exited` would make the _resumed_ run's first terminal reap a worktree out
from under a live agent. This shed is owed whichever of the turn-end and process-exit arms declares the
park, regardless of which event arrives first.

`resumeParked(agentId)` ends it, and is the only thing that does — reached two ways, which is not the
same as two paths. If the session somehow survived, one message goes down
the stdin that is already open; otherwise the conversation is re-opened through `resume`, which is why
the park keeps the session id. The reason is cleared _before_ either arm, since `resume` reads the row
to decide whether the agent was parked on a question — and this park is the one it must not put back.
The message is the limit's own, not `buildResumeMessage`'s "you were resumed after a server restart":
nothing restarted, and an agent that believes otherwise re-reads its branch looking for work it did
itself minutes ago. Any failure puts the park back, so a refused resume leaves the operator where they
were rather than with an agent that is neither parked nor running.

Only an agent this process parked is a candidate; anything else is refused by name. `kill` is the one
other verdict available on a limit park, and it is available _because_ the session is gone: a park that
outlives its process would otherwise have "resume" as the only thing anyone could ever say to it.

#### Ending it on the clock

`resumeExpiredParks()` is the first of the two callers: the harness cycle
([pulse](pulse.md)) ends every park whose `resetsAt` has passed, so the ordinary case needs no
operator at all. It sits with the pulse's other bookkeeping, above the `listTasks`/`listAgents` reads
so an agent it wakes reads as `running` for the rest of that pulse rather than appearing parked to
the burn watch and the state snapshot one last time. Worst-case lag is one heartbeat past the reset.

This is the one park with a **known end**: nobody has to decide anything, and `claude` says on the way
out when the account works again. So the reset time is kept in the `limited` map as a value beside the
sentence it is also printed in — re-parsing it back out of an operator-facing sentence would make that
wording load-bearing.

- **A park with no `resetsAt` is never resumed automatically.** Every field but `status` is optional in
  the CLI's payload, and there is no moment to wait for. Picking one would be the harness guessing at
  another service's accounting and waking an agent into an account still spent — a launch, a fresh MCP
  credential and a turn, and then a re-park. An unparseable reading takes the same arm, for the same
  reason. `POST /api/agents/:id/resume` ([http-api](http-api.md#post-apiagentsidresume)) is the way out of
  those, and stays the way to end any park ahead of its window.
- **No headroom check.** `countLiveAgents` counts `waiting`, so a parked agent has held its slot the
  whole time it was parked: resuming it changes no count and can crowd out nothing.
- **A resume that fails is recorded**, by the cycle rather than by the manager. The park goes back on,
  so the next pulse retries — and a park that can never be resumed would otherwise retry forever in
  silence, which is the shape of failure the park itself was written to stop being.

A park held across a **restart** is not covered: the map is in-memory, so those rows reach the recovery
desk, which asks the wider question — deliberately, since two surfaces resuming one row would race
for its session id.

### Terminal, exit and reap

`exit(code)` records the code and marks the process exited. `done` calls `handleTerminal` directly;
`failed` goes through the auto-resume gate below first, and only reaches it if the agent is not being
re-attached. `handleTerminal`
which drains file events one last time, settles a planner (`settlePlanner`: reads a `plan.json` no hook
reported, and records an error when a planner ends `done` without a plan; [planning](planning.md#the-two-transports)),
clears the park, flushes the transcript, marks agent and task,
drops the session, records a `failed` agent to the error log with its exit code and an output tail,
emits `done`, and then calls `maybeReap`.

`reaped` is emitted only once **both** halves have happened — terminal status recorded _and_ process
exit observed. The two arrive in either order.
On reap the file-events spool is disposed and the MCP credential is released. Only then is it safe to
touch resources the process pinned, which is why worktree removal hangs off this event.

### An ending is what refills the slot

Both terminal events are also what tells the pulse there is room again. `src/system/system.ts` subscribes to
`done` and `reaped` and asks `CycleTrigger` for a
[local cycle](pulse.md#the-local-cycle): `done` is when the row stops counting against the
cap, `reaped` is when the worktree slot goes back, and neither implies the other in time. Without it
the slot an agent freed would sit idle until the next beat, up to
`heartbeatIntervalMs`, a wait for nothing with work queued in front of it.

It is a **reaction** to a termination and not a termination path: it signals nothing, reaps nothing,
and every rule on this page about how an agent is ended applies unchanged. The trigger debounces, so a
fleet's worth of endings arriving together is one cycle rather than one each, and the cycle it asks for
reads no world — which is what makes reacting to an internal event affordable.

### The questions a dead agent leaves behind

An escalation carrying an `agentId` is a question **a process asked** — a park
([above](#waiting)) or a permission request ([tool-channel](tool-channel.md#request_permission)) — and its
answer routes into that process. Once the process is gone, the answer routes nowhere, so the card is
un-answerable and must leave "Needs you". Nothing else in the inbox is affected: a proposal, a
stack-landing stop and every rule-raised item carry no `agentId` and stay answerable whatever the
fleet did.

`src/system/system.ts` is the fast path, dismissing through `EscalationInbox.dismissEscalationsForAgent` at
each terminal transition it hears — `killed` off `status`, and every `done` whatever status it carries
and whoever declared it. **An agent-declared `done` counts**: an agent that answered its own question
and finished leaves exactly the same un-answerable card as one that crashed with it open.

`EscalationInbox.tidyDeadAgents()` is the backstop, run once per pulse from `Harness.runCycle`
immediately before the store read that ships the inbox, so a swept card is gone on the same pulse. It
scans open escalations, looks up each one's agent, and dismisses whatever names a row in `done`,
`failed`, `killed` or `interrupted`. It exists because the fast path is an _enumeration of
transitions_ that has to stay complete: a death arriving by a route nobody wired there leaves the card
up for good, and nothing about it looks wrong — it renders correctly, and only the agent's absence
says otherwise. Idempotent, and it writes nothing over a clean inbox.

`crashed` is deliberately not in that set, and neither is an `agentId` naming no row at all. A crashed
agent is awaiting a recovery decision and may be **restored**, and a restored agent must come back to
the question it parked on — the dismissal hangs off the requeue/remove verdicts instead
([below](#the-three-verdicts)). Agent rows are never deleted, so a missing one is a fault elsewhere,
and dismissing on a read that came back empty is how a store bug becomes a silently emptied inbox.

Both paths record the dismissal in `context.dismissal` and in the decision log under the synthetic
cycle id `agent-lifecycle` ([observability](observability.md#the-decision-log)), so a cleared question leaves
a trace like any other outcome.

### Auto-resume on a mid-run crash

`failed` is gated before it reaches `handleTerminal`. When the runtime is resumable, the row carries a
session id, its worktree is still on disk and the agent has spent fewer than `agentResumeAttempts`
(default 3), the death is **not** terminal: the agent is re-attached to its own conversation with
`AgentManager.resume`, on the same row, in the same worktree, and — if it was mid-work rather than
parked — handed the `buildResumeMessage()` nudge. The task stays `running` and nothing reaches the
error log.

The death of the process is not the death of the session: the transcript is on disk and `--resume`
picks it up with everything the agent had learned, so settling the task throws away a recoverable run.
`requeue` exists and starts over, which is a different and worse answer.

What keeps that from being a crash loop is the budget. It is counted on **`agents.resume_attempts`**,
not in memory, because `spawn`/`resume` reuse one agent row across restarts — an in-memory counter
refills on every boot and an agent whose `claude` dies at launch would relaunch forever. It is never
cleared, so it bounds the agent's whole life rather than its current launch, and it is deliberately
_not_ `resumed_at`: that column records an observation about a **park** and is cleared whenever an
escalation is answered, so a budget riding on it would refill every time somebody replied. The
`agentResumeAttempts + 1`-th death settles as `failed` with an error naming how many resumes were
tried, so a loop reads as a loop. `agentResumeAttempts: 0` settles every death as `failed`.

**The teardown before the re-attach is the sharp edge.** `resume` was written for boot, where the
in-memory maps are empty: it `set`s the spool key and the MCP token rather than replacing them, and
its own `sessions.has` guard returns a silent success for an agent still in the map. Called mid-run
without first dropping the dead session, disposing its spool and releasing its credential, it leaks a
spool directory and leaves a **bearer credential bound and live** with nothing left to revoke it —
and the agent visibly comes back either way, which is why `test/streamResume.test.ts` asserts the
revocation rather than reasoning about it. The recorded exit code and the exited marker are cleared
too: they belong to the launch that died, not to the one replacing it.

A decided ending is never re-opened. `kill` and `complete` drop the session from the map first, so the
process exit that follows finds a session that is no longer the agent's and the gate declines it — the
same reason `ORPHAN_STATUSES` excludes `killed`/`done`/`failed`.

### Auto-restore after an upgrade

An ordinary restart parks every orphan for a verdict, and the pulse is held until each one is
answered. A restart the harness asked for **on its own behalf** is the one exception: under an
`applying` upgrade intent, `RecoveryDesk.settleUpgrade` restores each orphan that is `interrupted`
and restorable, without asking.

The verdict was decided before the shutdown, not on the way back up. An operator who pressed apply
with agents running was told in the refusal they overrode that those agents come back, so this is the
second half of a decision already taken — not the harness deciding for them, which is the thing this
desk exists to have stopped.

Two fences keep it that narrow. **Only under `applying`**, so a restart that was not the upgrade's
restores nothing. And **only `interrupted`**: a `crashed` row never got the chance to write an
ending, so something else killed that agent between the handoff and the restart, and its work is in a
state nobody has looked at. Anything not restorable — no session id, worktree gone — lands in the
panel with the reason `restorability` already wrote. Full flow: [self-update](self-update.md#coming-back-up).

### Kill vs interrupt vs interruptAll

| Call             | Agent status  | Task status   | Resumable on next boot | Worktree             |
| ---------------- | ------------- | ------------- | ---------------------- | -------------------- |
| `kill(id)`       | `killed`      | `interrupted` | No                     | Kept, lease released |
| `interrupt(id)`  | unchanged     | unchanged     | —                      | —                    |
| `interruptAll()` | `interrupted` | unchanged     | Yes                    | Kept                 |

`interrupt` sends raw ETX (`\x03`) and mutates no status — the agent's own output and exit drive what
happens next. `kill` releases the credential and spool, clears the park, flushes the transcript, and
deletes the recorded exit code (a deliberate kill's exit code is not a failure cause). It records a
`killed` terminal and completes the same reap rendezvous a clean finish does (see
[worktrees](worktrees.md#release)): the checkout itself stays, but the pool's lease on it is released
once the process has actually exited — synchronously for a usage-limit park with no live session left
to exit, and on the session's own `exit` event otherwise. Releasing a lease deletes nothing, so "the
tree survives" and "the lease is returned" are two different questions, and a kill's reap follows the
same rule as `done`/`failed` without losing the tree.

`interruptAll` is used on **server shutdown**: agents are left in the resumable `interrupted` state and
`waitingReason` and the task status are **preserved** as the signal for how to resume.

### Reaping the process subtree

**Stopping an agent stops everything it started.** That is the invariant, and it is not what "kill the process" gives you: an agent that ran
`until az pipelines runs show …; do sleep 45; done` with the Bash tool leaves that shell and its
`sleep` behind when `claude` dies, with their cwd still set to the worktree. Windows refuses `rmdir`
on any live process's cwd, so from that moment every dispatch onto the branch fails `EBUSY` in
`WorktreeManager.reclaim`, for days and hundreds of rejected dispatches, with nothing in the harness
able to say why.

`ProcessReaper` (`src/agents/processTree.ts`) is the seam; `killProcessTree` is the implementation:

- **Windows** — `taskkill /pid <pid> /T /F`, run with `spawnSync`. There is no process group to
  signal, so the tree is walked through the parent-pid links instead. Exit status 128 (`not found`)
  is success: the tree is already gone.
- **POSIX** — `kill(-pid)`, the process **group**. The group exists because the spawners make one:
  `defaultSpawner` passes `detached: true`. `ESRCH`/`EPERM`
  falls back to the bare pid.

Two things about it are load-bearing:

- **It runs before the root is signalled.** Both mechanisms resolve descendants _through_ the root
  pid, so reaping after `child.kill()` finds a tree that no longer has a root — the children have been
  reparented and cannot be reached from here. In `StreamJsonSession.kill` this sits between the
  `killed` status and the signal.
- **It never throws.** A failed reap must not take a kill path down with it — the agent still has to
  be marked, the transcript flushed and the credential released — so failures go to the error log and
  the caller carries on.

Reached from `kill`, `complete` and `interruptAll`: every
path by which the _harness_ stops an agent. **An agent that exits by itself is not covered** and
cannot be — once the root pid is gone there is nothing left to walk from. That residue is why
`reclaim` must survive a held directory and say so rather than treat the lock as permanent
([worktrees](worktrees.md#reclaiming-an-orphaned-directory)).

The reaper is **injected**, in the composition root, and wired to the real implementation **only
alongside the real transports**: it signals whatever pid it is handed, and an injected
`streamSpawner` scripts a process whose pid belongs to something else entirely on the host running the
suite. With a fake transport in place the default is a no-op, and a test that wants to observe the
reap injects its own recorder (`buildSystem`'s `reapProcessTree`). Tests:
`test/agentSubtreeReap.test.ts`.

## Crash recovery

A restart kills every agent. What happens to those agents is **an operator's decision, not the
harness's**, and until each one is made the harness runs no cycles at all.

What is orphaned is the **work**, not the process: the unit of recovery is the task, and the agent is
optional throughout. A restart orphans work two ways — an agent row with no process behind it, and a
task with no agent row at all.

### Detection

`RecoveryDesk.detect()` (`src/agents/recoveryDesk.ts`) runs once at boot, before
`harness.runCycle('boot')`. It resumes nothing and buries nothing: it finds the orphans and parks them.

**Candidate set, arm one — an orphaned agent** (`isRecoveryCandidate`, pure, `src/agents/crashRecovery.ts`): an agent in
`starting` / `running` / `waiting` (a crash — the row still claimed to be live because nothing got the
chance to write an ending), `interrupted` (a graceful `interruptAll` shutdown) or `crashed` (an earlier
boot already parked it), **whose task is still outstanding** (`queued` / `running` / `waiting`). A
cockpit kill leaves the agent `killed` and its task `interrupted`, so it is excluded on both counts and
stays dead; a previous recovery's `requeue` or `remove` settles the task, so its agent is history rather
than a question that reappears every boot.

Detection restamps only a row that still claimed to be live: status **`crashed`**, `pid` null, `endedAt`
stamped. That status is deliberately neither live nor terminal — `countLiveAgents()` excludes it, so a
dead row stops eating headroom and stops reading as running in the cockpit, while `restore` puts the
same row back to `running`. An already-`interrupted` row is left alone, which is what preserves the
crash / clean-shutdown distinction (`OrphanedWork.died`) without a column to hold it. A genuine crash is
recorded to the error log under source `boot`; a clean shutdown is not, because nothing failed.

**Candidate set, arm two — an orphaned task** (`isAgentlessCandidate`, pure): an outstanding task
(`queued` / `running` / `waiting`) with **no agent row anywhere pointing at it**, created before this
process booted. This is the more damaging orphan, and it went undetected until it was closed: the
executor writes the task row and then spawns (`ActionExecutor.execute`), so a restart between the two
leaves a `queued` task nothing is working — and `queued` is _active_ to `activeOrigins`,
`findActiveTaskByOrigin` and `findActiveTaskByBranch` alike. Its origin and branch are held shut
permanently, and the dispatcher reports "nothing actionable" against an idle fleet with no sign of why.
The two arms cannot double-count: the first is reached from an agent row and the second requires there
to be none.

**Nothing is stamped for arm two, and nothing needs to be.** `crashed` exists because an agent row
_lied_ — it claimed `running` with no process — so something had to be written to stop it counting as
live. A `queued` task with no agent tells the truth about itself; what was missing was a reader. There
is also no honest status to move it to: every task status that is not outstanding is _terminal_ to the
three gates above, so a new one would either go on wedging the origin or force every gate, present and
future, to learn a fourth state. The set is therefore computed, and both verdicts available to it settle
the task, which is what removes it.

`hasAgent` is asked of the agent **rows**, not of `task.agentId`: `AgentManager.spawn` writes the agent
row first and back-fills the column after, so reading the column would list one piece of work twice.

**The `bootedAt` fence is the one input not read off a row, and it is load-bearing.** The pending set is
re-derived on every pulse (the hold asks for it), and a live dispatch is transiently agentless for
exactly the window this arm cleans up after. A task created before this process booted cannot be one. It
is constant for the life of the process, so two readings never disagree, and a second restart just moves
it forward. `buildSystem`'s `bootedAt` option exists so a test can place a task on either side of it.

The fence is safe to keep this narrow because that window always ends within the run that opened it:
the dispatch either spawns, or throws and settles its own row — see
[09 — A failed dispatch settles its task row](execution.md#a-failed-dispatch-settles-its-task-row).
An agentless task outliving its own run is therefore a crash, which is what this arm is for. Widening
the fence to cover an orphan created _during_ a run would buy nothing and cost the property it exists
for: a pulse could park work an executor is midway through starting.

The pending set is therefore the rows themselves, not state held in the desk: it survives a second
restart, two cockpits cannot disagree about it, and `detect()` is idempotent. Arm two writes nothing at
all during detection — it is a reading — but it is still announced to the error log and the boot banner,
because a wedged origin is otherwise the most silent failure the harness has.

### The hold

`Harness.runCycle` asks `recovery.pendingCount()` **before anything else, including the world fetch**,
and returns a report with `cycleId: 'held'` while it is non-zero. The reason it holds the whole pulse
rather than dispatch alone: with undecided orphans the harness's model of its own fleet is wrong, so
every verdict a pulse would reach — merges, replies, plan reconciliation — is reached against a fiction.
The timer keeps running and the question is re-asked each beat, so the pulse resumes on its own the
moment the last decision lands; there is no un-hold to remember.

### The three verdicts

`RecoveryDesk.decide(taskId, verdict)`, reached from `POST /api/recovery/:taskId`. **The task is the
identity** — the route, the cockpit's card key and the verdict all key on it, because it is the only
thing every candidate has; `OrphanedWork.agentId` is null for an orphan that never had one.

| Verdict   | Effect                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restore` | `agents.resume(agent, task)` — re-attach to the same session in the same worktree. Offered only when `restorable`.                                                              |
| `requeue` | Retire agent (`interrupted`) and task (`interrupted`), dismiss its escalations, and file a **job** carrying the work — unless the job it came from never left the queue, below. |
| `remove`  | Retire agent and task, dismiss its escalations. Nothing is queued; the branch and worktree are kept.                                                                            |

Settling the **task** is the load-bearing half of the last two, and the only half an agentless orphan
has: `interrupted` is what releases the origin and branch the `queued` row was holding shut. Such an
orphan has no escalations by construction — an escalation is raised by a process, and none ever ran.

`restorability` (pure) decides whether restore is on offer and carries the reason when it is not — no
agent having existed at all, a manager built without resume, a row with no `sessionId`, or a worktree no
longer on disk. The agentless arm answers **first**,
because it makes the other three moot: there is no runtime that could resume a conversation nobody ever
had. The cockpit shows that reason rather than hiding the button, and the card reads `never started`,
saying outright that no work was done and that the item is what is holding the origin. A refused or
failed restore is **not** a decision: the row stays `crashed`, so requeue and remove remain available and
the hold stands.

A `restore` re-attaches: the same agent row, id and cwd, a **fresh** spool key and MCP
credential (the old ones died with the process), the death markers shed, and the same listeners `spawn`
wires. `waitingReason` is the state signal:

- **Was waiting** → `restoreWaiting` (`src/agents/agentParks.ts`). If the question it parked on was
  answered while the worker was an orphan — the answer is `queued_for_dispatch`, since nothing was
  live to type it into — and nothing else is open for the worker, the restored session is sent the
  newest such answer and runs, rather than parking again and asking the operator a second time; that
  is what lets an operator answer a migrated worker's question before settling its run
  ([configuration](configuration.md#migrating-from-v1)). Otherwise the park is re-latched, the row and
  task go back to `waiting`, and a `waiting` event is emitted only if no open escalation survives; one with no `ask` files nothing while the
  agent's question is still with a supervisor. The
  pre-restart escalation persists — which is why detection dismisses nothing — so a queued answer
  routes straight in once the session is live.
- **Was mid-work** → the `buildResumeMessage()` nudge is delivered after the boot delay.

`requeue` files a job rather than resetting the task, and that is forced rather than chosen: a `queued`
task with no agent is _active_ to `activeOrigins`, `findActiveTaskByOrigin` and `findActiveTaskByBranch`
alike, so parking the work there would wedge its origin and branch shut for good — which is not
hypothetical, it is the state arm two exists to find. The job (`requeueJobRequest(task, prior)`, pure)
carries the original prompt verbatim, plus a preamble naming the origin.

Its _dispatch_ origin is `job:<id>`, and the original origin rides on `Job.originRef` — the work the
job **stands in for**. The gates read that field while the job is queued and while the task it became
is live, so the rule that produced the original does not staff the same work a second time; without
it, a requeued retro and a freshly dispatched `issue:249:retro` ran at once (#249). See
[jobs-and-tickets](jobs-and-tickets.md#standing-in-for-another-origin) for the predicate and its two readers.
The preamble still names the origin in words, because a fresh agent needs to know it is redoing work.

**A requeue of work behind a still-queued job files nothing**, and hands that job back instead. A job
leaves the queue only through `markJobDispatched`, which runs after the spawn succeeds — so a
predecessor still `queued` means no agent ever ran and the queue is already holding the request
unchanged. A second job for it would not be a requeue but a duplicate, and a duplicate that locks the
queue: its `originRef` is the task's `job:<predecessor>`, which makes it _stand in_ for the
predecessor and skips it in `manual-job` for as long as the duplicate is queued. Chains of three were
observed. See [jobs-and-tickets](jobs-and-tickets.md#why-a-requeue-never-stands-in-for-a-queued-job) for the
gate this protects and why it is not the thing being changed.

`prior` is the agent that was on the task, or **null** when none ever ran, and the two arms say
materially different things: after a crash the branch may carry commits a fresh agent must read first
(and the crashed agent's last `note_progress` line is quoted), whereas a task whose agent never spawned
has had nothing done to it, and telling an agent otherwise sends it looking for work that was never
started.

**The `createTask` → `spawn` window itself is deliberately left open.** It cannot be closed, only moved:
`spawn` needs the task row to exist, and a transaction cannot span a process spawn. Reversing the order
trades an agentless task for an agentless _process_ — a live `claude` with no row, invisible to the
concurrency cap, to `kill`, and to recovery itself — which is strictly worse. Recovery is where this
belongs.

Every verdict, and the hold itself, is recorded in the decision log under cycle id `crash-recovery`.

`spawn` and `resume` share their listener wiring — change one, change both. None of the restore path is
runtime-specific: it re-uses the row, mints fresh per-launch resources and branches on `waitingReason`. Tests: `test/crashRecovery.test.ts`, `test/streamResume.test.ts` (the restart, restore,
nudged-vs-parked and transcript-continues assertions, plus the runtime-agnostic desk behaviours — a
cockpit kill that must not be offered, an orphan with no session id, an idempotent detect).

## Usage capture

Both halves come off the stream transport, and they are not interchangeable.

- **Per-turn spend.** Each `result` event's cumulative `total_cost_usd` / `usage` / `num_turns`
  becomes a `usage` event. `Store.recordAgentUsage` writes the cumulative values onto the `agents` row
  (cache tokens folded into input, and the read/write split kept apart beside it —
  [observability](observability.md#the-cached-share-is-stored-not-inferred)) **and** the cost _delta_ as a
  timestamped `usage_events` row, so rolling 5h/7d cost windows are a plain `SUM` over the window.
- **The account's usage windows.** The subscriber 5h/weekly limits, read off `rate_limit_event` —
  below. `usage.rateLimits` is null when nothing has reported any (API-key auth, an older CLI, a fleet
  that has not run yet), and the cockpit chip then falls back to the cost windows.

Tests: `test/usage.test.ts`.

### The account usage windows

`claude` carries the account's usage windows on the `rate_limit_event` it emits on the stream
transport, as an unnamed-in-the-published-schema `unifiedWindows` (Claude Code's `statusLine` hook,
the other place they appear, never renders without a TUI):

```
{"type":"rate_limit_event","rate_limit_info":{
  "status":"allowed","resetsAt":1787875800,"rateLimitType":"five_hour",
  "unifiedWindows":{"five_hour":{"utilization":0.23,"resetsAt":1787875800},
                    "seven_day":{"utilization":0.19,"resetsAt":1788332400}}}}
```

`utilization` is a fraction — the status line's `used_percentage` over 100 — and is scaled on the way
in, so `AccountRateLimits` holds the status line's percentages. `StreamJsonSession` emits it as
`limits`(`AccountRateLimits`); `AgentManager` lands it in `account_rate_limits`, one row for the whole
fleet ([store](store.md)), because every live agent reports the same account.

Three things this must keep straight:

- **Observation is not a park.** `rate_limit_event` fires on ordinary turns well inside the limits, so
  the reading arm runs constantly. It is a second pure function (`rateLimitReading`) beside
  `rateLimitPark` rather than a branch inside it, so nothing about parking is ever downstream of it —
  and the two answer different questions off one event.
- **Freshest wins, by `capturedAt` and not by arrival.** Several agents report interleaved; a reading
  queued behind a slow turn can land after a newer one, and last-write-wins would walk the reading
  backwards to a number nothing marks as wrong. The store's upsert carries that guard.
- **`unifiedWindows` is newer than the pinned schema and undeclared in the published one.** It is read
  defensively: an older CLI, or API-key auth, yields `null` and a reader degrades to the
  self-computed cost window.

The reading is **turn-bound**: it arrives only when an agent takes a turn, so an idle fleet's ages
while the real window keeps moving (the operator's own Claude Code spends from the same account).
`capturedAt` is what says so, and the honest rendering is stale-and-optimistic rather than a probe
turn — which would spend real tokens to learn a number nobody is currently changing.

Tests: `test/rateLimitReading.test.ts`.

## A supervisor's turn

A supervisor's turn ([supervisor](supervisor.md#the-turn)) uses the same transport, the same spawner
seam, the same session-flag function (`appendSessionFlags`), the same reading of usage and rate-limit
events, and the same reaping of the process subtree before the child is signalled. It differs in
four ways: it is one turn, ended by its first `result`; it has no task or agent row; it holds no
slot; and its tools come from its own channel.

On Windows the supervisor's channel is a named pipe, `\\.\pipe\lubbdubb-supervisor-<pid>`, as the
worker channel's is, and its `claude` is resolved and launched by the agent spawner workers use:
`PATHEXT` resolution, no shell, not detached. It does not carry `claudeArgs`, which are the workers'.
