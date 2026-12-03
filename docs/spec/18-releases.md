# 18 — Releases

A team that releases by hand — merge every approved change to a development branch, then promote that
branch to live through a pipeline — names its releases, and the name is what people say: _277.2_,
the second week of sprint 277. A hotfix during the week goes out from the same branch and keeps the
name. LubbDubb already knows **which commit** an environment runs and **which goals** have reached it
([v1 24](../v1/24-environments.md)); this document adds **which release** that was, keeps every
deploy rather than the latest two, and tags each work item with the release it shipped in.

It extends v1's [The head](../v1/24-environments.md#the-head), its [`arrival`](../v1/24-environments.md#what-an-arrival-means)
keys, and the `deployedCommits` slot of [v1 42](../v1/42-extensions.md#the-slots). It replaces one
sentence of v1 24's [`workItemState`](../v1/24-environments.md#workitemstate): _"A label is still
**not** written"_. Where `arrival.tagRelease` is set, one is.

## Invariants

- **Every head an environment moves to is a deploy row, and the same head again adds none.** The first head ever read is a row with no deploy time. → [§](#the-deploy-history) · `test/environmentReleases.test.ts`
- **A release name comes only from the project's extension**, as an optional `release` beside `deployedCommits`' `commits`; an `at` command names none, and `arrival.tagRelease` without `atExtension` is refused at load. → [§](#naming-the-release) · `test/environmentReleases.test.ts`
- **A tag rides the announce pass's freshness guard and stamp**, so switching it on tags the next goal to arrive, never every goal the deployment has shipped. → [§](#tagging-a-work-item) · `test/environmentReleases.test.ts`
- **A failed tag leaves the arrival unstamped and posts no comment**, so the next pulse tries again rather than the ticket carrying a comment without its tag. → [§](#tagging-a-work-item) · `test/environmentReleases.test.ts`
- **An environment without `tagRelease` writes no label**, as before. → [§](#tagging-a-work-item) · `test/environments.test.ts`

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
  the name is filled in; a probe that names nothing never unnames a row.
- A probe that could not answer writes nothing.

A **release** is therefore a name with one or more deploys under it: `277.2` and each hotfix sent
from `live/277.2` after it. A deploy with no name is still a deploy, kept by its commit.

`EnvironmentStore.deployAt(environment, at)` answers which deploy an environment was on at a moment:
the latest row first read no later than it.

## Naming the release

The name is project knowledge — a branch, a pipeline run's name, a version file — and has no generic
form, so it comes from the project's extension, the place a project already answers "which commit is
this environment at" ([v1 24](../v1/24-environments.md#from-the-projects-extension)).

`deployedCommits` may answer `{ commits, release }`. `release` is optional and, where given, a
non-blank one-line string; the slot's `check` refuses anything else and the reading is then not an
answer, as any wrong-shaped answer is. The extension decides what the name is: for a team that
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
- **The tag is written first**, before the comment and the state move. Setting a label is idempotent
  and a comment is not, so a refused or failed tag — recorded on the error log — leaves the arrival
  unstamped with nothing said on the ticket, and the next pulse tries the whole arrival again.
- A closed work item is still tagged: a label does not reopen it, unlike a state move.
