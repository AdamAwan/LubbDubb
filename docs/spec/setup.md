---
summary: 'Configuration health: the setup checks on the Needs you rail and their fixes, the two-question confirm sheet, the agent runtime check, and where the harness points a new operator at `/setup-lubbdubb`'
area: core
owns:
  - src/setup/**
  - src/server/routes/setup.ts
  - web/src/components/SetupPanel.tsx
  - src/agents/resolveCommand.ts
  - .claude/skills/setup-lubbdubb/**
---

# Setup

The harness boots and runs with **no configuration at all**: `loadConfig`'s defaults select the
built-in `fake` provider for both capabilities, and the shipped example runs real Claude Code agents
against it, so `npm start` in a fresh clone turns the whole loop against a world it invents. That is a
supported posture and one of the reasons the loop is easy to understand before it is pointed at
anything real.

It is also the state a new operator arrives in with nothing telling them so. Every panel on the
Overview is legitimately empty, the fleet is idle and correct, and none of that is distinguishable
from a harness that is broken. This document owns the surface that closes that gap, the check that
`claude` runs, and where the harness points a new operator at the setup skill.

## Invariants

- **A remote naming no provider this harness speaks resolves to `null`, never to `fake`.** `fake` invents a world, so an unreadable remote folded into it shows the operator a backlog that does not exist as theirs. → [§](#what-the-two-answers-derive) · `test/setup.test.ts`
- **A key the project layer already sets is absent from the resolution's `writes`.** Copied into the operator's file it freezes at today's value, and the team's next change never reaches them. → [§](#what-gets-written-and-what-does-not) · `test/setup.test.ts`
- **Every key Setup writes, and every `config` fix a check offers, is a config leaf path `POST /api/config` accepts.** A nested object typechecks and is refused at the preview, so the flow never completes against a real repository. → [§](#what-gets-written-and-what-does-not) · `test/setupWrites.test.ts`
- **There is no second writer: setup and every one-click fix go through `POST /api/config/preview` and `POST /api/config`.** A writer here is a second opinion about what a save means, and gets the hand-edited file wrong first. → [§](#the-write-path) · _no test_
- **The credential check asks every route a provider has, and an `ok` row names the route, never the variable.** A row the operator can watch being false spends the credibility every other check runs on. → [§](#the-credential-check-asks-both-routes) · `test/setup.test.ts`
- **A check the file has already answered is restated with its verdict kept, never suppressed.** The running process is still on what it booted with, and softening the verdict states something untrue about it. → [§](#a-fault-the-file-has-already-answered) · `test/setup.test.ts`
- **`credential` and `billing` are never in the settle map.** Both read the environment, and no config edit puts a variable into a running process, so a restatement promises a restart will fix what it will not. → [§](#a-fault-the-file-has-already-answered) · `test/setup.test.ts`
- **Verdicts are four-valued and `unknown` never folds into `bad`; an `unknown` check draws no row.** A credential that could not be asked is different news from one that answered no. → [§](#the-verdicts-are-four-valued) · `test/setup.test.ts`
- **A login nothing confirmed never reaches a one-click control.** With `userId` set pickup reads who added each watch tag, so a wrong guess is a fleet that picks nothing up and reports nothing wrong. → [§](#confidence-picks-the-control) · `test/setupWrites.test.ts`
- **A `shell` fix is copied and never executed.** A button that ran it would put arbitrary execution behind the most sensitive reading the cockpit draws. → [§](#the-fixes) · _no test_
- **`SetupProbes.agentVersion` returns one of four outcomes, never a flattened `null`.** → [§](#the-four-outcomes) · `test/setup.test.ts`
- **`RealSetupProbes.agentVersion` resolves `claudeCommand` through the launcher's own `resolveExecutable` before running it.** → [§](#resolving-the-way-the-launcher-does) · `test/setup.test.ts`
- **A bare command name not found on `PATH` offers the npm install; an absolute path that does not exist offers a config fix instead.** → [§](#wording-each-outcome) · `test/setup.test.ts`
- **A timeout is `warn`, with no fix offered.** → [§](#wording-each-outcome) · `test/setup.test.ts`
- **The skill is offered only from an install that carries it.** `setupSkillIn` (`src/setup/skill.ts`) answers null unless `.claude/skills/setup-lubbdubb/SKILL.md` is under the install root, so no surface names a skill that is not there to run. → [§](#where-it-runs) · `test/setupSkill.test.ts`
- **Boot names the skill only while there is no config file.** Once a file exists the line is gone; it is a first-run nudge, not a standing reminder. → [§](#at-boot) · `test/setupSkill.test.ts`
- **The `pointed` row opens the setup panel, the one place the link is drawn.** Its `sheet` fix routes the row to `openPanel('setup')`; every other setup check opens Config values. → [§](#in-the-setup-panel) · `test/setupSkill.test.ts`
- **The offer is a link, never a gate.** Neither surface blocks a start, a pulse or the two-question setup beside it. → [§](#in-the-setup-panel) · `test/setupSkill.test.ts`

## What it is, and what it deliberately is not

**A reading, not a wizard.** The config page already draws every configurable leaf
([configuration](configuration.md#fields)); what an operator lacks is not a form but the knowledge of which
of those keys stop the fleet, and whether each one actually works against the real world. So each
thing this asks about ends in a **check**, and every check is one of this repo's catalogued silent
failures — the ones where nothing errors, nothing goes red and the fleet simply does nothing.

**An offer, never a gate.** Nothing here blocks the cockpit, refuses a pulse or stands in front of a
harness that is already working. That line is why an incoherent-but-runnable configuration is a row
rather than a loader refusal: `ownWorkOnly` on with no `userId` is a real mistake and refusing to
boot over it would make the shipped mock unbootable.

**One place.** The checks are rows on the **Needs you** rail. There is no reading in the top bar, no
first-run card and no panel of its own beyond the confirm sheet: a count that opens a surface showing
none of the checks is worse than no count, and a remedy with no control attached is a scold.

## Two repositories

There are two, an operator can configure only one, and the one time they are the same directory is
the one time every surface here has to say which it means.

| Which                    | Where it comes from                                | What it is                                                                                                                                                                                |
| ------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The project**          | `config.repoRoot`                                  | What the fleet works on: worktrees are cut from it, `.lubbdubb/` lives in it, and the team's `lubbdubb.project.json` is read from it.                                                     |
| **LubbDubb's own build** | `installRoot()`, `src/selfUpdate/buildStanding.ts` | The directory the running build sits in, resolved from the running module and from **nothing an operator can configure**. What the Build reading watches ([self-update](self-update.md)). |

They coincide only when LubbDubb is dogfooding itself, which is how this repo is developed. But
`repoRoot` defaults to `process.cwd()`, so **on a default start the prefill always proposes the
harness's own directory** — right for a dogfooding deployment and wrong for every other one, and
indistinguishable from either side without asking. `repoRootIsSelf` is that question answered, on
both the reading and the resolution, and it is reported rather than refused: what it costs is not the
ability to proceed but the confidence to put that directory on a one-click button.

## The two questions

Everything else a checkout already knows. Asking somebody to retype what `git remote -v` prints is
asking them to be a worse copy of their own repository.

| Question        | Prefilled from          | What it is                                                                         |
| --------------- | ----------------------- | ---------------------------------------------------------------------------------- |
| **Your email**  | `git config user.email` | An _input_, never a key. It resolves to whatever the provider calls you.           |
| **The project** | `config.repoRoot`       | The repository the fleet works on — and the one answer everything is read through. |

The email is not stored. What is written is the login it resolves to, as `userId`
([configuration](configuration.md#userid)). Two providers answer differently, and the difference is real
rather than cosmetic: Azure DevOps identifies people by UPN, so the address **is** the identity;
GitHub identifies people by login, which nothing offline can derive from an address, so it is asked
of the credential.

The project is first because the team's `lubbdubb.project.json` is found _through_ it
([configuration](configuration.md#the-project-layer)). Naming the repository is therefore not one answer of
two — it is what turns the remaining questions into readings.

## What the two answers derive

`resolveFromRepo` (`src/setup/resolve.ts`) reads a repository and an email into everything they
imply. It writes nothing and holds no state, so the confirm sheet is free to re-run it on every
keystroke — which is what lets the whole flow be one screen.

| Derived          | From                                                                     |
| ---------------- | ------------------------------------------------------------------------ |
| provider         | the `origin` URL — both SSH and HTTPS forms of both providers            |
| target           | the same URL: `owner/repo`, or `organization/project/repository`         |
| `defaultBranch`  | `origin/HEAD` where the clone recorded one, the running config otherwise |
| `userId`         | the email, resolved against the credential                               |
| the team's layer | `lubbdubb.project.json` at the root of the named repository              |
| the watch tag    | the team's `labelPrefix` where it sets one, the default otherwise        |

**A remote naming no provider this harness speaks resolves to `null`, never to `fake`.** That is a
third answer and the distinction is the whole of it: `fake` invents a world, so an unreadable remote
folded into it would show the operator a backlog that does not exist and present it as theirs. A
self-hosted GitLab, an internal mirror and a bare path all say so out loud instead.

### What gets written, and what does not

The resolution's `writes` is a set of config keys, and a key the **project layer already sets is
absent from it on purpose**. Copying a team value into an operator's own file freezes it at today's,
and the next commit that changed it would not reach them — the absence is the feature, and it is the
same reasoning behind the config page's four source chips.

**Every key is a config _leaf_ path** — `integrations.issues`, never `integrations`. This is not a
style rule: `POST /api/config` validates each key against `CONFIG_FIELDS`, a registry of leaves, so a
nested object is refused at the **preview**, with the operator's entire answer one field name away
from working — and both sides typecheck, because the writes are a `Record<string, unknown>` and
the validator takes strings. `test/setupWrites.test.ts` holds the join rather than a literal — it is
a contract between two modules that neither of them states.

One key is a starting posture rather than a reading: Setup writes `maxConcurrentAgents: 1` where
`DEFAULTS` holds `3`. One agent on a first run is a deployment the operator can watch. The constant is left at three,
because that is the right cap for a harness somebody has decided to trust, and this surface's job is
the first hour rather than the steady state.

## The write path

**There is no second writer.** `writes` is handed to `POST /api/config/preview` and then to
`POST /api/config` exactly as a config-page edit is, so it walks the same refusal ladder, the same
surgical splice — which leaves an operator's comments, key order and blank lines alone
([configuration](configuration.md#writing-the-file)) — and the same `LiveConfig.apply`. A writer here would
be a second opinion about what a save means, and the first thing it would get wrong is the file
somebody is going to hand-edit tomorrow. The same is true of a one-click fix from the rail: it is the
same route, with the same ladder, for a smaller `set`.

It follows that this inherits the honest answer to "when does this take effect": `maxConcurrentAgents`
has an arm and applies now; everything else lands in the file and is reported as waiting for a restart
([configuration](configuration.md#liveness)).

## The checks

`buildSetupReading` (`src/setup/reading.ts`) answers the checks below. `fleet` appears only where a
deployment has selected the cross-fleet pool ([below](#a-fleet-with-no-name)), `prompt-tools` only
where it has prompt overrides ([below](#an-override-that-names-a-retired-tool)), `restart` only when
the file has moved ahead of the process ([below](#a-fault-the-file-has-already-answered)), and `clone`
wherever the pulse reads the project's object store
([git](git.md#the-clones-object-store)). They outlive the first three minutes on purpose. That is the argument for their being checks rather than wizard steps: `credential` is how an
operator finds out on a Tuesday that a token expired, and `eligibility` is how they find out that a
filter of their own is hiding every tagged item on the tracker.

| Check          | Bad when                                               | Why it is silent                                                                                                                                   |
| -------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pointed`      | both capabilities are still `fake`                     | the invented world reads exactly like a real one                                                                                                   |
| `credential`   | no route into the selected provider answers            | asked of **both** capabilities, since a deployment may read issues from one provider and PRs from another                                          |
| `identity`     | `userId` is unset                                      | tickets it files go unassigned and its branches are not named as yours ([configuration](configuration.md#userid))                                  |
| `fleet`        | the pool is selected and `fleetId` is unset            | the fleet publishes nothing and reads nobody, which is what a deployment that never opted in looks like ([pool](pool.md#a-fleet-with-no-name-yet)) |
| `eligibility`  | tagged work exists and none of it is yours             | the fleet is idle **and correct**, which is the hardest state to tell from broken                                                                  |
| `wiring`       | nothing tagged, and nothing ever picked up             | the same, on the one day an empty panel is unreadable because none has ever been full                                                              |
| `watch`        | `labelPrefix` is empty                                 | `warn` — the watch gate is off and every open item is worked; the fix restores `lubbdubb`. `unknown` until a cycle has read the world              |
| `agent`        | `claudeCommand` does not resolve, or `--version` fails | every dispatch fails at spawn ([below](#the-agent-runtime-check))                                                                                  |
| `billing`      | `ANTHROPIC_API_KEY` is in the environment              | agents inherit it and the CLI prefers a key with no prompt, so the whole fleet bills the API ([configuration](configuration.md#secrets))           |
| `prompt-tools` | a prompt override names a retired tool                 | the call is answered with a refusal, so nothing errors — every dispatch on that prompt spends a turn on nothing                                    |
| `restart`      | the file holds changes this process is not running     | `warn`, not `bad` — the harness works, it is just not working on what the operator last wrote                                                      |
| `clone`        | the project is a partial clone, or over its pack limit | `warn` — every git that touches an object it lacks fetches it on demand, and the clone grows a pack per fetch with nothing failing                 |

### The clone check reads the pulse, not a probe

`clone` is the one check with no probe behind it. The pack store is read by the pulse's `cloneUpkeep`
pass, and the reading is handed `CloneUpkeepDesk.standing()`, so `GET /api/setup` costs no git; before
the first pass it is `unknown` and draws no row. It is `ok` with the pack count and size in its detail,
and `warn` for two things: a **partial clone** (`.promisor` packs, with the filter named) — whose
`shell` fix is the conversion — unset `remote.origin.partialclonefilter`, set
`remote.origin.promisor false`, unset `extensions.partialclone`, then `fetch --refetch origin` and
`gc --prune=now`, so the refetched packs carry no `.promisor` marker and the check clears — copied and
never run, because it downloads the whole
history once and should be run with the fleet paused — and a clone **above the repack limit with no repack running** — the
harness owns that store's housekeeping, so a store over its own limit is a discrepancy between what it
does and what it should have done, naming whether the repack is waiting for an idle fleet, left it
over the limit, or failed and why. A clone that is merely large is not a fault, and gets no row
([below](#a-check-earns-a-row-for-a-discrepancy-never-a-quantity)).

### The credential check asks both routes

A provider is asked for **every way in it has**, not for its variable. Azure has two:
`resolveAzureAuth` (`src/integrations/azure/azureAuth.ts`) prefers `AZURE_DEVOPS_PAT` and
falls back to a token minted by the logged-in `az` CLI — so an operator who has run `az login` and
exported nothing reads the whole world, and a check that named only the variable would tell them, in a
`bad` row, that the provider could not be read at all. That is the worst thing this surface can do:
every other check here is believed because it reports something silent, and one that contradicts a
harness the operator can watch working spends the credibility all of them run on. GitHub has one
route, and is asked for one.

- **`SetupProbes.azSignedIn`** is the second route's reading, and it calls **`azCliAccessToken`** —
  the same function the Azure client authenticates with. A second spawn written to look equivalent
  is free to come apart from it; the token it returns is discarded in the frame that
  minted it and never travels.
- **The CLI is asked only when the variable is unset**, in `resolveAzureAuth`'s own order. A PAT
  wins anyway, so asking first would spend an `az` subprocess on every cockpit mount of a deployment
  that never uses it — and `GET /api/setup` runs on every mount.
- **An `ok` row names the route, never the variable.** "AZURE_DEVOPS_PAT — present" for a signed-in
  CLI is a sentence the operator can check and find false. `SetupResolution.credential.source` carries it to the
  confirm sheet for the same reason.
- **The remedy names both, and offers `az login`.** It is the shorter path and the one that needs no
  restart: auth is resolved per request, so a fresh sign-in is picked up on the next pulse, while a
  PAT reaches only the environment of a process that is already running — which is why the `why` on
  a `shell` fix is the route's own, deduped across an unmet pair rather than taken from the first.
- **`RealSetupProbes` caches a yes for five minutes and a no never.** A CLI session, unlike a token,
  expires under us, so a positive remembered forever would go on reporting a signed-out machine as
  fine; and "not signed in" is the reading this panel exists to have corrected, so it must be
  re-asked the moment the operator runs `az login`.

### A check earns a row for a discrepancy, never a quantity

"Nothing carries the watch tag" is the resting state of a healthy fleet that has cleared its backlog.
As one standing check it would be a permanent scold for doing nothing wrong, so it is two:

- **`eligibility`** is a discrepancy and keeps its row forever. Tagged work exists and none of it is
  eligible, because `ownWorkOnly` is on and none of it is yours — the tracker and the config disagree,
  the fleet sits still, and nothing anywhere says so. It **cannot** fire on an empty backlog: it needs
  tagged items to exist before it has anything to compare. Its fix is `ownWorkOnly: false`, which is
  also the escape hatch for a provider that cannot report label authorship at all
  ([issue-pickup](issue-pickup.md)) — the two are indistinguishable from here, and the same fix serves both.
- **`wiring`** is the first-hour question — _has this ever picked anything up_ — and is gated on
  `issue_runs` being empty, the durable record of every goal this harness has ever had a run at
  (`src/store/runs.ts`). One pickup and it is gone permanently, which is what makes it finite by
  construction rather than by a flag. A flag would be a second opinion about a thing the database
  already states, and the one that could disagree with reality is the one that would be wrong.

Every other check names a fault that clears when it is fixed, so none of them can settle into a nag.

### A fleet with no name

A missing `fleetId` is a row and not a **boot error**, and the argument is about who owns the key
rather than about how bad it is. `fleetId` names this fleet in the cross-fleet pool
([pool](pool.md#a-fleet-with-no-name-yet)), and it is required the moment
`integrations.pool` leaves `fake` — but the provider is selected in the team's **committed**
`lubbdubb.project.json` while the id is the operator's own, per machine. A boot error would refuse
every operator's next start the day the team commits the pool, over a key whose one editor is the
cockpit that would not open. A refusal that puts the only person who can answer in front of a terminal is this surface's
whole argument stated backwards.

- **The harness boots and the desk sits out.** No `PoolDesk` is wired while the id is empty, because
  the alternative — publishing under `fleets//` — is a document with no author in somebody else's
  repository. Nothing is published and nothing polled until the row is answered.
- **`bad`, not `warn`.** Everything else about the harness works, which is the shape of a gap; but the
  pool status is null in this state, and that is exactly what a deployment which never opted in looks
  like. This row is the only thing that tells the two apart.
- **A deployment on the `fake` pool draws no row**, not an `ok` one — the same rule the retired-tool
  check follows: no reading about a capability that is off.
- **The offer is the config page's own.** `userId@pool.project` comes from the `suggest` declaration
  in `CONFIG_FIELDS` rather than a second join written here, so the two surfaces cannot propose two
  addresses for the one field whose job is to be an address nobody else writes to. `assumed`, so it
  lands in a field before it lands in the file; and absent entirely where either part is missing,
  since `alice@` is not a suggestion but a half-typed one.

### An override that names a retired tool

Every name on `RETIRED_TOOL_NAMES` is read here. A name is matched as written in the template, except
where it is also an English word: `raise` counts only as `` `raise` ``, `raise(` or _call raise_, because an override
saying _raise it with the operator_ names no tool and a check that said it did would be a reading an
operator learns to ignore (`namesRetiredTool`, `src/mcp/names.ts`).

Unlike a `PromptId`, whose removal turns a deployment into a harness that will not boot and says so, a
**withdrawn tool name fails quietly**: an operator's override written before the withdrawal may still
name one, on exactly the deployments that customised most. This check turns "we cannot know who still
names these" into a reading an operator can act on. `RETIRED_TOOL_NAMES` is what keeps it answerable,
and what keeps the call itself answered with a refusal saying what replaced it, if anything did,
rather than lost as a protocol error ([tool-channel](tool-channel.md#retired-tools)).

- **`bad`.** An override naming one sends every agent it dispatches at a name that answers only with a
  refusal. The agent recovers — it is told what is left in its place, and the call is recorded — but a
  prompt of the operator's own is spending a turn on nothing, every dispatch.
- **Only the operator's overrides are read**, and a deployment with none draws **no check at all**
  rather than an `ok` row about a thing it does not do. The built-ins name none of these by
  construction — `test/mcpChannel.test.ts` holds that — so scanning them would be scanning the
  harness's own text for the harness's own mistake. Where there are overrides and none names one, the
  `ok` row is the reading having been taken, the same shape `credential` has when the variable is
  present.
- **The row names what an operator can act on**: the template, the tool it names, and that the name
  comes out of it — each tool's refusal says what replaced it. A count of offending overrides is a quantity with the whole remedy — which file,
  which word — missing from it. The list is capped for `restart`'s reason.
- **The fix is a `goto` to the config page's Prompts tab.** The override is a file in
  `promptTemplatesDir` rather than a config leaf, so there is no `set` the harness could apply; and a
  fix that landed the operator on the values page would be the failure this rail was rebuilt around —
  a row that opens the wrong screen is worse than no row.
- **The list is read from `src/mcp/names.ts`**, beside the names it classifies and beside the
  `--allowedTools` grants derived from the same list. A second copy would be free to disagree with
  what is actually answered, silently, and a name dropped from one could then vanish without ever
  reaching this row — which is why a name is never removed from `RETIRED_TOOL_NAMES`
  ([tool-channel](tool-channel.md#retired-tools)).

The check is **not** in the settle map below, for `credential`'s reason pointed at a different file:
no edit to `lubbdubb.config.json` rewrites a prompt override, so a restatement there would tell an
operator that bouncing the fleet will answer it.

### A fault the file has already answered

Most keys are restart-only — a key is live only if `src/config/configApply.ts` holds an arm for it
([configuration](configuration.md#liveness)) — and `integrations` and `userId` are two of the ones that are
not. So an operator can write both, watch nothing happen, and open this reading to be told to point
the harness at a project they have already pointed it at. Every surface involved tells the truth: the
reading is built from the **running** config, and the running config really is the shipped mock.
Without more, the only thing saying a restart is owed is the config page's pending card, which is a
page you have to already suspect something to open.

So the reading takes `LiveConfig.pending()` as an argument, and a check the file has already answered
is **restated, never suppressed**:

- **The verdict is kept.** A `bad` that a restart would clear is still `bad` now — the fleet is on the
  fake provider until the process comes back, inventing a backlog that reads exactly like a real one.
  Softening it for a fix that has not taken effect would state something untrue about what is running.
- **The words and the offer change.** The detail names the value the file holds
  (`integrations.issues = "github"`), the remedy says the process is still running what it booted
  with, and the fix becomes a `goto` to the config page — where the pending card and its
  `Apply and restart` button already are. Leaving the old fix would offer to write a value the file is
  already holding, or re-ask a question it has answered.

A check's settle set is **the keys the check itself reads**, and nothing that merely rides along in
the same save. The confirm sheet writes `repoRoot`, `defaultBranch` and the provider target alongside
`integrations`, and hanging those off `pointed` would have a pending `defaultBranch` announce that
`pointed` had been answered — a sentence about a key that check never looked at. They land in
`restart` instead, which claims nothing about what they fix.

`eligibility` settles on `ownWorkOnly`, `watch` on `labelPrefix` and `agent` on `claudeCommand`.
`fleet` is in it, on `fleetId` alone. The key has no arm in `src/config/configApply.ts`, so writing it leaves
the pool desk sitting out until a restart — the row is restated with that in its words rather than
disappearing the moment the file holds a value the process is not running on
([pool](pool.md#a-fleet-with-no-name-yet)).

`credential` and `billing` are **not** in the map and must not be. Both read the environment, and no
edit to `lubbdubb.config.json` puts a variable into a running process: a restatement there would tell
an operator that bouncing the fleet will fix their expired token, and leave the fault in place
afterwards.

What no check spoke for becomes the `restart` row, computed from what was actually restated rather
than from the map — otherwise a pending `userId` on a harness whose `identity` check is already `ok`
falls between the two and reaches no surface at all.

### The verdicts are four-valued

`ok`, `warn`, `bad`, and **`unknown`** — and a reader must not fold the last into `bad`. A credential
that could not be asked and a credential that answered no are different news, and only the second is
about the operator's configuration. This is the same discipline as the three-valued reach verdict in
[environments](environments.md#the-three-verdicts), for the same reason: a surface that states the wrong one
says something untrue in the operator's own words.

**An `unknown` check draws no row**, and that is not the fold: it is the check saying it could not
ask, and a row would state a fault nothing has evidence for. `KIND_FOR_VERDICT`
(`src/asks/inboxAsks.ts`) is total over the verdict, so a fifth one fails the typecheck rather than
silently drawing as a fault. The queue is the server's, read off the last reading `GET /api/setup` took,
and an `ok` or `unknown` check is shipped as a row that is not _standing_ — drawn only while the
browser that applied its fix shows the undo ([cockpit](cockpit.md#one-list-for-the-cockpit-and-for-claude-code)).

### Nothing is persisted about it

Everything is read off the running config, the world baseline the pulse already persisted, and the
probes. There is no "has this operator onboarded" flag, because a flag is a second opinion about a
thing the config already states — and the one that could disagree with reality is the one that would
be wrong on the day somebody edits the file by hand.

## The fixes

A check's `remedy` is prose, and prose is a remedy the operator retypes somewhere else. Every check
here names something already silent, so the gap between reading the sentence and acting on it is
where the surface is lost. A check therefore also carries a `fix`, and which of the three
kinds it gets is the whole of what the harness is honestly able to do about it.

| Kind     | What it does                                                                                | Why                                                                                    |
| -------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `config` | Writes config leaves through `POST /api/config`.                                            | The fix _is_ configuration, so the harness applies it — through the one writer.        |
| `goto`   | Opens the surface where the decision is made (Config at a group or at Prompts, or Tickets). | Which ticket to tag, and what an override should say, are decisions only a person has. |
| `sheet`  | Opens the confirm sheet.                                                                    | What a repository implies is a table and a file, not a value on a button.              |
| `shell`  | Copies a command. **Never runs it.**                                                        | Below.                                                                                 |

**A `shell` fix is copied and never executed.** These are exactly the credential and billing checks —
`export GITHUB_TOKEN=…`, `unset ANTHROPIC_API_KEY`, installing the agent binary — and a button that
ran a shell string on the operator's behalf would put arbitrary execution behind the most sensitive
reading the cockpit draws. It is also not merely a policy: nothing in this process can change the
environment of a process that is already running, which is the same fact that keeps every secret out
of the config file ([configuration](configuration.md#secrets)). The fix says so, in the operator's terms,
rather than leaving the absence of a button to be read as an oversight.

### Confidence picks the control

`SetupIdentity.confidence` is three-valued and it decides what the rail draws, which is the answer to
"what if the suggestion is wrong":

| Confidence  | Control                                            | When                                                  |
| ----------- | -------------------------------------------------- | ----------------------------------------------------- |
| `confirmed` | A one-click button naming the value.               | The credential answered with this login.              |
| `assumed`   | The value in an **editable field**, then a button. | Derived with nothing corroborating it — an Azure UPN. |
| `unknown`   | No value at all; the fix degrades to `goto`.       | No credential, no provider, nothing to ask.           |

`userId` is why this matters rather than being tidy. With it set, pickup reads _who added_ each watch
tag, so a wrong login is a fleet that picks nothing up and reports nothing wrong — and the local part
of an email address is a plausible GitHub login, right often enough to be dangerous. The values that
could be wrong never get the confident control.

### Applying a fix

An applied fix **settles rather than vanishing**. The reading re-fetches on `config:changed`, so
without this the row a fix was applied from disappears under the click that applied it — and a write
nobody saw is a write nobody can check. The row goes green for the rest of the session, names the key,
the value and the file, and offers **Undo** and **Dismiss**.

Undo needs no new machinery: `POST /api/config` takes `clear` as well as `set`, so the previous value
is put back — or the key is cleared when the operator's own file never set it, read off
`RunningConfigEntry.isDefault`. Restoring a default by _writing_ it would leave the operator's file
asserting a value they never chose, which the config page's whole source-chip design exists to keep
apart.

## The probes

Everything slow or ambient is behind `SetupProbes` (`src/setup/probes.ts`): the git shell-outs, the
agent binary's version, `process.env`, the install root, and the provider call that resolves a login.
It is a seam for the reason every provider API is one — a probe that reached a real git, a real PATH
or a real network would answer differently on every developer's machine and in CI.

`env()` reads at the moment it is asked rather than snapshotting, because a credential exported after
boot is exactly the case the `credential` check exists for.

`azSignedIn()` sits between the two: a subprocess rather than a request, but one asked on every
mount of an Azure deployment with no PAT, so a yes is remembered for a short window and a no is not
([above](#the-credential-check-asks-both-routes)).

`viewerLogin()` is the opposite, and the one probe that costs a rate-limited request rather than a
subprocess. It is also the one asked most often: `GET /api/setup` runs on every cockpit mount and
every config apply, and `POST /api/setup/resolve` sits debounced behind the panel's two fields — so
unremembered, each would be a fresh client and a fresh `GET /user` for an answer that is fixed for a
token's lifetime.
`RealSetupProbes` remembers it, keyed by credential _and_ target. Only an answer is remembered: "the
credential did not answer" is the reading this panel exists to correct, so it is re-asked the moment
the operator exports a token and the page re-reads. → [integrations](integrations.md#rate-limits)

## The agent runtime check

`claude --version` can fail in four ways that need different fixes: a cold start that is merely slow,
a non-zero exit, a missing absolute path, and a bare name off `PATH`. The probe resolves
`claudeCommand` through `resolveExecutable` (`src/agents/resolveCommand.ts`), the resolver a real
dispatch uses, so the two cannot disagree. It is the `agent` row of [the checks](#the-checks), read
through `SetupProbes.agentVersion` ([the probes](#the-probes)).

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

A command with a separator in it is checked and returned as-is. A bare one is walked against `PATH`.
On POSIX each directory is tried for the name itself. On Windows it is tried for the name plus each
`PATHEXT` extension and **never for the bare name**, unless that already carries an extension of any
kind — Windows finds `claude.exe` from `claude` only that way, and an explicit `C:\tools\claude.exe` is
still found under a `PATHEXT` that leaves `.EXE` out.

**An extensionless file is never a Windows answer.** `X_OK` means nothing there, so any file that
exists passes the check — and an npm global install puts a POSIX sh shim called `claude` beside
`claude.cmd` in the same directory. Tried first, it won: the harness resolved it, `spawn` could not
execute it, and the child failed `ENOENT` after `spawn` had returned — the asynchronous failure
resolving up front exists to prevent.

**An npm `.cmd` shim is followed to the `.exe` it launches.** Node refuses to spawn a `.cmd` or `.bat`
without a shell, so the npm install's `claude.cmd` is no more launchable by the stream runtime than its
sh sibling. When a resolved `.cmd`/`.bat` launches an existing `"%dp0%\….exe" %*` (or the older `"%~dp0\….exe" %*`), that exe is the
answer (not the `IF EXIST "%dp0%\node.exe"` probe a node-script shim carries), which makes a default
`claudeCommand` of `claude` work on an npm install with no config. A batch file naming no exe is
returned as found: `spawn` then throws `EINVAL` synchronously, which `AgentManager`'s start-failure
path already reports ([runtime](runtime.md#spawn)).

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
itself points a new operator at it. Neither changes a check.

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

### In the setup panel

The setup reading carries `setupSkill`, `{ folder, prompt }` or null, beside `prefill`. The
**Point it at a project** panel (`SetupPanel`, the console panel `setup`), which the `pointed` row
opens ([below](#in-the-cockpit)) — `configDestination` (`web/src/console/askRows.ts`) sends a
check whose fix is a `sheet` there rather than to Config values — draws it
above its two questions as a **Set it up with Claude Code** link: a deep link into the operator's
own Claude Code at that folder, with the prompt ready to send. The two questions stay; the link is
for an operator who would rather be walked through it.

## In the cockpit

**The rows** are on the Needs you rail, merged with everything else waiting on the operator
([cockpit](cockpit.md)).

- **Two kinds**, `config` (red) and `config_gap` (amber), rather than one kind with a per-row tone:
  `KIND_TONE` is total over `NeedKind`, which is what makes a new kind fail the typecheck instead of
  rendering untinted — and "your token expired" and "a gate is off" are not the same news.
- **Always `yours`, never `blocking`.** Tempting for a missing credential, since with one the fleet
  reads nothing at all — but the group is strictly about a **held slot**, and nothing here is parked
  on a worktree. Widening it for how much is stopped would cost the group the only thing it means.
- **No age.** The reading is fetched, not stamped: there is no instant at which a credential started
  being missing, and `raisedAt: ''` already draws nothing.
- **The row body opens the key on the config page**, and the fix sits in a strip beneath it. A control
  may not nest inside a control — one click cannot have two destinations — and the fix is a shortcut
  past the config page, never the only road to it.

**The confirm sheet** (`web/src/components/SetupPanel.tsx`) is the one screen left, reached from the
`pointed` row. It is one screen because the two answers are ones the machine already has: they are
prefilled, the derivation sits under them and re-reads on every
edit, so correcting the email is a keystroke rather than a Back button. It is a modal and **not** on
`Place`, against the usual rule ([cockpit](cockpit.md#the-address-bar)): restoring it on a reload would
restore a review of answers the reload has already dropped. Same exception `ReviewWrite` takes on the
config page, for the same reason.

The reading is **fetched, not polled** — on open, and on the `config:changed` event the watcher and
every save already broadcast. It shells out to git and to the agent binary, which is not a thing to do
on a heartbeat, and `/api/state` is the wrong home for a reading whose subject is the configuration
that snapshot is built from.

## Routes

Two, and **neither writes anything** — see [http-api](http-api.md).

| Route                     | What                                                           |
| ------------------------- | -------------------------------------------------------------- |
| `GET /api/setup`          | the reading: the checks with their fixes, and the two prefills |
| `POST /api/setup/resolve` | the two answers read into everything they imply                |

The second is a `POST` for a read because the answers are a body rather than a path, and because it
resolves a directory the caller names and can reach the provider — which is worth a rate limit that a
`GET` would invite caching around.
