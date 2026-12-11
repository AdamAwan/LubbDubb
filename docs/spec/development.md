---
summary: 'Where a change is specified, and what keeps the documents honest'
area: core
owns:
  - scripts/{runTests,supervisorSmoke,demo,demoBrowser,demoBuild,demoWorld,video,videoSteps,videoTour,specMap,check,tsc,testBuild,audit,checkLock,installFfmpeg,smoke}.ts
  - scripts/video/**
  - .claude/hooks/{spec-reminder,mission-guard,mission-start,review-reminder,session-start}.sh
  - .claude/settings.json
  - .github/workflows/**
---

# Development

How a change to v2 is made and checked. The mechanics of `npm run check`, the guards and the test
seam are unchanged from v1 and are described in `docs/v1/19-development.md`; this document holds what
v2 changes.

## Invariants

- **A document in `docs/v1/` is never edited, added or removed.** A change to inherited behaviour is specified here instead. → [§](#where-a-change-is-specified) · `test/v1Frozen.test.ts`
- **A spec owns a subsystem, not a change: its title names a thing that exists, and a change edits the spec that owns the behaviour rather than adding one.** → [§](#what-a-spec-is) · _no test_
- **Each fact has one owner; every other spec links to it.** → [§](#what-a-spec-is) · _no test_
- **Every spec declares a `summary` and the paths it `owns:` in its frontmatter, every glob there matches a path, and the index in `docs/README.md` is the one that frontmatter generates.** → [§](#the-ownership-map) · `test/specMap.test.ts`
- **A spec is named by a slug that was never retired; a file under a retired name is only a stub pointing at the spec that replaced it.** → [§](#slugs) · `test/specMap.test.ts`
- **Every document in `docs/spec/` opens with `## Invariants`, each line linking its section and its test or saying `_no test_`.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **A backticked repository path in a specification exists; a path not yet written is in italics, and an italic path does not exist.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **Every relative link in `docs/`, `docs/spec/` and `docs/proposals/` resolves, its anchor included.** → [§](#what-holds-the-documentation-honest) · `test/docsReferences.test.ts`
- **A test run leaves nothing in the OS temp directory: `npm test` runs under a temp root of its own, removed when the run ends.** → [§](#test-temp-files) · `test/runTests.test.ts`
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

> **Not yet built:** a Stop hook and CI check that ask per owning spec, and tests for lists that mirror code and for a spec's shape. The
> [spec-shape proposal](../proposals/spec-shape.md) holds the plan until each lands.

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
segment, `**` across segments, `{a,b}` alternatives), or `owns: []`. A path is owned by the spec whose matching glob is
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
- `npm run spec:report` prints the consolidation report: paths two specs claim equally, globs that
  match nothing, specs that own nothing, specs worth folding together (small ones, and ones most of
  whose paths another spec's broader glob would take without them), and the unowned paths by
  directory.

## Where a change is specified

A change to behaviour updates the document in `docs/spec/` that owns it, in the same change. No
test can decide whether a diff changed behaviour, so this is asked by the Stop hook
([below](#what-holds-the-documentation-honest)) rather than held as an invariant.

- Behaviour this specification describes: change the document that describes it.
- Behaviour inherited from v1 that a change alters: extend the document here that owns the subsystem,
  or add one named for that subsystem if none does yet, and say in it which v1 section it replaces.
  Do not edit `docs/v1/`:
  `test/v1Frozen.test.ts` holds a digest of every file in it and fails on any change.
- An invariant gains its test in the change that makes it testable. `_no test_` on a built behaviour
  is a debt, and the "Not yet built" marker at a document's top is removed by the change that makes
  it false.

## What holds the documentation honest

`test/docsReferences.test.ts` checks `docs/spec/` and the `CLAUDE.md` files:

- every specification is listed in `docs/README.md`, and every listed one exists;
- every specification opens with a well-formed `## Invariants` list;
- every backticked repository path exists;
- every relative link in a `CLAUDE.md` resolves;
- every relative link in the Markdown directly under `docs/`, in `docs/spec/` and in
  `docs/proposals/` resolves, and its `#anchor` names a heading in the target;
- no italic `src/`, `web/`, `test/` or `scripts/` path exists — once one does, it is backticked and
  the marker it stood under is reviewed.

What a test cannot decide — whether prose describes code that exists — the Stop hook
`.claude/hooks/spec-reminder.sh` asks about, once per diff, when a Claude Code session ends on a
branch that differs from `v2`:

- `src/` or `web/src/` changed and no document in `docs/spec/` did: update the owning spec, or say in
  a line why nothing it states changed;
- `docs/spec/` gained text with no code change and no "Not yet built" marker added: mark it, or say
  it only corrects the spec to the code.

It blocks the stop once; the reply ends the turn. It reaches every Claude Code session in the
repository, the fleet's workers included, and nothing else.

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

`docs/v1/` is outside those checks. Its paths go stale as v2 removes what they name, which is why it
is a record and not a reference.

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

## The hosted demo

Adds to v1's [demo cockpit](../v1/19-development.md#the-demo-cockpit), whose removed Pages demo it
does not bring back: there is no second data set and no fake backend beyond what `npm run demo`
already answers.

- `npm run demo` listens on `PORT` when it is set, and fails rather than move if that port is taken,
  so `test-local` can start it on a free port ([project-knowledge](project-knowledge.md#lubbdubbs-own)). Unset,
  it keeps Vite's 5173.
- `npm run demo:build` (`scripts/demoBuild.ts`) builds the cockpit to `dist-demo/` with relative
  asset paths, so it works under any Pages path. Its entry runs `scripts/demoBrowser.ts` before the
  cockpit loads: that replaces `fetch` for same-origin `/api/*` and `WebSocket` with a socket that opens
  and stays silent.
- Both the dev server and the page answer through `demoAnswer` in `scripts/demoWorld.ts`, so they
  cannot disagree: the showcase cut of the fixture world, built per request so relative times stay
  fresh, with a few more cycles' decisions and each goal's offered moves; supervisor goal pages,
  their transcripts and traces; each page's own read from `demoRoutes` (below); 404 for any other
  read; 409 for any write.
- **Every tab has something to show.** `test/support/demoRoutes.ts` merges one module per area —
  `demoInbox.ts`, `demoTickets.ts`, `demoDesks.ts` (bots, handled, app errors), `demoInsights.ts`,
  `demoSettings.ts` (features, pets, config) — each a map from a read's path to its payload, typed
  with the wire type the route ships. A path whose last segment is a number is also looked up with
  that segment as `:n`. The reads no exact path names — signals, standups, the supervisor feed, the
  filing target, and the per-agent and per-goal panels (transcripts, files, a goal's agents and work
  subtree, pull-request descriptions, retrospectives, scratchpads, plan history) — are answered by
  `demoReading` in the same module, from `test/support/demo/fleet.ts` and `work.ts`, before the
  supervisor's empty feed. The showcase turns `discussions` on, so the Inbox tab and a goal's
  Discussion tab are drawn, and offers #411 for a reviewer, so Needs you has an assign ask.
  `test/demoWorld.test.ts` asserts each page's read answers.
- `.github/workflows/pages.yml` builds and deploys it on every push to `v2`, and by hand. The
  repository's Pages source must be **GitHub Actions**, and the `github-pages` environment must
  allow `v2` to deploy.

## The demo video

`npm run video` (`scripts/video.ts`) makes `dist-video/lubbdubb-demo.mp4`, a 1080p marketing video
with no sound, from what is in the repository, so it is kept up to date by editing those files and
running it again. The MP4 itself is not committed.

- **The intro** is `scripts/video/story.html`: one page holding every scene, drawn by `seek(t)` for
  any time `t`, and the end card by `seek(t, true)`. The script screenshots it frame by frame at 30
  fps, so the animation is smooth however slow the machine is. `DUR` and `OUTRO_DUR` set the lengths;
  `SCENES` sets when each scene starts and ends. It ends on the goal and its eleven steps, and the
  tour picks up from there.
- **The tour** (`scripts/videoTour.ts`) follows one goal from the demo world, #333 "Let customers
  save books for later", through its whole life on the real cockpit: the inbox, the ranking, the
  feature owner's suggestion, the enough-information check, the plan, the build, the review, the
  release, the proof, standup and insights. `STORY` holds one entry per step: the card that names it,
  the page it opens, and its beats — a caption, the cursor to a target, a scroll, a key. A step a
  person decides carries a "You …" badge, so the video shows where the harness suggests and where the
  operator decides. Between steps a full-screen card covers the page while the demo world moves on
  ([the story](#the-story)) and the page reloads.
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
  request with a fleet review; all three parts merged; a proof plan, evidence and a verdict to sign
  off; today's standup; a missing-source finding in Insights.
- A step that changes `/api/state` rebuilds the asks with `buildAskQueue` over the changed state,
  keeps the showcase's cut and puts the step's ask first, with its reason, so Needs you opens on it.
- The layer is where the video's data lives: to change what a step shows, change `demoStory`, and
  check it with `npm run video:steps`.

## The branch

v2 is built on the `v2` branch and merges into `main` once, when it replaces v1. Work for v2 branches
from `v2` and merges back into it.
