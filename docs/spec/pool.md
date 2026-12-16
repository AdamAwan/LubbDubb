---
summary: 'The cross-fleet pool: each fleet publishes a daily digest of its spend, returns, throughput and adopted repo lessons to a shared repository, one writer per address, and mirrors the others.'
area: integrations
owns:
  - src/pool/**
  - src/integrations/pool/**
  - src/integrations/fake/fakePool.ts
  - src/types/pool.ts
  - src/store/pool.ts
  - src/store/schema/pool.ts
  - src/server/routes/pool.ts
---

# The cross-fleet pool

Every deployment measures itself in isolation. What one fleet cost, where it spent it and what coming
back to a pull request took is a reading each operator has of their own laptop, and of nothing else —
so a person deciding whether this is working reads one machine's number with nothing to read it
against.

This is the distance above one fleet. It carries a **daily digest** of what a fleet spent and what its
returns to pull requests cost, so a person can read where the money goes across a company rather than
across a laptop — and, beside it, the [repo lessons](repo-lessons.md) each fleet's repository
adopted, as counts and a link ([the lessons section](#the-lessons-section)).

**It is a distribution problem and not a measurement one.** `src/insights/issueSpend.ts` already prices a goal;
the `remedies` records already say why the fleet came back and what it cost ([observability](observability.md#the-remedies-record)); `src/insights/spendInsights.ts`
already partitions spend by phase. Nothing here measures anything new. It moves what exists.

**The reader is Insights' pool view** (`buildPoolInsights`, `src/pool/poolInsights.ts`): every section of
that page answered from every counted fleet, with this fleet's own figure beside each pool figure
([insights](insights.md#across-the-pool), [in the cockpit](#in-the-cockpit)).

> **Not yet built:** a reader of `byCheck`, the trend sections or the lessons. Where this document says
> what one does — `byCheck` read per project, the trend arithmetic, the lessons' ranking and
> company-wide mark — it states what that reader must do when one is built.

## Invariants

- **A fleet writes only its own address, and a document whose body `fleetId` does not match its address is discarded.** Publishing under another fleet's name is the one thing that can break one writer per namespace. → [§](#the-envelope) · `test/crossFleetPool.test.ts`
- **The schema version is on the envelope, so a document from a newer harness is skipped per document, never per fetch.** A version inside the body lets one early adopter empty the pool for everybody. → [§](#the-envelope) · `test/crossFleetPool.test.ts`
- **The `git` transport's clone is the root's own repository, checked by `--show-toplevel` against the root, never by an enclosing `--git-dir`.** Otherwise the pool document is committed into the operator's own checkout, under their name, on a schedule. → [§](#the-clone-and-its-root) · `test/crossFleetPool.test.ts`
- **The write set is exactly `<path>/fleets/<fleetId>/`, staged by name, and a rejected push is pulled and retried, never forced.** In a shared wiki a broad stage commits other people's files and `--force` destroys their work. → [§](#living-in-somebody-elses-repository) · _no test_
- **A kind that leaves the union leaves `fetch` in the same change, and a fleet's publish removes every tracked file under its own `fleets/<fleetId>/` that it did not just write.** A stale kind still fetched records a parse error every pulse for as long as the file exists, and only the fleet that wrote a file may delete it. → [§](#what-a-retired-kind-leaves-behind) · `test/crossFleetPool.test.ts`
- **A document on an older schema is recorded as `behind`, its fleet's mirrored rows are dropped, and it is counted nowhere.** Read as current, a missing section reads as a fleet that had none of it. → [§](#the-envelope) · `test/crossFleetPool.test.ts`
- **The week snapshot carries closed keys and numbers only, rebuilt field by field on parse.** It is the one section a pool reader takes whole, so prose in it would cross the pool unread. → [§](#the-week) · `test/poolInsights.test.ts`
- **`PoolDesk` lands its own fleet's document as a reading only, never as digest rows or a digest stamp.** Mirrored, it folds this fleet's own numbers into the aggregate as another fleet's and looks exactly like the pool working. → [§](#a-mirrored-fleet-expires-after-a-week) · `test/poolExpiry.test.ts`
- **The digest buckets by UTC day and marks the current day partial, for a reader to count in totals and never in averages.** Local midnights split one afternoon across two days, and an unfinished day drags every average down. → [§](#the-period-is-a-utc-day) · `test/crossFleetPool.test.ts`
- **Only the throughput measures a fleet declared as its own are mirrored, and the cut is at the mirror.** An unnarrowed slice is the repository's, and four fleets on one project would sum the same merges four times. → [§](#only-a-slice-a-fleet-had-to-itself-may-cross) · `test/poolThroughputSection.test.ts`
- **With the pool selected and no `fleetId`, no `PoolDesk` is wired and nothing is published or polled.** A `?? ''` publishes under `fleets//`, a document with no author in somebody else's repository. → [§](#a-fleet-with-no-name-yet) · `test/crossFleetPool.test.ts`
- **A failed fetch leaves the last-known-good mirror in place; an unreachable pool is never folded into nobody having published.** Read as absence, an outage says that nobody else knows anything. → [§](#when-the-pool-is-unreachable) · `test/crossFleetPool.test.ts`
- **A lesson row carries closed vocabularies, counts, a merge time and a pull request's URL — never a title, free text or a `where`; a parsed row is rebuilt field by field, and one whose URL cannot be resolved is never published.** A title is prose crossing the pool, and a `where` is a check name, which does not cross projects. → [§](#the-lessons-section) · `test/poolLessonsSection.test.ts`
- **Mirrored lessons are replaced and expired with their fleet's digest, never taken from this fleet's own document, and read one per pull request URL; a cause is a company-wide candidate at three distinct projects, this fleet's own included.** Two fleets on one repository publish one lesson, and summed twice it reads as a second project. → [§](#the-lessons-section) · `test/poolLessonsSection.test.ts`

## What it is not

**Not a central mirror of anybody's store.** The volume is wrong, the data-classification surface is
wrong, and — the objection that actually decides it — a mirror makes the pool authoritative rather than
derived. The moment the pool is the source of truth, an offline laptop is a fleet that has lost its
own record. Every fleet's SQLite stays the truth about that fleet, and everything published is
re-derivable from it.

**Not a shared page that tooling edits.** That is the failure mode this design exists to avoid: N
writers fighting over one text blob, with merge conflicts as the steady state. Here no two fleets ever
write one address, so a conflict is not a thing that can happen — see [One writer per
namespace](#one-writer-per-namespace).

**Not authoritative about anything.** Nothing arriving from the pool is dispatched on, held on, ranked
by or injected into a prompt. It is read by a person and by nothing else, and no arm could propose anything
locally from it.

## The transport

The pool is a third capability in the provider registry (`src/integrations/registry.ts`), alongside
`sourceControl` and `issues`. Adding a provider is one line there; selecting it is a config change.

```ts
interface PoolTransport {
  readonly id: string; // `pool:git` — for the audit log and the cockpit
  readonly canRead: boolean;
  publish(doc: PoolDocument): Promise<void>; // replaces MY namespace, whole
  fetch(): Promise<PoolFetchedDocument[]>; // everyone's, mine included
}

interface PoolFetchedDocument {
  addressedTo: string | null; // the fleet the *address* named, or null on a substrate with none
  text: string;
}
```

There is no delete. A transport only ever replaces its own document whole, so nothing can be asked to
remove anything — what a fleet stops publishing it clears itself, on its next publish
([below](#what-a-retired-kind-leaves-behind)).

`fetch` hands up **bytes and an address**, not parsed documents, because checking the one against the
other is the layer above's job — see [the envelope](#the-envelope). A substrate whose addresses do not
survive says `null`, and the check is skipped rather than failed.

It lives in a registry of its own (`POOL_REGISTRY`) beside the world capabilities' rather than as a
third entry in theirs, because a pool transport is **not** an `Integration`: it reads no slice of the
world and has no `snapshot`. Folding it in would mean either widening that interface with two methods
nothing else implements, or a `snapshot` that returns nothing — and the second is the one that would go
wrong silently, since a capability the composite believes it has is one it will ask.

Four properties are load-bearing, and each is a property of the **contract** rather than of any one
substrate — so no transport has to be clever, and a substrate added later cannot reintroduce a failure
the first two were careful about.

### One writer per namespace

A fleet writes its own documents and nobody else's. The transport never merges, never reads before
writing, and never reconciles. Conflict-freedom is structural: two fleets cannot disagree about a byte
because they never address the same byte.

### `publish` is a whole-document put

Never an append. Append needs read-modify-write with ordering guarantees, and almost no substrate
offers that safely — which is how a distributed append becomes a lock, a queue and a replay log.

A full replace of your own document is idempotent and retryable everywhere, and it is cheap here
precisely because the local store is the source of truth: **re-deriving the whole document is always
correct**. That one property pays for itself four times over in this document — it is why a failed
publish needs no queue, why a lost dirty flag self-heals, why a withdrawal needs no tombstone, and why
an hourly cadence costs a hash rather than a commit.

### The payload is opaque to the transport

Versioned JSON. The transport moves bytes; the layer above understands what a digest is. A
text-only substrate that stores a document in a fenced code block is first-class.

### `canRead: false` means publish-only

A fleet on such a substrate contributes to the shared page and consumes nothing. It runs no poller and
holds no mirror. Degraded explicitly, drawn as such, and never a fleet that silently believes it is
reading.

### The two transports

`fake` — mandatory, and the seam every test uses. All provider I/O sits behind a scripted fake and the
suite touches no network.

`git` — clone, pull, write your own file under the configured prefix, push. Provider-neutral by
construction, so one implementation covers Azure DevOps with a wiki, Azure DevOps without one, GitHub,
and any bare repository — and, because the prefix means the repository need not be the pool's, a
folder inside a team's existing wiki is a first-class home rather than a workaround
([below](#living-in-somebody-elses-repository)). A provider-specific wiki transport is an optional
extra that may never be worth writing. `http` later is
the service, and by then it is one factory line with nothing above it changing.

**The `git` transport's clone lives under its own root and never under `worktreeRoot`.** The worktree
pool counts every registered worktree under that root as a slot whatever the directory is called
([worktrees](worktrees.md#exhaustion)) — so a pool clone in there is leased to an agent and wiped with
`git clean -ffdx`. This is exactly the hazard `localRunRoot` exists to avoid
([local-runs](local-runs.md#the-checkout)), and the answer is the same one: a separate root, touched by
nothing else.

### The clone and its root

The clone is made once and reused, so the transport asks on every publish and every fetch whether it
is already there. **The question is whether the repository is _this root's own_, and never whether
some repository encloses it.** `git rev-parse --git-dir` answers the second: it walks _up_ the
directory tree, so a pool root inside another repository's working tree reports that repository's git
dir and the guard returns early.

That is the default configuration and not an exotic one. The pool root is `<deskRoot>/pool`, and
`deskRoot` defaults to `.lubbdubb/desk` resolved against `repoRoot` — so unless an operator has moved
it, the pool root is _always_ inside the target repository's working tree. Read that way, the pool is
never cloned at all, and `publish` writes the fleet's document into a plain directory inside the
operator's checkout and stages it **there**:

- Where the enclosing repository happens to ignore the path, `git add` refuses and the desk records a
  failure every pulse. That is the lucky case, because it is the loud one.
- Where it does not, the `git add` succeeds and the harness commits a pool document into the
  operator's repository, under their name, on a schedule, with nobody having asked. Same cause, no
  error, and the worse outcome.

So the check is `git rev-parse --show-toplevel` compared against the root itself, with both sides
resolved through `realpath` — git answers with symlinks resolved, and a root under a symlinked
temporary directory would otherwise read as somebody else's repository and be re-cloned every pulse.
The walk stops mattering once the answer must equal the root.

It stays a git question rather than becoming a plain directory check, for the reason it always was:
the root may exist and be empty from a `mkdir` a failed earlier attempt left behind, and cloning into
a directory that is already a repository is the failure mode that would strand a pool.

**The clone's `origin` must be the configured remote before anything is written into it.** A clone
left behind by an earlier `pool.remote` is a real repository at the right path, so every check above
it passes and the only thing wrong is _which_ repository the fleet's documents, commits and pushes
land in — which is one writer per namespace holding, in the wrong building. A mismatch is refused and
recorded, naming both URLs, rather than re-cloned: wiping a repository on the strength of a config
edit is the more expensive way to be wrong, and an operator who meant the move deletes the root.

**Anything at the root that is not that clone is removed before cloning, and that is where a deployment
already affected by this recovers.** Such a deployment has a stray document tree sitting in the
enclosing repository's working directory, at exactly the path the pool clone needs; `git clone` refuses
a non-empty directory, so left alone it would fail forever on a directory only an operator could clear.
Removing it is safe by the same property that makes the whole design cheap: the put is a whole replace
and every document is re-derivable from the local store, so a stray one is worth nothing. The root is
the transport's alone and nothing else writes there, which is what makes this a removal of its own
output rather than of somebody's files.

The transport clears the directory it owns and no more. **A commit the bug already made into the
enclosing repository is the operator's to revert** — it is a commit in their history, under their name,
and the pool has no business rewriting it. The stray tree disappears on the next pulse; a commit stays
until they drop it.

### Living in somebody else's repository

A pool does not need a repository of its own. `pool.path` is a prefix inside the one it is given, so a
team's existing wiki hosts the pool in a folder rather than having its root written into:

```json
{ "pool": { "path": "engineering/fleet-pool" } }
```

It defaults to empty, which is the repository root — right for a dedicated pool repository and wrong
for every shared one, which is why it is a setting rather than a convention.

**The prefix is the transport's and never the payload's.** It is not on the envelope and no document
records it, because it is an address rather than a fact: the layer above says _publish my document_ and
the transport decides where that lands. A substrate with no folders — the `http` service later — has
nothing to do with the setting, and one with a different layout can honour it differently without
anything above changing.

Three rules follow from the repository not being the pool's, and each of them is a way to damage
somebody else's work:

- **The write set is exactly `<path>/fleets/<fleetId>/`.** The transport stages its own files by
  name — each document and its companion — and commits those paths. Never `git add -A`, never `git add .`, and never `git clean` anywhere
  in the clone. In a dedicated repository a broad stage is untidy; in a wiki it commits whatever else
  happens to be in the tree, under the harness's name, on a schedule, with nobody having asked.
- **The read is scoped to `<path>/fleets/`** rather than to the tree. A pool sharing a wiki is a pool
  whose sibling directories are full of documents that are not documents in this sense, and a `fetch`
  that walked the repository would try to parse the team's meeting notes and record an error for each
  one, every pulse.
- **A rejected push is pulled and retried, never forced.** Other fleets push to this repository and, in
  a shared one, so do people. `--force` on somebody's wiki is the worst outcome this design can
  produce. The rebase is safe by construction rather than by luck: one writer per namespace means the
  incoming changes cannot touch the file this fleet is writing, so there is nothing for a rebase to
  conflict over. Retries are bounded, and a push that keeps being rejected is recorded and left for the
  next pulse like any other failure.

**A path that escapes the clone is refused at config load** — absolute, rooted, or containing `..` —
rather than at write time. A prefix is a coordinate an operator types once, so it is checked where the
rest of the coordinates are, and the failure is a boot error naming the key rather than a write into
whatever the path resolved to.

## One document, one envelope

The digest is published at one address, with a companion a person can read
([below](#the-human-readable-companion)):

```
<pool.path>/fleets/<fleetId>/digest.json   <pool.path>/fleets/<fleetId>/digest.md
```

**It is a `kind` on an envelope rather than a bare body**, though there is one kind. `PoolDocument` is
the digest alone, but the layer above splits on `kind` and
the transport stays opaque. A document whose kind the parser does not know is skipped **per document**, which is what a
second clock document costs to add and what a stranger's file in a shared wiki costs to ignore.

**One writer per namespace becomes one writer per address**, which is strictly stronger and unchanged
in every property that matters.

### The envelope

`pool` (schema version), `kind`, `fleetId`, `project`, `publishedAt`, `harnessVersion`.

**The version is on the envelope and never inside the body.** A document written by a newer harness is
skipped _per document_, recorded, and drawn on the page as a fleet that is ahead of you. One written by
an older harness is skipped the same way and recorded as `behind` (`pool_fleets.behind`): its mirrored
rows are dropped and the pool view names it as on an older build, not counted. The schema is `2`; `1`
had no [week](#the-week) and keyed faults by source, so summing it beside `2` would read its fleet as
having no asks, no supervisors and no faults. A version
inside the body fails the whole fetch and takes every other fleet's contribution down with it — one
early adopter silently emptying the pool for everybody.

**`fleetId` is in the body as well as in the address, and a mismatch discards the document.** The
address is the transport's, and a text substrate may have none that survives a round trip. A fleet
publishing under another fleet's name is the single thing that can break one writer per namespace, so
it is checked rather than assumed.

### What a retired kind leaves behind

**A kind that leaves the union must leave `fetch` in the same change, and the list is the one place
that says which kinds exist** (`POOL_CLOCK_KINDS`). A transport still naming a retired kind's file
fetches its own stale copy, fails to parse it, and records `unknown document kind` on every pulse for
as long as the file exists — nothing broken, nothing red, an error log filling with one sentence about
a document nobody publishes. `claims` is the retired kind.

**The files themselves are cleared by the fleet that wrote them, on its next publish.** The `git`
transport lists what git tracks under `fleets/<fleetId>/` and removes every file the publish did not
just write, in the publish's own commit — so no list of retired kinds or directories is kept, and
`claims.json`, the old `packs/` and anything a later change retires go the same way. Nobody else can: one writer per namespace cuts both
ways, and another fleet's leftovers are not this fleet's to delete — so a pool heals as its fleets
upgrade, each clearing its own document and its own companion. The companion matters as much as the
document, because a wiki that keeps a page about an arm that is gone describes a harness nobody is
running.

Two properties keep that safe. **Only tracked paths are removed** — the list comes from `git ls-files`,
so nothing that is not there is staged, and an untracked file the operator left is not touched. And
the removal stays inside the write set that is already exactly `<path>/fleets/<fleetId>/`: another
fleet's directory is never listed, however stale.

## The human-readable companion

A pool lives where people already are — a team's wiki, a repository somebody browses on the web. What
they find there is a JSON document written for an aggregator, and the fleet's own numbers are
consequently readable only by the fleets. So each document is published with a rendering of itself
beside it, at the same address: markdown for the digest. `poolCompanion` in `src/pool/companion.ts` is
the one place that pairs them, because what matters is a property of the pair — every document goes out
with its companion, written and committed together.

**It is derived output and never an input.** `fetch` names `digest.json` by name, so nothing ever
reads a companion back — which is the whole of why it is safe to have one. A markdown file the
aggregator parsed would be a second grammar for one number, free to disagree with the JSON the moment
either is edited, and it would disagree silently: a hand-corrected figure in a wiki would arrive at
every other fleet as a reading the origin never took. `renderPoolMarkdown` in `src/pool/markdown.ts`
is a pure function of the same `PoolDocument` the JSON is serialised from, and holds no state of its own.

**The two files are written and committed together.** The write set is unchanged — still exactly
`<path>/fleets/<fleetId>/`, still staged by name — and the content hash still covers the JSON document
alone, so an idle fleet writes nothing and a publish that happens writes both. A companion that were
committed separately would be a second commit an hour saying the same thing.

**The digest companion summarises rather than transcribes.** Ninety days across six sections is some
thousands of rows, and a markdown table of them is a file nobody opens — which defeats the one thing it
is for. It totals the trailing 7, 30 and 90 days per key and says in the file that `digest.json` holds
the series. The windows are cut on the **document's own** publish day rather than the reader's clock,
since a reader a few hours the other side of midnight would otherwise drop the origin's newest day out
of its own seven-day window.

**The words come from one copy.** `poolPhaseLabel` and `poolCauseLabel` (`src/pool/aggregate.ts`) are
the one place each vocabulary is worded, for the companion and for any later reader: two spellings of one closed vocabulary is how two readings come
to disagree in the operator's language while agreeing in the data.

**No setting.** It is derived output in a directory that is already the fleet's alone, it costs one file
write on a publish that was happening anyway, and a fleet that published one and not the other would be
a pool whose wiki is right for some fleets and stale for others.

## The project name

Pool-wide, one fleet's numbers are only comparable to another's inside one project: a check name is a
provider identifier and two pipelines' `test (windows)` are two different jobs.

**The name is declared in `lubbdubb.project.json`, committed with the repository:**

```json
{ "pool": { "project": "acme-api" } }
```

A committed file travels with the repository. Every clone, every fork and every teammate's deployment
reads the same string with nobody coordinating — which derivation from `github.owner`/`github.repo`
cannot match, because it breaks at exactly the fork, mirror and rename cases. A fork keeps the file and
therefore shares with upstream by default, which is right: a fork runs the same pipeline. A hard fork
that has genuinely diverged edits one line.

**There is no derivation fallback.** A pool switched on against a project that declares no name is a
clear boot error naming the file and the key — the stance `src/integrations/registry.ts` already takes
when `github` is selected with no owner or repo. A silent fallback would be a second source of truth
for one string, and the two would disagree on precisely the cases the declaration exists to handle.

**The deployment override needs no machinery.** `lubbdubb.config.json` already sits above the project
layer ([configuration](configuration.md)), so overriding is possible by construction. It is not the
normal thing and it costs what it sounds like: a fleet that overrides the name stops sharing with
everyone else on its own project.

**The name is on the document rather than on any row.** The digest is derived per publish from rows
the fleet already holds, so the envelope carries it and nothing needs a column.

## The digest arm

### The keys

Every dimension is a closed vocabulary that already exists, and none of them is a provider identifier.

| Section        | Keyed by                                                               | Measures                                                                      |
| -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `byPhase`      | `SpendPhase` (`src/insights/spendInsights.ts`)                         | costUsd, runs                                                                 |
| `byCause`      | `RemedyKind` × `RemedyCause` × `RemedyGuard`                           | accounts, costUsd                                                             |
| `byCheck`      | the check's own name                                                   | accounts, costUsd                                                             |
| `unaccounted`  | —                                                                      | return dispatches that filed no account                                       |
| `unmeasured`   | —                                                                      | runs that reported no usage at all                                            |
| `byUsage`      | `UsageSubject` × `UsageVerb`                                           | times a person did it (no cost)                                               |
| `byThroughput` | `ThroughputMeasure` (`src/insights/throughputMeasures.ts`)             | times it happened (no cost)                                                   |
| `byFault`      | `ErrorLogEntry['source']`                                              | faults recorded (no cost)                                                     |
| `byChoice`     | `DecisionChoice` × `person`/`agent` (`src/insights/choiceInsights.ts`) | whose answer stood (no cost), [usage-metrics](usage-metrics.md#who-decided)   |
| `byRule`       | `Task.rule`, a `DISPATCH_RULES` id (`src/dispatcher/rules.ts`)         | costUsd, runs — [the trend sections](#the-trend-sections)                     |
| `byVersion`    | the harness build that ran that day                                    | 1 per day per build — [the trend sections](#the-trend-sections)               |
| `lessons`      | an adopted lesson's pull request URL — not a day                       | misses and return dispatches before and after — [below](#the-lessons-section) |

`byUsage` is what a person did, specified at [usage-metrics](usage-metrics.md#the-digest-section) and held to
every rule stated here. Both halves of its key are closed vocabularies the harness owns
(`src/usage/events.ts`), so it sums across projects like everything but `byCheck` and takes no
project argument — the comparability `byCheck` has to be narrowed into is a property of this
section's data. Like `byFault` it carries no cost, for the same reason: what a person did has no
dollar figure anywhere in the harness, and deriving one for the pool would be a new measurement
rather than a move of what exists. **Unlike `byFault` it is mirrored**, because it is the one reading
the pool exists for that a single fleet cannot produce: how many _people_ used a control is a count
of fleets, and one fleet is a sample of one.

`RemedyCause` and `RemedyGuard` are resolved from the dispatch origin rather than claimed, with the
copy for every value in one place (`src/remedies/remedies.ts`). Two fleets on two providers produce
comparable values by construction, and nobody had to agree on anything.

**There is no separate total.** `PHASE_ORDER` includes `other`, so the phases partition the fleet's
spend and the total is their sum. A total shipped beside them would be a second statement of one number,
free to disagree with the one that adds up.

**`unaccounted` and `unmeasured` are not optional.** Without the first, every share is a share of a
minority and reads as authoritative once summed across nine fleets. Without the second, a fleet running on a PTY contributes real
work and no dollars and is drawn as a cheap fleet; a window in which nothing was measured answers null
and never `$0.00`: unmeasured is never free, and a confident zero is the one reading that would be a
lie.

**Counts and dollars, never percentages.** A share summed across fleets is meaningless. A reader
takes shares from summed counts.

**The dollars are the existing per-account figure** — the filing agent's spend divided evenly across
the accounts it filed, which is the only reading the data supports and is already stated on the local
payload. Re-using it is what stops a fleet's contribution to the company page and its own panel
disagreeing.

### Check names cross within a project and never between

Three fleets, one problem, three keys — `test (windows)`, `ci/test-windows`, `Build & Test (win-latest)`.
Summed across projects that is three rows of one instead of one row of three, and it renders perfectly:
a chart saying no single check causes much pain, with nothing red.

Within one project the names are comparable, because it is one pipeline. _That check cost the team $900
last month across four engineers' fleets_ is the reading the whole digest arm is for.

So `byCheck` is a **separate section**, and a read of it takes a project name as an
argument. Two sections rather than one with a flag: a reader that forgot a filter would sum two
unrelated pipelines, and two sections make that unreachable rather than merely wrong.

**A normalised check bucket is refused.** Classifying every check into `lint` / `unit` / `build` / `e2e`
would let names cross projects, and it is rejected twice over: it is a new measurement invented here
rather than moved from what exists, and `RemedyCause` already answers _what was actually wrong_ without
guessing; and it would be regex over provider names, silently misfiling every project whose naming did
not match whoever wrote the patterns, producing confident buckets that are wrong.

### The period is a UTC day

One row per day per key. Coarser than the publish cadence on purpose: the cadence is how fresh the page
is, the bucket is how finely anyone can ask.

A day is the coarsest bucket that still re-cuts into every window a reader wants — a week, a month and
a quarter are whole numbers of days — and fine enough that a bad Tuesday is visible. Hours multiply the
row count twenty-four-fold for a resolution nobody uses across fleets. Weeks cannot be re-cut at all,
and force a decision about which day a week starts on.

**UTC, and this is the sharp edge of the digest.** Two fleets bucketing by local midnight put one
afternoon's work in two different days, and every company-wide daily figure is then wrong by a sliver
that nothing surfaces. Obvious once said, invisible forever if not.

**The current day is marked partial.** Otherwise every average on the page is dragged down by a day that
is not over — wrong by up to its whole width, silently, on the newest and most-read number. Marked, the
rule is one line: a partial day counts in a total and never in an average.

### Retention is ninety days

The publisher includes the last ninety UTC days and drops what falls off the back. That covers a
quarter, which is the longest question anyone asks of a page like this, and it bounds the document.

**The bound matters more than it looks.** Unbounded, a fleet running two years publishes some seven
hundred days against every live key combination, republished hourly — a large file rewritten
twenty-four times a day, per fleet, forever. The clone gets slow for everyone and nothing about it is
visible until it is.

**Stated limitation: the pool answers questions about the last ninety days and nothing older.** A
year-over-year reading is not available. On the `git` transport the older rows do survive in commit
history, and that is deliberately **not** part of the contract — a service has no such history, and a
promise that rested on one substrate would be one the interface could not keep.

### A mirrored fleet expires after a week

The publisher's ninety days bound the **document**. This bounds the **mirror**: a fleet whose
digest has not been republished for **seven days** is expired — its rows are dropped from
`pool_digest_rows` and count in no total, mean or fleet tally on the shared page.

**What it is for is a fleet that stopped existing rather than one that went quiet.** A `fleetId` is a
deployment's own name and an operator may change it — a laptop rebuilt, a name corrected, a person
moving between projects. The old name's `fleets/<old>/digest.json` stays in the pool repository,
because [one writer per namespace](#one-writer-per-namespace) means only that fleet could ever have
removed it and it no longer runs. Every other fleet then fetches it for ever, and one person's work is
summed twice under two names — a company-wide figure inflated by however many renames a team has had,
with nothing red and nothing to notice.

**The stamp is `publishedAt`, never `seenAt`.** That is the whole mechanism: the abandoned document is
still _fetched_ on every poll, so anything keyed on when it was last read never ages. Only the
publisher's own stamp stops advancing when the fleet behind it stops.

**Seven days, and a stated constant like retention.** The digest republishes hourly and a fleet is
allowed to be off for a long weekend; a week is comfortably past the longest ordinary silence and
comfortably short of a quarter's readings being wrong. It is [not a key](#what-is-deliberately-not-a-key)
for retention's reason exactly: an operator tuning it would be tuning the answer, and two deployments'
figures would stop being comparable.

**The expiry drops rows and never the fleet.** The `pool_fleets` row survives with its last `digestAt`
and carries a derived `stale`, so `/api/pool` still lists the fleet, marked as not counted. A fleet that vanished from the page without a word would be indistinguishable from
one that was never in the pool, which is the same folding of two facts into one that
[the three verdicts](environments.md#the-three-verdicts) forbid one level down.

**It runs only after a poll that succeeded**, so it can never turn an outage into an expiry. A fetch
that fails leaves the mirror exactly as it was, [as it must](#when-the-pool-is-unreachable).

**And the landing arm holds the same cut**, or the sweep would fight it: a document that arrives already
older than the window is recorded as a reading and never mirrored, so an expired fleet is not re-landed
and re-swept on every pulse.

**Nothing is deleted from the pool itself.** The stale `digest.json` stays where it is. Expiry is a
judgement each reader makes of its own mirror, and a fleet reaching into another fleet's namespace to
tidy it is exactly what one writer per namespace exists to prevent. An operator who wants the file gone
deletes it from the repository by hand.

**A fleet ahead of this build never expires on the digest stamp**, because there is none to read — its
row ages on `seenAt` instead, which is the only stamp such a fleet has. It contributes no rows either
way, so it cannot double-count.

**This fleet's own row never carries a digest stamp, and its reading clears one.** `PoolDesk` fetches
its own document back on every poll — one writer per namespace is not one reader — and lands it as a
reading and nothing else: the numbers in it are already this fleet's store, and mirroring them would
fold its own figures back into the aggregate as another fleet's. So the row has no `publishedAt` to
age on and ages on `seenAt`, exactly as a fleet ahead of this build does. The clearing is the
load-bearing half. `recordFleetReading` writes `COALESCE(excluded.digest_at, pool_fleets.digest_at)`
so that an `ahead` reading — which has no stamp — cannot wipe a fleet's known one, and the cost of
that is a null which can never _clear_ a stamp either. A stamp on this fleet's own row would then stay
for ever and the fleet would read expired against its own live publishing.
`recordOwnFleetReading` writes the null outright, so a row carrying such a stamp heals on its next
poll.

**Re-publishing undoes it.** There is no tombstone and nothing to clear: the next document inside the
window lands like any other and the fleet is counted again. That is what makes the expiry safe — it
throws away nothing that is not re-derivable from the pool by construction, which is
[the same test](#the-mirrors-own-tables) that makes the mirror safe to drop.

### The throughput section

What each fleet's work produced, keyed by `ThroughputMeasure` and counted per UTC day like everything
else here — pull requests opened, merged and abandoned, approvals, review comments, replies sent,
issues opened and closed. It is a move of what exists and not a new measurement: it reads the
`world_events` rows and the `pr_replies_sent` record the fleet already keeps, folded per day.

**It carries no cost**, for `byFault`'s reason exactly: no measure here has a dollar figure anywhere in
the harness, and deriving one for the pool would be an invention. What the work cost is `byPhase`, one
section up.

#### Only a slice a fleet had to itself may cross

This is the section's sharp edge, and it is `byCheck`'s problem with the sign
reversed. `byCheck` is comparable **within** a project and not between, because a check
name is a provider's. Throughput is comparable only where the fleet's world was
**already narrowed to its operator** — because an unnarrowed slice is a fact about the
**repository**, and every fleet watching that repository reports it. Four fleets on one
project would see the same merge four times, and their sum is not four times the work.
It renders perfectly: a project that looks four times as productive as the one with a
single operator, with nothing red.

**But most fleets are narrowed, and their counts are their own.** `ownWorkOnly` defaults
to **on** ([configuration](configuration.md)), and with a `userId` to filter to, both
source-control providers fetch only pull requests that operator authored or is assigned
— `pulls.filter(p => p.authorLogin === prAuthor || p.assigneeLogins.includes(prAuthor))`
on GitHub, the same shape on Azure. Those rows are that fleet's alone and **do** sum.
Withholding them would have thrown away the reading this section exists for.

The exception is **GitHub issues**, and it is invisible unless you go and look:
`GitHubIssuesIntegration.snapshot` calls `listOpenIssues()` and filters only pull
requests out of the result. The ownership label annotates an issue — it is what
`labelsAddedByViewer` reads for pickup — and it never scopes the sweep. So a GitHub
fleet's `issue-opened` and `issue-closed` count **every issue in the repository**, and
two fleets on one repository report the same ones. Azure's work-item sweep passes
`assignedTo`, so there the issue rows _are_ scoped.

| Slice         | Scoped to the operator when                                      |
| ------------- | ---------------------------------------------------------------- |
| Pull requests | `ownWorkOnly` and a `userId` — GitHub and Azure alike            |
| Issues        | `ownWorkOnly` and a `userId`, **Azure only** — GitHub sweeps all |
| Replies sent  | always: `pr_replies_sent` is this harness's own record           |

**So the fleet declares, and the pool believes only the declaration.** `worldScope`
(`src/integrations/registry.ts`) answers what narrowed this deployment's world, from a
table stated beside the provider factories, and `buildDigestDocument` turns it into
`poolableThroughput` on the document — the measures this fleet publishes as its own.
The publisher is the only party that knows: a reader cannot tell from the rows whether
the fleet that wrote them was filtered.

**The cut is at the mirror, not at the fold.** `digestSections` (`src/store/pool.ts`)
stores the declared keys and drops the rest, so a later reader that forgot the rule
cannot reach a summable table of the undeclared ones — the stance `byCheck` takes with
two sections rather than one flag. The whole section is still in the **document**,
because a person opening one fleet's `digest.md` is reading one fleet, where every
measure is sound and no double count can arise; the companion's table says under itself
which of its rows crossed and points at `poolableThroughput`.

**A declaration is checked before it is believed.** `readMeasures` keeps only keys this
build knows as a `ThroughputMeasure`, and an absent field — a fleet from before this
section — declares nothing, so none of its throughput sums. Silence is the safe answer
in both directions.

**The residual overlap is bounded, and stated rather than solved.** Two operators who
both run fleets and share one pull request — one authored it, the other is assigned —
each see it, so a merge can be counted twice. That needs both of them to have a fleet
_and_ to be on the same pull request, and it over-counts by one rather than by the
number of watchers. The alternative is publishing pull-request numbers so the pool could
deduplicate, which is identifying data the summed sections do not carry: every dimension of
them is [a closed vocabulary that already exists](#the-keys), and none of them names a thing
in somebody's repository. The one thing in a digest that does is [a lesson's
link](#the-lessons-section), which is read rather than summed, and is there because the link is
the whole of what that section is for.

**`Fleets` on a pooled row is how many fleets could vouch for it**, not how many
published — a fleet whose world arrives unfiltered contributes to `reply-sent` and
nothing else, and a row reading "3 of 9" is not six fleets that did no work.

**The section does not move `POOL_SCHEMA_VERSION`.** It is additive and both readers
answer empty for a field that is absent, so an older reader sees a digest without
throughput rather than one it must refuse. A version bump is for a change that would make
an older reader _wrong_, not one that leaves it less informed.

### The trend sections

`byRule` and `byVersion` exist for one reading: **did a change to a step make it cheaper for
everyone?** A phase is too coarse for that — review comments are a slice of `landing` — and a
dispatch rule is the grain the fleet prices a step at. Both halves are vocabularies the harness owns,
so like everything but `byCheck` they sum across projects.

**`byRule` is `byPhase`'s fold keyed differently**, and is one function with it (`perRun` in
`src/pool/digestArm.ts`): dollars on the UTC day they were spent, runs on the day they ended, unmeasured
runs out of the count. Two folds would be two opinions about which day a run's money belongs to. A run
no rule proposed, and a rule id this build does not know, are **left out** rather than published under
a key nothing can label — so the section is not a partition of spend, and is never drawn as one. The
phases still are.

**`byVersion` is the only per-day build record there is.** The envelope's `harnessVersion` is
_today's_, and a document is a whole replace, so yesterday's build is gone the moment the fleet
upgrades. `PoolDesk.run` writes `(today, build)` to `pool_harness_days` on every pass, before it
publishes, and drops rows past the ninety-day retention in the same write; the digest sends what is
left. A day the pool was off is a day with no row, so a fleet that turns the pool on next month has no
history before then — which reads as no release, never as a wrong one.

**The build is the install's commit, not `package.json`'s version.** `harnessBuild`
(`src/pool/harnessVersion.ts`) is `<version>+<HEAD, 12 characters>`, read once on the desk's first pass
— the commit the process booted on, which is the code running. The package version never moves, and
self-update moves fleets by commit ([self-update](self-update.md)), so keyed on the version alone every fleet
reads as one release for ever and no change is ever found. A read that fails is recorded and falls
back to the version. Every self-update is therefore a release, which is true: it is a change to the
code the fleet runs.

**A release is a version a fleet was seen moving to.** A reader of the trend sections takes each
fleet's first day on each version and drops the earliest one: the
version a fleet's record starts on is where the record starts, not a change. A release is dated by
the first fleet that adopted it **and ran the step** — a fleet that never ran review comments around its
upgrade says nothing about review comments, and is not listed. A release whose before-window has slid
out of the ninety days loses its marker with it: its comparison was already unreadable.

**Each fleet is read around its own adoption day**, not the release's first one: a fleet that upgraded
a week late spent that week on the old build, and reading it against the release's day would credit the
release with the old build's cost. The fourteen whole days before it against the fourteen after it, per
run, pooled. The adoption day itself is in neither, being half one build and half the other.

**An after-window that has not fully elapsed reads as no verdict**, never as one from the few days there
are — a release a day old would otherwise get a confident percentage from one quiet day. A fleet counts
as cheaper or dearer past ±5%, and "about the same" inside it. Two releases inside a fortnight overlap
their windows, and nothing pretends otherwise.

**A partial day is out of every trend figure**, for the reason it is out of every average: a half-day
reads as a cheap one, and a chart whose last point always dips is a chart that always says the
newest release worked.

**Neither moves `POOL_SCHEMA_VERSION`.** Both sections are additive: a document from before them parses
with both empty, and a reader from before them ignores two keys it does not ask for.

**One fold does the arithmetic** — the before/after split, the change in percent, the cheaper /
dearer / about-the-same verdict, seven-day trailing per-run figures so a quiet Sunday is not a cheap
one — so a surface drawing it implements none of "which days are after" or "what is about the same"
itself.

### The faults section

The other sections measure the **work** or the person doing it, and all but the throughput
rows [a fleet does not own](#only-a-slice-a-fleet-had-to-itself-may-cross) sum across fleets. `byFault` measures the **harness**: what the fleet's own error log
([observability](observability.md)) recorded, keyed by **fault code** — `<source>.<cause>`, such as
`provider.rate-limit` ([observability](observability.md#fault-codes)) — and counted per UTC day like
everything else here.

**It is mirrored, as `fault`, and only rows whose key is a fault code cross** (`isFaultCode`). The code
is the point: two fleets' wording of one failure differs, and the code is the same, so the pool view
can say how many fleets hit it. A fault every fleet hits is the product's problem; one fleet's is
probably its setup — which is the question [Insights](insights.md#what-keeps-going-wrong) asks of it.
The message never crosses: a code and a count are all that leave the fleet.

So it is in the document rather than only in the markdown, and the reason is
[the companion's](#the-human-readable-companion): `renderPoolMarkdown` is a pure function of the
`PoolDocument` and holds no state of its own. A section the markdown drew from somewhere else would be
a second source for one page, and the two would disagree the first time either moved.

**It carries no cost, and that is not an omission.** A fault has no dollar figure anywhere in the
harness, and deriving one here would be a new measurement invented for the pool rather than a move of
what exists — which is the rule the whole digest arm is held to. The companion draws no cost column for
it at all; a column of dashes is worse than no column.

**What it counts is the fault log as it stands, and the file says so under the table.** `clearErrors`
drops the whole table ([observability](observability.md)) — it is a list an operator reads and clears, not a
record anything decides on — so an operator who clears the log publishes a fleet that had no faults this
quarter. Unstated, an empty table reads as a clean quarter, which is the one way this section can lie.
Stated where a person reads it, it is a reading like every other number here.

### The week

`week` is the one section that is not a per-day row: a snapshot of this fleet's own [Insights](insights.md)
page over the seven days to `week.to`, taken at publish (`poolWeekOf`, `src/pool/week.ts`). It carries
what the page answers and the day rows cannot rebuild — the five vitals' counts and medians, each kind
of ask (settled, taken as suggested, median and slow waits, still open, keyed by `askSortKey`), and each
supervisor level's wakes, acts, cost and idle cost. It is closed keys and numbers only, and
`readPoolWeek` rebuilds it field by field, dropping an ask key or level it does not know. It is mirrored
whole into `pool_weeks`, one row per fleet, replaced and expired with the fleet's digest.

### The lessons section

A fleet's adopted [repo lessons](repo-lessons.md#across-fleets), one row each: `kind`, `cause`,
`guards` (`documented` and `undocumented` counts), `fix`, `prUrl`, `mergedAt`, and `before` and `after`
as `{ misses, returns }` (`LessonPeriod`, the fleet's own reading's shape) — the group's misses in
distinct goals and the same-kind return dispatches,
over the 30 days either side of the merge. `after` is null until those 30 days have passed. The counts
are `buildLessonInsights`' (`src/insights/lessonInsights.ts`), read through `readLessonInsights`
(`src/lessons/lessonReading.ts`) — the fleet's own reading ([repo-lessons](repo-lessons.md#did-it-work)),
never a second fold. `poolLessons` in `src/pool/digestArm.ts` builds it, over `store.lessons.adoptedSince(since)`:
the drafts `adopted` with a pull request and a fix whose merge (`settled_at`) falls inside the
ninety-day retention (`retentionStart`). That one query is also what a reader counts as this
fleet's own adopted causes, so the set published and the set counted toward a company-wide cause are
the same set.

**No title, no free text, no `where`.** A title is prose an agent wrote, and the pool carries none
([data classification](#data-classification)); a `where` is a check name or a review area of one
repository, and [check names do not cross projects](#check-names-cross-within-a-project-and-never-between).
What a lesson says is in its pull request, and the URL is the way there. `readLessons`
(`src/pool/document.ts`) rebuilds every row field by field from the closed vocabularies, so a row
arriving with a title or a `where` lands without it, and a row with an unknown cause, fix or kind, a URL
that is not `http(s)`, or a bad timestamp is dropped. A document from before the section parses with
none.

**Only what can be linked is published.** `prUrl` comes from the connector's ref URL resolver
(`resolveRefUrl`); a lesson whose pull request resolves to nothing is left out rather than published
without a way to it. A lesson merged before the ninety-day retention is left out like any other row.

**Mirrored, replaced and expired with the digest.** `pool_lessons` is written in the same transaction
as the fleet's digest rows, by `replaceFleetDigest`, and dropped with them by the week's expiry. This
fleet's own document is a reading only ([the invariant](#a-mirrored-fleet-expires-after-a-week)), so its
lessons never reach the table. **Two fleets on one repository publish one lesson under one URL**, and
`listPoolLessons` keeps one row per `pr_url`, the newer digest's — summed twice it would read as two
projects.

**A reader ranks the lessons by effect**: the relative
drop in misses per same-kind return dispatch, after against before, through the same `missRate` the
verdict reads — a null rate (nothing missed, nothing came back) as zero, and no effect at all for an
unbounded one (a miss with no return dispatch), the rule
[repo-lessons](repo-lessons.md#did-it-work) states. A lesson with no before-misses has no effect
to read and ranks below those that do; a lesson **too early** to read ranks last. A `cause` with adopted
lessons in **three or more distinct projects** — the mirror's projects plus this fleet's own, from
`adoptedSince` over the retention, the set the digest publishes (one it cannot link to a URL is
counted but not published) — is a **company-wide candidate**: a rule for a shared plugin or
an organisation-level `CLAUDE.md` rather than one repository's file. Keyed on `cause` alone, because the
`where` that would narrow it does not cross.

**No version bump**, for the throughput section's reason: the section is additive and an older reader
ignores a key it does not ask for. **No per-field opt-out**: the company-wide mark counts projects, so
an optional section would make it silently partial
([anything summed is mandatory](#anything-summed-is-mandatory-anything-read-alone-may-be-withheld)).
Each row is labelled once, `poolKindCauseLabel` (`CI · <cause>` or `Review · <cause>`), shared with
`poolCauseLabel`; the markdown carries it, and a reader draws it rather than rebuilding it.

**Nothing from it is acted on.** A lesson is a link out and nothing else — no prefilled brief, nothing
that sends a pooled row anywhere, and nothing from it reaches a prompt
([what nothing does](#what-nothing-does)). An operator who wants the same lesson for
their own repository opens the link and writes their own brief.

## The clocks

One desk in the pulse, and the pulse is the clock. Not a timer of its own: a `setInterval` keeps firing
during a pause, during shutdown and during the upgrade handoff, which is the class of failure
[self-update](self-update.md#where-the-shutdown-handlers-are-registered) is written about.

|                | Attempts when          | At the default cadence (30s busy, 5 minutes idle) |
| -------------- | ---------------------- | ------------------------------------------------- |
| Poll           | every pulse            | 30s busy, up to five minutes idle                 |
| Digest publish | an hour since the last | the next pulse after the hour                     |

### The dirty flag is a hint. The content hash is the truth.

**There is no fast path.** Nothing an operator does needs to cross sooner than the hour, so the clock is
the whole of what makes a publish due. The dirty flag survives on the row because a publish that fails leaves it set, and the
next attempt is the next hour rather than a retry queue.

On the clock the desk re-derives the document and compares its hash to what is published. Different,
publish; same, do nothing. The comparison is what makes an hourly cadence cheap — an idle fleet computes a hash and writes nothing,
and an active fleet changes only today's rows, which a git substrate deltas well. Without it every idle
fleet commits an identical file twenty-four times a day and the pool's history is almost entirely noise.

### The publish is never inside a route handler

A route that did the network write would make an operator's click wait on a push to another continent,
and a failed push there is a 500 on something that **succeeded locally** — the operator told their
action failed when the store took it. The store write is the truth and the publish is a consequence.

**Dirty is a flag and not a queue.** Because the put is a whole replace, a failed push simply stays
dirty. There is no pending-change list to lose, reorder or replay.

### On boot

The first pulse polls — a deployment may have been off for a week — and publishes rather than waiting
an hour, so a day that ran while the pool was unreachable goes out immediately rather than sixty
minutes later.

### What the timing actually is

A day's numbers reach another fleet's page within **about an hour**: up to one hour to publish, up to
one pulse to be polled. The bucket is a day, so that is well inside the resolution anybody reads it at.
It is not instant, and nothing here should be described as though it were.

## Data classification

**What crosses is numbers over closed vocabularies, and one link per adopted lesson**, and that is the
whole of the surface. A digest row is a day, a key from an enum the harness
owns (a spend phase, a remedy cause and guard) or a provider's own check name, a count and a dollar
figure. A lesson row is a kind, cause and fix from the harness's vocabularies, counts, a merge time and
**the pull request's URL** — which names the repository and the pull request, and so says to anyone who
can read the pool where the lesson landed. There is no free text in either, and nothing an agent wrote
crosses at all: not a lesson's title, not its summary, not its body.

The controls, in order:

1. **The project opts in**, in a committed file, through code review. The strongest gate in the design,
   and it costs nothing extra.
2. **`byCheck` and a lesson's `prUrl` are the fields that carry anything a person chose** — a
   provider's own job name, and the address of a merged pull request. A deployment for which either is
   sensitive does not publish at all: neither is optional, for
   [the rule below](#anything-summed-is-mandatory-anything-read-alone-may-be-withheld).
3. **No prose crosses, so nothing is scrubbed.** A pool that carried prose would need a secret-pattern
   check that refuses rather than rewrites: a scrub that mostly works is worse than none, because its
   output _looks_ sanitised and the one it missed is then trusted.

### The limitation to read twice

**The pool has no per-row access control and does not pretend to.** Anyone who can read the pool's
substrate can read every number in it, including the ones a page chooses not to draw.

That makes **who can read the pool** the actual security control here — not any page. It is a deployment decision, and it is to be made deliberately: a pool readable by a whole
company is a different product from one readable by one team.

### The per-fleet numbers are per person

A fleet is an engineer, so the digest is per-engineer spend and the pool is one query from a
productivity scoreboard. Folding per project rather than per person is a framing choice and not a
control, because the documents are right there. If per-engineer figures being readable
across a company is a problem, the answer is the pool's read access.

It is named here because it is the likeliest thing to cost the pool its adoption. Engineers who believe
it is a scoreboard turn it off.

### Anything summed is mandatory; anything read alone may be withheld

The rule the two above are instances of, and it is the reason there is no per-field opt-out anywhere in
the digest. `byCheck` has no off switch, because an optional field makes every aggregate silently
partial — a project's total summed over whichever fleets left it on, rendering as a complete figure.
Only something read one at a time and never totalled could be withheld, leaving nothing corrupted,
only absent. Nothing in a digest has that shape, so nothing in a digest may be withheld —
a lesson row included: it is listed one at a time, but the company-wide mark counts the projects behind
a cause, and a lesson withheld would make that count silently short.

## Configuration

Two layers, split by what the setting is _about_ ([configuration](configuration.md)).

**The project layer, `lubbdubb.project.json`, committed** — which pool, and which project this is:

```json
{
  "integrations": { "pool": "git" },
  "pool": {
    "project": "acme-api",
    "remote": "https://git.internal.example/eng/team-wiki.git",
    "branch": "main",
    "path": "engineering/fleet-pool"
  }
}
```

**The deployment layer, `lubbdubb.config.json`, per machine** — who this fleet is:

```json
{ "fleetId": "alice@acme-api" }
```

`fleetId` is explicit and never derived — not from a git author line, not from the hostname — and it
names **person and target repo**, which is what makes two of one person's deployments distinguishable
in a pool.

**The config page asks for it in the same breath as the provider.** `fleetId` declares
`requiredWhen: { path: 'integrations.pool', unless: 'fake' }`
([configuration](configuration.md#a-key-another-key-requires)), so the row is drawn even while unset, is
marked the moment the pool provider is staged as anything but `fake`, and the write is refused until
it holds something. Without that, an operator who has just turned the pool on gets a 400 from the save
over a key the page did not draw — told their config is wrong, with nothing to fix it in — and a fleet
that published nothing with nothing saying why.

Beside the empty field it **offers** `userId@pool.project` — `adam@lubbdubb` — as a button and a
placeholder. That is not the derivation this section rules out: nothing writes it, the offer is absent
unless both parts resolve, and what lands in the file is what the operator accepted. It is the shape
of the answer, spelled out, for a field whose whole job is to be an address nobody else writes to.

### A fleet with no name yet

**A pool selected with no `fleetId` boots.** The other coordinates are refused at load
(`validatePool`, `src/config/configChecks.ts`) and this one deliberately is not, because of who each of them
belongs to: `pool.project`, `pool.remote` and `pool.branch` arrive in the **committed**
`lubbdubb.project.json`, so a missing one is a mis-committed file every clone shares and every clone
should refuse. The fleet's own name is the **deployment's**, per machine — so the day a team commits
the pool, a boot error over it is every operator on that team handed a harness that will not start,
over a key whose one editor is the cockpit that will not open.

So there are three things instead, and they have to be read together:

- **The desk sits out.** `system.ts` wires no `PoolDesk` while the id is empty, exactly as it wires
  none for the `fake` provider. This is the part that must not be got wrong: the address is
  `fleets/<fleetId>/digest.json`, so a `?? ''` publishing under `fleets//` puts a document with no
  author in somebody else's repository, and the parse on the other side reads the directory name as
  the address ([The envelope](#the-envelope)). Nothing publishes and nothing polls until the fleet
  has a name.
- **The rail asks.** `fleet` is a check on **Needs you** ([setup](setup.md#the-checks)) — `bad`, since
  a deployment whose project file says it is in the pool is publishing nothing and reading nobody.
  Beside the empty field it makes the same `userId@pool.project` offer the config page does, from the
  same `suggest` declaration, and it is `assumed`: nothing writes it on the operator's behalf, which
  is what keeps "never derived" true. Where either part is missing there is nothing whole to offer and
  the row is a `goto` — half an address is `alice@`.
- **The pool status is null.** `/api/pool` answers a null status, which is also what the `fake`
  default looks like. The row is what tells the two apart, and it is why the row is `bad` rather than
  a gap: without it, a fleet that was configured into the pool and never named it would be
  indistinguishable from one that never opted in.

`fleetId` has no arm in `src/config/configApply.ts`, so writing it lands in the file and the desk stays out
until a restart — which the reading restates rather than suppresses, in the shape
[setup](setup.md#a-fault-the-file-has-already-answered) describes for every other restart-only key.

| Key                          | Layer      | Default                                                                      |
| ---------------------------- | ---------- | ---------------------------------------------------------------------------- |
| `integrations.pool`          | project    | `fake` — publishes nowhere, fetches nothing, runs no desk                    |
| `pool.project`               | project    | none; required when the pool is selected                                     |
| `pool.remote`, `pool.branch` | project    | none; the `git` transport's coordinates                                      |
| `pool.path`                  | project    | empty — the repository root; a prefix when the repository is shared          |
| `pool.digestIntervalMs`      | either     | one hour                                                                     |
| `fleetId`                    | deployment | none; required when the pool is selected — the desk sits out until it is set |

**Off by default.** `fake` is the default provider for the same reason it is for `sourceControl` and
`issues`: a harness that reached a network on a fresh clone would be one nobody could run a test
against. A project that never adds the file is unaffected in every respect.

**No secret is ever a config key** ([configuration](configuration.md#secrets)). The `git` transport
authenticates the way git already does for that host, and `lubbdubb.project.json` stays safe to
commit — which it must be, since committing it is the whole mechanism of the project name.

**The clone gets its own root**, never under `worktreeRoot`, for the reason in
[The two transports](#the-two-transports).

### What is deliberately not a key

- **Retention, and the UTC day.** Stated constants. An operator tuning either would be tuning the
  answer rather than the thing measured, and two deployments' figures would stop being comparable —
  which is the one thing a shared page exists to make them.
- **Whether check names ship.** Anything that is summed is mandatory; an optional field makes every
  aggregate silently partial. See
  [Anything summed is mandatory](#anything-summed-is-mandatory-anything-read-alone-may-be-withheld).
- **The poll interval.** The pulse is the clock, so it is `heartbeatIntervalMs` and not a second key
  free to be set below it.

## When the pool is unreachable

Every failure is caught, recorded through `errors.record` (`src/errorLog.ts`) and non-fatal. There are
no swallowed catches.

- **A publish that fails leaves the document dirty**, so the next pulse retries. There is nothing to
  queue or replay, because the put is a whole replace.
- **A fetch that fails leaves the last-known-good mirror in place** rather than emptying it, and the
  pool status says the reading is stale and how old it is. _Could not reach the pool_ is never folded into _nobody
  has published anything_ — [environments](environments.md#the-three-verdicts)'s discipline, and the same
  reason: read as absence, an outage says in the operator's words that nobody else knows anything.
- **Nothing about the harness stops.** No dispatch is held, no agent waits, no boot fails. A fleet with
  an unreachable pool works exactly as a fleet without one.
- **There is no backoff.** Retry is the next pulse — 30s at its fastest, five minutes on an idle
  fleet; exponential backoff on top would mostly mean a recovered pool taking an hour to be noticed. What it needs instead
  is that a persistently failing pool is _visible_: one error record per failure, and the pool status
  saying when this fleet last published successfully.

## In the cockpit

**Insights' pool view draws it** ([insights](insights.md#across-the-pool)). `GET /api/insights` carries
`pool`, built by `PoolDesk.insights()` from this fleet's last derived document and the mirror: the
counted fleets are this one plus every mirrored fleet that is not stale, ahead or behind, read over the
seven UTC days to now. This fleet's own figures come from its own document, never the mirror, and are
drawn beside each pool figure as "you". Pool figures for a reading taken per fleet are the middle
fleet's and the spread; shares are summed counts over summed wholes. `GET /api/pool` answers this
fleet's pool status and the mirrored fleets, each with its `stale`, `ahead` and `behind`; nothing in
the cockpit calls it.

## What nothing does

- **No rule, desk or gate reads anything that arrives.** Nothing is dispatched, held or ranked because
  of a pooled reading.
- **Nothing arriving reaches a prompt.** There is no arm that could put another fleet's words in front
  of an agent. Another fleet's lesson is a
  link on a page; nothing drafts, briefs or dispatches from it.
- **No reading acts.** A stale mirror and a fleet that has not published in a month are reported for
  the person who can act on them, and neither moves anything. A fleet a week past its last digest has its
  rows expired out of the sums ([above](#a-mirrored-fleet-expires-after-a-week)) and is still only
  listed — nothing is dispatched, held or ranked by it, and nothing is deleted from the pool.

## Persistence

**No columns on anybody else's tables.** What the digest arm needs is derived per publish from rows the
fleet already holds, and the envelope carries the project name.

### The mirror's own tables

**`stale` on a fleet reading is derived, never a column.** It is `digest_at ?? seen_at` against the
week, read at the moment the row is read — a stored flag would be a second copy of the clock that goes
wrong the minute nothing polls. → [above](#a-mirrored-fleet-expires-after-a-week)

`pool_digest_rows`, `pool_lessons`, `pool_weeks`, `pool_fleets` and this fleet's own `pool_publications` and
`pool_harness_days` are the six tables. `pool_digest_rows`, `pool_lessons` and `pool_weeks` are derived — replaced
with their fleet's digest, expired with it, rewritten whole on every poll and re-derivable from the
pool by construction, which is the test for dropping a table safely, not "nothing reads it".
`pool_harness_days` is **not** derived. It is this fleet's own record of which version ran on which
day, nothing else holds it, and dropping it loses the release markers it feeds. Each is created whole
by `CREATE TABLE IF NOT EXISTS` on any database that lacks one; the first column added to any of them
later belongs in `ColumnMigrations` ([store](store.md#migrations)). `pool_fleets.behind` is the first (`POOL_COLUMNS`).

**`pool_claims` is dropped on boot** (`POOL_RETIRED_TABLES`, [store](store.md#retiring-a-table)): it was
a mirror, derived by the same test.
