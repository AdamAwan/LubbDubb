# Proposal — what a spec is, and keeping it true

**Status: agreed, not yet built.** The open questions are settled ([Decisions](#decisions)). When it lands, what is still load-bearing moves
into [10 — Development](../spec/10-development.md) and this proposal is deleted by that change.

## The problem

An audit of all 45 documents in `docs/spec/` against the code found 37 disagreements: 26 where the
spec had fallen behind the code, 2 not built and not marked, and 9 where the code broke what the
spec promised. Three causes stand out:

- **Specs are written per change, not per subsystem.** 01–26 each own a subsystem. From 27 on most
  are named after one change: _Cancel is scoped by goal_, _Ejection is removed_, _Reusing a retired
  table's name_. The rule lands in a new document while the subsystem's own spec keeps saying the
  old thing.
- **The same fact is copied into several specs.** The top bar's tabs were stale in 06, 11 and 12; the
  rule that an `operator_only` question skips the module was in 22 and missing from 24; the tool and
  event tables in 02 drifted from `src/supervisor/tools.ts`.
- **Nothing says which spec owns which code.** The Stop hook `.claude/hooks/spec-reminder.sh` asks
  only whether _some_ spec changed when code did, so touching any spec satisfies it.

The numbering adds to it. `docs/README.md` says "read in order; each builds on the ones before it",
which holds for about the first thirteen; after that a number records when a document arrived.

## Direction

### What a spec is

1. **A spec owns a subsystem, not a change.** Its title names a thing that exists ("Remote
   validation"), never an event ("Cancel is scoped by goal"). The test for a new spec: name the code
   it owns.
2. **A change edits the spec that owns the behaviour.** A new spec is only for a new subsystem.
3. **Present tense only.** No history: how it used to work belongs in the commit or pull request.
4. **Removals live in one list**, a short _Removed_ section, one line each, not a document per
   removal.
5. **Each fact has one owner.** Other specs link to it. Where two systems meet, the spec on the side
   that defines the contract owns the handoff and the other links.

### Slugs, not numbers

Specs are named by slug, `docs/spec/supervisor.md`, and cited as `→ supervisor`.

- No implied order or importance; the index is grouped by area (core, cockpit, fleet turns,
  integrations) instead of read top to bottom.
- Unique by construction, and readable where it is cited — which is what an agent reading
  `→ supervisor` in a comment needs.
- **Never reused.** Retired slugs are listed in one place and a test refuses a new spec under one,
  the way `RETIRED_TOOL_NAMES` does for tools.
- A rename is caught by `test/docsReferences.test.ts`, which already fails on a backticked path
  that does not exist. A one-line stub can keep an old link working.

Generated ids were considered and rejected: they stop reuse and imply no order, but `→ 01K3XQ…`
tells a reader nothing and a typo in one goes unnoticed.

### An ownership map

Each spec declares the paths it owns as YAML frontmatter, an `owns:` list of globs. That
frontmatter is the only copy: a script reads it and generates the combined map, the index table in
`docs/README.md`, and a report of overlaps, unowned paths and specs that look worth folding
together (small ones, or ones whose globs overlap another's). Most-specific glob wins; one owner
per path. Shared plumbing already splits by subsystem (`src/types/`, `src/wire/`, `src/store/` are one
module per subsystem) and maps like any other file; what is truly shared — the composition root,
pulse desk order, migrations — goes to a structural owner (store, pulse, configuration).

Ownership is by behaviour; the map is its best guess in paths. It exists to ask the question, not
to answer it. A path that keeps prompting the wrong spec is a sign the map, the code or the spec is
cut in the wrong place.

### What holds it

- **The Stop hook asks per spec.** `spec-reminder.sh` maps the diff through the ownership map and
  names the owners that did not change: "this touches `src/supervisor/…`, owned by supervisor:
  update it, or say why not." A wide change gets one question listing every owner; "no behaviour
  change" in one line is an answer. It stays a nudge with that escape — a hook that cannot be
  satisfied teaches agents to make empty spec edits.
- **CI runs the same check** on every pull request, for what the hook cannot reach: a person
  editing by hand, another tool, a session with hooks off. It reports first; once the map has
  settled and false alarms are rare, it fails.
- **Lists that mirror code get a test** — the tool table, event kinds, tabs, config defaults. Most
  of the audit's findings were these.
- **A shape test**: every spec opens with `## Invariants`, appears in the index, owns at least one
  path, and has a title that names a thing.
- **A recurring audit** of the specs whose owned code changed since the last run, as a safety net
  for what the checks miss.

## Decisions

- **The ownership map lives in each spec's frontmatter**, and everything else is generated from it
  (see [An ownership map](#an-ownership-map)). Keeping the data structured is what lets tooling
  find specs worth consolidating, not just check ownership.
- **`docs/v1/` is removed.** v1 is history. Every behaviour v2 still has but specifies only in v1
  moves into the v2 spec that owns it; then the folder goes, with every `v1 NN` citation in code,
  `CLAUDE.md` files and docs repointed or dropped. The root `CLAUDE.md`, which says inherited
  behaviour is specified by `docs/v1/`, changes with it. A spec carries no comparison with v1.
- **The CI check reports first and fails later**, once the map has settled.

## Moving there

One pull request per stage, each merged before the next starts.

1. Write the definition into 10 and a short summary into `docs/README.md`.
2. Add `owns:` frontmatter to every spec and the script that generates the map, the index and the
   consolidation report. Review the report before folding anything.
3. Fold the change-note specs into their owners: 32 into 30 (remote validation), 29 into the store,
   35 into one _Removed_ list, and 27, 28, 31, 33, 34 and 36 into their owners or renamed where
   they do own something; plus whatever the report shows.
4. Rename to slugs in one change, updating every `→ NN` reference; record the old numbers as
   retired.
5. Move what v2 still inherits from `docs/v1/` into the v2 specs that own it, then delete
   `docs/v1/` and repoint every citation of it. The largest stage; split by area if needed.
6. Upgrade the Stop hook, add the report-only CI check, then the mirror and shape tests.

The last change deletes this proposal, keeping in 10 what is still load-bearing.
