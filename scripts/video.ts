import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright';
import { driver, launchBrowser, OVERLAY, startDemo, STORY } from './videoTour.js';

// → docs/spec/10-development.md#the-demo-video

const ROOT = resolve(import.meta.dirname, '..');
const STORY_PAGE = pathToFileURL(resolve(import.meta.dirname, 'video/story.html')).href;
const OUT_DIR = resolve(ROOT, 'dist-video');
const OUT = join(OUT_DIR, 'lubbdubb-demo.mp4');
const SHARE_PAGE = resolve(import.meta.dirname, 'video/share.html');
const SHARE_DIR = join(OUT_DIR, 'share');
const FPS = 30;
const TOUR_SPEED = 1.2;
const FADE_IN = 0.6;
const FADE_OUT = 0.8;
const VIEWPORT = { width: 1920, height: 1080 };

function ffmpeg(args: string[]): void {
  const run = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (run.error || run.status !== 0) throw new Error(`ffmpeg ${args.at(-1)} failed — is ffmpeg with libx264 on PATH?`);
}

function duration(file: string): number {
  const run = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(run.stdout.toString().trim());
}

async function renderStory(page: Page, outro: boolean, dir: string): Promise<string> {
  await page.goto(STORY_PAGE);
  await page.waitForTimeout(500);
  const seconds = Number(await page.evaluate(outro ? 'OUTRO_DUR' : 'DUR'));
  const frames = join(dir, outro ? 'outro' : 'story');
  mkdirSync(frames);
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    await page.evaluate(`seek(${i / FPS}, ${outro})`);
    await page.screenshot({ path: join(frames, `${String(i).padStart(5, '0')}.png`) });
  }
  const mp4 = `${frames}.mp4`;
  ffmpeg([
    '-framerate',
    String(FPS),
    '-i',
    join(frames, '%05d.png'),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '18',
    mp4,
  ]);
  return mp4;
}

/** Plays every step; returns the wall-clock second each step's card went up. */
async function tour(page: Page, url: string, loading: (on: boolean) => void): Promise<number[]> {
  const { step, hush, wait } = driver(page, url, loading);
  const marks: number[] = [];
  for (let i = 0; i < STORY.length; i++) {
    marks.push(Date.now() / 1000);
    await step(i);
  }
  await hush();
  await wait(800);
  return marks;
}

async function recordTour(page: Page, url: string, dir: string): Promise<{ mp4: string; marks: number[] }> {
  await page.addInitScript(OVERLAY);
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const frames = join(dir, 'tour');
  mkdirSync(frames);
  const stamps: number[] = [];
  let loading = false;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 14, g: 15, b: 19, a: 1 } });
  cdp.on('Page.screencastFrame', (f) => {
    if (loading) {
      void cdp
        .send('Page.screencastFrameAck', { sessionId: f.sessionId })
        .catch((err: unknown) => console.warn(`[video] frame ack failed: ${String(err)}`));
      return;
    }
    writeFileSync(join(frames, `${String(stamps.length).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
    stamps.push(f.metadata.timestamp ?? 0);
    void cdp
      .send('Page.screencastFrameAck', { sessionId: f.sessionId })
      .catch((err: unknown) => console.warn(`[video] frame ack failed: ${String(err)}`));
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080 });
  await page.waitForTimeout(300);
  const wall = await tour(page, url, (on) => (loading = on));
  await cdp.send('Page.stopScreencast');
  await page.waitForTimeout(300);
  const list = stamps.flatMap((s, i) => [
    `file '${join(frames, `${String(i).padStart(5, '0')}.jpg`)}'`,
    `duration ${((stamps[i + 1] ?? s + 0.04) - s).toFixed(4)}`,
  ]);
  list.push(`file '${join(frames, `${String(stamps.length - 1).padStart(5, '0')}.jpg`)}'`);
  writeFileSync(join(dir, 'tour.txt'), list.join('\n'));
  const mp4 = `${frames}.mp4`;
  ffmpeg([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    join(dir, 'tour.txt'),
    '-vf',
    `setpts=PTS/${TOUR_SPEED},fps=${FPS},scale=${VIEWPORT.width}:${VIEWPORT.height}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '18',
    mp4,
  ]);
  return { mp4, marks: wall.map((t) => Math.max(0, t - (stamps[0] ?? t)) / TOUR_SPEED) };
}

/** The page to share the video on: `scripts/video/share.html` with each step and where it starts. */
function writeShare(marks: readonly number[], length: number): void {
  const steps = STORY.map((s, i) => [
    Math.floor((marks[i] ?? 0) * 2) / 2,
    s.label,
    s.title,
    s.you?.replace(/^\W+/, '') ?? '',
  ]);
  const clock = `${Math.floor(length / 60)}:${String(Math.round(length % 60)).padStart(2, '0')}`;
  const on = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const html = readFileSync(SHARE_PAGE, 'utf8')
    .replace('/*STEPS*/[]', JSON.stringify(steps))
    .replace('{{LENGTH}}', clock)
    .replace('{{DATE}}', on);
  mkdirSync(SHARE_DIR, { recursive: true });
  writeFileSync(join(SHARE_DIR, 'index.html'), html);
  copyFileSync(OUT, join(SHARE_DIR, 'lubbdubb-demo.mp4'));
}

const work = mkdtempSync(join(tmpdir(), 'lubbdubb-video-'));
const demo = await startDemo();
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: VIEWPORT });
  console.log('[video] rendering the story');
  const story = await renderStory(page, false, work);
  const outro = await renderStory(page, true, work);
  console.log('[video] recording the cockpit tour');
  const { mp4: tour, marks } = await recordTour(page, demo.url, work);
  const a = duration(story) - FADE_IN;
  const b = a + duration(tour) - FADE_OUT;
  mkdirSync(OUT_DIR, { recursive: true });
  ffmpeg([
    '-i',
    story,
    '-i',
    tour,
    '-i',
    outro,
    '-filter_complex',
    `[0][1]xfade=transition=fade:duration=${FADE_IN}:offset=${a.toFixed(2)}[a];` +
      `[a][2]xfade=transition=fade:duration=${FADE_OUT}:offset=${b.toFixed(2)},format=yuv420p`,
    '-c:v',
    'libx264',
    '-crf',
    '20',
    '-preset',
    'slow',
    '-movflags',
    '+faststart',
    OUT,
  ]);
  writeShare(
    marks.map((m) => a + m),
    duration(OUT),
  );
  console.log(`[video] ${OUT}`);
  console.log(`[video] the page to share it on: ${SHARE_DIR}`);
} finally {
  await browser.close();
  demo.stop();
  rmSync(work, { recursive: true, force: true });
}
