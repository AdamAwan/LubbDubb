---
name: demo-video
description: Make, update or extend LubbDubb's marketing/demo video — an intro, then one goal (#333) walked through its whole life on the real demo cockpit, then an end card. Use when asked to "make the demo video", "update the video", add, change or reorder a step, change a caption or what a step shows, follow a change to the cockpit's design or wording, or when `npm run video` or `npm run video:steps` breaks. Not for recording a proof-of-work video of a change (that is `test-local`).
---

# The demo video

## Quick start

From the repository root, on `v2`:

```bash
npm ci
```

```bash
npm run video:steps
```

```bash
npm run video
```

- `npm ci` once per fresh clone (`better-sqlite3` is native).
- `video:steps` takes about a minute: it screenshots all 12 steps to `dist-video/steps/` and fails
  naming any target it can't find. Fix those first (see [Changing it](#changing-it)); a full render
  with a missing target dies halfway.
- `video` takes 4–5 minutes and writes `dist-video/lubbdubb-demo.mp4` (1080p, no sound, about 3:00).
  It starts its own demo cockpit on a free port and stops it after.
- It also writes `dist-video/share/` (`index.html` and the MP4): the page the video is shared on,
  with each step's start time filled in from the recording.
- Check a frame sheet ([below](#checking-a-render)), then update the shared page (next section). The
  MP4 is not committed.

## Sharing it

The video lives on a public claude.ai artifact, **LubbDubb demo video**:
https://claude.ai/artifact/Bm3dr3fmW9ZResCAZUqtXq (slug `5721bc8c-b9db-4858-8a36-7748dde44118`). Its
page is `scripts/video/share.html`: the player, the twelve steps (each jumps the video to its start),
and how to remake it. `npm run video` fills in the step times, the length and the date.

After a render, republish it from `dist-video/share/` with the claude-artifacts `publish_files` tool:
`index.html` and `lubbdubb-demo.mp4`, the slug above, `base_version` from `get_artifact`,
`shared_live: "public"` and `artifact_title: "LubbDubb demo video"` (it is public, so both are
required). Its link and who can see it stay the same. To change the page's look or wording, edit
`scripts/video/share.html`, not the copy in `dist-video/`.

Needs `ffmpeg` (with libx264) and `ffprobe` on `PATH` (`apt-get install -y ffmpeg` if missing). The
scripts find Chromium themselves: `VIDEO_CHROMIUM` if set, else Playwright's own browser, else
`/opt/pw-browsers/chromium` (a Claude cloud session's). Never run `playwright install`.

When the user asks to "make", "redo" or "refresh" the video with no other change, the whole job is
the three commands above, fixing whatever `video:steps` names, and republishing the shared page.

## How it is built

How it works is in [10 — The demo video](../../../docs/spec/10-development.md#the-demo-video) and
[the story](../../../docs/spec/10-development.md#the-story). Read those before changing it.

| Part        | File                          | What it holds                                                        |
| ----------- | ----------------------------- | -------------------------------------------------------------------- |
| Intro       | `scripts/video/story.html`    | `seek(t)` draws any moment; screenshotted frame by frame at 30fps    |
| Tour script | `scripts/videoTour.ts`        | `STORY`: each step's card, the page it opens, and its beats          |
| Tour data   | `test/support/demoStory.ts`   | what the demo world shows at each step (the `lubbdubb-story` cookie) |
| Check tool  | `scripts/videoSteps.ts`       | `npm run video:steps`: every step screenshotted, targets outlined    |
| Render      | `scripts/video.ts`            | renders the intro, records the tour, joins them with the end card    |
| End card    | `seek(t, true)` in story.html | as the intro                                                         |
| Share page  | `scripts/video/share.html`    | the artifact page; `npm run video` fills in step times               |

## The loop

1. Change the step (below).
2. `npm run video:steps` — or `npm run video:steps 3 7` for just those steps. Look at
   `dist-video/steps/NN-Label.png`: the page as the tour opens it, with every beat's target outlined.
   It fails naming any target it can't find. Set `DEMO_URL=http://localhost:5173/` to reuse a running
   `npm run demo` (start it with `PORT=…` if 5173 is taken).
3. Only when the steps look right, `npm run video`, then check frames (below).

To look at a step by hand in the browser, run `npm run demo` and set the cookie in the devtools
console: `document.cookie = 'lubbdubb-story=7'`, then reload. Clear it to get the plain world back.

## Changing it

- **What a step says** (its card, captions, where the cursor goes): edit its entry in `STORY` in
  `scripts/videoTour.ts`. `opens` is a top-bar tab (`{ tab: 'Needs you' }`) or a cockpit address
  (`{ query: '?goal=issue%3A333', then: 'Supervisor' }`). Each beat may `wait` (ms), press a `key`,
  `say` a caption (HTML, `<b>` for the accent), `scroll` (px), and move `to` a target: visible text,
  `{ button: 'Name' }`, or an image by its alt text (`{ alt: '…' }`). Keep a caption to one line.
- **What a step shows** (the data): edit `test/support/demoStory.ts`. Step `n` is
  `STEPS_STATE[n]` (a change to `/api/state`) or a function over one route's answer. A state step
  that needs Needs you to open on a particular ask names it in `first`; the asks are rebuilt with
  `buildAskQueue` and that ask goes first, with its reason as "Why first". Helpers: `unplanned` (before
  the plan exists), `building(state, now, merged)` (plan accepted, `merged` parts merged, the next out
  with an agent), `storyPr` (one of #333's three pull requests, #440–#442).
- **A new step:** add it to `STORY` (its position is its step number), add its data under the same
  number in `demoStory.ts`, add its label to `LABELS` in `story.html`, and renumber the steps after
  it in both. Extend `test/demoWorld.test.ts` if it opens Needs you on an ask.
- **The cockpit was redesigned or reworded:** run `npm run video:steps`; it names each target that
  moved. Fix the text in `STORY`. If a page moved (a tab renamed, a panel moved into another page),
  fix `opens`.
- **A new feature to show:** find where the cockpit shows it and what read feeds it (`/api/state`
  field or a `demoRoutes` path), put #333 there in a step's data, and give the step beats that point
  at it. If the demo world can't show it at all, that's a fixture change in `test/support/`, not here.
- **The intro or end card:** add a `.s` div, give it a `[start, end]` in `SCENES`, animate its parts
  inside `seek` with `rise(el, out((t - start) / dur))`, and change `DUR`. Everything is a pure
  function of `t`; never use CSS animations or timers there, or frames stop matching their time.
  The last intro scene must look like the first step card (same goal chip and track positions as
  `#vs` in `OVERLAY`), so the fade into the tour is seamless.
- **Pace:** each step holds its card for 3.4s (`step` in `driver`); `TOUR_SPEED` in `video.ts`
  speeds up the whole tour. Change those before cutting beats.

## Checking a render

Don't watch the whole thing. Pull frames and look at them in one image:

```sh
for t in 20 50 80 110 140 165; do ffmpeg -loglevel error -y -ss $t -i dist-video/lubbdubb-demo.mp4 -frames:v 1 /tmp/f$t.png; done
ffmpeg -y -i /tmp/f20.png -i /tmp/f50.png -i /tmp/f80.png -i /tmp/f110.png -i /tmp/f140.png -i /tmp/f165.png \
  -filter_complex "[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[a][b]vstack,scale=2400:-1" /tmp/sheet.png
```

For an intro change, screenshot just the moments you touched: open `story.html` in Playwright and
call `seek(t)` before each screenshot. Check the length with `ffprobe` too.

## What was learned

- **Playwright's `recordVideo` is too soft for text.** It encodes low-bitrate VP8. That's why the
  intro is screenshotted frame by frame and the tour uses `Page.startScreencast` with each frame's
  timestamp, joined by ffmpeg's concat demuxer with per-frame `duration`.
- **Real time runs slow.** Each `page.mouse.move` is a round trip, so a tour records longer than
  planned. Check with `ffprobe`, then set `TOUR_SPEED`.
- **There's no real cursor in headless screenshots.** The `OVERLAY` draws one that follows
  `mousemove`, plus a click ripple, so every move must go through `page.mouse`, not `locator.click()`.
  Clicks that open a step's page happen behind the step card, so they use `locator.click()`.
- **The overlay is an init script.** Each step reloads the page with a new cookie, so the overlay
  is installed with `addInitScript` and the step card is carried across the reload in
  `sessionStorage`; it must not touch `document.documentElement` before it exists.
- **The cockpit opens on Home.** A step names its tab. `Escape` closes the Needs-you ask popover,
  which opens on the first ask whenever Needs you is opened.
- **The goal page wants a full ref**: `?goal=issue%3A333`, not `?goal=333` ("not in the current
  world").
- **Don't save anything in the tour.** The demo answers 409 to every write.
- **A cast hides a bad fixture.** A wrong enum value in `demoStory.ts` (say `ciStatus: 'success'`)
  type-checks under `as`, then crashes the page on a missing lookup. Don't cast story data; let
  `npm run typecheck` catch it.
- **Keep the claims true to [`docs/mission.md`](../../../docs/mission.md).** The harness suggests and
  a person decides; it does not "do it all for you". Names come from the demo world (Inkwell Books,
  Sam in product, Priya in support).
- **No release name is drawn in the cockpit** ([18](../../../docs/spec/18-releases.md) keeps it in
  the tracker and the store), so the Release step shows the goal's parts all merged instead. When the
  cockpit draws a release, point that step at it.
- **A reload flashes white.** Between steps the page reloads, and Chromium paints a blank page before
  the overlay puts the step card back. `recordTour` drops screencast frames while `driver`'s
  `loading` is on (from `openStep` until `#vs.on` is drawn again), so the card simply holds.
- **The Local step's screenshots are drawn SVGs** (`test/support/demoLocal.ts`), since the demo
  serves no files. The plain world's Local tab runs #390; step 8 puts #333 at the head.
- **The MP4 isn't committed** (`dist-video/` is ignored). Share it as a release asset, not in git.
