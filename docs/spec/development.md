---
summary: 'How a change is made, specified and checked: the one gate, the guards, the test seams, the scripts and the demo'
area: core
owns:
  - scripts/{runTests,supervisorSmoke,demo,demoBrowser,demoBuild,demoWorld,video,videoSteps,videoTour,specMap,specRefs,check,tsc,testBuild,audit,checkLock,installFfmpeg,smoke,proofReport}.ts
  - scripts/video/**
  - .claude/hooks/{spec-reminder,mission-guard,mission-start,review-reminder,session-start,private-terms-guard}.sh
  - .claude/settings.json
  - .claude/launch.json
  - .github/workflows/**
---

# Development

How a change to LubbDubb is made, specified and checked: the documents that specify it and what
keeps them honest, the one gate every change passes, the test seam, and the scripts.

## Invariants

- **A spec owns a subsystem, not a change: its title names a thing that exists, and a change edits the spec that owns the behaviour rather than adding one.** → [§](#what-a-spec-is) · _no test_
- **Each fact has one owner; every other spec links to it.** → [§](#what-a-spec-is) · _no test_
- **Every spec declares a `summary` and the paths it `owns:` in its frontmatter, every glob there matches a path, and the index in `docs/README.md` is the one that frontmatter generates.** → [§](#the-ownership-map) · `test/specMap.test.ts`
- **A spec is named by a slug that was never retired; a file under a retired name is only a stub pointing at the spec that replaced it.** → [§](#slugs) · `test/specMap.test.ts`
- **Every document in `docs/spec/` opens with `## Invariants`, each line linking its section and its test or saying `_no test_`.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **Every spec owns at least one path, and its title names a thing rather than a change.** → [§](#what-holds-the-documentation-honest) · `test/specMap.test.ts`
- **A spec list that mirrors code — the tool tables, the supervisor's event kinds, the feed's row kinds, the top bar's tabs, the config reference's keys and defaults — names exactly what the code has.** → [§](#what-holds-the-documentation-honest) · `test/specMirrors.test.ts`
- **The owner check names every spec that owns a changed path and was itself left unchanged, in one question; the Stop hook and the CI report both go through it.** → [§](#what-holds-the-documentation-honest) · `test/specMap.test.ts`
- **The reference check names each code name a change removed that a spec named before the change and still names; a mention the change itself wrote is not one.** → [§](#what-holds-the-documentation-honest) · `test/specRefs.test.ts`
- **The Stop hook asks once per diff, and the CI report never fails the build** — a check that cannot be satisfied teaches empty spec edits. → [§](#what-holds-the-documentation-honest) · _no test_
- **A backticked repository path in a specification exists; a path not yet written is in italics, and an italic path does not exist.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **Every relative link in `docs/`, `docs/spec/` and `docs/proposals/` resolves, its anchor included; `CLAUDE.md` stays under 400 lines and the root lists each directory note.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **A guard is added only when it has no false positive on the tree as it stands**, and its message says what to do instead. → [§](#guards) · _no test_
- **knip runs with every rule at `error`, and the fix for an unused type or helper is to drop the `export`**, never an ignore list. → [§](#why-the-tests-run-from-a-build-directory) · _no test_
- **The check lock never shows a lockfile that names nobody, and a lockfile naming nobody is never grounds on its own to remove it** — that window would let two runs each budget every core. → [§](#the-lock) · `test/checkLock.test.ts`
- **A test never resolves a repo file relative to its own module; it goes through `test/support/paths.ts`** because tests run from `.testbuild/`, where such a path reads nothing. → [§](#why-the-tests-run-from-a-build-directory) · _no test_
- **A test that dispatches a code agent injects `worktrees`** or it cuts a real branch in the developer's checkout that nothing deletes. → [§](#why-a-test-must-not-dispatch-through-the-real-worktree-manager) · _no test_
- **A test config sets `selfUpdate: { enabled: false }` unless self-update is the subject** — the default spends a `git ls-remote` against the real `origin` on every fresh `System`, with nothing red. → [§](#why-a-test-turns-the-self-update-check-off) · _no test_
- **Extending a provider adds to its `*Api` interface and its scripted fake in the same change**, so the provider tests touch no network. → [§](#testing-seams) · _no test_
- **The pre-commit hook formats the index, not the working tree, and never re-stages a partially staged file** — it refuses the commit rather than committing work left out of `git add -p`. → [§](#the-pre-commit-hook) · _no test_
- **A test run leaves nothing in the OS temp directory: `npm test` runs under a temp root of its own, removed when the run ends.** → [§](#test-temp-files) · `test/runTests.test.ts`
- **The proof report opens the database read-only and prints counts, days and verdicts only: no text, argument, ticket number, title or tool name of a project's own source leaves it.** → [§](#the-proof-report) · `test/proofReport.test.ts`
- **The hosted demo is the `npm run demo` world, answered in the page; every push to `v2` republishes it to GitHub Pages.** → [§](#the-hosted-demo) · `test/demoWorld.test.ts`
- **Without the `lubbdubb-story` cookie the demo answers exactly as it did; with it, #333 stands at that step of its life.** → [§](#the-story) · `test/demoWorld.test.ts`

## What a spec is

1. **A spec owns a subsystem, not a change.** Its title names a thing that exists ("Remote
   validation"), never an event ("Cancel is scoped by goal"). The test for a new spec: name the code
   it owns.
2. **A change edits the spec that owns the behaviour.** A new spec is only for a new subsystem.
3. **Present tense only.** No history: how it used to work belongs in the commit or pull request.
4. **Removals live in one list**, a short _Removed_ section, one line each, not a document per
   removal.
5. **Each fact has one owner.** Other specs link to it. Where two systems meet, the spec on the side
   that defines the contract owns the handoff and the other links.

## Slugs

A spec is named by slug, `docs/spec/supervisor.md`, and cited by it: `→ supervisor` in prose,
`→ docs/spec/supervisor.md#section` in a source comment, `[supervisor](supervisor.md)` in a link. A
slug implies no order or importance, so the index groups specs by `area:` (core, cockpit, fleet
turns, integrations) rather than reading top to bottom, and it is readable where it is cited.

**A slug is never reused.** `RETIRED_SPEC_NAMES` (`scripts/specMap.ts`) lists every name a spec has
given up, the numbered names among them, and `test/specMap.test.ts` refuses a spec under one, the way
`RETIRED_TOOL_NAMES` does for tools. A spec renamed adds its old slug there in the same change; a
rename that leaves a link behind is caught by `test/docsReferences.test.ts`.

A file under a retired name may stay as a **stub**: `# Moved`, then a link to the spec that replaced
it, and a heading for any anchor an old link still names. Stubs keep links working that cannot be
changed — `docs/mission.md` is edited only with the owner's consent — and are left out of the index
and the spec checks.

## The ownership map

Each spec opens with YAML frontmatter, the only copy of what it owns:

```yaml
---
summary: 'One line for the index'
area: core
owns:
  - src/supervisor/**
  - src/supervisor/tools/{askOperator,openConversation}.ts
---
```

`summary` is a one-line string, quoted as YAML allows; `area` is `core`, `cockpit`, `fleet turns` or
`integrations`, the group the index lists it under; `owns` is a list of globs (`*` within a
segment, `**` across segments, `{a,b}` alternatives), and a spec owns at least one path. A path is owned by the spec whose matching glob is
most specific: an exact path beats any wildcard, and otherwise the longer literal prefix before the
first wildcard wins. Paths mapped are those under `src/`, `web/src/`, `scripts/`, `.claude/` and
`.github/`.

Ownership is by behaviour; the map is its best guess in paths. It exists to ask the question, not
to answer it: a path that keeps prompting the wrong spec is a sign the map, the code or the spec is
cut in the wrong place.

`scripts/specMap.ts` reads the frontmatter and generates the rest:

- `npm run spec:index` rewrites the spec table in `docs/README.md` between its markers, from each
  spec's title, `area` and `summary`. A spec added, renamed or re-summarised is followed by this
  command; `test/specMap.test.ts` fails while the table is stale.
- `npm run spec:map [path…]` prints each path and its owner, `-` for none.
- `npm run spec:owners [--markdown] [path…]` takes changed paths (as arguments, or one per line on
  stdin) and names each spec that owns one of them while its own file is not among them. Plain, it
  prints the one question the Stop hook asks, or nothing; with `--markdown`, the report CI writes. A
  `CLAUDE.md` is a note, not code, and prompts no owner. Both callers go through this one entry, so
  the hook and CI cannot disagree about who owns a path.
- `npm run spec:report` prints the consolidation report: paths two specs claim equally, globs that
  match nothing, specs that own nothing, specs worth folding together (small ones, and ones most of
  whose paths another spec's broader glob would take without them), and the unowned paths by
  directory.

## Where a change is specified

A change to behaviour updates the document in `docs/spec/` that owns it, in the same change. No
test can decide whether a diff changed behaviour, so this is asked by the Stop hook
([below](#what-holds-the-documentation-honest)) rather than held as an invariant.

- Behaviour this specification describes: change the document that describes it.
- Behaviour no document here describes yet: extend the document that owns the subsystem, or add
  one named for that subsystem if none does, and state the behaviour in it outright.
- An invariant gains its test in the change that makes it testable. `_no test_` on a built behaviour
  is a debt, and the "Not yet built" marker at a document's top is removed by the change that makes
  it false.

## What holds the documentation honest

These documents assert hundreds of specific facts about the code — names, orderings, call sites,
invariants — and prose cannot be typechecked. The failure mode is not a doc that reads as
out-of-date; it is **confident wrongness**: a claim that stopped being true three pull requests ago,
stated in the present tense, acted on by the next reader. That reader is usually an agent, and
`CLAUDE.md` reaches every one of them before they read a line of code.

The position taken is that a claim is worth asserting mechanically when checking it is **cheap,
decidable, and cannot itself go stale**. These are, and `test/docsReferences.test.ts` holds them:

- **Every backticked repo-relative path exists.** A moved or deleted module leaves every document
  that pointed at it saying something false, with nothing going red. This is the largest class of
  rot by a distance and the only one where the check is a filesystem lookup.
- **`CLAUDE.md` stays under 400 lines.** Not a style rule — the file is loaded into every agent's
  context on every dispatch, so its length is a recurring cost, and it grows by nobody noticing. Growth past the ceiling means a passage belongs in a spec, or in a directory note.
- **Every relative link in a `CLAUDE.md` resolves, and the root lists every directory note.** A
  sharp edge that belongs to one directory lives in a `CLAUDE.md` beside that code — `src/store/`,
  `test/`, `web/` and the rest — which Claude Code loads only when an agent reads or edits a file
  there, so the always-loaded root pays for the edges that can be tripped from anywhere and nothing
  else. A note's links are written from its own directory, and a note the root does not list is one
  nobody is sent to.
- **The index and `spec/` agree.** A document neither listed nor existing is the navigation failing
  silently.
- **Every relative link and its anchor resolves** in the maintained documents, and no italic
  `src/`, `web/`, `test/` or `scripts/` path exists — once one does, it is backticked and the marker
  it stood under is reviewed.
- **Every spec opens with `## Invariants`.** Three to ten one-line rules, each the thing a change could
  break without noticing, each linking the section that explains it and then naming the one test that
  fails if it breaks — or saying `_no test_`. A reader gets a spec's must-knows in one screen, and the
  `_no test_` lines are the list of rules held only by prose. The line's shape and its section link are
  checked; whether the named test really asserts the rule is not, because that is not decidable — so a
  line names a test only once someone has read the assertion, and a test that stops asserting the rule
  takes the citation with it.

Structural assertions elsewhere in the suite cover the claims whose violation would be invisible in
behaviour: the lens properties (`test/workGraph.test.ts`, `test/stacks.test.ts`,
`test/prAttention.test.ts` — nothing in `src/dispatcher/` may read a view), the wire contract
(`test/wireContract.test.ts`), the MCP name agreement and one-module-per-tool split
(`test/mcpChannel.test.ts`), the request-validation ban on `as` casts
(`test/requestValidation.test.ts`), and the authentication route walk (`test/cockpitAuth.test.ts`).
Each exists because no behavioural test can fail on the property: a hand-rolled caller resolution
works right up until it works for the wrong agent.

**Lists that mirror code are tested against it**, both ways, by `test/specMirrors.test.ts`: the
tool tables in [tool-channel](tool-channel.md#the-tools) against `MCP_TOOL_NAMES` and
`DESKTOP_TOOL_NAMES`; the tool and event tables in [supervisor](supervisor.md#tools) against
`SUPERVISOR_TOOL_NAMES` and `SupervisorEventKind`; the row kinds in [feed](feed.md#rows) against
`FeedKind`; the top bar's tabs in [feed](feed.md#navigation), in order, against `NAV_TABS` and
`TAB_LABEL`; and every `Key` row of [configuration](configuration.md#reference) against `DEFAULTS` —
each key is a config key, each default written as one literal is the code's, and every top-level key
has a row or a heading. A default the table states in words ("unset", "21 days") is not compared. The
test reads a table as the first one under its heading, so a list that moves under another heading
moves the test with it.

**A spec has a shape**, checked by `test/specMap.test.ts` and `test/docsReferences.test.ts`: it opens
with `## Invariants`, the index lists it, it owns at least one path once the most specific glob has
won, and its title names a thing — not a number, and not starting with _Proposal_, _Stage_, _Change_,
_Migration_, _Removal_ or a version.

What a test cannot decide — whether prose describes code that exists — the Stop hook
`.claude/hooks/spec-reminder.sh` asks about, once per diff, when a Claude Code session ends on a
branch that differs from `v2`. It maps every path the branch changed (against its merge-base with
`origin/v2`, untracked files included) through [the ownership map](#the-ownership-map) with
`npm run spec:owners`:

- a changed path whose owning spec did not change: one question naming every such owner, "This
  touches `src/supervisor/…`, owned by supervisor (`docs/spec/supervisor.md`): update it, or say why
  not". "No behaviour change" in one line is an answer;
- otherwise, `docs/spec/` gained text with no `src/` or `web/src/` change and no "Not yet built"
  marker added: mark it, or say it only corrects the spec to the code.

Every new diff, gap or not, also ends with one ask: tell the user, in a line or two, which specs the
branch updated and what changed in each, or why none needed to — so the person sees the spec side of
every change without reading the diff.

It blocks the stop once per diff — the diff's hash goes into `lubbdubb-spec-stamp` in the git
directory, so the reply ends the turn and the same diff never asks twice. A hook that could not be
satisfied would teach agents to make empty spec edits. It is silent when `node` or `tsx` is missing.
It reaches every Claude Code session in the repository, the fleet's workers included, and nothing
else.

**CI runs the same check** on a pull request, for what the hook cannot reach — an edit by hand,
another tool, a session with hooks off. The `Owning specs (report only)` step of the `quality` job
in `.github/workflows/ci.yml` pipes the pull request's diff (`base...head`, from a full-history
checkout) through `npm run spec:owners -- --markdown` into the job summary. It reports and never
fails the build; it fails once the map has settled and false alarms are rare.

**The owner check cannot see a stale mention in a spec that does not own the change.** A rename in
one subsystem leaves its old name in every other spec that quoted it, and a change that touched no
spec leaves its own. `npm run spec:refs -- --base <commit>` (`scripts/specRefs.ts`) lists each
backticked code-shaped name (camelCase, PascalCase of two words or more, `UPPER_SNAKE`) a spec
named before the change and still names, which a removed line of the change's code diff held and no
file `git ls-files` lists (untracked ones included) outside `docs/` and every `*.md` holds now. Two things keep it quiet: only names the
change **removed** are reported, so a spec's standing mention of something gone long ago — a
"Removed" section, an external API's field — never is; and a mention the change itself wrote is
skipped, because writing "`X` was removed" is the fix, not the drift. The Stop hook adds what it
finds to its question, and the `Spec references (report only)` step of the same CI job writes it,
with `--markdown`, into the job summary. Paths are not its business: a backticked path that does not
exist already fails `test/docsReferences.test.ts`. It is blind to a single-word name (`Store`,
`owners`), to a name a comment or string still spells, and to a mention whose paragraph the same change
moved into another spec (it reads as one the change wrote); without `--base` it lists every name the
specs give that no code holds, deliberate ones included — the place an audit starts.

### The recurring audit

> **Not yet built:** nothing runs it yet.

A recurring audit reads the specs whose owned code changed since its last run against that code
(`npm run spec:refs` without `--base` is its cheapest first pass), as a safety net for what the hook, the CI report and the mirror tests miss.

### Guards

A `CLAUDE.md` sharp edge whose violation a selector or a grep can see is a failing check rather than
a paragraph every agent re-reads: a guard teaches at the line that breaks it, and the bullet it
replaces shrinks to a line or goes. A guard is added only when it has **no false positive on the
tree as it stands** — one that needs an exemption list is a guard nobody trusts — and its message
says what to do instead and links the spec that owns the reason. The current set:

| Guard                                                                                 | Where                                           | Spec                                                |
| ------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------- |
| `switch -C` / `--force-create`, `checkout -B`, `worktree add -B` in an argument array | lint, `src/`                                    | [worktrees](worktrees.md#handing-a-slot-over)       |
| `runGit` given `timeoutMs: 0` or `Infinity`                                           | lint, `src/`                                    | [git](git.md#a-git-that-never-exits)                |
| `ANTHROPIC_API_KEY` set as a property or assigned                                     | lint, `src/`                                    | [configuration](configuration.md#secrets)           |
| an `issue:${n}:…` template literal (bar `:comment:`)                                  | lint, `src/`                                    | [dispatch](dispatch.md#the-issue-origin-vocabulary) |
| a `--session-id` / `--resume` literal                                                 | lint, `src/` (`appendSessionFlags` disables it) | [runtime](runtime.md#launch-arguments)              |
| the library's own button, badge, card, dialog, … outside the file that wraps it       | lint, `web/`                                    | [look](look.md#what-to-draw-with)                   |
| `75` passed to `exit` or compared with a `…code`                                      | lint, `src/` and `scripts/`                     | [self-update](self-update.md#applying-it)           |
| `loadDeploymentConfig` called from a test                                             | lint, `test/` except `test/config.test.ts`      | [configuration](configuration.md#two-loaders)       |
| a write to `tasks` outside `TaskStore`, or one that does not clear its list           | `test/taskListReads.test.ts`                    | [store](store.md#held-lists)                        |
| a colour literal outside a custom-property declaration                                | `test/cockpitTheme.test.ts`                     | [cockpit](cockpit.md#tokens)                        |
| an endless animation that repaints, or a page that redraws while idle                 | `test/cockpitMotion.test.ts`                    | [cockpit](cockpit.md#motion)                        |
| a route reading its own request                                                       | `test/requestValidation.test.ts`                | [http-api](http-api.md#request-validation)          |
| an import of a module under `src/types/` or `src/wire/` rather than its barrel        | lint, all but `src/types*` and `src/wire*`      | [http-api](http-api.md#the-wire-contract)           |

The lint guards are the `SERVER_GUARDS`, `UPGRADE_EXIT` and `DEPLOYMENT_CONFIG_IN_TESTS` selectors in
`eslint.config.js`, plus a `no-restricted-imports` pattern that keeps every import site on the
`src/types.ts` / `src/wire.ts` barrels rather than a module behind them. The one line where a guarded
construct is meant to live — `appendSessionFlags` writing `--resume` / `--session-id` — carries an
`eslint-disable-next-line`, so the rest of its file stays guarded. They read the syntax, not the data
flow: an argument array built by `push`, an origin built by concatenation, a deadline held in a
variable all pass. That is the price of a guard with no false positives, and why the bullets that
remain still name the rule.

Considered and left as prose: an empty `catch` is already `no-empty` from `js.configs.recommended`,
but a catch holding only a comment is how the tree marks a deliberately ignored failure today, so a
stricter rule would start with exemptions; `--allowedTools` in `claudeArgs` is operator
configuration, not source.

**What is deliberately left unchecked.** Everything that is a claim about _meaning_ — that a
predicate is asked in two places off one definition, that an ordering is load-bearing, that a
default was chosen for a stated reason. A test that tried to assert those would have to re-state
them, which makes it a second copy that can rot in step with the first while looking like a guard.
Those claims are held true the only way they can be: by the spec being updated in the same change
as the code ([where a change is specified](#where-a-change-is-specified)), and by review. The honest
statement is that the reasoning in these documents is **testimony, as old as its last edit** — read
it to understand why a decision was made, and check the code before relying on a detail.

## The mission

[`docs/mission.md`](../mission.md) is what every change is checked against, so it changes only with
the owner's consent. Two hooks hold that, in every Claude Code session in the repository:

- `.claude/hooks/mission-start.sh`, at session start, puts the mission in front of the agent.
- `.claude/hooks/mission-guard.sh`, before a tool runs, asks the person before an edit, write or
  shell command changes `docs/mission.md`, and refuses to open a pull request whose body has no line
  starting `Mission check:`, saying how the change serves the mission or where it strays and why. A
  shell command is judged one part at a time (split at `&&`, `||`, `;`, `|` and new lines), so
  reading the mission and writing another file in one command does not ask. A body passed as a file
  (`body=@file`, `--body-file`) is read from that file.

## Customer names

LubbDubb is generic, so nothing committed to it names a customer, their product, their people or
their incident. A problem the owner reports from a customer — a screenshot, a story, a log — is
written into code, tests and docs as the general shape it shows, with neutral placeholders
(`Acme`, `example.com`). A customer-specific behaviour belongs in that customer's own repository
([the mission](../mission.md#principles): the project defines how).

The rule is prose first, in `CLAUDE.md`, because a name nobody listed cannot be matched. Names that
are known are listed where the repository never sees them: one per line (or comma-separated) in
`.private-terms` at the checkout's root, which is gitignored, and in the `LUBBDUBB_PRIVATE_TERMS`
environment variable, for a cloud session whose fresh clone has no such file. Lines starting `#` are
comments. A term matches case-insensitively as a whole word. `.githooks/private-terms.mjs` checks
them in three places:

- **`.claude/hooks/private-terms-guard.sh`**, before a tool runs, refuses an edit or write whose input
  holds a term, and a shell command that commits, tags or talks to GitHub (`git commit`, `git tag`,
  `gh pr|issue|release|api`) whose text holds one. Other shell commands pass, so searching logs for a
  customer's name still works.
- **`.githooks/pre-commit`** refuses a commit whose added lines hold a term, before it formats.
- **`.githooks/commit-msg`** refuses a commit message that holds one.

With no terms listed all three pass. CI has no list, so it does not check; `--no-verify` skips the
git hooks.

## Fresh clone

`node_modules` is not committed, and **`better-sqlite3` is a native module**, so a clean checkout
needs `npm ci` (or `npm install`) before anything runs. `esbuild`'s binary download is an install
script, which npm 12 refuses to run unless the package is listed in `package.json`'s `allowScripts`. Entries are listed **by name, not
by version**, so a dependency bump does not quietly bring the block back: without the entry, `npm ci`
succeeds with a warning and the server fails at its first `require` of a binding that was never built.

`better-sqlite3` from 13 ships prebuilt binaries in its tarball and loads them
before any `build/`. It still carries a `binding.gyp`, and npm ignores its `"gypfile": false` when
installing from the lockfile, so it synthesises a `node-gyp rebuild` — which fails on any machine
without a C++ toolchain, even though the build would do nothing. `allowScripts` therefore **denies** it
(`false`, not absent: absent warns on every install). Flipping it to `true` breaks `npm ci` on every
Windows machine without the Visual Studio C++ workload. npm older than 12 has no `allowScripts` and
runs the build, so it needs that toolchain.
`npm run web:build` bundles the cockpit SPA into `web/dist`, which the server serves in production.

Node 22 or newer — `engines.node` in `package.json` is the exact floor; `better-sqlite3` 13 is what
needs 22. CI runs Node 22.

## The one gate

```bash
npm run check   # format:check, lint, typecheck, typecheck:web, knip, test
```

CI enforces exactly the same six commands on every PR, as separate steps across two jobs — CI stays
the source of truth for _what_ is verified. Locally `scripts/check.ts` runs them concurrently and
cached, which changes only the scheduling and the reporting:

- **A weighted pool, sized to the core count.** Each static stage counts as one job; `test` counts
  as `availableParallelism() - 1`, because node's test runner spawns its own worker pool and
  counting it as a single job oversubscribes the box badly enough to be slower than the chain.
  That figure is measured, not taken from the docs — node 22.15 runs exactly seven test files at a
  time on an eight-core box. Stages are declared slowest-first and admitted in that order, so the
  long poles (`knip`, then the typecheckers) start while there is still room and the cheap stages
  fill in behind them. On a single core the pool admits one at a time.
- **One run at a time, machine-wide**, arbitrated by `scripts/checkLock.ts`. The budget above is
  only honest for a run that is alone: two of them would each claim every core, each waiting on work
  the other had queued. A second run prints
  `check: already running (pid N) — waiting for it to finish` and starts when the first is done —
  it waits rather than exiting, so a script that shells out to `npm run check` cannot silently skip
  the gate.
- **`CHECK_CORES` overrides the budget** for a machine that is not idle — a game client, a build in
  another checkout. It sizes the stage pool only: node's test runner picks its own worker count and
  no flag reachable through `npm run test` overrides it (`--test-concurrency` is rejected inside
  `NODE_OPTIONS` and ignored as a trailing argument), so `CHECK_CORES=4` means the test stage runs
  with nothing beside it, not with four workers. A value that is not a positive integer is reported
  and ignored rather than clamped.
- **Every stage runs even when one fails**, and each failure is reported, so a formatting slip does
  not hide a type error until the next run.
- **Output is buffered per stage** and printed under its own heading, failures first, then a timing
  summary. Six concurrent writers to one terminal is unreadable, so only a progress line per stage
  streams live.
- **Every static stage is cached**, under `node_modules/.cache/` — which means `npm ci` invalidates
  the lot and no `.gitignore` entry is needed. Prettier and ESLint take `--cache`; both typecheckers
  run `--incremental` with an explicit `--tsBuildInfoFile` (explicit so the `build` script, which
  emits, cannot share a `.tsbuildinfo` with a `--noEmit` pass); knip takes `--cache`, which helps
  least of the five because its analysis is whole-graph by nature. Caches are correctness-neutral
  and tested as such — each one catches an error introduced after a clean run. `rm -rf
node_modules/.cache` forces cold.

### The lock

A lockfile in the OS temp dir (`lubbdubb-check.lock`), whose name only one of two racing runs can
win — picked by the kernel rather than by a read-then-write both runs would win. It lives there
rather than under `node_modules/.cache/` with the other check artefacts because what is being
rationed is the machine's cores, not a checkout's caches — and because `.claude/worktrees/*` has no
`node_modules` of its own, so a checkout-relative lock would hand every agent session a private
lockfile and stop nothing.

**The record and the name are claimed in one step.** The holder's `{pid, startedAt}` is written to a
private file beside the lock and `link`ed into place; `link` fails `EEXIST` when the name is taken,
which is the arbitration `O_EXCL` gave — minus `O_EXCL`'s window. Creating the file and then filling
it in would leave an instant where the lockfile exists and names nobody, and a waiter arriving in it
would read that as an abandoned lock and unlink a live holder's file: two runs, both budgeting every
core, which is the one thing the lock is for. So a lockfile that is visible and empty must not be a state
this code can produce.

A lock that can wedge the gate is worse than the contention it fixes, so a lockfile is never fatal.
Three things clear one:

- **Release on the way out** — a normal or failed exit, `SIGINT`, or `SIGTERM`. The signal handlers
  re-raise after releasing, so an interrupted check still exits with the status the shell expects.
- **A liveness probe** on the recorded pid (`kill(pid, 0)`), for the `SIGKILL` that runs no handler.
  `EPERM` counts as alive: the holder belongs to another user.
- **An hour-long age ceiling**, for the case liveness gets wrong. A killed run's pid is eventually
  reused by something unrelated, which would otherwise look like a holder forever.

All three name a pid and judge it, and **a lockfile that names nobody is never grounds enough on its
own** — that judgement is what would turn the window into a lock-breaker. A file whose bytes are not
a holder record is left alone until they are a few seconds old: no reading of a lockfile this code
wrote can be unnamed, but a hand-edited file, or one an older build wrote, can be, and from the
outside those are indistinguishable from an arrival. Waiting is the safe way round, and
bounded, so litter costs one pause rather than a wedged gate.

Whatever the grounds, the unlink is gated on identity: the file is cleared only if it is still the
one that was judged — same bytes, same inode, same mtime. Judging and deleting are two reads of a
shared name, and everything that goes wrong lives between them: the holder released and someone else
took the lock, or the file named nobody a moment ago and names its holder now.

`test/checkLock.test.ts` covers each of these by spawning real processes — the failure is
cross-process by construction and a single-process test would pass against something that is not a
lock at all. The window has two tests of its own rather than a timing assumption: one reads the
lockfile in a loop across a real take and requires every reading of it to be a whole record, and one
recreates the window's exact shape on disk — a lockfile that exists and names nobody — and requires a
waiter to leave it alone.

The shape of the cost, which is why the above is worth having: the test suite is the floor on wall
time, and the entire static half finishes inside it — a warm run costs about what `test` alone costs.

### Why the tests run from a build directory

`test` does not run the TypeScript sources. `scripts/testBuild.ts` transpiles `src/`, `test/`,
`scripts/` and `web/src/` into `.testbuild/` with esbuild, and `node --test` runs the plain JavaScript
under `.testbuild/test/`.

The reason is that a suite run under `--import tsx` is **transpile-bound**, not work-bound. Node's test
runner gives each test file its own process, and each of those processes would re-transpile the same
module graph from scratch: a file that does nothing but import `src/system/system.ts` costs about two
seconds, nearly all of it transpile, and the parallelism is spent repeating one piece of work per file.

Transpiling once costs **under a second** for the whole repo, and the suite then runs on plain
JavaScript. The build is unconditional: it deletes `.testbuild/` and rebuilds on every `npm
test`, because a staleness check that gets it wrong hands you a passing run of code you no longer
have, and a second of esbuild is not worth that risk.

Two consequences to know:

- **A test never resolves a repo file relative to its own module.** `import.meta.url` points into
  `.testbuild/test/`, not `test/`, so `new URL('../web/src/App.tsx', import.meta.url)` reads nothing.
  Anything reaching for a file in the checkout — a source file a structural test greps, a fixture, the
  example config, the docs — goes through `test/support/paths.ts`, whose `REPO_ROOT` walks up to the
  nearest `package.json` and therefore answers the same from either tree. `repoPath(...)` joins onto
  it and `repoText(...)` reads.
- **Coverage is keyed on the build, and reported against the sources.** `.c8rc.json` includes
  `.testbuild/src/**/*.js`, because c8 filters on the path it loaded before it consults a source map;
  patterns naming `src/**/*.ts` match nothing that ran and report a flat zero rather than failing.
  The report itself still names `config.ts` and its own line numbers, off the maps esbuild emits.
- **A test that spawns a sibling script derives the extension from its own.**
  `test/checkLock.test.ts` runs `checkLockChild` as a real process, and that file is `.ts` in the
  checkout and `.js` in the build; it also passes `--import tsx` only for the former, because loading
  the built child through tsx would resolve its imports back to the sources and give it a second copy
  of every module.

`.testbuild/` is gitignored and ignored by `eslint.config.js` alongside the other build outputs. It
is not what `npm run build` produces: that is `tsc` into `dist/`, type-checked and used for shipping.
esbuild here only strips types, which is safe precisely because `typecheck` is a separate stage of the
same gate.

Failure modes that are not obvious:

- **knip** fails the build on **every** class of unused code it can find. Adding an `export` nothing
  imports, a type nothing names, or a dependency you do not end up using turns `check` red. Remove
  dead code or wire it up. **Every** rule is `error` — there is no `warn` tier, so nothing
  accumulates unnoticed: files, dependencies, devDependencies, optionalPeerDependencies, unlisted,
  unresolved, binaries, exports, types, namespace exports/types, duplicates and enum members.
  `includeEntryExports` widens it beyond knip's defaults: an entry file's own exports are checked
  too, so a helper exported from a test or a script is held to the same standard.

  The usual fix for a type or a helper reported here is to **drop the `export` keyword**, not to
  delete it: a type naming an exported function's parameters or return value stays perfectly usable
  by callers without being exported, and structural typing means nothing downstream breaks.
  ESLint's `no-unused-vars` then catches whatever is left genuinely dead. A re-export counts: a
  name `src/wire.ts` or `web/src/types.ts` passes on that nothing downstream imports is reported
  too, and the fix is to drop it from the list.

  **Unused class members are not checked** — knip has no rule for them. Prefer declaring
  `implements` where a class satisfies an interface structurally; it keeps the contract checked by
  the typechecker.

  `plugin/**` is in `ignore`. Its `*.test.ts` files run on the Claude Code
  host's harness, not `node --test`, but knip's Node plugin adds every `*.test.ts` as an entry
  because `npm test` uses `node --test`, and then reports the host-provided `claude-code` import as
  unlisted.

- **Two typecheckers.** `typecheck` covers the server (`tsconfig.json`) and `typecheck:web` the cockpit
  (`web/tsconfig.json`). They are separate passes, so a change spanning `src/` and `web/` must satisfy
  both.
- **Two TypeScripts are installed, on purpose.** `typecheck`, `typecheck:web` and `build` run
  TypeScript 7, the native compiler, installed as the alias `typescript7`. The plain `typescript`
  dependency is pinned to 6.0 because TypeScript 7 ships no compiler API and `typescript-eslint`
  parses through it; point `typescript` at 7 and lint crashes on load. Both declare a `tsc` bin, so
  the scripts never call a bare `tsc`: they go through `scripts/tsc.ts`, which finds `typescript7`
  by node's own module lookup — an agent worktree borrows the parent checkout's `node_modules`, where
  neither `.bin/` nor a fixed path reaches. Drop the 6.0 pin once `typescript-eslint` supports 7.
- **CSS imports are declared in `web/src/vite-env.d.ts`.** TypeScript 6 and later turn on
  `noUncheckedSideEffectImports`, so `import './styles.css'` needs a module declaration. It is one
  line there rather than `vite/client` in `types`, which would widen `ImportMetaEnv` to any key and
  stop a misspelt `import.meta.env` name failing the typecheck.
- **lint walks the repo root, so nested checkouts are ignored by path.** `eslint.config.js` ignores
  `.lubbdubb/**` and `.claude/worktrees/**` alongside the build outputs: both hold worktrees of this
  same repository, and linting them reports every finding a second time under a path that is not the
  one to fix: one abandoned worktree buries `src/`, `test/` and `web/` under thousands of duplicate
  errors — the gate stays useful only while its output is about the checkout you are in.
- **format:check** is Prettier in check mode over `src/**/*.ts`, `test/**/*.ts`, `web/**/*.{ts,tsx}`,
  `scripts/*.ts` and root-level `*.{json,md}`. Run `npm run format` to fix; do not hand-format. The
  pre-commit hook below normally means it never fails.
- **Complexity limits only ratchet down.** `eslint.config.js` sets `complexity` (15), `max-depth`
  (4), `max-lines-per-function` (80) and `max-lines` (500) as errors over `src/`, `web/` and
  `scripts/`. Every breach older than the limits is frozen in `eslint-suppressions.json`
  (ESLint's bulk suppressions), so lint fails only on a _new_ one. Fix a frozen breach and lint then
  fails on the stale entry until `npm run lint:prune` removes it — the file only shrinks. Never add
  to it by hand or with `--suppress-all`; split the function instead. The file is in
  `.prettierignore` because ESLint rewrites it in its own format.

CI additionally runs `npm run smoke` and coverage, and there are CodeQL and security workflows.

The coverage report is uploaded for pull requests only and kept for three days, because nothing reads
it after the merge. The upload leaves out `coverage/tmp`, c8's raw V8 output: it is most of the
folder, and the report is already made from it.
CodeQL is a hard gate: code scanning is enabled on the repository, the analysis uploads its
results, and a failure fails the check. The security workflow is split — the runtime-dependency
advisory gate blocks, while the full-tree scan and dependency review stay advisory.

## The pre-commit hook

`.githooks/pre-commit` formats what you are about to commit, so that formatting is not something CI
tells you about ten minutes later. `package.json`'s `prepare` script points `core.hooksPath` at
`.githooks/`, so `npm ci` installs it; `git commit --no-verify` skips it. It is deliberately the one
stage of the gate that runs here — the others are whole-tree analyses that a per-commit hook cannot
run cheaply, and a slow hook is a hook people disable.

Two decisions in it are not obvious:

- **It reads the index, not the working tree.** Each staged path is fetched with `git show :<path>`
  and piped through `prettier --stdin-filepath`. That blob is LF-normalised — byte-for-byte what CI
  checks out — whereas the file on disk in a Windows checkout with `core.autocrlf=true` has CRLF
  endings, which Prettier's `endOfLine: "lf"` default reports as unformatted. A hook checking the
  working tree would fail every commit on a Windows machine over a difference CI never sees.
- **A partially staged file is formatted but not re-staged.** The hook re-stages only files with no
  unstaged edits beside them, and the partial/whole split is computed _before_ Prettier writes
  anything — afterwards everything looks partially staged. Files it cannot re-stage are named and
  the commit is refused, rather than quietly committing work you left out of `git add -p`.

Prettier is located once per run through node's own resolution, not `node_modules/.bin/`. A worktree
under `.claude/worktrees/` has no `node_modules` of its own and borrows the parent checkout's, where
the `.bin/` shim does not reach; the honest fallback is `npx`, which costs about a second per file
and is the difference between a hook people keep and one they disable.

`.gitattributes` pins `.githooks/*` to `eol=lf`: git runs hooks through `sh`, and a CRLF shebang
line is unparseable on any non-Windows checkout.

## The review hook

`.claude/settings.json` registers `.claude/hooks/review-reminder.sh` as a Claude Code `PreToolUse`
hook on `Bash`, `mcp__github__create_pull_request` and `mcp__github__push_files`. It acts only when
the agent is about to submit work, never at the end of an ordinary turn, so questions and design or
prototype iterations are left alone. A `Bash` call counts only when its command runs `git push` as a
command (start of line or after `;`, `&`, `|`, `(`), not when the words merely appear in its text.
When the branch's diff against `origin/main` touches `src/`, `web/` or `scripts/`, it denies that
first submit once and asks the agent to run `/simplify` then `/code-review`, apply what they find,
and try again. It records the branch name in `lubbdubb-review-stamp` in the git dir, so it asks once
per branch: the retry goes through, and later pushes answering PR review do not re-trigger it. A
hook cannot invoke a skill itself; it can only hand the agent a reason to.

## Scripts

| Script                     | Does                                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm start`                | Builds the cockpit bundle, then runs the server via tsx.                                                       |
| `npm run start:server`     | The server alone, serving whatever `web/dist` already holds.                                                   |
| `npm run serve`            | The cockpit bundle, then the server **under a supervisor** that can replace it.                                |
| `npm run serve:server`     | The supervised server alone. See [self-update](self-update.md#applying-it).                                    |
| `npm run dev`              | The server with `--watch`, no cockpit build (see below).                                                       |
| `npm test`                 | Builds `.testbuild/`, then `node --test` over `.testbuild/test/*.test.js`.                                     |
| `npm run test:build`       | `scripts/testBuild.ts` — the esbuild pass into `.testbuild/` (see above).                                      |
| `npm run test:coverage`    | The suite under c8 (`.c8rc.json`; `src/server/main.ts` excluded).                                              |
| `npm run smoke`            | The real end-to-end run (see below).                                                                           |
| `npm run build`            | TypeScript 7's `tsc -p tsconfig.json` (see the two TypeScripts above).                                         |
| `npm run web:dev`          | Vite dev server for the cockpit.                                                                               |
| `npm run web:build`        | Production bundle into `web/dist`.                                                                             |
| `npm run demo`             | The cockpit on the fixture world, no harness behind it (see below).                                            |
| `npm run audit`            | The advisory gate over runtime dependencies (see below).                                                       |
| `npm run audit:all`        | The same scan over the whole tree, dev toolchain included.                                                     |
| `npm run check`            | The one gate: the six stages above, concurrently, via `scripts/check.ts`.                                      |
| `npm run smoke:supervisor` | The real supervisor brain on a fake world ([below](#the-supervisor-walk-and-smoke)).                           |
| `npm run proof`            | An anonymous report of what a deployment's records prove ([below](#the-proof-report)).                         |
| `npm run demo:build`       | The hosted demo's static build ([below](#the-hosted-demo)).                                                    |
| `npm run video`            | The demo video; `video:steps` checks its tour ([below](#the-demo-video)).                                      |
| `npm run spec:index`       | Regenerates the spec index; `spec:map` and `spec:report` read the ownership map ([above](#the-ownership-map)). |
| `npm run migrate:v1`       | Copies a v1 database to the v2 path ([configuration](configuration.md#migrating-from-v1)).                     |
| `npm run lint:prune`       | Drops suppressions for complexity breaches that were fixed (see above).                                        |
| `npm run format`           | Prettier over the formatted globs (see above).                                                                 |

### The advisory gate

`npm run audit` and `npm run audit:all` are `scripts/audit.ts`, which asks
[OSV](https://osv.dev) about every package in `package-lock.json` and exits non-zero on anything at
**high** or above. `.github/workflows/security.yml` runs the first as a hard gate and the second for
the log.

**It reads the lockfile, not `node_modules`.** `npm ci` installs exactly what the lockfile says, so
auditing the file audits the artefact — and it is the lockfile's `dev: true` that separates a
package an attacker can reach in a deployed harness from one that ships to nobody. `devOptional` is
reachable from both and counts as runtime. Only entries under a `node_modules/` path are queried:
the root project and any workspace package are local code OSV has never heard of, and a local path
sent as a package name matches nothing and comes back clean.

**A check that could not run fails.** A network error, an advisory whose severity we cannot read,
an OSV response we cannot parse — every one of them exits non-zero rather than reporting zero. It is
its own script rather than `npm audit` because `npm audit` posts the tree to a registry endpoint npm
itself is retiring, which can refuse a valid lockfile with an error nothing local reproduces: a gate
that depends on a remote we do not control and cannot reproduce fails for reasons unrelated to the
tree.

**The full-tree scan stays advisory on purpose.** The dev toolchain ships to nobody, so a
transitive advisory nobody can upgrade past — the shape eslint's bundled `minimatch@3` had — is
worth reading rather than worth blocking every PR on. Promote it to a gate when that stops being
true.

**`npm run serve` rebuilds the cockpit on every upgrade it applies**, for the reason the next
paragraph gives: an upgrade that relaunched on the previous bundle would be silent, and the change
the operator upgraded for is usually one they expect to see ([self-update](self-update.md#applying-it)).

**Nothing needs restarting to pick a new bundle up.** `@fastify/static` reads `web/dist` from disk
per request and snapshots nothing at boot, so `npm run web:build` against a running server is served
by the request after it. Cancelling `npm run serve` and starting it again works because of the
`web:build` in front of it, not because of the relaunch — which is also why cockpit work belongs in
`npm run web:dev` rather than in a watcher bolted to the supervisor. What a browser holding the
previous `index.html` then asks for is handled in
[http-api](http-api.md#the-spa-fallback).

**`npm start` builds the cockpit first, and that is not a convenience.** The server needs no
build step — tsx runs it from source — but the SPA does, and `web/dist` is gitignored, so it is
whatever the last `web:build` on that machine produced. The server serves it on an `existsSync`
check alone (`app.ts`): there is no version stamp and no comparison against `web/src`, so a
bundle months out of date is indistinguishable from a fresh one and fails silently, at a distance,
in the browser — a `web/dist` older than the cockpit token guard attaches no `Authorization` header
and no `?t=` to the socket, and the symptom is every request 401ing and every WebSocket upgrade
refused, on a machine where restarts and hard refreshes change nothing. Building first removes the failure rather than documenting it; the build
is well under a second, which is what makes paying it every start the right trade.

`npm run dev` deliberately does **not** build: `--watch` restarts the server on every `src/` edit,
and rebuilding the bundle on each of those would make the loop useless. Cockpit work belongs in
`npm run web:dev`, where Vite compiles from source and no artifact can go stale. `start:server` is
the escape hatch for the case where the build must not run — a checkout installed with
`--omit=dev` has no vite.

### The chunks

`web/vite.config.ts` cuts the bundle along `node_modules` and four directories under `web/src/` —
`cockpit`, `components`, `console`, `view` — with `components/`'s `*Tab` and `*Page` modules split off
into their own `insights` chunk, so `web:build` emits a handful of chunks rather than one file.
Three things about that cut are load-bearing:

- **Every chunk is eager.** They are static imports of the entry, so the browser fetches the whole
  graph on load, as it would one file. A _lazy_ chunk — one fetched when a
  panel opens — would fail mid-session against a `web/dist` rebuilt underneath it, which is the one
  staleness case [http-api](http-api.md#the-spa-fallback) does not already answer with "reload once".
  Nothing here is worth a second one.
- **Only `.ts`/`.tsx` are matched.** `main.tsx` imports `styles.css`, `console.css` and `theme.css`
  in that order, and the last overrides the first two. A CSS module grouped into a chunk takes that
  chunk's position in the emitted sheet instead of its import position, so grouping one silently
  reorders the cascade — visible only on whichever surface the two sheets tie on.
- **Group order decides what a chunk holds.** A group also takes every module its own modules import
  that no earlier group claimed. Put `insights` first and it swallows most of `cockpit`; put it after
  `console` and `console` takes the tabs and `insights` is never emitted.

The cut is for caching and for keeping each chunk under Vite's 500 kB warning **honestly**: the
warning is left at its default so it still means something when a directory really does outgrow it.
A directory not in the list is not a mistake — rolldown folds a group whose modules only one other
chunk reaches, so a name added there can be a silent no-op. `web:build`'s own per-chunk sizes are
what settle whether a new cut is worth making.

### The demo cockpit

`npm run demo` (`scripts/demo.ts`) is for planning and reviewing cockpit design without a live
deployment: a fresh harness has no goals, agents or PRs, and a surface drawn against an empty store
cannot be judged. It runs the cockpit's own Vite dev server (`web/vite.config.ts` in mode `demo`, which leaves out its proxy to the server) and
answers the API itself from [the fixture world](cockpit.md#the-fixture-world) —
`buildFixtureState` in `test/support/cockpitFixtures.ts`, the same `AppState` the render tests use.

- **The fixture world is the demo's only data.** It is typed against `src/wire.ts` and kept coherent by
  the tests that render it, so the demo cannot drift from what a real harness ships. A second demo
  data set would be a third copy of the wire shape for nothing to keep true. To show a new state, add
  it to the fixture world under that spec's rules.
- **`GET /api/state` always answers the whole state**, `?sections=` or not — the cockpit merges a
  patch over what it holds, so the whole state is a correct answer to a partial ask. The other reads
  it answers, and the 404 and 409 it gives the rest, are [the hosted demo's](#the-hosted-demo).
- **`/ws` is accepted and kept silent**, so the cockpit reads as connected rather than drawing its
  link-down state. No frames are ever sent.
- **Editing the fixture file reloads the page** with the new world; cockpit edits hot-reload as under
  `web:dev`.

## Conventions

- **ESM with explicit `.js` import extensions**, even from `.ts` sources:
  `import { Store } from './store/store.js';`. New files must follow this or module resolution breaks.
  `type: "module"`, TypeScript `nodenext`.
- **Explanation belongs in the spec, not in a comment.** The code is comment-light; an inline
  comment is for a local, non-obvious workaround at the line it applies to, and never restates
  _what_ the code does.
- **Typed `emit`/`on` overrides** on `EventEmitter` subclasses (see `AgentManager`, `Harness`,
  `ErrorLog`) — keep event payloads typed at the call site when you add events.
- **Domain types live in `src/types/`**; the shapes the HTTP routes ship live in `src/wire/`, which
  the cockpit re-exports through `web/src/types.ts`. Each directory is one module per subsystem behind
  a barrel — `src/types.ts`, `src/wire.ts` — that re-exports it with `export type *`, and import sites
  name the barrel, never a module behind it. A new type goes in the module its subsystem owns; a new
  module is a new `export type *` line in its barrel. All of it is declaration-only and type-imported,
  so the SPA still bundles no server code — `test/wireContract.test.ts` enforces it.
- **`src/system/system.ts` is the composition root.** Every module is wired there through its interface, so
  any one is swappable. A new component is threaded through it. `buildSystem` is a sequence of
  per-area phases — foundation (store, connector, worktrees), agent runtime, the two MCP channels,
  the agent manager, the fleet desks, intake/PR desks, environment desks, bench desks, the harness,
  the pulse wiring, local runs — called in construction order, which is load-bearing: a component
  goes after everything it reads at construction, and desks keep the pulse order their specs state. A
  closure that needs a component a _later_ phase builds reads it through the `late` binding
  (`lateBinding()`), which `buildSystem` binds once, as a whole `Late` assembled by `lateParts`, after
  the last phase returns — so a component left out is a type error, not an `undefined` found at the
  first call. Nothing may call such a closure during construction; one that does throws rather than
  reading a half-built fleet. `buildSystem`, the channels, the harness and the pulse wiring stay in
  `src/system/system.ts`; the other phases are written in its siblings — `systemFoundation.ts` (foundation,
  agent runtime, `BuildOptions`, `Late` and its binding), `systemFleet.ts` (agent manager, fleet
  desks, dispatcher), `systemDesks.ts` (intake, environment and bench desks) and
  `systemLocalRuns.ts` — and are only ever called from `buildSystem`.

## Testing seams

Tests build a full `System` with fakes injected via `buildSystem(config, opts)`:

| Option                            | Replaces                                                                                                                                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `streamSpawner`                   | The real child process for the stream-JSON runtime → `FakeStreamSpawner` (`test/support/fakeStream.ts`), scripted per test ([runtime](runtime.md#fakes)). The test door injects one unless the test passes its own.        |
| `sink`                            | The outbound seam (defaults to the composite connector).                                                                                                                                                                   |
| `gitObserver`                     | `GitCliObserver` → `FakeGitObserver`. Injecting one also turns the reconciler's `git fetch` off.                                                                                                                           |
| `worktrees`                       | `WorktreeManager` → `FakeWorktreeManager` (`src/worktree/fakeWorktreeManager.ts`). Records `ensure`/`remove`, leases slots from a pool as the real one does, and hands back a real empty directory; touches no repository. |
| `upstream`                        | The `gh` CLI against LubbDubb's own tracker → `FakeUpstreamIssues`, injected by the test door unless the test passes its own.                                                                                              |
| `stateReader`, `tenants`          | The commands an environment's `validate` block declares → `FakeStateReader`, `FakeTenantKeeper`.                                                                                                                           |
| `errorMirror`                     | The stderr echo (tests silence it).                                                                                                                                                                                        |
| `pluginCli`                       | `ClaudePluginCli` → `FakePluginCli` (`src/plugin/fakePluginCli.ts`). A test reaching `/api/plugin` without it runs the real `claude plugin` against the developer's own plugin store.                                      |
| `configFile`, `projectConfigFile` | The two config files a save and the watcher touch ([configuration](configuration.md#the-watcher)).                                                                                                                         |

The rest of `BuildOptions` (`src/system/systemFoundation.ts`) follows the same pattern — each real
world reached is a seam a test can replace. A test builds its `System` through `buildSystem` in
`test/support/system.ts`, never the product's, so the fakes that must be there are
([runtime](runtime.md#fakes)).

Plus `dbPath: ':memory:'` for an in-memory database.

### Why a pulsing test with an `errors` block fakes git

A pulsing test that declares an `errors` block injects `FakeGitObserver` as well: [agent
triage](app-errors.md#agent-triage)'s assembly reads the linked payload, and linking asks the clone
— the real one, in whatever checkout the suite runs in, without the fake.

### Why a test must not dispatch through the real worktree manager

`config.repoRoot` defaults to `process.cwd()`, so a test that dispatches a code agent without
injecting `worktrees` cuts a **real branch in whatever checkout the suite is running in** — the
developer's own — and nothing ever deletes it. It also decides whether the suite passes at all:
`ensure` resolves `base` through `resolveCommit` and **throws** when it names no commit, which the
executor audits as a rejected dispatch, writing no agent row. A CI `pull_request` checkout is a
detached HEAD with no `main` and no `origin/main`, so every such dispatch is rejected there and a
test reading `listAgentsByStatus(...)[0]!` fails with an opaque `TypeError`.

Both go away at the source: a test with a fake worktree manager never resolves a base commit, so the
checkout's shape stops mattering. Inject the fake unless git behaviour **is** the subject — reuse-first
`ensure`, the slot lease and the clean/switch sequence ([worktrees](worktrees.md#the-lease)),
`hasCommitsBeyond`. Those tests point `repoRoot` at a throwaway repository from
`test/support/gitRepo.ts` and use the real manager.

### Why the refused-wipe tests skip under root

`test/slotProcessSweep.test.ts` makes a slot's `git clean -ffdx` fail by leaving an unwritable
directory in it. Root ignores directory permissions, so under root the wipe succeeds and the tests
that rely on it would fail with an `ENOENT` — in every cloud agent session, which runs as root. They
**skip** under root, with a reason saying so; the suite reports no failure, and CI, which runs as a
normal user, still exercises them.

### Why a test turns the self-update check off

`selfUpdate.enabled` defaults to **on**, and `UpdateDesk.run` is awaited inside `Harness.runCycle`
beside the other bookkeeping — so a test that builds a `System` and runs a single cycle spends a
`git ls-remote` **against the real `origin`** before the cycle does anything else. The interval is a
floor on traffic, not on the first reading: `lastCheckedMs` starts at zero, so the first cycle of
every fresh `System` is always due. A test builds a fresh `System` per case, which turns one round
trip per interval in production into one per test.

Nothing is red either way — the reader answers `unavailable` rather than throwing, so an offline
machine passes exactly as a connected one does, only faster. That is the whole hazard: the suite's
runtime, and whether it touches the network at all, depend on a remote nobody declared, and left on it costs a large share of the suite's wall clock.

So a test config sets `selfUpdate: { enabled: false }` unless the self-update watch **is** the
subject; `src/system/system.ts` reads that flag and hands the harness no desk at all. The same shape as the
`gitObserver` row above, and for the same reason — the default reaches the real world, and only the
test can say it should not.

That combination exercises the whole **inject → dispatch → agent → escalate → answer → done** loop
without a model or a network. Prefer adding tests at that seam. Put new tests in
`test/*.test.ts`; do not edit unrelated test files.

The provider tests follow the same pattern: all HTTP sits behind a narrow `*Api` seam
(`GitHubApi`, `AzureDevOpsApi`), one file per provider imports the real client, and tests inject a
scripted fake — **no network**. Field-mapping logic is exported as pure functions and tested directly.
Extending a provider means adding to the interface **and its scripted fake in the same change**.

The MCP tests drive `mcp.session(agentId)`, which converges on the same dispatch an agent's bridge
reaches — there is no test-only tool path.

## Test temp files

Tests make their temp directories, git repositories and sockets under `os.tmpdir()` and most do not
remove them. The fleet runs `npm run check` on every change, so on a host that builds LubbDubb
itself the leftovers fill a small `/tmp` within days, and every write there then fails — a
supervisor wake among them.

So `npm test` and `npm run test:coverage` run through `scripts/runTests.ts`. It makes one `ldt-`
directory under the OS temp directory, points `TMPDIR`, `TMP` and `TEMP` at it for the test run, and
removes it when the run ends, pass or fail. A run killed before it can clean up leaves its root; the
next run removes any `ldt-` root older than twelve hours. A test therefore needs no clean-up of its
own to keep the host's temp directory clear, and two concurrent runs do not share temp paths.

## The smoke run

`npm run smoke` (`scripts/smoke.ts`) is the half unit tests cannot cover: a real temporary git
repository (initialised explicitly with `-b main`, because agent branches are cut from
`config.defaultBranch` while bare `git init` takes whatever the host's `init.defaultBranch` says), a
real pooled worktree, and a real `bridge.mjs` child over a real socket. The worker is a
`FakeStreamSpawner`, so no model runs.

It proves the highest-risk path end to end: inject a pull request and a CI failure → the harness
decides → a code agent spawns in a pooled git worktree on the branch → its question escalates → the
answer is typed into the live agent → it finishes and the harness settles it → one real tool call
goes through the real bridge over the real socket → a simulated restart's boot detection finds
nothing to recover.

The unit and integration suite deliberately needs **no** native processes beyond SQLite, because it
injects fakes.

## The supervisor walk and smoke

- `test/supervisorWalk.test.ts` is the regression net for the whole design: one goal walked from a new
  ticket to a verdict at the `buildSystem` seam, with the fake tracker, fake worker processes and a
  scripted brain, asserting the feed, the events delivered and the store at each step. A change to
  the wake, the menu, the tools or the post-merge path that breaks the walk breaks this test.
- `scripts/supervisorSmoke.ts` (`npm run smoke:supervisor`, flags `--model`, `--effort`,
  `--cycles`) runs the **real** brain — a headless `claude` per wake through the real channel — on a
  fake world of one clear ticket and one vague one, with workers faked at the `streamSpawner` seam
  and the operator's part (approving plans, accepting proof plans, merging) done promptly. It works
  in a temp directory it removes, and touches no `.lubbdubb/` and no tracker. It spends real usage:
  run it after a change to the prompt, the wake message or a tool's description, on a small model,
  and read the feed it prints.

## The proof report

Most of the [finish list](../finish-list.md) waits on one thing: a run on a real `claude`, not the
fake spawner. A deployment that has had such a run already holds the evidence, so
`scripts/proofReport.ts` (`npm run proof`) reads it rather than asking anyone to describe it. It
opens the database read-only, reads the supervisors' saved Claude Code sessions
([feed](feed.md#the-transcript)) and the inbox's `matches.json` ([inbox](inbox.md#the-match-turn)),
and prints one JSON report, also written to `--out` where given. Run it on the machine that ran the
deployment, from its repository; `--db`, `--repo-root`, `--claude-dir`, `--inbox` and `--days`
(default 90, the transcript retention) override what it finds.

It is anonymous so the report can be pasted into a pull request or a ticket: counts, days and a
verdict per item (`proven`, `partial`, `not seen`). It names the harness's own tools and nothing of
the project's: no text, arguments, ticket numbers, titles, or the names of the project's source
tools, which are only counted. `missing` says what it could not read.

| Item                     | What counts                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sources                  | A feature's or module's session with a successful call on the channel and on a project source (both `--mcp-config` files loaded), and a project tool refused for permission (`dontAsk`). A supervisor that never tries an unlisted tool leaves the second unseen. |
| Suggested change, notify | `story_change` cards, which fields they carried, how many were written to the tracker (`applied`), and module `notify_goal` notes.                                                                                                                                |
| Gaps                     | Gap uses from a conversation (`instruct:` by `conversation`) and from a declined plan (`plan:`, `proof_plan:` by a supervisor), and forwarded questions that carried a source.                                                                                    |
| Match turn               | Verdicts in `matches.json` judged in the window, with no failure.                                                                                                                                                                                                 |

## The hosted demo

The [demo cockpit](#the-demo-cockpit), published: there is no second data set and no fake backend
beyond what `npm run demo` already answers.

- `npm run demo` listens on `PORT` when it is set, and fails rather than move if that port is taken,
  so `test-local` can start it on a free port ([project-knowledge](project-knowledge.md#lubbdubbs-own)). Unset,
  it keeps Vite's 5173.
- `npm run demo:build` (`scripts/demoBuild.ts`) builds the cockpit to `dist-demo/` with relative
  asset paths, so it works under any Pages path. Its entry runs `scripts/demoBrowser.ts` before the
  cockpit loads: that replaces `fetch` for same-origin `/api/*` and `WebSocket` with a socket that opens
  and stays silent.
- Both the dev server and the page answer through `demoAnswer` in `scripts/demoWorld.ts`, so they
  cannot disagree: the showcase cut of the fixture world, built per request so relative times stay
  fresh, with a few more cycles' decisions and each goal's offered moves, the waiting plan's
  [card](cockpit.md#the-plan-card) and two [small plans](needs-you.md#small-plans) (`test/support/demoPlans.ts`); supervisor goal pages,
  their transcripts and traces; each page's own read from `demoRoutes` (below); 404 for any other
  read; 409 for any write.
- **Every tab has something to show.** `test/support/demoRoutes.ts` merges one module per area —
  `demoInbox.ts`, `demoTickets.ts`, `demoDesks.ts` (bots, handled, app errors), `demoInsights.ts`,
  `demoSettings.ts` (features, pets, config), `demoLocal.ts` (the local queue: #390 running, two waiting,
  a pass and a kill) — each a map from a read's path to its payload, typed
  with the wire type the route ships. A path whose last segment is a number is also looked up with
  that segment as `:n`. The reads no exact path names — signals, standups, the supervisor feed, the
  filing target, and the per-agent and per-goal panels (transcripts, files, a goal's agents and work
  subtree, pull-request descriptions, retrospectives, scratchpads, plan history) — are answered by
  `demoReading` in the same module, from `test/support/demo/fleet.ts` and `work.ts`, before the
  supervisor's empty feed. The showcase turns `discussions` on, so the Inbox tab and a goal's
  Discussion tab are drawn, and offers #411 for a reviewer, so Needs you has an assign ask.
  It hides pets, as a fresh install does.
- **Its town is a year old** (`test/support/demoTown.ts`, over `demoYear.ts`, which gives `yearTown` in `townFixtures.ts` the demo's own words and goals), and its crew are out on the demo's own
  tasks. `GET /api/town` and the glance in `/api/state` are both made from it, so they cannot disagree. Its buttons are
  refused like every other write. **Only `npm run demo` has it**: the hosted demo shows a fresh install, where the
  [town is off](robot-town.md#configuration).
  `test/demoWorld.test.ts` asserts each page's read answers.
- `.github/workflows/pages.yml` builds and deploys it on every push to `main`, and by hand. The
  repository's Pages source must be **GitHub Actions**, and the `github-pages` environment must
  allow `main` to deploy.

## The demo video

`npm run video` (`scripts/video.ts`) makes `dist-video/lubbdubb-demo.mp4`, a 1080p marketing video
with no sound, from what is in the repository, so it is kept up to date by editing those files and
running it again. The MP4 itself is not committed.

- **The intro** is `scripts/video/story.html`: one page holding every scene, drawn by `seek(t)` for
  any time `t`, and the end card by `seek(t, true)`. The script screenshots it frame by frame at 30
  fps, so the animation is smooth however slow the machine is. `DUR` and `OUTRO_DUR` set the lengths;
  `SCENES` sets when each scene starts and ends. It ends on the goal and its twelve steps, and the
  tour picks up from there.
- **The tour** (`scripts/videoTour.ts`) follows one goal from the demo world, #333 "Let customers
  save books for later", through its whole life on the real cockpit: the inbox, the ranking, the
  feature owner's suggestion, the enough-information check, the plan, the build, the review, the
  local run before merge, the release, the proof, standup and insights. `STORY` holds one entry per step: the card that names it,
  the page it opens, and its beats — a caption, the cursor to a target, a scroll, a key. A step a
  person decides carries a "You …" badge, so the video shows where the harness suggests and where the
  operator decides. Between steps a full-screen card covers the page while the demo world moves on
  ([the story](#the-story)) and the page reloads. No frame is kept while a step's page loads: the
  screencast drops frames from the reload until the card is drawn again, so the card holds and a
  half-loaded page never flashes white.
- The tour starts `npm run demo` on a free port and drives it with a drawn cursor and a caption bar
  laid over the page. It records through Chromium's screencast, keeping each frame's time, and speeds
  the result up by `TOUR_SPEED`. A beat finds its target by the text on the page, so a change to the
  demo world or the cockpit's wording can break the tour; the fix is in `STORY`.
- `npm run video:steps` (`scripts/videoSteps.ts`) checks the tour in seconds without rendering it: it
  opens each step as the tour does, outlines every beat's target, screenshots it to
  `dist-video/steps/`, and fails naming any target it cannot find. Step numbers narrow it to those
  steps; `DEMO_URL` points it at a demo already running.
- It also writes `dist-video/share/`: `scripts/video/share.html` with each step's start in the
  finished video (from the wall-clock time its card went up, against the screencast's first frame,
  over `TOUR_SPEED`, after the intro), its length and the date, beside a copy of the MP4. That is the
  page of the public artifact the video is shared on; the skill says how to republish it.
- The three parts are joined with fades. It needs `ffmpeg` with `libx264` and `ffprobe` on `PATH`;
  Playwright's own ffmpeg cannot encode H.264. The scripts launch `VIDEO_CHROMIUM` when it is set, else
  Playwright's own browser, else `/opt/pw-browsers/chromium` when Playwright's is not installed.
- The [`demo-video` skill](../../.claude/skills/demo-video/SKILL.md) says how to change and check
  the video, and what was learned making it.

### The story

The demo world is one fixed moment, in which every goal stands at a different step. The video needs
one goal at every step, so the demo has a story layer: a `lubbdubb-story=<n>` cookie, read by the dev
server from the request and by the static page from `document.cookie`, makes `demoAnswer` pass each
answer through `demoStory` (`test/support/demoStory.ts`), which puts #333 at step `n`. Without the
cookie nothing changes.

- Each step is a change to one read: the inbox drop sorted onto #333; #333 ranked first in Up next;
  a story-change escalation from Finding a book's supervisor; an appraisal held at intake; the plan
  ask (already in the world); the plan accepted with a part out with an agent; the first part's pull
  request with a fleet review; that part's branch running at the head of the local queue, with its
  steps and screenshots ([local-queue](local-queue.md)); all three parts merged; a proof plan (with its `local` item), evidence and a verdict to sign
  off; today's standup; a missing-source finding in Insights.
- A step that changes `/api/state` rebuilds the asks with `buildAskQueue` over the changed state,
  keeps the showcase's cut and puts the step's ask first, with its reason, so Needs you opens on it.
- The layer is where the video's data lives: to change what a step shows, change `demoStory`, and
  check it with `npm run video:steps`.

## Making a change safely

1. Find the spec document that owns the behaviour ([docs/README.md](../README.md) indexes them) and
   read the invariants it states.
2. Change the code.
3. **Update the spec in the same change.** These documents are the truth of the application; a code
   change that leaves them stale has introduced a discrepancy, which is a bug
   ([where a change is specified](#where-a-change-is-specified)).
4. Add or extend a test at the `buildSystem` seam, or a unit test for a pure function.
5. Run `npm run check`.

Two recurring shapes worth knowing before you start:

- **A column added to an existing table** needs an additive `ALTER TABLE` in the schema pass, guarded
  by a `PRAGMA table_info` check ([store](store.md#migrations)). A brand-new table does not.
- **A new dispatcher branch** needs a `RULES` registry entry in the position it should run (which is
  what puts it in `DISPATCH_PIPELINE`), a module under `src/dispatcher/rules/` registered in `STAGES`
  under that id, its id tagged onto every action it emits, and — if it dispatches an agent — routing
  through the candidate list rather than an inline `raw.push`. See
  [dispatch](dispatch.md#where-a-rules-body-lives).

## The branch

v2 is built on the `v2` branch and merges into `main` once, when it replaces v1. Work for v2 branches
from `v2` and merges back into it.
