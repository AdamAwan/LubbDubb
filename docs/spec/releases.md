---
summary: 'Every deploy kept, its release name, and work items tagged with it'
area: integrations
owns:
  - src/store/environments.ts
  - src/store/schema/environments.ts
  - src/environments/stuck.ts
  - src/dispatcher/rules/workItemRelease.ts
---

# Releases

A team that releases by hand — merge every approved change to a development branch, then promote that
branch to live through a pipeline — names its releases, and the name is what people say: _277.2_,
the second week of sprint 277. A hotfix during the week goes out from the same branch and keeps the
name. LubbDubb already knows **which commit** an environment runs and **which goals** have reached it
([v1 24](../v1/24-environments.md)); this document adds **which release** that was, keeps every
deploy rather than the latest two, and tags each work item with the release it shipped in.

It extends v1's [The head](../v1/24-environments.md#the-head), its [`arrival`](../v1/24-environments.md#what-an-arrival-means)
keys, and the `deployedCommits` slot of [v1 42](../v1/42-extensions.md#the-slots). It replaces one
sentence of v1 24's [`workItemState`](../v1/24-environments.md#workitemstate): _"A label is still
**not** written"_. Where `arrival.tagRelease` is set, one is. It also replaces v1 24's
["When a held goal is going nowhere"](../v1/24-environments.md#when-a-held-goal-is-going-nowhere),
whose stuck check measured from `observed_at`: see [A reading's status-since](#a-readings-status-since).

## Invariants

- **Every head the harness reads is a deploy row, and the same head again adds none.** The first head ever read is a row with no deploy time, and a row keeps the release name it was first given. → [§](#the-deploy-history) · `test/environmentReleases.test.ts`
- **A release name comes only from the project's extension**, as an optional `release` beside `deployedCommits`' `commits`; an `at` command names none, and `arrival.tagRelease` without `atExtension` is refused at load. → [§](#naming-the-release) · `test/environmentReleases.test.ts`
- **A tag rides the announce pass's freshness guard and stamp**, so switching it on tags the next goal to arrive, never every goal the deployment has shipped. → [§](#tagging-a-work-item) · `test/environmentReleases.test.ts`
- **A tag that does not land is recorded on the error log and holds nothing back**: the comment, the state move and the stamp go ahead. → [§](#tagging-a-work-item) · `test/environmentReleases.test.ts`
- **An environment without `tagRelease` writes no label**, as before. → [§](#tagging-a-work-item) · `test/environments.test.ts`
- **A reach row's `status_since` is carried across a re-probe that repeats the same status, and reset by any change, including a bounce through `unknown`.** The stuck-goal check measures from it; `due()` and the arrival freshness guard are untouched and keep reading `observed_at`. → [§](#a-readings-status-since) · `test/environments.test.ts`

## A reading's status-since

`environment_reach` carries two timestamps, not one. `observed_at` is "last probed" — what
`EnvironmentDesk.due()` and the arrival freshness guard need, and both keep reading it unchanged.
`status_since` is "when the current status began" — what the stuck-goal check
(`stuckGoals`, `src/environments/stuck.ts`) needs, and what it reads instead of `observed_at` now.

Before this, the two were conflated: `recordEnvironmentReach` was a bare `INSERT OR REPLACE` that
stamped `observed_at` to now on every probe regardless of whether the status changed, and
`stuckGoals` read that same field as "how long has this been true." Because `due()` re-probes any
non-`reached` landing every interval, an `absent` reading's `observed_at` could never fall more than
about one interval behind, so the stuck check's six-interval floor was never crossed by a real probe
cycle — a goal held behind a gate whose merge never actually reached the environment went
unreported for as long as the harness kept probing.

`EnvironmentStore.recordEnvironmentReach` is now an upsert keyed on `environment_reach`'s
`(sha, environment)` primary key:

- **A write that repeats the row's last status carries `status_since` forward**, falling back to
  `observed_at` where the row predates this column (see below) — a probe confirming the same answer
  again does not reset the clock.
- **A write whose status differs from the row's last — including a transition to or from
  `unknown` — resets `status_since` to that write's `observed_at`.** A flapping reading (absent →
  unknown → absent) never accumulates stuck time from before the flap; see "What this does not cover"
  below for the one case this leaves open.
- `observed_at` is stamped to now on every write, exactly as before.

`status_since` is `TEXT`, nullable, added via `ENVIRONMENT_COLUMNS` (`src/store/environments.ts`).
There is no boot backfill: a row written before this column existed reads `status_since` as
`observed_at` (`listEnvironmentReach`'s `r.status_since ?? r.observed_at`), which is the honest value
for a status nobody tracked separately before now — not a wrong answer that needs correcting, so
nothing rewrites it. The one cost is self-resolving: a landing that was already silently stuck before
this ships reads as freshly-absent on upgrade, and needs another six probe intervals before it is
reported again.

What this does not cover: `stuckGoals` resets the clock on _any_ change through `unknown`, on the
view that a reading nobody could get an answer for should not quietly keep counting as the same
absence. The consequence is that a reading stuck except for one inconclusive probe never gets
reported, because that one `unknown` resets it. If that turns out to matter, `unknown` should be
ignored for clock purposes instead of treated as a change — not decided here.

## The deploy history

`environment_heads` holds an environment's latest head and the one before it, which is all "since the
deploy" needs and nothing more: every deploy overwrites it. `environment_deploys` keeps them all. The
environment desk writes it on every probe that answers, in the same transaction as the head
(`EnvironmentStore.recordEnvironmentHead`, `src/store/environments.ts`):

- **A head unlike the latest row's is a new row**: the commits (joined by a space, the several-services
  rule of the head), the release name if the probe gave one, when the harness first read it, and
  `deployed_at`.
- **`deployed_at` is set only when the head moved** from the one `environment_heads` held. The first
  head ever read is no deploy, for the head's own reason — the harness cannot say when that build
  arrived. That also covers a harness that held a head before this table existed: its current head
  is not counted as a deploy on the first pulse after the upgrade.
- **The same head again adds no row.** If it now carries a release name the row was written without,
  the name is filled in. A row already named keeps its name: a probe that names nothing never unnames
  it, and the same build promoted again under a later name does not rename the release it first went
  out in.
- A probe that could not answer writes nothing.
- **A head is only recorded when it is read.** An environment is probed while it has landings pending,
  and on `environmentProbeIntervalMs` whatever is pending where it declares `errors` or
  `arrival.tagRelease` — the two readers that need its head over time. Anywhere else, two deploys in a
  quiet spell are one row, and `deployed_at` is when the harness noticed, as for the head.

A **release** is therefore a name with one or more deploys under it: `277.2` and each hotfix sent
from `live/277.2` after it. A deploy with no name is still a deploy, kept by its commit.

`EnvironmentStore.deployAt(environment, at)` answers which deploy an environment was on at a moment:
the latest row first read no later than it.

## Naming the release

The name is project knowledge — a branch, a pipeline run's name, a version file — and has no generic
form, so it comes from the project's extension, the place a project already answers "which commit is
this environment at" ([v1 24](../v1/24-environments.md#from-the-projects-extension)).

`deployedCommits` may answer `{ commits, release }`. `release` is optional and, where given, becomes a
tracker label, so it must be one a tracker takes as it is: one line, no surrounding spaces, no `;` or
`,` (Azure DevOps splits tags on them), at most 50 characters (GitHub's label limit). The slot's
`check` refuses anything else and the reading is then not an answer, as any wrong-shaped answer is —
refused rather than trimmed, because the extension's author should see the name they actually sent. The extension decides what the name is: for a team that
releases from `live/277.2`, reading the pipeline run's source branch and answering `277.2`.

Adding `release` does **not** bump `EXTENSION_API_VERSION`. An existing extension never sends it, and
nothing it sends is read differently; the bump would refuse every working extension at boot for
nothing — the reason v1 42 gives for `progress`.

An `at` command's output is commits and nothing else, and stays so: its contract is whitespace-split
tokens, and a token that meant "release" would be read as a commit by every deployment whose command
already prints one. A command-probed environment's deploys are kept, unnamed.

## Tagging a work item

```jsonc
{ "name": "live", "atExtension": true, "arrival": { "tagRelease": true } }
```

When a goal arrives in an environment with `arrival.tagRelease`, its work item is given a label — a
tag, on Azure DevOps — whose text is the name of the release the environment was on at the arrival
(`deployAt(environment, arrivedAt)`). A tracker can then list a release's work by its tag. A hotfix
arrival takes the name it went out under, which is the release's.

- **`tagRelease` is something an arrival does**, so an `arrival` declaring only it is valid.
- **It needs `atExtension: true`** and is refused at load without it: with an `at` command no release
  is ever named, and every arrival would be tagged with nothing, silently.
- **The announce pass decides when**, on the same freshness guard and group rule as the comment
  ([v1 24](../v1/24-environments.md#announcing-an-arrival)): an arrival the harness did not watch
  happen is stamped without a tag. A group's members agree on `arrival`, so a group tags once, from
  the member that completed it, with that member's release.
- **A deploy with no name tags nothing**, and the arrival is announced as usual.
- **The tag is best-effort, and asked once.** A refused or failed tag — a tracker that cannot label, a
  label it will not take — is recorded on the error log, and the comment, the state move and the stamp
  go ahead. Holding the arrival for it would hold those too, and the freshness guard would then stamp
  the arrival with nothing said once the window passed: one broken label would cost a ticket the
  announcement it had before `tagRelease` was switched on.
- A closed work item is still tagged: a label does not reopen it, unlike a state move.
