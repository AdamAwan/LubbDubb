---
name: demo-video
description: Make, update or extend LubbDubb's marketing/demo video — the animated story followed by a recorded tour of the demo cockpit. Use when asked to "make the demo video", "update the video", add or change a scene or caption, show a new cockpit tab in it, or when `npm run video` breaks. Not for recording a proof-of-work video of a change (that is `test-local`).
---

# The demo video

`npm run video` builds `dist-video/lubbdubb-demo.mp4` (1080p, no sound, about 2:15) from two files.
How it works is in [10 — The demo video](../../../docs/spec/10-development.md#the-demo-video). Read
that first; this skill is what to do, and what was learned making it.

| Part     | File                             | How it's made                                                     |
| -------- | -------------------------------- | ----------------------------------------------------------------- |
| Story    | `scripts/video/story.html`       | `seek(t)` draws any moment; screenshotted frame by frame at 30fps |
| Tour     | `tour()` in `scripts/video.ts`   | drives `npm run demo` live; Chromium screencast with timestamps   |
| End card | `seek(t, true)` in the same page | as the story                                                      |

Needs `ffmpeg` (with libx264) and `ffprobe` on `PATH`. Takes about 3–4 minutes. If Playwright says
its browser "doesn't exist", point it at the Chromium you have instead of installing one:
`VIDEO_CHROMIUM=/path/to/chromium npm run video` (in a Claude cloud session: `/opt/pw-browsers/chromium`).

## Changing it

- **A story scene:** add a `.s` div, give it a `[start, end]` in `SCENES`, animate its parts inside
  `seek` with `rise(el, out((t - start) / dur))`, and raise `DUR`. Everything is a pure function of
  `t`; never use CSS animations or timers there, or frames stop matching their time.
- **A tour step:** add it to `tour()`. Find targets by visible text or role
  (`page.getByText`, `getByRole('button', { name })`), the way the existing steps do. Change the
  caption with `say(...)` **straight after** the tab `click`, not after a wait, or the old caption
  hangs over the new page.
- **A step of the goal's life:** add or edit an entry in `STAGES`: label, emoji, title, one line,
  its source, and an optional "You …" badge for a decision a person makes. `DUR` follows from it.
- **Pace:** `TOUR_SPEED` speeds up the whole tour. Change it before you cut steps.

## Checking it

Don't watch the whole thing. Pull frames and look at them in one image:

```sh
for t in 5 20 40 60 80 100; do ffmpeg -loglevel error -y -ss $t -i dist-video/lubbdubb-demo.mp4 -frames:v 1 /tmp/f$t.png; done
ffmpeg -y -i /tmp/f5.png -i /tmp/f20.png -i /tmp/f40.png -i /tmp/f60.png -i /tmp/f80.png -i /tmp/f100.png \
  -filter_complex "[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[a][b]vstack,scale=2400:-1" /tmp/sheet.png
```

For a story change, screenshot just the moments you touched: open `story.html` in Playwright and
call `seek(t)` before each screenshot. Check the length with `ffprobe` too.

## What was learned

- **Playwright's `recordVideo` is too soft for text.** It encodes low-bitrate VP8. That's why the
  story is screenshotted frame by frame and the tour uses `Page.startScreencast` with each frame's
  timestamp, joined by ffmpeg's concat demuxer with per-frame `duration`.
- **Real time runs slow.** Each `page.mouse.move` is a round trip, so a planned 50s tour recorded at
  ~80s. Plan for it, check with `ffprobe`, then set `TOUR_SPEED`.
- **There's no real cursor in headless screenshots.** The `OVERLAY` draws one that follows
  `mousemove`, plus a click ripple, so every move must go through `page.mouse`, not `locator.click()`.
- **The cockpit opens on Home.** The tour clicks Needs you first; the Inbox is a tab inside Sources.
- **`Escape` closes the Needs-you ask popover**, which is open when that page opens.
- **Don't save anything in the tour.** The demo answers 409 to every write; type into the Inbox,
  never press Save.
- **The tour breaks when the demo world or cockpit wording changes** (`test/support/demo*`,
  `web/src`). The error names the missing text; update the step.
- **Keep the claims true to [`docs/mission.md`](../../../docs/mission.md).** The harness suggests and
  a person decides; it does not "do it all for you". Example sources on cards should use names from
  the demo world (Inkwell Books, Sam, Priya).
- **The MP4 isn't committed** (`dist-video/` is ignored). Share it as a release asset, not in git.
