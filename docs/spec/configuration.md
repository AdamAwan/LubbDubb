---
summary: 'Every config key, its default and layer, the two loaders, precedence, liveness, the file the cockpit writes, and migrating from v1'
area: core
owns:
  - src/config/**
  - src/supervisor/policy.ts
  - src/server/runningConfig.ts
  - scripts/migrateFromV1.ts
  - src/store/v1Database.ts
  - src/retention/v1BackupRetention.ts
---

# Configuration

All configuration lives in `src/config/config.ts` as the `Config` interface, its `DEFAULTS`, and two
loaders. There is no other configuration mechanism. Every key is read and validated at boot; the
`supervisor.*` keys are validated in `src/supervisor/policy.ts` and declared for the settings form in
`src/config/configFieldsSupervisor.ts`.

## Invariants

- **`loadConfig` reads no file and no environment variable; only `loadDeploymentConfig` folds in the ambient layers.** Otherwise an operator's own `lubbdubb.config.json` merges silently into every test, differently on each machine. → [§](#two-loaders) · `test/config.test.ts`
- **A config layer carries only what its file said; `DEFAULTS` are folded once, by `mergeConfig`.** A layer that arrives dense replaces rather than merges, shadowing the project file with a policy no file states. → [§](#precedence) · `test/config.test.ts`
- **Every block the config form edits per leaf is deep-merged.** A replacing block loses every sibling the layer below set the moment one leaf is saved — `ci.checks` emptied live on the next pulse. → [§](#precedence) · `test/config.test.ts`
- **`loadConfig` refuses a `localRunRoot` that overlaps `worktreeRoot`, in either direction.** The pool would lease the local run's checkout to an agent and `git clean -ffdx` it, with no salvage. → [§](#what-loadconfig-refuses) · `test/config.test.ts`
- **The project layer refuses `repoRoot` and `remoteValidation.tenants` by name.** A layer cannot be consulted about where to find itself, and a tenant in the shared file is one person's tenant handed to the whole team. → [§](#the-project-layer) · `test/config.test.ts`
- **A key is live only if `src/config/configApply.ts` holds an arm that re-seats whoever holds the value; everything else is restart-only and reported as pending.** A list of keys that "read late" goes wrong the day somebody hoists a value into a const. → [§](#liveness) · `test/configFields.test.ts`
- **A save to `lubbdubb.config.json` is a surgical splice and an atomic rename, never a parse-and-stringify round trip.** Comments, blank lines, key order and unknown keys survive, and a crash mid-save cannot leave an unbootable file. → [§](#writing-the-file) · `test/configFile.test.ts`
- **A config file on disk that fails to parse or validate is recorded through `errors.record` and dropped, leaving the running config untouched.** A half-typed file is normal, and applying one would take the fleet down over a missing brace. → [§](#the-watcher) · `test/configWatch.test.ts`
- **Branch names are operator-neutral — `issue/<n>` — and never carry `userId`.** `openPrForIssue` and four other sites re-derive the branch from the issue number alone, so an operator segment would orphan an in-flight issue's pull request. → [§](#userid) · `test/issuePickup.test.ts`
- **No secret is ever a config key, and the harness never sets `ANTHROPIC_API_KEY`.** Tokens come from the environment so the file stays safe to paste, and a stray API key moves the whole fleet onto API billing. → [§](#secrets) · `test/configFields.test.ts`
- **The default database is never v1's file**, so v2 never migrates the schema of the file `main` reads; it works on a copy. → [§](#the-database) · `test/config.test.ts`
- **A goal's supervisor always decides; there is no rules mode.** → [§](#decider) · `test/config.test.ts`
- **An empty `effort` on a fleet-wide turn launches with no `--effort` flag**, and a set one must be a known level; `model` and `skill` may not be empty. → [§](#effort) · `test/turnEffort.test.ts`
- **`planning.fileBudget` defaults to 8.** → [§](#planningfilebudget) · `test/config.test.ts`
- **`decisionRetentionDays` defaults to 30**, apart from `historyRetentionDays`. → [§](#loop-and-capacity) · `test/historyRetention.test.ts`
- **A key nothing reads boots silently; there is no retired-key list.** → [§](#old-keys) · _no test_
- **A v1 database migrates by copy, and no boot rewrites its rows**, dropping only the tables that are retired and moving transcripts and briefs to files. → [§](#migrating-from-v1) · `test/migrateFromV1.test.ts`
- **On the default `dbPath`, a first boot with no v2 database carries v1's over by itself, and every boot until one finishes starts paused**; a v2 database that exists is never replaced, and a v1 file still open refuses the boot rather than copy half of it. → [§](#carried-over-on-first-boot) · `test/v1Database.test.ts`
- **Once a carry-over boot has run its boot cycle, v1's file is renamed to a dated backup, and the backup is deleted seven days later**, so v1 can go back to it only by hand and only within the week. → [§](#carried-over-on-first-boot) · `test/v1Database.test.ts`
- **Work v1 left in flight holds the pulse until the operator settles each orphaned run**, so a migrated goal moves only after that. → [§](#migrating-from-v1) · `test/migrateFromV1.test.ts`

## Two loaders

- **`loadConfig(overrides)`** — `DEFAULTS` + the caller's overrides, then path resolution and
  validation. It reads **no file and no environment variable**, so the same arguments give the same
  config on any machine. This is what tests and embedders call.
- **`loadDeploymentConfig(overrides)`** — the three ambient layers (the targeted project's
  `lubbdubb.project.json`, `lubbdubb.config.json` and the env overrides) folded in underneath the
  explicit ones, then `loadConfig`. This is what a process entry point calls; `src/server/main.ts` is
  the only one.

The split exists because the ambient layers make the config a function of the machine it loads on.
The suite runs in a working copy of this repo, so an operator's own `lubbdubb.config.json` sitting
beside it would otherwise merge into every test that builds a config — silently, and differently on
each developer's machine. A test wants defaults plus what it wrote; only a deployment wants the
environment. `scripts/smoke.ts` builds a hermetic scenario against a throwaway repo, so it calls
`loadConfig` too.

A third function, `loadConfigFromText`, builds the config a given file text _would_ produce on this
machine — the same three layers, from text rather than from disk. That is how a save from the cockpit
is validated, and it is a function rather than a second copy of the env layer for the reason the split
above exists: two lists of environment variables is how a UI comes to offer an edit to a key the
environment silently beats.

## Precedence

Values are merged in this order, later winning:

1. `DEFAULTS` (in `src/config/config.ts`)
2. `lubbdubb.project.json`, read from `repoRoot` — the [project layer](#the-project-layer), shared by
   a team through the repository the harness works on
3. `lubbdubb.config.json`, read from `process.cwd()` — the operator's own; absent is fine,
   unparseable throws with the file path and the parse error
4. Environment overrides: `PORT` → `port`, `LUBBDUBB_HOST` → `host`, `LUBBDUBB_DB` → `dbPath`,
   `LUBBDUBB_REPO_ROOT` → `repoRoot`
5. Explicit `overrides` passed to the loader (tests, embedding)

Layers 2, 3 and 4 exist only under `loadDeploymentConfig`; `loadConfig` sees 1 and 5.

Every object block is **deep-merged** rather than replaced, so a config file can set one field of it
without dropping the rest — `DEEP_MERGED_BLOCKS` in `src/config/configLayers.ts` lists them:
`integrations`, `planning`, `pets`, `town`, `listen`, `supervisor`, `priorities`, `standup`, `prAnswers`,
`signals`, `sources`, `inbox`, `inboxTeams`, `spendBurn`, `runway`, `selfUpdate`, `validation`,
`review`, `botPrs`, `localRun`, `localValidation`, `localQueue`, `skillPlugin`, `lessons`, `insights`,
`remoteValidation`, `auth`, `ci`, `github`, `azureDevOps` and `pool`. The deep merge holds _between_ layers
as well — an explicit `{planning: {maxConcurrentPartsPerIssue: 4}}` keeps the other `planning` fields
the operator's file set, and an operator's `planning` block keeps the fields their team's set.
`azureDevOps.filters` and `azureDevOps.fields` are merged one level deeper again, being the sub-blocks
with a per-leaf edit of their own; `azureDevOps.policyChecks` is edited as a whole row and replaces. Everything else — including
`issuePriorityLabels` and the `ci.checks` **list** — is replaced wholesale.

**A block the config form offers per-leaf edits over must be deep-merged, or a save of one leaf
silently drops the rest.** The form writes exactly the leaf an operator changed, so a replacing block
loses every sibling the layer below it set the moment one leaf arrives: `ci` would drop a team's whole
CI policy to nothing — and `ci.checks` is a _live_ field, so the empty policy takes effect on the next
pulse; `azureDevOps` would be reduced to the one field edited and the next boot refuse to start over an
incomplete target, from a save the page reported `200` for; `github` would lose its `owner`. `ci` keeps its
replace-when-present semantics inside the merge — an ordered list has no field-by-field fold, so a
layer that _states_ `checks` still replaces it. What the merge stops is an **absent** `checks`
shadowing the list underneath.

Clearing a row is the same failure pointed the other way, and is fixed at the writer: `editConfigText`
removes the parent a cleared leaf emptied, up as far as the emptiness goes. A `"ci": {}` left behind
still states the key, so it would replace the project's `ci` with nothing — which is exactly the
promise below that it does not.

A layer carries **only what its file said**. The defaults are folded once, at the bottom, by
`mergeConfig`; `mergeLayers` never folds them in. That is not tidiness — a layer that arrives dense
(every field of a block present, the ones its file set and the defaults for the rest) does not merge,
it replaces: an operator's `{"planning": {"gitFetchIntervalMs": 0}}` would arrive carrying the default
part cap and shadow the one their team set, and the harness would run a policy no file on the machine
states.

### What `loadConfig` refuses

`loadConfig` **throws** for two combinations. The first is a `host` that is reachable off this machine
together with `auth.enabled: false`. Each half alone is a supported deliberate choice; together they
expose an endpoint that queues jobs — which spawn agents with write access to the repo — to every peer
on the network. A warning would scroll past in a boot log, so it is refused instead.

The second is a `localRunRoot` that **overlaps `worktreeRoot`** — one inside the other, in either
direction, or the same path twice. The pool would lease the local run's checkout to an agent and
`git clean -ffdx` the operator's warm install and their uncommitted preview work out of it, with no
salvage: the stash runs at `acquire`'s dead end, and a free slot handed over normally is not one. It is
refused for the pair above's reason — what a warning would cost here is work. Both refusals are judged
after path resolution, so a relative override is compared as the absolute path it becomes; and both
reach the cockpit's save, which validates through `loadConfigFromText`. The rule is scoped to these two
roots: `deskRoot`, `attachmentRoot` and `validationRoot` are plain directories, never registered
worktrees, so `slots()` cannot see one and the pool's own slot names (`slot-<n>`) cannot land on it.

Beyond those two, `loadConfig` refuses a value that would silently do nothing or the wrong thing —
each block's validator names the key: an `agentModels` profile it cannot resolve
([runtime](runtime.md#model-assignment-by-rule)), a CI rule that can never fire
([below](#per-check-ci-policy-cichecks)), a closing state also listed for pickup, a burn or runway
policy that would file constantly, an unknown `azureDevOps.policyChecks` kind or mode, and the rest
stated beside their keys.

## The project layer

`lubbdubb.project.json`, at the root of the repository the harness works on, is the layer a **team**
shares. It is committed — so it arrives by `git pull`, which is why the cockpit has a Pull control in
the build panel and a watcher on this path ([self-update](self-update.md#pulling-it)): a clone days behind
is a harness running a policy the team has already changed. Everything about a project that is the same for everyone working on it —
which branch is integrated onto, what each CI check means, where landed work travels, which tracker
states count as pickup — belongs in one file in the repository rather than in each member's copy of a
config, drifting apart from the day it is pasted.

Each member's `lubbdubb.config.json` sits above it and wins: who they are, which models they
dispatch on, how many agents their machine runs, where their database lives. Nobody has to choose
between sharing a config and having their own.

**Any key may appear in it, with two exceptions: `repoRoot` and `remoteValidation.tenants`.** That file was read _because_ `repoRoot`
already resolved, so a value in it could only describe the search that found it — honouring it would
mean re-reading from somewhere else, and dropping it would leave the fleet pointed at a repository
the file in front of the operator disagrees with. It is refused by name, and the harness does not start. Where
the harness points is settled by `lubbdubb.config.json` or `LUBBDUBB_REPO_ROOT`, from the operator's
layers alone and _before_ the project's file is looked for: a layer cannot be consulted about where to
find itself.

`remoteValidation.tenants` is refused for the opposite reason: it names each operator's **own**
remote-validation tenant, so a value in the shared file is one person's tenant handed to the whole
team. It is the narrow answer to a list that replaces wholesale — `environments` is not merged by
`name`, so without it an operator naming their tenant would have to copy every environment into their
own file, and that copy stops tracking the project's silently. With it they name one tenant and
inherit every environment. → [remote-validation](remote-validation.md#an-operators-own-tenant)

Two consequences worth stating rather than discovering:

- **The file is read, not trusted less.** It gets exactly the reading an operator's own file gets, and
  it may carry
  `environments` and `localRun`, which are shell commands the harness runs on the operator's machine,
  and `extensions`, which is code the harness loads into itself ([extensions](extensions.md#trust)).
  That is not a new exposure being opened: a harness pointed at a repository already dispatches agents
  with write access into worktrees of it and runs its scripts. The file is read from the **checked-out
  working tree** at `repoRoot`, so a branch — a pull request from anywhere — does not reach it before
  somebody merges and the operator pulls.
- **It is watched like the operator's own.** It arrives by `git pull` rather than by an edit, and a
  team change that took effect only at the next restart would be a config the harness reads and does
  not run. Two watches on one apply path, for [the watcher](#the-watcher)'s reason.

It is also what makes the first-run surface two questions rather than six: naming the repository is
how the harness _finds_ this file, so everything a team has already decided stops being something
their next member is asked. → [setup](setup.md)

Not in `.lubbdubb/`, which holds worktrees, the database and attachments and which a team gitignores.
And not the same _name_ in a different place: `repoRoot` defaults to `process.cwd()`, so a harness
pointed at its own checkout — the most common deployment there is — would have the two files collide.

### In the cockpit

Two files means a new way to be silently confused: a value the operator did not write, in a config
page that only writes one of them. So the running-config view is handed the project's **layer**
(not a config — once merged, a team value equal to the default is indistinguishable from no value at
all) and every row says which of the four it came from: `env`, `file`, `project`, `default`
([how a row is drawn](cockpit.md#configuration)).

`isDefault` therefore means _what the operator would have without their own file_ — defaults with the
project folded in — rather than the built-in default. Those are the same question: the form writes
`lubbdubb.config.json` and nothing else, so "did I choose this" and "what does clearing it leave" have
one answer. A row cleared while the project sets it says it will fall back to the project's value,
because it will.

A save is never written to the project's file. It belongs to the team, and it is changed by committing
to the project.

## Fields

Every configurable leaf is declared once, in `CONFIG_FIELDS` (`src/config/configFields.ts`, which
concatenates the grouped lists in its `configFields*.ts` siblings in order): its type (`number`, `boolean`,
`string`, `enum`, `stringList`, `json`, `colourMap`), the members where it is an enum, how far an
operator reaches to edit it, the environment variable that beats it, and one line saying why it exists.

The declaration exists because `RunningConfigEntry` carries `value: unknown`, which is enough to read a
value back and nothing like enough to draw a control for it. Four consumers read the table — the form's
widgets, the save validator, the reset action and the running-config viewer — and each guessing
separately is four places to disagree.

`access` is the reach:

| `access`   | Where it is drawn                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plain`    | Inline, in its group.                                                                                                                                                                         |
| `advanced` | Behind one disclosure with a warning: Paths, Server, `claudeCommand`/`claudeArgs`. These can leave an operator unable to reach their own cockpit, or point the fleet at the wrong repository. |
| `fileOnly` | Drawn, never offered. `whitelistedApprovals` types text into an agent's session on a substring match — a thing to write deliberately in a file, not to fill in beside twenty other rows.      |

A `json` field is edited whole because it has no fixed shape to draw: an ordered rule list where the
order is the semantics (`ci.checks`), or a map whose keys the operator invents
(`issuePriorityLabels`, `agentModels`).

A `colourMap` is the one map that does have a shape to draw — state → `#rrggbb` — and it is a type of
its own rather than a `json` field because JSON is the wrong instrument for picking a colour. The
cockpit draws one swatch per state, previewed in the tag the value lands on, over a `datalist` of the
state words the tracker is currently reporting; the list is an offer and never a closed set, since a
state no open item is sitting in is still one worth colouring. `issueStateColours` is the only field of
this type. Its values are refused leaf by leaf on the way in — a colour reaches a `style` attribute, so
a map half of whose entries do nothing is one an operator reads as broken with nothing saying why.

### A key another key requires

Two members of the declaration exist for one situation: a key that is only required when _another_
key says so. `fleetId` is the case — required the moment `integrations.pool` leaves `fake`, and until it
holds something the pool desk sits out and the **Needs you** rail asks for it
([pool](pool.md#a-fleet-with-no-name-yet), [setup](setup.md#the-checks)). It is not a boot
error: the person who can answer is the one in front of the cockpit.

- `requiredWhen: { path, unless }` — the key the requirement hangs on, and the one value of it that
  lifts it.
- `suggest: { join, with }` — the keys to join into a value to **offer** for the empty field.
  `fleetId` joins `userId` and `pool.project` into `alice@acme-api`.

The requirement is **declared** here and **judged in the browser**, which is the one place the config
form decides anything for itself. The reason is that the answer is a fact about the _edit_: the key
that raises it is on the same page, so an operator who selects the pool provider and saves has written
a config the next boot refuses — and `RunningConfigEntry.requiredWhen` reaching the browser as a
resolved `required: boolean` would carry the answer for the config the harness is _running_, which is
still `fake`. The refusal would arrive as a 400 from `POST /api/config`, over a key with no row on the
page to fix, since an unset optional is not drawn.

That last part is the second consequence: **a key with a `requiredWhen` is drawn while unset**, empty
and reading as inherited, where every other unset optional is omitted. One blank row is cheaper than
a form that hides the only field that would clear its own refusal.

The suggestion is an offer and never a derivation — a button beside the empty field, and a
placeholder in it. `fleetId` is [explicitly never derived](pool.md#configuration), and
nothing here writes it: what the operator accepts is what they typed. It is absent unless every part
resolves to a non-empty string, because `alice@` is not a suggestion.

`test/configFields.test.ts` asserts every top-level key of `defaultConfig()` is declared, so a config
key added without one fails `npm run check` rather than quietly arriving un-editable.

The table also gives the loader a **type check**. `loadDeploymentConfig` casts
the parsed file to `Partial<Config>`, so `"port": "4300"` boots and fails later at the point something
tries to listen on a string. A save is refused for it by name. What the table deliberately does not
check is _meaning_ — whether a burn multiple is above 1, whether a CI routing exists — because that is
`loadConfig`'s, and a save is validated by building the config it would produce.

## Liveness

Whether saving a key takes effect now is decided by one thing: whether `src/config/configApply.ts` holds a
named **arm** that re-seats whoever is holding the value. A key with an arm is live. A key without one
is `restart`, and the cockpit says so on its own row.

It is not a list of keys that "read late". That list is right the day it is written and wrong the day
somebody hoists `config.heartbeatIntervalMs` into a const, with nothing red — which is the exact
failure this repo catalogues. `test/configFields.test.ts` asserts the classification and the arms agree
in both directions; `test/configApply.test.ts` asserts each arm through its _effect_, never through the
flag, so an arm that stops doing anything fails rather than passing.

Few keys have arms, and the shortness is deliberate — every arm is a second place a value lives, and
so a place two copies can disagree:

| Key                                                                                             | The arm                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `maxConcurrentAgents`                                                                           | Assign, and re-seat `RuntimeControl`, which the harness reads by reference each cycle. The live cap stays ephemeral: a restart still comes back to the file.                                                                                                                                                                   |
| `issueStateColours`, `issueBoardStates`                                                         | Assign. `buildStateSnapshot` reads the running config by reference at every poll and ships them to the cockpit, so the chips and columns are redrawn a heartbeat later. Nothing in the harness reads either, so there is no consumer to re-seat.                                                                               |
| `pets.visible`                                                                                  | Assign **onto `running.pets`**, never over it: `PetKeeper` closed over that object and reads `visible` on every `state()`, so replacing the policy would leave the keeper on the old one while the config page said the change had applied. Live because it is pure presentation. → [pets](pets.md#configuration)              |
| `localRun.instruction`, `.stopInstruction`, `.resumeInstruction`, `.refreshInstruction`, `.url` | Assign **onto `running.localRun`**. The runner reads the policy by reference at every start and the snapshot at every poll, so the object _is_ the late reader. Live because this is what an operator corrects while a start is failing in front of them. → [local-runs](local-runs.md#the-instruction-is-config-not-a-prompt) |
| `localValidation.auto`, `.instruction`, `.setup`, `.browser`                                    | Assign **onto `running.localValidation`**, `localRun`'s arrangement and for its reason. Live because a validation that came back `blocked` because it could not sign in should be answerable by correcting a text box and pressing the button again. → [validation](validation.md#configuration)                               |
| `localQueue.on`, `.url`, `.startLimitMs`, `.runLimitMs`, `.stallLimitMs`                        | Assign **onto `running.localQueue`**, read by reference by the queue at every step ([local-queue](local-queue.md)).                                                                                                                                                                                                            |
| `sendPrRepliesWithoutApproval`                                                                  | Assign. The executor asks the running config by reference at every act it authorizes, so the object _is_ the late reader. Live because of the flip that matters — turning it back **off**. → [09](execution.md#2-the-standing-authorities)                                                                                     |
| `featureBoard`                                                                                  | Assign. Everything the summariser reads is wired as a thunk over `featureSummariesOn(config, connector)`, and `/api/state` asks the same predicate every poll, so the object _is_ the late reader.                                                                                                                             |
| `outcomesPage`                                                                                  | Assign. The Outcomes route and `/api/state` read the running config on every request, so the next poll draws or hides the tab. → [outcomes](outcomes.md#the-flag)                                                                                                                                                              |
| `ci.checks`                                                                                     | Assign, and hand `RuleDispatcher` a new policy — it took `{checks}` at construction, so assignment alone would leave the cockpit drawing one policy while the dispatcher ran another.                                                                                                                                          |

Everything else is restart-only, including the ones that could be made live. A key nobody changes twice
a year is better left restart-only than made live for the sake of it. Some cannot be otherwise:
`integrations` builds the provider clients once, and `dbPath`/`port`/`host`/`repoRoot` are boot
decisions.

What has landed in the file and is waiting is held by `LiveConfig.pending()` — **recomputed** from the
running config against the file on every apply rather than accumulated. Once the arms have run,
whatever still differs _is_ the definition of waiting for a restart, so editing a key twice leaves one
row and putting one back leaves none.

It is read in two places, and the second is not a duplicate of the first. The config page draws it as
the pending card, with the restart button on it. The **configuration health reading** takes the same
list and uses it to stop asking for work already done: a check the file has already answered keeps its
verdict and changes its words to say a restart is owed, and whatever no check speaks for becomes a row
of its own. Without that, a restart-only key was a change an operator could make correctly, in the
file, and be told on the rail to make again — `integrations` and `userId`, the two most consequential
restart-only keys there are, on every first-run deployment.
→ [setup](setup.md#a-fault-the-file-has-already-answered)

## Writing the file

The config form writes `lubbdubb.config.json`, and the write is **surgical**: find the span of the value being set, splice the new one in, leave every other byte
alone. A `JSON.parse` → mutate → `JSON.stringify` round trip is not acceptable, and the reason is the
file's own documentation convention — the `"// key"` entries survive a round trip (they are ordinary
JSON members) but the blank lines that group them, the indent style and the inline `{ "a": 1 }` blocks
do not. An operator who saves one field and finds their whole file rewritten has been given a reason
never to use the form again, and a real config carries paragraphs of that prose.

It follows that a key the form has never heard of — a comment, a future key, a typo being fixed — is
carried through untouched rather than dropped.

The write is **atomic**: a temp file beside it and a rename, so a crash mid-save cannot leave the
harness with a config its next boot cannot read. The temp file is in the same directory on purpose — a
rename across filesystems is not atomic. `editConfigText` is exported separately from the write so the
round trip is testable without a filesystem; `test/configFile.test.ts` round-trips a commented config
and asserts the comments, the key order and every unchanged line survive.

## The watcher

`lubbdubb.config.json` is watched — and so is the project's `lubbdubb.project.json` — and a change on
disk lands on the **same** `LiveConfig.apply` a cockpit save lands on: live keys through their arms, everything else held as pending and reported to
every open cockpit. That is the whole of keeping the file first-class — one apply path means a hand
edit and a form save cannot produce different outcomes.

It polls the file's content rather than watching it. `fs.watch` binds to an inode, and an editor that
writes through a temp file and a rename replaces it, leaving the handle quiet with nothing to say it
has; `fs.watchFile` keeps the path but takes its baseline stat asynchronously, so an edit landing
between starting the watch and that first stat is absorbed into the baseline and never reported.
Comparing bytes has neither hole.

A parse failure or a validation throw is **recorded through `errors.record` and dropped**, and the
running config is left exactly as it was. A half-typed file is a normal thing to observe — the operator
is mid-keystroke — and a watcher that applied one would take the fleet down over a missing brace.

Two watches rather than one over both paths: each holds the bytes it last saw, and the reload folds
every layer either way, so the file that moved is the only thing the two of them differ about.

Wired in `src/server/main.ts` rather than `buildSystem`, for `loadDeploymentConfig`'s reason: only a
deployment has an ambient file to watch. `System.configFile` and `System.projectConfigFile` are the
paths, injectable in tests — without that a test exercising the save rewrites the
`lubbdubb.config.json` of whatever checkout the suite is running in, and a test reading the project
layer picks up whatever `lubbdubb.project.json` that checkout happens to carry.

## Path resolution at load

`loadConfig` resolves paths so that later code, which runs with a worktree or scratch `cwd`, cannot
resolve them against the wrong directory:

- `repoRoot` is resolved against `process.cwd()`.
- `worktreeRoot`, `deskRoot`, `attachmentRoot`, `validationRoot`, `scriptsDir`, `localRunRoot`, `discussionsDir` (when set), `inboxTeams.mcpConfig` (when set), `promptTemplatesDir` and each `extensions` entry are resolved against **`repoRoot`** (not the
  launch directory), so running LubbDubb from its own folder against a repo elsewhere does not
  scatter that repo's worktree slots into the app's directory. An absolute override is honoured as-is.
- Each entry of `claudeArgs` that is relative **and names an existing file** is made absolute.
  Non-file args are left untouched.

## Reference

### Loop and capacity

| Key                            | Type      | Default                        | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------ | --------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heartbeatIntervalMs`          | `number`  | `30000`                        | Gap between timer-driven cycles **while the fleet is busy** — a live agent, a queued job, a candidate the fleet itself is holding, or a build in flight. → [the cadence keys](#the-cadence-keys)                                                                                                                                                                                                                                                                            |
| `idleHeartbeatIntervalMs`      | `number`  | `300000`                       | The gap while none of that holds. A value below `heartbeatIntervalMs` is read as equal to it.                                                                                                                                                                                                                                                                                                                                                                               |
| `hotReadMaxAgeMs`              | `number`  | `60000`                        | How long a per-entity reading is reused for something that is **moving**, when nothing on the cheap list payload says it changed. Zero re-reads every pulse. → [pulse](pulse.md#hot-and-cold)                                                                                                                                                                                                                                                                               |
| `coldReadMaxAgeMs`             | `number`  | `300000`                       | The same for everything else. A cold item is listed, fresh and in the world every pulse; it is only re-hydrated on this clock. The main lever on what a fast pulse costs the provider.                                                                                                                                                                                                                                                                                      |
| `maxConcurrentAgents`          | `number`  | `3`                            | Seeds the runtime cap. Live changes go through `POST /api/control` and are **not** persisted. It is also the fleet's **only** size knob: the worktree pool is the live cap plus a slack of two, read on every acquire, so raising the cap raises the pool with it. → [worktrees](worktrees.md#exhaustion)                                                                                                                                                                   |
| `startPaused`                  | `boolean` | `false`                        | Seeds the runtime pause flag. The only config-level pause knob; live pause/resume is ephemeral, so a restart reverts to this.                                                                                                                                                                                                                                                                                                                                               |
| `fleetStallCycles`             | `number`  | `10`                           | How many cycles running the fleet may have a candidate above the Up next cut-line, be unpaused with no agent on a usage-limit park, and start nothing, before it is raised as stalled: one error-log entry per episode and a `fleet_stall` row on Needs you that clears on the first cycle a dispatch is executed. `0` turns it off. Read at boot. → [pulse](pulse.md#when-the-fleet-stops-dispatching)                                                                     |
| `sendPrRepliesWithoutApproval` | `boolean` | `true`                         | Send a review reply the fleet drafted straight to the thread, without asking you. **Opt-out**, and on because that is already what an agent did — it posted to the thread itself, unsigned and unrecorded. What changes is who sends it, not whether it goes. `false` is the stricter setting: every draft then waits in the inbox as a proposal. Replies only — a merge is authorized per pull request by landing a stack. → [09](execution.md#2-the-standing-authorities) |
| `port`                         | `number`  | `4300`                         | HTTP/WS port. Overridable via `PORT`.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `host`                         | `string`  | `127.0.0.1`                    | Bind address. Loopback by default; `"0.0.0.0"` exposes the cockpit on the network and then requires `auth.enabled`. Overridable via `LUBBDUBB_HOST`.                                                                                                                                                                                                                                                                                                                        |
| `auth.enabled`                 | `boolean` | `true`                         | Require a bearer token on `/api/*` and `/ws`. See [HTTP API](http-api.md#authentication).                                                                                                                                                                                                                                                                                                                                                                                   |
| `auth.tokenFile`               | `string`  | `.lubbdubb/cockpit-token`      | Where a minted token is persisted (0600). Ignored when `LUBBDUBB_TOKEN` is set.                                                                                                                                                                                                                                                                                                                                                                                             |
| `dbPath`                       | `string`  | `.lubbdubb/lubbdubb-v2.sqlite` | SQLite file. Overridable via `LUBBDUBB_DB`. `:memory:` is supported (tests).                                                                                                                                                                                                                                                                                                                                                                                                |

#### The cadence keys

Four numbers decide what the pulse costs, and they are four rather than one because they answer
different questions.

- **`heartbeatIntervalMs`** is the busy pulse: how quickly the fleet reacts to the outside world. 30s
  is what the change-gated read and the lane split buy.
- **`idleHeartbeatIntervalMs`** is what a fleet with nothing in flight costs while it waits for
  something to happen: five minutes.
- **`hotReadMaxAgeMs` / `coldReadMaxAgeMs`** are the two lane backstops
  ([pulse](pulse.md#hot-and-cold)). They are not intervals the harness ticks on: each is a
  bound on how old a reading may be before the next pulse pays to refresh it, asked per entity.

What deliberately stayed a **constant**, because every key is a support question and a thing that can
be set wrong:

- The local `CycleTrigger`'s debounce (250 ms) and refusal retry (1s, ten attempts). Mechanism, not
  policy: the width of one burst of agent endings, and how soon to re-ask a blocker that clears in
  seconds. Neither is a thing an operator can reason about from outside.
- Not `HydrationCache`'s reuse window, which is no constant at all — `coldReadMaxAgeMs` and
  `hotReadMaxAgeMs` are that decision ([pulse](pulse.md#who-owns-the-cold-lane-interval)). A
  constant _and_ a lane would be two clocks for one decision, with the shorter one silently winning.
- The read plan's own event tail (200 rows). It is a cost hint about which entities are moving; an
  entity that falls off the end of it is re-read on the slow lane rather than the fast one, which is
  not an outcome worth a setting.

There is no per-pulse **request budget** key, and no budget mechanism behind one. The reasoning is in
[integrations](integrations.md#is-a-per-pulse-budget-worth-building).

### Repository

| Key                | Type       | Default                 | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ---------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `repoRoot`         | `string`   | `process.cwd()`         | The git repository worktrees are cut from — and where the team's `lubbdubb.project.json` is read from ([the project layer](#the-project-layer)). Overridable via `LUBBDUBB_REPO_ROOT`; never settable from the project's own file.                                                                                                                                                                                                                                             |
| `defaultBranch`    | `string`   | `"main"`                | The integration branch. A new agent branch is cut from it, and a PR targeting anything else is treated as stacked. Not auto-detected.                                                                                                                                                                                                                                                                                                                                          |
| `worktreeRoot`     | `string`   | `.lubbdubb/worktrees`   | Root for the pool of worktree slot directories (`slot-0`, `slot-1`, …).                                                                                                                                                                                                                                                                                                                                                                                                        |
| `prewarmWorktrees` | `boolean`  | `true`                  | Ready the pool slot a queued branch will want between cycles, instead of on the executor's serial loop. Only ever for a branch that already exists and only into a spare slot, so it brings a checkout forward in time and never into existence. → [worktrees](worktrees.md#warming-a-slot-ahead-of-the-dispatch)                                                                                                                                                              |
| `deskRoot`         | `string`   | `.lubbdubb/desk`        | Root for desk-task scratch directories (one per task id).                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `attachmentRoot`   | `string`   | `.lubbdubb/attachments` | Root for images attached to a brief — deliberately outside every worktree, so a screenshot cannot be committed onto a branch. Every agent launch is granted read access to this whole root via `permissions.additionalDirectories`, which is a real widening: an agent working one goal can read another goal's attachments. See [execution](execution.md) and [runtime](runtime.md).                                                                                          |
| `localRunRoot`     | `string`   | `.lubbdubb/local-run`   | The local run's one checkout, kept warm between goals. **Must not be under `worktreeRoot`**, and is **refused at load** if it is: the pool counts every registered worktree under its root whatever the directory is called, so a preview checkout in there would count toward the bound and be handed to an agent. → [local-runs](local-runs.md#the-checkout)                                                                                                                 |
| `validationRoot`   | `string`   | `.lubbdubb/validation`  | Root for a goal's validation resources — fixtures, reference material, sample data — one directory per goal (`<root>/issue-284/`). `attachmentRoot`'s storage rule, argument for argument: outside every worktree, canonical rather than copied per dispatch, and granted to every agent launch through `permissions.additionalDirectories`. Granted on every launch, so an agent's readable set does not depend on a policy flag it cannot see. → [validation](validation.md) |
| `discussionsDir`   | `string`   | unset                   | The folder [discussion files](discussions.md#where-the-files-live) are kept in, as `<discussionsDir>/<repo>/<number> <title>.md` — may be inside an Obsidian vault. **Unset, or empty, is off**: nothing is read or written. A path on this machine, so it belongs in `lubbdubb.config.json` rather than the project file. Created on first write, never at boot. Needs a restart.                                                                                             |
| `extensions`       | `string[]` | `[]`                    | Paths to [extension](extensions.md) modules, resolved against `repoRoot` — the project's own code, loaded at boot to answer named slots. Usually in `lubbdubb.project.json`. Any file or shape problem refuses boot, and so does a path listed twice. Empty loads nothing. `fileOnly`: each entry runs inside the harness. Needs a restart. → [extensions](extensions.md#configuration)                                                                                        |

There is no key for how many worktree slots the pool holds. It is the **live** agent cap plus a slack
of two, read on every acquire — so `maxConcurrentAgents`, raised in the cockpit or in this file,
raises the pool's ceiling with it. A separate pool size could only be wrong in one of two directions:
below the cap it would silently become the fleet's real limit (every dispatch above it refused for
want of a directory, presenting as a full queue and an idle fleet with nothing red), and above it, it
would be disk nothing could lease. A deployment that cannot hold that many checkouts lowers
the cap instead. → [worktrees](worktrees.md#exhaustion)

### Dispatch behaviour

| Key                           | Type            | Default             | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |     |
| ----------------------------- | --------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `promptTemplatesDir`          | `string`        | `.lubbdubb/prompts` | Directory of `<prompt-id>.md` overrides, read once at boot. Absent directory = all built-in defaults.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |     |
| `closedPrWindowMs`            | `number`        | `21600000` (6h)     | How far back providers look for PRs that left the open set. `0` disables the lookup entirely.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |     |
| `closedPrCatchUpMs`           | `number`        | `604800000` (7d)    | The furthest back a closed-pull-request read may reach to catch up on closes missed while the harness was down. The window above is the ordinary reach; this caps the extra. → [integrations](integrations.md#the-closed-pull-request-read)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |     |
| `environments`                | `list`          | `[]`                | Where landed work travels — `{name, at, group?, health?, arrival?, watch?, errors?}` per entry: a command printing the commit the environment is **at**, optionally a command answering whether the environment is **well** right now (`{"state": "Healthy"}` / `{"state": "NotHealthy", "tier": "Red", "reasons": [...]}`), optionally what arriving there opens on the bench and whether it is said on the ticket, and optionally how its telemetry is asked a declared question — `{observe, schema?, describe?, forMs?, holds?}`, or `{sources, …}` in place of `observe`, naming each source with its `language` and `runBy` ([post-merge](post-merge.md#sources)), and `operatorGraceMs` (72 hours) for how long a reading only a person can take stays asked for after its window ([post-merge](post-merge.md#a-source-only-the-operator-can-run)), where `holds` is the off-by-default opt-in that withholds a delivered goal's `validate` or `close_out` row until this environment's watch on it has settled. Optionally `errors: {list, detail?}`, a command bounded by `{since}` that prints the error groups nobody declared, and optionally a second the triage agent may run for one group, which reads its fingerprint from `LUBBDUBB_ERROR_FINGERPRINT` and may never carry `{fingerprint}` ([app-errors](app-errors.md#the-detail-query)). Each reading may instead be answered by the project's [extension](extensions.md#the-slots), per environment: `atExtension: true` in place of `at`, `errors: {extension: true}` in place of `list` and `detail`, and `watch.extension: true` in place of every `observe` and `exposure.command` — each refused beside the command it replaces ([environments](environments.md#from-the-projects-extension), [app-errors](app-errors.md#from-the-projects-extension), [post-merge](post-merge.md#from-the-projects-extension)). Optionally a `group`, naming the one place several environments are — three regions of production are three `at` commands and one band, and a band arrives, opens a gate and is said on the ticket only when every environment in it holds the work. Empty is the off switch. `fileOnly`: each entry is a shell command the harness runs. → [environments](environments.md#configuring-an-environment), [environments](environments.md#groups), [post-merge](post-merge.md#configuring-an-environments-watch) |     |
| `environmentProbeIntervalMs`  | `number`        | `300000` (5m)       | How long an unconfirmed landing rests before its environment is asked where it is again — and the precision of every "arrived at" the cockpit shows. A confirmed landing is never re-asked, an environment with nothing pending is not asked at all, and it also bounds which arrivals are fresh enough to announce.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |     |
| `environmentHealthIntervalMs` | `number`        | `300000` (5m)       | How often each environment's own `health` command is asked whether it is well. Its own key rather than `environmentProbeIntervalMs`: a probe is asked only while some landing is unconfirmed, and this is asked on every environment that declares a check whether or not anything has shipped — so this number is the standing cost of the feature, and how stale the worst reading on the glass may be. Nothing is asked where no environment declares `health`. → [environments](environments.md#is-the-environment-well)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |     |
| `watchIntervalMs`             | `number`        | `1800000` (30m)     | How often an **open** post-deploy watch asks its environment again. Deliberately not `environmentProbeIntervalMs`: five minutes is right for a local ancestry question and absurd for a percentile over a 24-hour lookback. Nothing is asked when no watch is open, which is the steady state. → [post-merge](post-merge.md#cost)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |     |
| `appErrorIntervalMs`          | `number`        | `900000` (15m)      | How often each environment's own `errors.list` command is asked what has gone wrong since its last answered read. Its own key, because a telemetry query costs what a probe does not and is asked on every declaring environment whether or not anything shipped. Nothing is asked where no environment declares `errors`. → [app-errors](app-errors.md#the-desk)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |     |
| `appErrorMinCount`            | `number`        | `2`                 | How many times an error group must have happened in the retained fortnight before it can read `new`, `returned` or `spiking`. Below it, it reads `steady`: a single exception is noise until it repeats. → [app-errors](app-errors.md#states)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |     |
| `appErrorIgnore`              | `string[]`      | `[]`                | Error groups that never move: each entry is a fingerprint, or its `err:<project>:<hash>` key. An ignored group still reads `gone` when it stops, and is still drawn, marked ignored. → [app-errors](app-errors.md#states)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |     |
| `appErrorTriagePerDay`        | `number`        | `20`                | How many moved error groups the deterministic link named no goal for **automatic** triage may put in front of an agent each UTC day, counted from the runs it opened. A whole number of at least 0; `0` turns automatic triage off and leaves the row's Triage press, which the cap never counts or holds. → [app-errors](app-errors.md#agent-triage)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |     |
| `upNextOverrideTtlMs`         | `number`        | `604800000` (7d)    | How long an operator "Up next" priority override survives after its origin stops being tracked. `0` disables pruning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |     |
| `ci.checks`                   | `CiCheckRule[]` | `[]`                | Per-check CI policy: what rule `pr-ci-failing` does about _which_ check went red. Ordered, first match wins, replaced wholesale by an override. Empty — and any check matching no rule — is the pre-policy behaviour: dispatch a code agent. See below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |     |

#### `autoUseAgentDescriptions`

The operator always writes a part's pull-request description, and the body the agent sends to
`open_pr` is kept as a hidden draft they can reveal or use
([pull-request-descriptions](pull-request-descriptions.md#the-operator-writes-the-description)).

Off by default. On, `open_pr` hands every agent draft over as it records it, as if the operator had
pressed **Use the agent's**, so it reaches the pull request on the next pulse. It does nothing where
the agent sent no body.
→ [pull-request-descriptions](pull-request-descriptions.md#the-agents-draft)

#### Per-check CI policy (`ci.checks`)

A check is matched against each rule's `match` **glob** in order (`*` = any
run of characters, `?` = exactly one, everything else literal, matched
case-insensitively) **and** against the rule's `states`; the first rule that
matches on both decides it. The glob is tried against every name the provider
reports for the check — its `name` and any `aliases` (see
[pull-requests](pull-requests.md#ci-checks)).

| Field       | Type                                   | Default       | Behaviour                                                                                                                                                |
| ----------- | -------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `match`     | `string`                               | (required)    | Glob against the check name (`lint`, `test (*)`, `deploy-*`), or any alias the provider reports for it.                                                  |
| `states`    | `('failing' \| 'pending')[]`           | `['failing']` | Which check states this rule claims. Scopes the whole rule, so a rule listing only `pending` does **not** claim the same check when it fails. See below. |
| `onFailure` | `'dispatch' \| 'ignore' \| 'escalate'` | `'ignore'`    | What a check this rule claims makes the harness do. The default is `ignore` because the usual reason to name a check is to stop acting on it.            |
| `guidance`  | `string`                               | unset         | Appended to the dispatched agent's prompt when this check is among the ones that fired. Only legal with `onFailure: 'dispatch'`.                         |
| `urgent`    | `boolean`                              | `false`       | Sort this PR's concern ahead of every other PR concern this cycle. Only legal with `onFailure: 'dispatch'`.                                              |

##### Watching a check that is not failing (`states`)

Some blocking checks never fail — they **wait**. An Azure `status` branch policy is
`queued` from the moment the PR opens until something outside the harness posts its
status, and until then `ciStatus` is `pending`, `ciNeedsAttention` is false, no rule
looks at it, and `prAttentionStatus` reads `elsewhere` / "CI still running" forever.
That is the case `states` exists for: the PR is stuck on a command somebody has to
run, and there was no lever to say so.

```json
{ "match": "pr-agent-review*", "states": ["pending"], "onFailure": "dispatch", "guidance": "Run `/pr-agent-review` …" }
```

Three decisions worth stating, because none of them is the only defensible one:

- **`states` scopes the rule; it does not extend it.** Matching is on the
  `(glob, state)` pair, so the rule above claims `pr-agent-review/reviewed` while it
  waits and claims nothing when it goes red — the red one then walks on to a later
  rule, or to the unmatched default (dispatch). One check can therefore carry two
  rules saying different things, which is the only way to express "run the gate when
  it stalls, fix it when it breaks". The cost is that a rule watching only `pending`
  silently stops muting the same check's failures; the CI tab names that, per rule.
- **`onFailure` keeps its name.** It reads narrow — "on match" is the honest word — but
  it is the action field in every deployed config and in `describeCiPolicy`, and
  renaming a key to improve a noun breaks files in the field in exchange for nothing an
  operator can do differently.
- **A non-failing watch may `dispatch` or `ignore`, never `escalate`.** `loadConfig`
  **throws** on `states` without `failing` combined with `escalate`: the harness has no
  escalation arm for a check that is merely waiting — rule `pr-ci-blocked` asks about a
  _red_ PR whose failures are all held — so the rule could never fire. `ignore` there is
  not idle, because of the expiry default below: it is how an operator mutes a check the
  provider reports as `expired` while leaving that same check's genuine failures on the
  dispatching default, which `states: ["failing", "pending"]` would give up. `passing` is
  refused as a state on the could-never-fire grounds: a check that passed asks nothing of
  anyone.

**One waiting check needs no rule at all.** A check the provider reports as `expired` — an Azure
build-validation policy whose last run predates the branch's commits, so nothing is in flight and
nothing starts on its own — is watched with nothing in `ci.checks` naming it, exactly as an unclaimed
_failing_ check dispatches. Writing `{ "match": "<build>", "states": ["pending"] }` for that case is
the wrong lever and is not needed: it fires equally on a build that is genuinely running, sending an
agent to release a gate that was about to release itself. A rule claiming the check in `pending` with
a non-dispatch action shadows the default, which is how an operator turns it off:

```json
{ "match": "Example-CI", "states": ["pending"], "onFailure": "ignore" }
```

That is the whole lever for a deployment where required builds expire on **every** push, and the
reason the pending-only `ignore` is legal. Because `states` scopes rather than extends, the rule says
nothing about the same build going red, so the failure still falls through to the dispatching default
and an agent still fixes it — the half `states: ["failing", "pending"]` with `ignore` would destroy.
→ [pull-requests](pull-requests.md#ci-checks)

**`ignore` also quiets Insights.** A check whose `failing` state resolves to `ignore` raises no
"A check is flaky" finding, matched on the check's name alone, read live at each count
→ [insights](insights.md#flaky-checks).

The dispatch itself, its own origin, and what stops it looping are rule `pr-ci-gate`'s
— [dispatch](dispatch.md#the-rule-book).

Verdict per PR, not per check — one agent works a branch, so all its failures are
one job:

- **Anything actionable** → one agent on `pr:<n>:ci`, with every matched
  `guidance` appended, and the held checks named so the agent doesn't chase
  them.
- **Anything watched in a non-failing state** → one agent on `pr:<n>:ci-gate`, a
  separate origin with its own attempt cap, ranked below a red build. The waiting
  checks and their guidance are appended to a prompt written for a gate rather
  than for a broken build.
- **Nothing actionable, something escalating** → rule `pr-ci-blocked` asks a human once (held
  by an open item on the same origin, or a recent one in the audit log).
- **Nothing actionable, nothing escalating** → nothing happens. The PR sits red
  and `prHealth` names the failing checks. Re-evaluated every pulse, so it moves
  on its own the moment an actionable check goes red or the held one recovers.

`loadConfig` **throws** on `guidance` or `urgent` attached to a rule that never
dispatches: both are written for an agent that would never be sent, and dropping
them silently is the failure worth catching at boot. It throws on the same grounds
for an empty `states`, an unrecognised state, and a non-failing watch that
`escalate`s — a rule that cannot fire is a rule the operator believes is running.

The resolved policy is readable **from the cockpit** — the settings' CI tab
([cockpit](cockpit.md#the-ci-policy-tab)), off `GET /api/ci-policy`
([http-api](http-api.md#get-apici-policy)). It shows the _effective_ routing per rule rather than the
field as written, which is the point: the three defaults above (`ignore` for an omitted `onFailure`,
`['failing']` for omitted `states`, `dispatch` for a check no rule claims) are the whole reason
reading the file is not the same as knowing the policy.

```json
{
  "ci": {
    "checks": [
      { "match": "lint", "onFailure": "dispatch", "guidance": "Run the lint-fix skill; do not touch unrelated files." },
      {
        "match": "e2e (*)",
        "onFailure": "dispatch",
        "guidance": "These are flaky. Reproduce locally before editing test code."
      },
      { "match": "security-*", "onFailure": "dispatch", "urgent": true },
      { "match": "deploy-preview*", "onFailure": "ignore" },
      { "match": "infra-*", "onFailure": "escalate" },
      {
        "match": "pr-agent-review*",
        "states": ["pending"],
        "onFailure": "dispatch",
        "guidance": "Run `/pr-agent-review` on this branch; the gate clears when it posts its status."
      },
      { "match": "Example-CI", "states": ["pending"], "onFailure": "ignore" }
    ]
  }
}
```

### Item selection (labels, priority, states)

| Key                    | Type                     | Default                                                                                                                 | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `userId`               | `string` (optional)      | unset                                                                                                                   | Who _you_ are to every provider — see [`userId`](#userid). Drives ticket assignment, and is who the filters below narrow to. Not branch names, which are operator-neutral. Unset, filed tickets go unassigned and nothing can be filtered.                                                                                                                                                                                                                        |
| `ownWorkOnly`          | `boolean`                | `true`                                                                                                                  | Whether the world arrives filtered to `userId` — pickup needs a watch tag you added, and only pull requests you opened or were assigned are surfaced. A team decision, so it belongs in the project layer. See [`ownWorkOnly`](#ownworkonly).                                                                                                                                                                                                                     |
| `labelPrefix`          | `string`                 | `"lubbdubb"`                                                                                                            | Derives the one tag `${prefix}-watch`. Everything is opt-in: an item without it is left alone. An **empty** prefix turns the gate off. Also derives `${prefix}-investigate` (bare `investigate` when empty), which asks for a bug's cause first ([bug-investigation](bug-investigation.md#the-label)).                                                                                                                                                            |
| `issuePriorityLabels`  | `Record<string, number>` | `{ 'priority:high': 3, 'priority:medium': 2, 'priority:low': 1 }`                                                       | Label → weight for pickup ordering. Replaced wholesale by an override.                                                                                                                                                                                                                                                                                                                                                                                            |
| `issueStateColours`    | `Record<string, string>` | `{}`                                                                                                                    | Tracker state → `#rrggbb` for its chip in the cockpit. Display only. Keys match on letters and digits, so `In Review` and `in-review` are one state. Replaced wholesale by an override; live.                                                                                                                                                                                                                                                                     |
| `issueBoardStates`     | `string[]`               | `[]`                                                                                                                    | Tracker states as the card view's columns, left to right — see [board columns](#board-columns). Display only. Empty = every state the mirror carries, in the facets' own order. Replaced wholesale by an override; live.                                                                                                                                                                                                                                          |
| `issueDefaultPriority` | `number`                 | `2`                                                                                                                     | Weight for an issue with no matching priority label.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `issuePickupStates`    | `string[]` (optional)    | unset                                                                                                                   | When non-empty, only items whose provider-native state is listed are eligible. Items with no such state bypass it. On Azure its **first** entry is also the state a reopened work item moves to ([app-errors](app-errors.md#the-presses)); unset, Reopen is refused there.                                                                                                                                                                                        |
| `issueInReviewState`   | `string` (optional)      | unset                                                                                                                   | The state an item is moved to once a PR is open for it. Takes effect only alongside `issuePickupStates`.                                                                                                                                                                                                                                                                                                                                                          |
| `issueInProgressState` | `string` (optional)      | unset                                                                                                                   | The state an item is moved to once an agent is **working** it. Takes effect only alongside `issuePickupStates`, and is folded into them — see [the in-progress state](#the-in-progress-state).                                                                                                                                                                                                                                                                    |
| `issueCompletedState`  | `string` (optional)      | unset                                                                                                                   | The state a work item moves to when the harness **closes** it as done — the close-out row's own button, and nothing else. Unset = the tracker has no close the harness can write, and the row asks the operator to close it there. Azure only; see [closing an item](#closing-an-item).                                                                                                                                                                           |
| `issueNotPlannedState` | `string` (optional)      | unset                                                                                                                   | The state a work item moves to when it is closed as **not planned** — the plan back-out. Unset and the back-out leaves the item open and says so. Azure only; see [closing an item](#closing-an-item).                                                                                                                                                                                                                                                            |
| `issueContainerTypes`  | `string[]`               | `["Feature", "Epic"]`                                                                                                   | Item types that **hold** work rather than being work. Never picked up, planned or appraised. Matched case-insensitively; `[]` turns the gate off; items with no type bypass it.                                                                                                                                                                                                                                                                                   |
| `issueParentedTypes`   | `string[]`               | `["User Story", "Story", "Product Backlog Item", "Requirement", "Bug", "Tech Debt", "Technical Debt", "Debt", "Issue"]` | Item types expected to **hang off** one of the above. One of these with no parent is an orphan: the appraisal prompt says so and offers the containers the harness can see, and the cockpit asks where it belongs. Anything else (a Task under a story) is never asked. Matched case-insensitively; `[]` turns the orphan report off. **List your process template's own names** — a type missing here raises no missing-parent question, ever, with nothing red. |
| `issueFilingTypes`     | `string[]`               | `["User Story", "Bug"]`                                                                                                 | The types the harness **creates** at when filing a finding, a brief or unrecorded work; the **first** entry is the one it uses — see [what a filed item is](#what-type-a-filed-item-is). Azure only; `[]` falls back to the default.                                                                                                                                                                                                                              |
| `issueBugType`         | `string` (optional)      | `"Bug"`                                                                                                                 | The type a bug an operator raised is filed as. A project on the Basic process sets `"Issue"`. Azure only.                                                                                                                                                                                                                                                                                                                                                         |

#### Closing an item

GitHub closes an issue and has no workflow state at all. **Azure has a dozen states and no generic
close**, and which of them means _done_ and which means _we are not doing this_ belongs to the
project's process template — so the harness will not guess one
([integrations](integrations.md#capabilities-and-providers)). `issueCompletedState` and `issueNotPlannedState` are
where a deployment says the two words, and naming them is what makes Azure `IssueCloseCapable`:
`ActionSink.canCloseIssue()` answers true, the close-out row draws **Close on ADO**
([jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out)), and the plan back-out closes
the ticket it comments on ([planning](planning.md#backing-out-of-a-plan)). Name neither and every one of
those surfaces reads as though the tracker has no close the harness can write.

The two are independent: a deployment that names only `issueCompletedState` gets the close-out button
and a back-out that still reports the item left open. A close for a reason whose state is unnamed is
**refused with that key's name** rather than approximated with the other one's word — a story quietly
closed as "Done" when the operator said it was never going to be built is a board that lies about why.

Neither state may also appear in `issuePickupStates`, and a config that does both is **refused at
load**: an item the harness closed into a state it also picks up from reads as eligible on the next
pulse, so the fleet picks up the work it has just finished.

#### Board columns

`issueBoardStates` is the Tickets tab's card view, which draws a column per tracker state
([cockpit](cockpit.md#the-tickets-tab)). It is an **order**, and that is the part nothing else in the
harness knows: the state facets carry the words and their counts, `issuePickupStates` is a set, and no
provider reports its process template's column order. Nothing reads this key to decide anything — it
is display only, like `issueStateColours`.

Three behaviours, because each is otherwise a quiet loss:

- **Empty falls back to the state facets**, count descending — the order the State tier already shows.
  A deployment that never configures this gets a working board.
- **A listed state the tracker has nothing in still draws its column, empty.** Naming a column is you
  saying you expect work there; dropping it would make the board disagree with the file you are
  reading, on exactly the day the state went quiet.
- **A state the mirror carries that the list omits gets no column — and the board says so**, naming it
  and its count under the columns. Its items are otherwise on no board at all, and a typo in this key
  would look exactly like a quiet tracker.

#### The in-progress state

The three state keys describe one walk. With `issuePickupStates: ["Ready"]`, `issueInProgressState:
"Doing"` and `issueInReviewState: "In Review"`, a watched Azure work item goes **Ready → Doing → In
Review** under the harness alone: rule `work-item-in-progress` moves it the cycle after an agent is
actually working it, and rule `work-item-in-review` moves it on when a PR opens. Each hop is one
`set_work_item_state` decision naming the rule that made it.

**Do not also list the in-progress state in `issuePickupStates`.** It does not need listing:
`effectivePickupStates` folds it in, which is what keeps an item the harness put in "Doing"
pickup-eligible — an agent that died without opening a PR leaves one there, and it is picked up again
rather than stranded. Listing it as well is still honoured, and still has the hazard it always had:
`deliveryHold` reads the **configured** list, deliberately, because an item in a pickup state means
"a human moved it back, they want it worked" — so an assessed item sitting in a state you listed
lifts its own delivery park and is re-picked. A state the harness wrote is not a human saying
anything, which is why the fold stops short of that one call site.

Two shapes of these three keys are **refused at load**, because each is a board that silently never
moves:

- **A transition state named with `issuePickupStates` empty.** Both rules are gated on a non-empty
  pickup list, so `issueInProgressState` or `issueInReviewState` alone is a deployment that has
  written down the walk it wants and gets none of it — the items sit in whatever state they were
  filed in, picked up and worked, with nothing red.
- **`issueInReviewState` listed in `issuePickupStates`.** The in-review rule fires on any item in a
  pickup state with an open pull request, and unlike the in-progress rule it has no "already there"
  arm — an item parked in a state that is also a pickup state is written back to that same state on
  every pulse, one provider write per item per pulse, for as long as its pull request is open.

The in-progress state is the deliberate exception, and is why the second refusal names only the other
one: it is folded into the pickup set on purpose ([above](#the-in-progress-state)), and its rule
refuses an item already in it.

A process template may forbid a direct transition — "Ready" straight to "Doing" is legal on most, but
not on all. A refused write is recorded as a `rejected` decision and the harness moves on; nothing
escalates, so the symptom is an audit row and a board that does not move.

Both transitions need a provider that can write the state back (Azure). GitHub issues carry no
`workItemState`, so all three keys are a no-op there.

The walk has a fourth hop, and it is configured elsewhere because it is not the dispatcher's: an
environment's `arrival.workItemState` ([environments](environments.md#workitemstate)) moves the item on again
when the goal's whole work is confirmed deployed there — `In Review → Worthy` the pulse the harness
sees it land on hallway.

### Feature policies

| Key                                   | Type                                       | Default                                | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------- | ------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `featureBoard`                        | `boolean`                                  | `true`                                 | Switch on the [feature summaries](cockpit.md#the-feature-summary) — rule `feature-summary` ([dispatch](dispatch.md)), which spends one desk agent per Feature whose work has moved to write down where that Feature has got to. **It does not gate the board**: the Features tab is drawn wherever the provider can place a work item (`canPlaceWorkItem`), flag or no flag, and with the flag off it carries a banner saying what turning this on adds ([cockpit](cockpit.md#the-two-gates)). It needs that provider too — on a flat tracker nothing is summarised. It costs agents: turned on, every Feature is summarised once straight away, since none has an account yet. With it off the harness does not read the mirror to find out whether anything moved.                                                                                                                                                                                                                                                                                                |
| `outcomesPage`                        | `boolean`                                  | `false`                                | Draw the [Outcomes tab](outcomes.md): the team's outcomes, opportunities and solutions, read from the project's `research-tree` script and joined with the tracker. Read only: it dispatches nothing, files nothing and writes nothing to the vault. Off, the tab is not in the top bar and its route answers 404. Live.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `planning.maxConcurrentPartsPerIssue` | `number`                                   | `2`                                    | How many parts of one plan may have live agents at once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `planning.gitFetchIntervalMs`         | `number`                                   | `60000`                                | Floor on how often plan reconciliation runs `git fetch`. `0` = every pulse.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `planning.fileBudget`                 | `number`                                   | `8`                                    | Changed files past which a pull request is asked whether it is one piece of work or several. The number the planner and every part agent are told before any code exists, and the trigger for rule `pr-split` after it does. Judgement rather than a limit: nothing is refused, blocked or reshaped for being wide, and what decides a split is a model reading the diff. `0` turns both halves off, and a provider that does not report a file count fires neither. → [pull-requests](pull-requests.md#how-wide-a-pull-request-is)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `validation.desktopClaimMinutes`      | `number`                                   | `60`                                   | How long a desktop claim holds a check unreleased. A claim normally goes when the session's socket closes or the check is reported; neither survives a harness killed in between, and a stale claim blocks the fleet from a check nobody is running.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `review.enabled`                      | `boolean`                                  | `false`                                | The fleet review ([pull-requests](pull-requests.md#the-fleet-review)) — the harness reads a pull request of its own before a person is asked to. **Off by default** because it is the one rule that spends an agent on _every_ pull request; a deployment that took the defaults and found its bill changed by a build it had not asked anything of would be right to call that a fault. On, rule `pr-review` leads the PR concerns and the merge gate learns a clause.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `review.blocking`                     | `boolean`                                  | `true`                                 | Whether a pull request nobody has reviewed is held out of rule `pr-merge-ready`. It asks whether the review _happened_, never whether it was clear — with one round nothing could clear a `findings` verdict, and a gate that read it would wedge every pull request the reviewer had an opinion about. Off records the verdict and gates nothing, which is the week a team spends reading what the reviewer says before it starts blocking. Unknown is never clear.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `review.allowSkip`                    | `boolean`                                  | `false`                                | Whether rule `pr-review-triage` may answer that a pull request needs **no review at all** — a version bump, a regenerated lockfile, a typo in a comment. **Off**, because it is the one answer the triage can give that waives the gate rather than sizing it, and with `blocking` on it is also what lets the merge through: a project asks for it or the tool does not carry the argument and the prompt does not mention it. On, it also **turns the triage on by itself** — one declared mode plus a skip is two answers. Never the fail-open direction: silence is a review ([pull-requests](pull-requests.md#skipping-a-review-altogether)).                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `review.reviewedElsewhere`            | `string \| null`                           | `null`                                 | A command asking whether a pull request has **already been reviewed somewhere else** — an Azure branch policy with a required approver, a review bot, another org's gate. `pr_reviews` can only answer whether the _fleet_ read it, which on a team that already has a reviewer is the wrong question. Run in a shell in `repoRoot` with `LUBBDUBB_PR` set, and **the exit code is the answer** (0 = already reviewed), because what an operator reaches for here already exits 0 for yes. A check that could not answer — missing, killed — leaves the fleet reviewing and goes on the error log: folding it into "already reviewed" would switch the feature off on exactly the deployments whose gate broke ([pull-requests](pull-requests.md#a-review-that-happened-somewhere-else)).                                                                                                                                                                                                                                                                           |
| `review.publish`                      | `'none' \| 'comment' \| 'tooling'`         | `'none'`                               | Whether the reviewer is told to post what it found on the pull request. `'comment'` names `reply_to_review` and only that: the executor authorises and signs what goes out, where an agent posting from its own shell writes under the operator's own name with nothing recording it. A published finding lands as an unhandled thread, which rule `pr-review-comment` already answers. `'tooling'` is for a project whose **own** review tooling owns the pull request surface — the charter tells the agent to run it, and it threads the findings and posts whatever status the branch policy wants. The note there asks for no comment of the agent's own and, deliberately, forbids no posting: `'none'` under such a charter reads as a contradiction the agent cannot satisfy, and it answers by running the tooling in dry-run, so the status never posts and the merge gate never clears. Pairs with `publishedThreadProperty`, which is the same arrangement on the state-tracking side.                                                                  |
| `review.publishedThreadProperty`      | `string \| null`                           | `null`                                 | The key a thread the project's **own** review tooling opened stamps itself with, in the provider's per-thread property bag (Azure DevOps has one; GitHub does not). Declared, the review mark's `addressed` gains a second arm: at least one stamped thread, and every one of them resolved. It exists because `publish: 'none'` — the default — means the harness posts nothing, so `pr_reviews.published_thread` is null on every review and the first arm can never fire: a project publishing findings itself had the mark stay red over resolved threads forever, with nothing red to say why. Null asks nothing and leaves the arm off ([pull-requests](pull-requests.md#a-thread-the-harness-stamped)).                                                                                                                                                                                                                                                                                                                                                      |
| `review.machineAuthors`               | `string[]`                                 | `['\\[bot\\]$']`                       | Author names that are **machines**, as regular expressions over the login the provider reports. The third and last source behind `authorKind` ([observability](observability.md#telling-a-person-from-a-machine)): the provider owns up to its own apps, `publishedThreadProperty` catches the project's own tooling, and this catches what neither can see — a service account on a personal access token, a review bot commenting under an ordinary user. Belongs in `lubbdubb.project.json` beside `publishedThreadProperty`, because which machines comment on a repository is a fact about that repository and a committed file means every clone reads the same list. Read at request time, never stored against a row, so a name added next month is applied to every thread already recorded. An author matching nothing here reads as a **person** — an assumption the reading makes visible by drawing authors by name rather than only as a total.                                                                                                       |
| `botPrs.authors`                      | `string[]`                                 | `[]`                                   | Authors whose open pull requests the [Bot PRs tab](bot-prs.md) lists, as regular expressions over the author the provider reports — read past `ownWorkOnly`. Empty turns the read off and the tab out of the nav. Not `review.machineAuthors`, which classifies a commenter rather than naming work to tend. Belongs in `lubbdubb.project.json`. Read against the configured repository only. Needs a restart. → [bot-prs](bot-prs.md#configuration)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `botPrs.riskSchedule`                 | `string`                                   | `''`                                   | A five-field cron expression, in the harness's local time, for when one desk agent reads every classified bot pull request not yet read on its current head for risk. Empty leaves only the Summarise button. One that never fires is recorded as an error and schedules nothing. → [bot-prs](bot-prs.md#the-risk-summary)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `listen.autoSendReviews`              | `boolean`                                  | `false`                                | Send a pull request the operator was asked to review to the [listen loop](needs-you.md#sending-by-itself) by itself, once every CI check on it passes, so it opens as a session under the listen chat. Off by default. Needs a restart.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `listen.autoSendReady`                | `boolean`                                  | `false`                                | The same for the operator's own or the fleet's pull request once it is ready — no agent on it, and on the operator — with every CI check passing. Off by default. Needs a restart. → [needs-you](needs-you.md#sending-by-itself)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `listen.prSkill`                      | `string`                                   | `''`                                   | The skill the listen loop talks a pull request through with, called with its number. Empty is `/lubbdubb:pr`. Needs a restart.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `lessons.minGoals`                    | `number`                                   | `2`                                    | How many **distinct goals** the same `documented` or `undocumented` miss — one cause on one CI check, or in one review area — must span inside 30 days before rule _repo-lesson_ drafts a fix for it on the repository the fleet works on. `0` is **off** (set it to stop lessons opening pull requests on your repository); otherwise at least `2`, the default, because one miss is noise. `1`, a negative or a fraction is refused at load (`validateLessons`). → [repo-lessons](repo-lessons.md#configuration)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `lessons.parentWorkItem`              | `number \| null`                           | `null`                                 | The Azure DevOps work item — a story such as "LubbDubb lessons" — that every repo lesson's own **Task** is filed under. Set, a lesson pull request is linked to a Task filed for it alone (with the lesson label, never the watch label), so a branch policy demanding a linked work item does not block it, and the Task closes when the pull request merges or closes; a lesson ticket is filed under it too. Unset, none is filed. A non-integer id, or the key on any issues provider but `azure`, is refused at load (`validateLessons`); a parent that does not exist or carries the watch label is refused and recorded (read at boot and again before each lesson until it is fit), and lessons open unlinked meanwhile. File-only: not on the settings form. → [repo-lessons](repo-lessons.md#the-lessons-own-work-item)                                                                                                                                                                                                                                   |
| `reviewAreas`                         | `{area, path}[]`                           | `ui`, `sql`, `backend`, `test`         | Which part of the code a review thread was about, worked out from the file it is anchored to. Each row is an area name and a regular expression over the repository-relative path. **A path may match several and is counted under each** — a test for UI code is both, and a single area per file would force a false choice — so the rows of the reading do not sum to its total. A path matching none is `unplaced` and a thread anchored to no file at all is `unanchored`; neither is folded into an area, because a residual quietly inflated is a reading with nothing red. A pattern that will not compile is skipped rather than thrown, since the rules are read on every request and one bad row must not take the panel down. The defaults describe **this** repository's layout and are the one part of the reading a deployment is expected to replace. Read at request time and never stored against a row, so a corrected rule corrects the whole back-catalogue ([observability](observability.md#the-area-is-derived-at-read-time-never-stored)). |
| `review.publishedThreadRole`          | `string \| null`                           | `null`                                 | Which stamped threads count: the value required on the companion key `"<publishedThreadProperty>.role"`, derived from the property name rather than configured separately so the two cannot name different bags. Null takes **every** stamped thread — which on a poster that also opens an unresolvable summary thread never reads as addressed at all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `review.modes`                        | `Record<string, {charterFile?, profile?}>` | `{}`                                   | The ways this project reviews, keyed by the names its routing charter uses. Each carries a `charterFile` (what that mode looks for) and a `profile` (what it is worth spending). **Two or more switches rule `pr-review-triage` on**; fewer is no routing at all, because a decision with one option is not a decision. That is the whole switch — a separate flag could disagree with the modes and one of them would be ignored silently.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `review.defaultMode`                  | `string \| null`                           | `null`                                 | The mode a review runs in when nothing routed it — a triage that crashed, was killed or spent its cap. This is the **fail-open** target, so it should name the thorough mode; null takes the first declared. A name that is not a declared mode is **refused at load**: it is only ever reached on a day something else has already gone wrong, so a typo in it looks correct for as long as the harness is working.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `review.routingCharterFile`           | `string \| null`                           | `null`                                 | The file saying **how to choose** between the modes, read by the triage agent. Prose rather than a threshold because the decision is not one: "under three files" is a proxy for risk, and what actually makes a diff worth a careful read is judged rather than counted. Appended and read on a mode charter's terms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `review.routeExtension`               | `boolean`                                  | `false`                                | Hand the choice of a review's mode to the project's extension, through its `routeReview` slot, instead of the triage agent ([pull-requests](pull-requests.md#the-review-from-the-projects-extension)). Refused beside `routingCharterFile`, with nothing to choose (fewer than two modes and `allowSkip` off), and with no loaded extension filling the slot. `fileOnly`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `review.publishExtension`             | `boolean`                                  | `false`                                | Hand every recorded review to the project's extension, through its `publishReview` slot, to publish where the project wants it. Replaces `review.publish`, which must stay `'none'`; refused with no loaded extension filling the slot. `fileOnly`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `validation.desktopSocketPath`        | `string`                                   | `<tmpdir>/lubbdubb/mcp-desktop.sock`   | Where the desktop bridge connects. **Stable, not per-pid** — that is what lets the MCP server be registered in Claude Code once instead of per run. The cost is that two harnesses on one machine want the same path, so the channel refuses a _live_ socket rather than unlinking it the way the fleet's does — and since the channel is unconditional, the second harness on a machine is the case this key exists for. → [tool-channel](tool-channel.md#transport)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `validation.desktopCredentialPath`    | `string`                                   | `~/.lubbdubb/desktop.json`             | Where the credential is written, `0600`. A **path**, not a secret — the token inside is minted at every start, which is the point: it keeps the token out of the plugin's `.mcp.json`, and out of `ps`. Its directory is also where the plugin bundle is written, as `plugin/` beside it. → [tool-channel](tool-channel.md#the-bundle)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `validation.desktopSkillPath`         | `string`                                   | `~/.claude/skills/lubbdubb/SKILL.md`   | Where a single `/lubbdubb` skill file may sit from a hand install. Nothing writes it: the plugin install deletes the file there — only if it carries the _Managed by LubbDubb_ marker, so a skill of the operator's own at that path is left alone — and its folder if that leaves it empty. → [tool-channel](tool-channel.md#installing-it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `localRun.instruction`                | `text`                                     | `''`                                   | What the session bringing the machine's dev environment up is told, verbatim — the command, how long it takes, where it lands. **Empty means nothing is startable**, and the panel says so rather than offering a control that refuses. Free text rather than a command because the machine that can start a deployment is the one with the operator's own tooling on it: `/dev-environment start` is a Claude Code command, not a shell one. **Live** — an edit applies to the next start, which is the whole reason it is a config field and not a prompt override. → [local-runs](local-runs.md#the-instruction-is-config-not-a-prompt)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `localRun.stopInstruction`            | `text`                                     | `''`                                   | What the session taking the environment back down is told. A second field rather than a signal, because **a dev environment is not a process tree**: reaping the session's subtree takes the session and its own children and cannot touch a Docker container, which belongs to the daemon. **Empty means a stop kills the session and no more**, and the panel says so rather than implying it took the environment with it — a supported state, since plenty of projects are one process. **Live.** → [local-runs](local-runs.md#stopping-is-a-turn-not-a-signal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `localRun.resumeInstruction`          | `text`                                     | `''`                                   | What a session bringing an **interrupted** run back is told. A third field rather than a re-run of `instruction`, because a start is handed a machine with nothing of this project up and a resume is handed one where the last session was reaped mid-flight — the containers it left are still running, and attaching to them is a different sentence from bringing a second stack up beside them. Only the project knows which of its pieces survive a reap. **Empty means an interrupted run settles**, with the note saying nothing was configured to bring it back. **Live.** → [local-runs](local-runs.md#coming-back-after-a-restart)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `localRun.resumeWindowMs`             | `number`                                   | `7200000` (2h)                         | How long after the harness went down an interrupted run may still be brought back. A resume is for a **restart** — an Apply, a Ctrl-C, an upgrade handoff — where the operator wants their environment back in a minute and the containers the reap could not touch are still up. A harness that was off overnight has neither, and the boot would spend a session on an environment nobody asked for and nobody is watching. Judged on the run's `interruptedAt`, stamped by the fast stop; a row nothing stamped is **unknown rather than recent** and is not brought back whatever this says. `0` means no bound. Restart-only. → [local-runs](local-runs.md#coming-back-after-a-restart)                                                                                                                                                                                                                                                                                                                                                                        |
| `localRun.refreshInstruction`         | `text`                                     | `''`                                   | What the session holding a **running** environment is told after the harness has moved its checkout to the tip of its branch — the project's own steps for picking new code up: a rebuild, a migration, a restart of one service. A fourth sentence beside start, stop and continue because it is a fourth job; the harness does the git half and appends what moved, and only the project knows what that requires. **Empty is a supported state**, not a missing one — a hot-reloading dev server needs nothing said, and the session is still told what moved. **Live.** → [local-runs](local-runs.md#refreshing-the-code-under-a-running-environment)                                                                                                                                                                                                                                                                                                                                                                                                           |
| `localValidation.auto`                | `boolean`                                  | `false`                                | Validate a goal on the machine without the button: once its work is delivered and CI is green on the commit it would run, or once it has merged since this was switched on. The validator reports `skipped` where nothing reaches a user. Never takes an environment it did not start; each goal commit once. **Live.** → [validation](validation.md#the-automatic-press)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `localValidation.instruction`         | `text`                                     | `''`                                   | What a validating agent is told about reaching _this_ environment — which URL is which application, which account to sign in as and how, what a first load does that looks like a failure, which parts of the stack to leave alone. `localRun.instruction`'s sibling one step later: that one says how the environment is _started_, this one how it is _used_. **Never a secret** — it is readable in the cockpit and a project layer commits it to the repository. Empty is supported: a deployment with nothing to know still hands the agent the URL, the plan and the browser. **Live**, because it is what an operator corrects between one validation and the next. → [validation](validation.md#configuration)                                                                                                                                                                                                                                                                                                                                              |
| `localValidation.setup`               | `text`                                     | `''`                                   | How a validating agent reaches the local store and seeds the state its plan needs — connection details, seed commands, the script that flips a flag — appended to the briefing beside `localValidation.instruction`, so it is not rediscovered every run. **Never a secret**, for the instruction's reason. **Live.** → [validation](validation.md#setting-the-environment-up)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `localValidation.browser`             | `ExtraMcpServer \| null`                   | Playwright, headed, persistent profile | The MCP server that gives a validating agent a browser. A server rather than a flag because there is none inside a headless `claude -p`: Claude in Chrome and computer use both require an interactive session. `{outputDir}` and `{profileDir}` in its `args` are filled in per run, `{playwrightMcp}` with the entry point of the `@playwright/mcp` bundled with LubbDubb, and `{node}` (in `command` too) with the harness's own `node` — so a project keeps its own flags without naming a package version. **One block, two dispatches** — a local validation and a remote validation sheet's own run both launch it, the latter with its own artefact directory and a profile per environment. **`null` is a real configuration** — an API-only project validates through the API and the logs, and the prompt says so rather than letting the agent invent a screen. **Live.** → [validation](validation.md#the-browser), [remote-validation](remote-validation.md#the-browser-the-run-drives)                                                               |
| `localRun.url`                        | `string`                                   | `''`                                   | Where the application lands once it is up, drawn as a link beside the run — and probed: the panel says whether its port answered. Declared rather than detected: matching a URL in output whose shape is every framework's own is wrong often enough that a dead link beside a working run is the likelier outcome. Frozen onto the row at each start, so a later edit does not rewrite what a past run reported. **Live.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `spendBurn.enabled`                   | `boolean`                                  | `true`                                 | The live burn watch. On by default because it spends no agent and gates nothing. Off files nothing and **still settles rows already standing**, so turning it off drains the bench.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `spendBurn.multiple`                  | `number`                                   | `4`                                    | How many times its bucket's median a live run may reach before it surfaces. Must be above `1`. Generous on purpose: the spread inside one rule-and-profile bucket is real work, not noise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `spendBurn.minimumRuns`               | `number`                                   | `5`                                    | Settled, measured runs a bucket needs before its median is trusted at all. Below it the bucket is silent rather than guessed at.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `spendBurn.floorUsd`                  | `number`                                   | `1`                                    | Absolute money a run must **also** have spent, so four times the median of a rule that costs pennies is not an alarm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `runway.enabled`                      | `boolean`                                  | `true`                                 | The runway watch (`src/supply/runway.ts`). On by default on the burn watch's terms: it spends no agent and gates nothing. Off files nothing and **still settles rows already standing**, so turning it off drains the bench. → [supply](supply.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `runway.warnHours`                    | `number`                                   | `1`                                    | Hours of queued work below which a `supply` row is filed. Roughly one goal on a three-wide fleet: late enough that a fleet dipping between goals never trips it, early enough to triage before a slot goes empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `runway.clearHours`                   | `number`                                   | `3`                                    | Hours a standing row must be back **above** before it settles. Must exceed `warnHours`, and the loader refuses anything else: at or below it the notice does not fail, it flaps — filed and settled on alternate pulses.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `runway.minimumRuns`                  | `number`                                   | `5`                                    | Completed goals before their median lead time is trusted. Below it the reading is `unknown` rather than guessed at — but only on the arms that need a duration: `starved` and `dry` are observations about right now and report on a deployment with no history at all.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `spendBurn.ceilingUsd`                | `number \| null`                           | `null`                                 | A flat per-run ceiling that fires with no history whatever — the arm for a deployment where the first runaway is also the first run. `null` = no such arm, because the right number is a property of your work and nothing here can guess it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `spendBurn.floorSteps`                | `number`                                   | `80`                                   | Absolute tool-using steps a run must **also** have taken, so four times the median of a rule that takes a handful of steps is not an alarm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `spendBurn.ceilingSteps`              | `number \| null`                           | `null`                                 | A flat per-run step ceiling, fired with no history whatever. `null` = no such arm, for `ceilingUsd`'s reason.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `spendBurn.floorMinutes`              | `number`                                   | `15`                                   | Absolute wall-clock minutes a run must **also** have been going, so four times the median of a rule that finishes in seconds is not an alarm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `spendBurn.ceilingMinutes`            | `number \| null`                           | `60`                                   | Wall-clock minutes a run may go before it surfaces whatever its comparables say. **The one ceiling on by default**: an hour is a number an operator can hold an opinion about without knowing the work, and it is what lets the watch say anything on a deployment too young to have medians.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

#### `selfUpdate`

| Key                          | Type      | Default    | Behaviour                                                                                                                                                                                                                                                                                      |
| ---------------------------- | --------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selfUpdate.enabled`         | `boolean` | `true`     | Whether the harness checks its **own** build for updates. Off means no check, no build reading and no upgrade route.                                                                                                                                                                           |
| `selfUpdate.remote`          | `string`  | `"origin"` | The remote the install directory's updates come from.                                                                                                                                                                                                                                          |
| `selfUpdate.branch`          | `string`  | `"main"`   | The branch on it that releases land on. **Not `defaultBranch`**, which is the _worked_ repo's integration branch and a different repository's.                                                                                                                                                 |
| `selfUpdate.checkIntervalMs` | `number`  | `900000`   | A floor on how often the remote is touched, not on how fresh the served answer is: the reading is held in memory and served from there in between. Fifteen minutes, because the reading is raised as an ask on the rail and an ask an hour behind the world is one an operator learns to skim. |
| `selfUpdate.autoUpdate`      | `boolean` | `true`     | Take an update without being asked: drain when one lands, hand off when the fleet runs dry. Both halves or neither — a drain nobody applies is a fleet that paused itself. Does nothing without a supervisor in front of the process.                                                          |
| `selfUpdate.drainDeadlineMs` | `number`  | `7200000`  | How long an automatic drain waits before it stops waiting and interrupts what is left (which the next boot restores). Zero waits forever.                                                                                                                                                      |
| `selfUpdate.projectAutoPull` | `boolean` | `true`     | Fast-forward the **worked** checkout on its own whenever it cleanly can. Unlike `autoUpdate` this restarts nothing and interrupts nothing. Off asks on the rail instead.                                                                                                                       |
| `selfUpdate.snoozeMs`        | `number`  | `1800000`  | How long `Snooze` hides an update ask on the rail. One window for both asks, so the two cannot drift into meaning different lengths of "not now".                                                                                                                                              |

The one config group that is not about the repository the fleet works on. It watches the directory
LubbDubb is **installed** in, resolved from the running module rather than from `repoRoot` — the two
coincide only when the harness is dogfooding itself, and a deployment working on another codebase
still wants to hear that its own build moved. There is deliberately no key pointing the watch at an
arbitrary path; only the remote and branch it tracks are configurable, because a fork tracks
somewhere else.

Cheap by construction: the steady state is one `ls-remote` per check, which transfers no objects. Full
behaviour, including the drain and the handoff, is [self-update](self-update.md).

`autoUpdate` is the separate question of whether the harness _takes_ what it finds, and it is on
unless a deployment says otherwise. On, it does both halves and relaxes nothing about when: the drain
still waits for every agent, and only `drainDeadlineMs` ever ends that wait early.

`projectAutoPull` reads as the same permission and is not. `autoUpdate` stops a fleet, ends a
process and brings the deployment back on different code; this one fast-forwards the operator's clone and is refused outright on any checkout where that
would not be clean. What it prevents is the failure this group's own project layer makes possible — a
harness running a `lubbdubb.project.json` the team changed days ago, on exactly the deployment nobody
is watching. → [self-update](self-update.md#pulling-it-without-being-asked)

#### `spendBurn`

Every other cost reading is a post-mortem. This one is taken while the run is still going: a live run
is compared against the median of settled runs of **its own kind of work** — the dispatch rule _and_
the profile, since a pinned goal legitimately costs several times the same rule on a cheap profile —
and one far past that becomes a `burn` human task.

It reads **three axes**: spend, tool-using steps, and wall-clock runtime. Spend alone cannot see the
run this exists to catch — it is only reported when a **turn** ends, so a run grinding away inside one
long turn reports nothing at all — and a cheap profile's runaway is cheap, so it would not clear a
money threshold even reporting perfectly. Steps and runtime are both readable mid-turn.

It **holds nothing and kills nothing**. An expensive run is not a wrong run, and no threshold can
tell the two apart; the notice is the prompt to open the transcript and decide, and where the ladder
has a rung above the run's profile the notice names it so lifting is one press.

Three gates must hold together on each axis (`multiple`, `minimumRuns`, and that axis's floor)
because a multiple on its own fires constantly. Each axis also has a flat ceiling that fires with no
history at all; **`ceilingMinutes` is the only one on by default**, because an hour of wall-clock is a
number an operator can hold an opinion about without knowing the work, while the right number of
dollars or steps is a property of the deployment. A policy that would file constantly — a `multiple`
at or below 1, a `minimumRuns` of 0, a negative floor — is refused at load, naming the key. A run that reports no usage and counts no
steps is seen by the runtime axis alone: a null is never read as a zero. → [observability](observability.md#the-burn-watch)

### Agent launch

| Key                      | Type                            | Default                 | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claudeCommand`          | `string`                        | `'claude'`              | The command spawned for an agent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `claudeArgs`             | `string[]`                      | `[]`                    | Extra args, appended **after** the harness's own, so an explicit flag there has the last word.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `agentPermissionMode`    | `string`                        | `'auto'`                | Passed to `--permission-mode`. `auto` (the default) lets the CLI judge each call and escalates only what it will not take on itself; `acceptEdits` is the narrower posture — file edits only. `bypassPermissions` maps to `--dangerously-skip-permissions`, which `claude` refuses under root. Not every model supports every mode, so a profile that pins a model may pin a mode with it — see [Model assignment](runtime.md#model-assignment-by-rule).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `agentModels`            | `AgentModels` (optional)        | unset                   | Which model each kind of work runs on and how hard, keyed on the dispatch rule that proposed it. Named profiles, a `default` and per-rule assignments; resolved once at dispatch and stored on the task. Omitted, no launch carries `--model` or `--effort`. See [Model assignment](runtime.md#model-assignment-by-rule) below and [runtime](runtime.md#launch-arguments).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `agentAllowedTools`      | `string[]`                      | JS toolchain + git + gh | Tool allow rules merged into `--settings` as `permissions.allow` (Claude Code syntax, e.g. `Bash(npm:*)`). Pre-approves the mechanical validate/commit/push commands so the default config completes a task unattended without `bypassPermissions`. Never on `--allowedTools` (that carries the MCP grants). Also names the non-Bash tools the CLI gates and an agent routinely needs, `Skill` first among them: a slash command is a gated tool call, so a fleet without that rule parks on the backstop every time an agent invokes one. Default: `Bash(npm:*)`, `Bash(npx:*)`, `Bash(pnpm:*)`, `Bash(yarn:*)`, `Bash(node:*)`, `Bash(git:*)`, `Bash(gh:*)`, `Read`, `Glob`, `Grep`, `Skill`, `WebFetch`, `WebSearch`.                                                                                                                                                                                                                                               |
| `agentStallNudges`       | `number`                        | `2`                     | How many times an agent that ends a turn with **no** sentinel in it is asked to account for itself before the stop is put to a human. A whole-life budget per agent; `0` parks on the first one. Stream runtime only, which is every runtime that runs a model. → [runtime](runtime.md#the-unannounced-stop)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `agentStallParkMs`       | `number`                        | `300000`                | How long that park stands in front of a person before the harness records the agent `done` itself — the click the operator was almost always going to make, made for them. The card is filed either way and draws the countdown; `agentStallExtendMs` is how they disagree with it. Nothing it does is irrecoverable: the branch, the commits and the pull request are kept, and the worktree _lease_ is released rather than the checkout deleted. `0` leaves the park standing until somebody acts on it. → [runtime](runtime.md#when-nobody-answers-the-stop)                                                                                                                                                                                                                                                                                                                                                                                                       |
| `agentStallExtendMs`     | `number`                        | `900000`                | What one press of the card's Extend adds to that countdown, from _now_ rather than from the deadline — the operator is making a claim about their own clock, not the agent's. → [runtime](runtime.md#when-nobody-answers-the-stop)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `agentSilenceParkMs`     | `number`                        | `1800000`               | Stream runtime only: how long a session may produce **no output at all** before the harness parks it and starts the same countdown. The endings above are read off a turn _ending_, and an agent wedged _inside_ a turn reaches none — it holds a worktree and a slot until somebody notices, with nothing red. Long by design: every byte on stdout re-arms it, so the window is the longest a legitimate step may take without a word, not an operator's window to disagree. `0` disables it. → [runtime](runtime.md#the-wedge-an-agent-that-never-reaches-a-turn-boundary)                                                                                                                                                                                                                                                                                                                                                                                          |
| `agentResumeAttempts`    | `number`                        | `3`                     | How many times a live agent whose process dies mid-run is re-attached to its own session before it is settled as `failed`. Counted on `agents.resume_attempts`, so the budget spans the agent's whole life and survives a restart. `0` disables auto-resume; ignored by runtimes that cannot resume.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `mcpArgsRetentionDays`   | `number`                        | `14`                    | How long a recorded MCP call keeps its **arguments**, in days. The call row itself is never dropped — only the arguments go, which is the whole shape of the decision: a row without them is about eighty bytes, so every count stays exact, where an aggregate rolled up at some grain would fix today what a later reading may ask. What actually grows without bound is the arguments (a submitted plan document is tens of kilobytes), and they are also the only part of the row carrying issue text and code — which is why this is an operator's setting rather than a constant. `0` records **no** arguments at all rather than recording and then clearing them: the setting is the off switch, not the sweep. Lowering it is retroactive — the next sweep clears everything already past the new bound. Restart-only: the servers read the boot value per call. → [store](store.md#mcp-calls), [tool-channel](tool-channel.md#what-is-recorded)              |
| `historyRetentionDays`   | `number`                        | `90`                    | How long finished history is kept, in days, before the retention sweep ages it out: a retired agent's **transcript** file and a finished task's **brief** file past it are removed, and **error log** entries deleted. Task, agent, usage, flag and file rows are kept for good — every all-time reading (spend per goal, the work graph's attempts, the prior-work briefing) joins through them, so only the text that grows goes, `mcpArgsRetentionDays`' shape. Anything live, crash-recoverable or behind an open escalation is never touched. The decision log has its own window, `decisionRetentionDays`. `0` (or negative) **keeps everything** — the opposite reading of `mcpArgsRetentionDays: 0` on purpose, since here `0` would otherwise mean _delete it all now_. Ninety is `surface_reach`'s window. Read at boot: a change takes effect on the next restart, from the next sweep (the first pulse, then daily). → [store](store.md#history-retention) |
| `recordingRetentionDays` | `number`                        | `14`                    | How long a validation video is kept after the run that recorded it ended, in days — a remote run's recording and a local validation's videos. Screenshots and readings stay; only the video and the name pointing at it go. `0` (or negative) keeps every video. Read at boot. → [store](store.md#recording-retention)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `decisionRetentionDays`  | `number`                        | `30`                    | How long the decision log keeps its rows, in days; `0` keeps every decision. Its own key because the log grows far faster than anything else ([store](store.md#history-retention)). Read at boot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `whitelistedApprovals`   | `{match, response}[]`           | `[]`                    | Waiting prompts containing `match` are auto-answered with `response` instead of escalating.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `docsFolderPrefix`       | `string \| string[]` (optional) | unset                   | Folder(s) whose files are promoted to artifact chips regardless of extension. Absolute entries also widen the artifact-serving boundary.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Provider targets

| Key                                           | Type                            | Default   | Behaviour                                            |
| --------------------------------------------- | ------------------------------- | --------- | ---------------------------------------------------- |
| `integrations.sourceControl`                  | `'fake' \| 'github' \| 'azure'` | `'fake'`  | Who supplies pull requests.                          |
| `integrations.issues`                         | `'fake' \| 'github' \| 'azure'` | `'fake'`  | Who supplies issues / work items.                    |
| `github.owner`, `github.repo`                 | `string`                        | unset     | Required when any capability uses `github`.          |
| `azureDevOps.organization/project/repository` | `string`                        | unset     | Required when any capability uses `azure`.           |
| `azureDevOps.filters.workItemTag`             | `string` (optional)             | unset     | Only surface work items carrying this tag.           |
| `azureDevOps.policyChecks`                    | kind → mode map (optional)      | see below | Which branch-policy kinds become CI checks, and how. |

### The cross-fleet pool

The third capability, and the one whose keys are split across both layers by what each setting is
_about_ — which pool and which project is the team's; who this fleet is is the machine's.
→ [pool](pool.md#configuration)

| Key                          | Layer      | Type                | Default  | Behaviour                                                                                                                                                                   |
| ---------------------------- | ---------- | ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `integrations.pool`          | project    | `'fake' \| 'git'`   | `'fake'` | Which substrate carries the pool. `fake` publishes nowhere, fetches nothing, runs no desk.                                                                                  |
| `pool.project`               | project    | `string` (optional) | unset    | What this project is called in the pool. **Required** when the pool is selected; there is no derivation fallback.                                                           |
| `pool.remote`, `pool.branch` | project    | `string` (optional) | unset    | The `git` transport's coordinates. Required when it is selected.                                                                                                            |
| `pool.path`                  | project    | `string` (optional) | empty    | A prefix inside that repository, so a shared wiki hosts the pool in a folder. Empty is its root. An absolute, rooted or `..`-bearing path is refused at load.               |
| `pool.digestIntervalMs`      | either     | `number`            | one hour | How often the digest republishes, and how often the backstop re-derives both documents and compares.                                                                        |
| `fleetId`                    | deployment | `string` (optional) | unset    | Who this fleet is. Person and target repo (`alice@acme-api`), never derived. **Required** when the pool is selected — the desk sits out until it is set, and the rail asks. |

There is deliberately no poll interval beside them: the pulse is the clock, so polling is
`heartbeatIntervalMs` and not a second key free to be set below it. Retention (ninety UTC days) and the
UTC day itself are stated constants — an operator tuning either would be tuning the answer rather than
the thing measured, and two deployments' figures would stop
being comparable, which is the one thing a shared page exists to make them.

No secret is ever here. The `git` transport authenticates the way git already does for that host, which
is what keeps `lubbdubb.project.json` safe to commit — and committing it is the whole mechanism of the
project name.

### `userId`

**Who you are, to every provider the harness talks to.** One string, and the only place the harness
is told whose name to act under.

The decision of whether to filter by it is not this key: that is `ownWorkOnly`, and the line between
the two is **attribution against filtering**.

| Gate           | Key                          | What it does                                                                                                         |
| -------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Assignment** | `userId`                     | Tickets the harness _files_ are assigned to you.                                                                     |
| **Ownership**  | `ownWorkOnly` **+** `userId` | `${labelPrefix}-watch` only counts if **you** added it, so nobody else can tag work onto the fleet.                  |
| **Authorship** | `ownWorkOnly` **+** `userId` | Only pull requests you opened **or were assigned** are surfaced — which is also what lets a merged branch be reaped. |

**Branch names are operator-neutral — `userId` is not in them.** `issueBranch`
(`src/dispatcher/issuePickup.ts`) is `issue/<n>` and nothing else, because the name is not a label
but a _key_: `openPrForIssue` matches a pull request back to its issue by that exact string, and
`goalPriority`, `workGraph`, `planReconciler` and `planWedge` each re-derive it from the issue
number alone. An operator segment would have to be known at every one of those sites, and would
change the branch an in-flight issue resolves to — its open pull request would stop matching it.

The consequence to know: **the branch namespace on the remote is shared, so two fleets working one
repository would both cut `issue/<n>`.** What keeps that latent rather than live is the ownership
gate above — with `ownWorkOnly` on, each fleet picks up only issues _it_ tagged, so two of them
never reach for the same number. Turn it off on a repository another fleet is working and the
collision is on the remote, with nothing in the configuration to catch it.

**One string rather than one per provider**, though a GitHub login and an Azure UPN are different
identities. One project is worked at a time and each project carries its own `lubbdubb.config.json`,
so the identity that is correct is whichever provider `integrations` selects: a login where that is
`github`, a UPN where it is `azure`. Only one is ever in force, so there is nothing for a second key
to disagree with.

**Unset, filed tickets go unassigned and nothing can be filtered to you** whatever `ownWorkOnly`
says — a filter needs somebody to filter _to_. That is the `fake` provider's posture, which resolves
no identity at all, and it is why the key is optional in the type rather than required: a harness that
demanded one could not boot against the mock it ships with. Every real deployment is told about it
instead, as one outstanding check on the Setup reading ([setup](setup.md)) — where a missing identity
is a row with the resolved login on a button, not a refusal to start.

### `ownWorkOnly`

**Whether the world arrives filtered to you.** A boolean, defaulting to `true`, and the other half of
the identity split above.

The two are separate because they answer different questions and belong to different people. Identity
is personal and lives in an operator's own `lubbdubb.config.json`; whether a project filters by owner
is a **team** decision and belongs in the `lubbdubb.project.json` they commit
([the project layer](#the-project-layer)). Folded into one key, a team could not state the policy without every member's login, and an
operator could not say who they were without turning the filters on.

Both halves are read together in one place, `filterToViewer` (`src/integrations/registry.ts`), which
answers who the world is narrowed to at fetch time or `undefined` for nobody. Assignment and branch
naming deliberately do not come through it: **if the harness files it, it is yours**, whatever the
project chooses to show you.

**"Your work" is what you opened _or what somebody handed you_.** The filter is authorship **or**
assignment — a GitHub assignee, an Azure reviewer named individually — for the reason the narrower
reading fails silently: a pull request a colleague puts on the operator never enters the world at all,
so nothing can report the assignment and the queue cannot raise it
([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)), on the default `ownWorkOnly`, which is
every real deployment. It costs no extra request on either provider: both read the assignment off the
same list page the filter already fetches.

Nothing downstream widens with it. An assigned pull request that carries no watch tag is still
`unwatched` to every rule, and the assignment decides a court and nothing else — the fleet does not
start working a colleague's pull request because it can now see it.

**The default is `true`.** A deployment carrying `userId` has the gates; one without has them off,
because a filter needs an identity. An absent key means `true`, so nothing is ever written into an
operator's file to say so. `test/ownWorkOnly.test.ts` holds the claim against file shapes with and
without `userId`.

**On with no identity is not refused at load.** It is a coherent thing to have written and an
incoherent thing to run, but refusing it would make the shipped mock unbootable and would gate a
harness that is otherwise fine — so it is said in the reading instead, in the operator's words. That
is the same "an offer, never a gate" line [setup](setup.md) draws for everything else about
configuration.

**Turning it off is also the escape hatch for a provider that cannot attribute labels.** The
ownership gate reads `labelsAddedByViewer`, and a provider that never populates it resolves every
issue's labels to `[]` — so nothing is ever picked up and nothing errors ([issue-pickup](issue-pickup.md)).
It is one key, which leaves ticket assignment in place, and the Setup reading offers it as a fix on
exactly the reading that detects it: watched items exist, and none of them are yours.

#### How assignment reaches the ticket

It is passed to the create (`ticketAssignee`, `src/tickets/ticketAssignment.ts` →
[`createIssue`](integrations.md)), and each provider spells it in its own vocabulary — `assignees`
on GitHub, `System.AssignedTo` on Azure — on the **create itself**, so a filed item is never briefly
in nobody's queue.

It is an argument to the create rather than a sentence in a prompt, because an agent editing a
command down drops a flag first ([filing a ticket](jobs-and-tickets.md#filing-a-ticket)).

Assignment applies to the four filing arms and to nothing the harness merely reads: it is not a
filter, and it never narrows pickup. The narrowing is the other two gates, and they are separate
mechanisms that happen to share a name.

### What type a filed item is

`issueFilingTypes` names the Azure work item types the harness **creates** at, and the **first** entry
is the one it uses (`filingType`, `src/tickets/ticketTypes.ts`) unless the filing names another — the
desktop channel's `job_create` can ([jobs-and-tickets](jobs-and-tickets.md#filing-one-from-the-desktop-channel)).
Filing at `Task` would be the altitude a story is **broken down** at rather than the one a backlog is
filed at: an item created there has no story above it, rolls up to nothing, and appears on no backlog
anybody grooms. The harness files the item itself
([filing a ticket](jobs-and-tickets.md#filing-a-ticket)), so there is no picker and no create
that can arrive without a type, which Azure refuses outright. The remaining entries still document what the project files at, which is what keeps the key
readable; the order is the operator's, so its head is the honest default.

A **raised bug** files at `issueBugType` instead, defaulting to `"Bug"` — its own key rather than a
bug-looking entry picked out of the list, because what a process template calls its bug type is
exactly the thing that varies (the Basic process calls it "Issue") and matching on the word would file
a story as a bug on the one project it is wrong for, with nothing red.

The default `["User Story", "Bug"]` is the Agile template's names, on the reasoning
`issueContainerTypes` already uses; a Scrum project sets `["Product Backlog Item", "Bug"]`, and a
process extended with a custom type puts it first (`["Tech Debt", "User Story"]`). Names are sent to
Azure verbatim, so they must match the project's exactly. Unlike `issueContainerTypes` there is no
"off" — a work item is created _as_ something, so `[]` falls back to the default rather than emitting
a create with no type. GitHub is untouched throughout: an issue is not created _as_ anything, so the
field is dropped there.

### `azureDevOps.policyChecks`

Azure gates a PR with **branch policies**, only some of which are automated checks. Each policy
classifies into a kind — `build`, `status`, `comments`, `workItems`, `reviewers`, `mergeStrategy`,
`other` — and each kind is surfaced in one of three modes:

| Mode       | Effect                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------- |
| `check`    | An ordinary `CiCheck`: visible, routable by a `ci.checks` rule, dispatchable.                |
| `advisory` | Visible, and structurally unable to dispatch or escalate — no `ci.checks` rule can claim it. |
| `off`      | Not emitted, and not acted on.                                                               |

Defaults: `build` and `status` are `check`, `comments` is `advisory`, everything else is `off`. An
unknown kind or mode throws at load. A **disabled** policy is dropped whatever its mode.

The modes are in order of decreasing effect and `off` is the strongest of the three, which takes one
extra thing to be true. `off` drops the check from `ciChecks` — and an **empty** `ciChecks` is the one
input every layer below reads as _the provider reported no per-check detail_, whose right answer is to
act on the red aggregate generically. Left there, `off` would be the only mode that still dispatches:
a code agent on every red pull request, carrying the generic CI-fix prompt, naming no check and
fetching no excerpt, unable to clear a failure it cannot see and ending in a `cooldown-escalate` that
blames the agent. So a build whose every reportable policy is `off` also carries
`PullRequest.ciChecksWithheld`, and the two fallback arms — `ciNeedsAttention` and
`classifyCiFailures` — read it: detail that exists and was withheld is the operator's instruction not
to act, where detail that was never reported is a provider with nothing else to answer from. Nothing
here reaches `ciStatus`, so the pull request still reads as red on the health row —
`off` says the failure is not the fleet's to fix, never that it is not there.

`build`/`status` at `check` include **Optional** (non-blocking) policies, which carry
`blocking: false`. Such a check really does fail and an agent really can fix it, so rule `pr-ci-failing` dispatches
for it — while `aggregatePolicyCiStatus` folds enabled, blocking build/status policies only, so
`prHealth`'s blocked verdict and the merge rule are untouched. **No value here can reach `ciStatus`**,
which is what keeps "the harness will fix this" from ever becoming "the PR cannot merge".

`comments` defaults to `advisory` rather than `check` because the harness already models that signal
at higher fidelity: rule `pr-review-comment` acts per unresolved thread, with the author and body in the prompt. As an
ordinary check it would restate the same fact as a second concern on the same PR under a different
origin (`pr:<n>:ci`), carrying the generic CI-fix prompt — the same work with strictly less
information, and a PR that reads as CI-failing for as long as a review is open.

`workItems` is `off` by default, because the harness **writes the link itself**. `PrWorkItemDesk` links every pull request the fleet opens to
the work item it opened it for, mechanically, off a row it already holds
([pull-requests](pull-requests.md#linking-the-work-item)) — so the policy is normally satisfied before it is
ever evaluated, and there is nothing for a check to route. Leaving the kind `off` keeps a gate that
clears itself out of the dispatcher's sight entirely.

Promote it to `check` when you want the policy **visible** as a check on the PR, or when a class of
pull request the harness did not open is expected to fail it. Doing so is a display choice rather
than an invitation to dispatch, and an `onFailure: "ignore"` rule beside it says so explicitly:

```jsonc
{
  "azureDevOps": { "policyChecks": { "workItems": "check" } },
  "ci": { "checks": [{ "match": "Work item linking", "onFailure": "ignore" }] },
}
```

A hand-made pull request sits red on that muted check until someone links it, and a stack built on
it does not wait for that: a rung above a base red only on a muted check keeps its own CI concern
([pull-requests](pull-requests.md#inheritedcifailurepr-openprs)).

Routing it to `dispatch` instead puts a code agent on a link the desk is about to write anyway — a
model call and a worktree spent rediscovering a number in the branch name.

No outbound capability is involved: the agent makes the link with a tool it already has, and
`guidance` is the channel that tells it how.

### Keys another spec specifies

These blocks are specified, defaults and all, by the spec that owns what they switch; this list only
names them.

| Key                                           | Specified in                                            |
| --------------------------------------------- | ------------------------------------------------------- |
| `issueSequencing`, `issueSequenceMaxChildren` | [story-sequencing](story-sequencing.md#configuration)   |
| `remoteValidation`                            | [remote-validation](remote-validation.md#configuration) |
| `localQueue`                                  | [local-queue](local-queue.md#configuration)             |
| `pets`                                        | [pets](pets.md#configuration)                           |
| `town`                                        | [robot-town](robot-town.md#configuration)               |

## Secrets

Credentials are **never** read from `Config` or from `lubbdubb.config.json`, so a secret cannot be
committed:

- **GitHub** — the token comes from `GITHUB_TOKEN` only. Selecting `github` without it, or without
  `github.owner`/`github.repo`, throws a clear error at `buildIntegrations` time (boot), not later as
  a network failure.
- **Azure DevOps** — `AZURE_DEVOPS_PAT` (Basic auth) is preferred; if unset, the logged-in `az` CLI
  is used (Bearer, cached). Auth is resolved lazily, so a missing login surfaces as a recorded
  connector error at snapshot time rather than blocking boot. A missing **target** is still a boot
  error. Setup's `credential` check asks **both** routes for the same reason
  ([setup](setup.md#the-credential-check-asks-both-routes)): with `az login` done and no variable
  set the harness reads everything, and a check that asked only the variable called a working
  deployment unreadable.
- **Model credentials are inherited**, not supplied. Agents spawn with `{...process.env, ...spec.env}`
  plus only `LUBBDUBB_PROMPT`, `LUBBDUBB_TASK_ID`, and the status-file / events-dir variables. In
  non-interactive mode `claude` always uses `ANTHROPIC_API_KEY` when it is present, with no approval
  prompt, so a stray exported key moves the whole fleet onto API billing. The harness never sets one.

## Example

`lubbdubb.config.example.json` at the repo root is a complete, commented example of every key. The
same keys are legal in a project's `lubbdubb.project.json` (all but `repoRoot` and
`remoteValidation.tenants`), so there is one
example rather than two — what differs between the files is who they belong to, not what they may
say.

It is laid out in the **same seven sections the cockpit's Settings tab draws** — Supervisor,
Dispatch, Agents, Integrations, Features, Paths, Server, in that order, from the `GROUPS` list in
`src/server/runningConfig.ts` — with a `"// ===== SECTION ====="` banner between them. One order for
the file and the form, because they are two ways at the same file: a key found in the tab is where
the tab said it was when the operator goes to hand-edit it. A key added to `GROUPS` in a different
place belongs in the same place here.

## decider

There is no `decider` key. A goal's supervisor chooses every move ([moves](moves.md)); there is no
mode in which the rule pipeline decides with no supervisors. A file that still
sets `decider`, or a `LUBBDUBB_DECIDER` in the environment, is ignored ([old keys](#old-keys)). Tests build configs through `test/support/config.ts`: its `loadConfig` puts every action type in
`supervisor.passThrough`, so a rule test dispatches without a pick, and `loadSupervisedConfig` keeps
the product default for a test of the supervisor.

## supervisor

| Key                               | Default                                              | Meaning                                                                                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supervisor.model`                | `"haiku"`                                            | The model a supervisor's turn runs on.                                                                                                                                                                    |
| `supervisor.effort`               | `"medium"`                                           | Its effort; empty passes no `--effort` ([§](#effort)).                                                                                                                                                    |
| `supervisor.maxWakes`             | `2`                                                  | Turns that may run at once across the fleet.                                                                                                                                                              |
| `supervisor.wakesPerHour`         | `12`                                                 | Wakes one goal may have in any hour.                                                                                                                                                                      |
| `supervisor.fleetWakesPerHour`    | `60`                                                 | Wakes every supervisor together may have in any hour ([supervisor](supervisor.md#budget)).                                                                                                                |
| `supervisor.turnsPerSession`      | `40`                                                 | Turns before a session is renewed from its notes.                                                                                                                                                         |
| `supervisor.skill`                | `"lubbdubb-supervisor"`                              | The project's judgement skill ([project-knowledge](project-knowledge.md)).                                                                                                                                |
| `supervisor.proofPlanSkill`       | `"proof-plan"`                                       | The project's proof plan skill ([project-knowledge](project-knowledge.md#where-a-skill-lives)).                                                                                                           |
| `supervisor.previewSkill`         | `"preview"`                                          | The project's preview skill ([previews](previews.md)).                                                                                                                                                    |
| `supervisor.conversationSkill`    | `""`                                                 | The skill line a conversation runs ([reaching-the-operator](reaching-the-operator.md)).                                                                                                                   |
| `supervisor.passThrough`          | `["set_work_item_state","respond_to_agent","no_op"]` | Action types executed without a supervisor ([moves](moves.md#pass-through)).                                                                                                                              |
| `supervisor.maxWatchMs`           | 21 days                                              | The longest a goal may be watched ([post-merge](post-merge.md)).                                                                                                                                          |
| `supervisor.feedRetentionDays`    | `30`                                                 | How long feed rows are kept ([feed](feed.md)).                                                                                                                                                            |
| `supervisor.shelveAfterMinutes`   | `30`                                                 | How long a worker waits on the operator before its supervisor hears ([shelving](shelving.md)); `0` never.                                                                                                 |
| `supervisor.fleet`                | `true`                                               | Whether the fleet supervisor is woken for news no goal owns, and for its daily look ([fleet-supervisor](fleet-supervisor.md)).                                                                            |
| `supervisor.feature`              | `true`                                               | Whether each feature with supervised goals gets a supervisor ([feature-supervisor](feature-supervisor.md)).                                                                                               |
| `supervisor.featureWakesPerHour`  | `6`                                                  | Wakes one feature supervisor may have in any hour.                                                                                                                                                        |
| `supervisor.featureReplansPerDay` | `2`                                                  | Goals one feature supervisor may send back to be planned from scratch in any day; 0 never ([feature-supervisor](feature-supervisor.md#a-plan-the-code-has-moved-past)).                                   |
| `supervisor.stalePlanMerges`      | `5`                                                  | Merges into the default branch since an unstarted plan was written before its feature supervisor is asked about it; 0 never ([feature-supervisor](feature-supervisor.md#a-plan-the-code-has-moved-past)). |
| `supervisor.featureExtension`     | `false`                                              | Ask the `featureOf` extension slot which feature an item belongs to ([feature-supervisor](feature-supervisor.md#which-feature)).                                                                          |
| `supervisor.module`               | `true`                                               | Whether each module the project's extension names gets a supervisor ([module-supervisor](module-supervisor.md)).                                                                                          |
| `supervisor.moduleWakesPerHour`   | `4`                                                  | Wakes one module supervisor may have in any hour.                                                                                                                                                         |
| `supervisor.moduleExtension`      | `false`                                              | Ask the `moduleOf` extension slot which module a feature belongs to; off, no modules ([module-supervisor](module-supervisor.md#which-module)).                                                            |

The default model is the small one because a supervisor's turn is short and frequent, its usage
comes out of the same subscription windows the workers need, and a wrong choice is contained by the
fence ([overview](overview.md#the-fence)). A larger model judges better and costs roughly an order of
magnitude more per wake.

All are read at boot. None carries a credential: a supervisor's turn uses the same Claude login the
workers do. `supervisor` is deep-merged across layers, so a file may set one key of it alone. The
whole numbers must be at least 1, except `shelveAfterMinutes`, which may be 0, and `model` and `skill`
may not be empty; `proofPlanSkill` and `previewSkill` must be a skill name or `plugin:skill`. `effort` may be; set, it must be a known level (`low`, `medium`, `high`, `xhigh`,
`max`), refused at boot like an `agentModels` profile's.

### Effort

Every fleet-wide turn — the supervisor, priorities, standup, signals, a source question
([source-reads](source-reads.md#questions)) and the inbox's sort and Teams scan — launches with `--model` and, where its `effort` is set, `--effort` (`modelArgs`,
`src/agents/agentProtocol.ts`). An **empty** `effort` passes no `--effort` at all, so the CLI's own
default applies. It exists for a model that does not take the flag: such a launch fails at spawn, the
same as a worker profile with an effort its model refuses (`agentModels` leaves a profile's effort
optional for that reason, [runtime](runtime.md#model-assignment-by-rule)).

The supervisor's default effort stays `"medium"` although its model is the small one: the `haiku`
alias the CLI resolves today accepts `--effort`, and an omitted flag is not cheaper — the CLI's
default is the top of the effort ladder. An operator who pins a model that refuses the flag sets
`effort` to `""`.

## priorities

The `priorities.*` keys are specified with the turn they configure, in
[priorities](priorities.md#configuration).

## standup

The `standup.*` keys are specified with the turn they configure, in
[standup](standup.md#configuration).

## prAnswers

The `prAnswers.*` keys are specified with the rule they configure, in
[pull-request-answers](pull-request-answers.md#configuration).

## signals

The `signals.*` keys are specified with the turn they configure, in
[signals](signals.md#configuration). `signals.mcpConfig` moved to `sources.mcpConfig`. A source
question's reading turn runs on `signals.model` and `signals.effort` too, with its own prompt id,
`read-question` ([source-reads](source-reads.md#questions)).

## skillPlugin

| Key                       | Default | Meaning                                                                                                |
| ------------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `skillPlugin.name`        | `""`    | The Claude Code plugin the project's skills come from. Empty: none, and nothing is checked.            |
| `skillPlugin.marketplace` | `""`    | The marketplace it is installed from. Required when `name` is set.                                     |
| `skillPlugin.source`      | `""`    | What `claude plugin marketplace add` takes for that marketplace, so a refusal names the whole install. |

Deep-merged across layers, and belongs in the team's `lubbdubb.project.json`. Set, LubbDubb refuses
to start until the plugin is installed for the user it runs as
([project-knowledge](project-knowledge.md#a-skill-plugin)). Read at start-up only.

## scriptsDir

`scriptsDir`, default `.lubbdubb/scripts`, resolved against `repoRoot` as the other `.lubbdubb/`
roots are ([path resolution](#path-resolution-at-load)): where supervisors keep the scripts they write, local
to this checkout ([source-reads](source-reads.md#scripts)).

## sources

The `sources.*` keys — the MCP config naming the project's sources, and the tools on it a feature
or module supervisor may call — are specified in [feature-supervisor](feature-supervisor.md#configuration).
`sources.skill` (default `"lubbdubb-sources"`) names the project's sources skill and
`sources.folder` (default `".claude/skills/lubbdubb-sources"`) the repository folder holding
`sources.json` and the scripts it lists ([project-knowledge](project-knowledge.md#where-a-skill-lives)). The signals
turn uses the same file ([signals](signals.md#the-turn)).

## inbox

The `inbox.*` keys — the sorting turn's model and effort — are specified with the turn they
configure, in [inbox](inbox.md#sorting-a-drop).

## inboxTeams

The `inboxTeams.*` keys — the Teams MCP config file, its reading tools, the chats, how often, the
scan's model and effort — are specified with the scan they configure, in [inbox](inbox.md#teams).

## insights

The `insights.*` keys are specified with the page they configure, in
[insights](insights.md#configuration). `insights.bugLabels` (default `["bug"]`) and
`insights.techDebtLabels` (default `["tech-debt"]`) name the labels that make a goal a bug fix or tech
debt where its appraiser gave it no kind. `insights.labels` (default `{}`) adds a project's own reasons to a question's
list — `{"gap": [...], "send_back": [...], "review_comment": [...]}` — beyond the core list
([insights](insights.md#labels)).

## planning.fileBudget

The default is **8** changed files. A pull request has to be read and understood by a person, and
twenty files spread over different subjects is more than one sitting holds. The planner and every part
agent are told the number, so work arrives as more, smaller pull requests
([dispatch behaviour](#feature-policies)).

## The database

`dbPath` defaults to `.lubbdubb/lubbdubb-v2.sqlite`, never `.lubbdubb/lubbdubb.sqlite`, the file a
checkout of v1 on `main` uses. The harness adds tables and migrates on boot, so run against that file
it would leave a schema `main` might not read. A first boot on the default path with v1's file beside
it carries that file over ([§](#carried-over-on-first-boot)); with no v1 file, a new database starts
with no history and reads the tracker afresh.

An operator who sets `dbPath` or `LUBBDUBB_DB` explicitly gets what they set.

**v1 and v2 must not run at the same time against one tracker.** Both would act on the same watched
tickets. Nothing detects this.

## Migrating from v1

### Carried over on first boot

An operator who upgrades a checkout from v1 to v2 and starts it has nothing to do: v2 carries v1's
database over itself (`adoptV1Database`, `src/store/v1Database.ts`, called from `main.ts` before the
store opens, which decides all of the following itself). It copies only when all of these hold:

- `dbPath` is the default value. An operator who set another chose their own file, and copies by
  hand with `npm run migrate:v1`. The test is on the value, so one who sets the default path
  explicitly is treated as not having set it.
- No v2 database is there yet: not the file, its `-wal` or `-shm`, nor its `-files` folder of
  transcripts and briefs. One that is has its own history and is never replaced, whatever state
  v1's file is in; a `-files` folder left behind by a deleted copy counts, since a second copy would
  move v1's transcripts into it again and double them.
- v1's `.lubbdubb/lubbdubb.sqlite` exists.

The copy refuses exactly as `migrate:v1` does. A v1 file whose `-wal`, `-shm` or `-journal` is still
there means v1 is running or crashed, and a copy could miss its newest writes, so the boot **refuses
to start** and says why, rather than starting empty: an empty start would create the v2 file, and
every later boot would then skip the carry-over for good. Setting `dbPath` is the way to start
without v1's history. v1 running with none of those files open is not detected.

**The carry-over lasts until a boot finishes, not one boot.** A copy writes a marker beside the v2
file, `lubbdubb-v2.sqlite.from-v1`, holding v1's path. While it is there, every boot is a carry-over
boot, whether it copied or not: a boot that died after the copy (an extension failing to load, the
port taken) leaves the marker, and the next one carries on rather than reading the v2 file as a
history of its own. A carry-over boot:

- **starts paused**, as if `startPaused` were set (nothing is written to the file), so nothing is
  dispatched before the operator has settled the orphaned runs ([below](#migrating-from-v1));
- **clears the upgrade intent it copied from v1**. A v1 that last exited for a self-update left one
  saying so, and honouring it would restore the pause v1 had (unpausing) and restore v1's workers by
  itself — neither of which the operator asked v2 to do;
- **finishes the carry-over only after its boot cycle has run**, the last step of `main.ts`
  (`finishV1Carry`): v1's file is renamed to `lubbdubb.sqlite.migrated-<ISO time>.bak` beside it,
  then the marker is removed. A boot that fails before then leaves both. The marker goes once the
  boot cycle has run even when the rename does not happen: a v1 file whose `-wal`, `-shm` or
  `-journal` is there again means v1 was started after the copy, and renaming a live file would
  leave v1 writing into a backup due for deletion, so it is left in place and the boot records why;
  a rename that fails (a file locked on Windows) is recorded the same way. Either way the pause has
  done its job, and keeping the marker would pause every later boot.

Renaming rather than deleting is the week's grace: an operator who wants v1 back renames the backup
to `lubbdubb.sqlite` and checks out `main`. The pulse's `v1BackupRetention` desk
(`src/retention/v1BackupRetention.ts`, on a `DailySweep` like the other retention desks, so on the
boot cycle and then daily) deletes a backup file whose stamp is seven days old or more
(`pruneV1Backups`). It is built only on the default `dbPath`, the one case a backup is made in. The
time is in the name because the file's own mtime is v1's last write, not the handover. Once the backup
is gone, a checkout of `main` starts v1 on a new, empty database. To retry a carry-over from scratch,
delete the v2 file, its sidecars, its `-files` folder and the marker.

### By hand

An operator on a `dbPath` of their own who wants v2 to carry on with what v1 has in flight copies v1's database to that path
and starts v2 on the copy. `npm run migrate:v1` (`scripts/migrateFromV1.ts`, `--from` and `--to`
default to the two default paths) does the copy. It refuses when the source's `-wal` or `-shm` file
exists, which means v1 is still running or did not shut down cleanly and the copy could miss its
newest writes; when the target or its sidecars exist, since that is a v2 database with history of
its own; and when the two paths are one file.

v2 opens the copy as it opens any older database: the schema pass adds the supervisor, priorities, shelving, standup, signals, feature-supervisor, deploy-history and Insights (`agent_spans`, `send_backs`) and source-read tables, and no
boot pass rewrites a v1 row. The one exception is a table v2 retired, such as `ejections`
([overview](overview.md#removed)), which is dropped as on any database ([store](store.md#retiring-a-table)).
Transcripts and task briefs are written to files beside the copy and their rows dropped
([store](store.md#moving-an-older-database)): the text is unchanged, only where it is kept. The original is never opened by the copy, so until the
backup is pruned it is v1's file exactly as v1 left it. v1 also opens the copy after v2 has run (it ignores the tables it does not know, and creates a retired one again, empty),
and sees the runs v2 started as orphans, with no transcripts or briefs, since those are in v2's files.

What happens to the work, in the order an operator meets it:

- **Orphaned runs hold the pulse.** A worker v1's shutdown left `interrupted`, or a crash left
  `running`, is an orphan ([runtime](runtime.md#crash-recovery)): every cycle is held until the
  operator restores, requeues or removes each one. A held cycle builds no menus, so no supervisor is
  born or woken before then. A worker that ran under v1's stream runtime is restored with `--resume`
  of its own session in its own worktree. One that ran under the removed `raw` runtime has no session
  id and can only be requeued or removed. A requeued run is a manual job, which passes through
  ([moves](moves.md#pass-through)).
- **Supervisors are born as for any goal**, from the goal's first menu ([supervisor](supervisor.md#life)).
  A goal whose next step belongs to a running worker or the operator — a part in review, a close-out —
  gets one only when a move is offered. A goal merged under v1 gets no proof plan, since history does
  not open supervisors ([post-merge](post-merge.md#arrival)); v1's assessment of it stands.
- **The first wake carries the goal as it stands** — the plan and its parts' statuses, the pull
  requests, the live workers and what waits on the operator ([supervisor](supervisor.md#the-wake)) — and
  the menu holds the next step, not a restart, because the rules read the same rows v1 left.
- **Open asks carry over.** A plan approval v1 proposed stays pending, and its answer reaches the
  supervisor as `operator_answered` ([reaching-the-operator](reaching-the-operator.md#the-answer)). A worker's
  question reaches the worker: typed in once it is restored, or, answered while it is still an orphan,
  `queued_for_dispatch` and sent to it when it is restored ([runtime](runtime.md#the-three-verdicts)). Requeuing or
  removing the worker dismisses its question, and the fresh run may ask it again.
- **The pause is not inherited.** `startPaused` seeds it and nothing stores it. A carry-over boot starts
  paused ([§](#carried-over-on-first-boot)); a boot on a copy made by hand,
  and every later boot, starts unpaused unless the file says otherwise. Paused, supervisors still wake and pick, the picks wait, and
  resuming dispatches them. Without `startPaused` the boot cycle runs before anyone can press Pause;
  it dispatches only what passes through, and nothing a supervisor picks, since its first wake comes
  after that cycle.

## Old keys

There is no list of retired or removed keys. A key nothing reads is not warned about or refused: the
file boots and nothing reads it. So a key that moved, such as
`signals.mcpConfig` to `sources.mcpConfig`, is said where its new home is specified, and a file that
still sets the old one silently loses it.

The same goes for prompt ids: none is kept that nothing renders. An override file in
`promptTemplatesDir` named after a removed id refuses to start, naming the file; delete it.
