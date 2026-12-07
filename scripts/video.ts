import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Locator, type Page } from 'playwright';

// → docs/spec/10-development.md#the-demo-video

const ROOT = resolve(import.meta.dirname, '..');
const STORY = pathToFileURL(resolve(import.meta.dirname, 'video/story.html')).href;
const OUT_DIR = resolve(ROOT, 'dist-video');
const OUT = join(OUT_DIR, 'lubbdubb-demo.mp4');
const FPS = 30;
const TOUR_SPEED = 1.2;
const FADE_IN = 0.6;
const FADE_OUT = 0.8;
const VIEWPORT = { width: 1920, height: 1080 };

const OVERLAY = `(() => {
  const st = document.createElement('style');
  st.textContent = \`
  #vc{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:99999;pointer-events:none;
    background:rgba(14,15,19,.92);border:1px solid #ff7a59;border-radius:18px;padding:20px 36px;
    font:600 34px Inter,sans-serif;color:#e9eaee;box-shadow:0 12px 40px rgba(0,0,0,.6);
    transition:opacity .45s, transform .45s;white-space:nowrap}
  #vc b{color:#ff7a59;font-weight:700}
  #vc.h{opacity:0;transform:translateX(-50%) translateY(16px)}
  #vk{position:fixed;z-index:100000;pointer-events:none;width:30px;height:30px;margin:-4px 0 0 -4px;
    background:no-repeat url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.6-7.4L20 11z' fill='white' stroke='black' stroke-width='1.4' stroke-linejoin='round'/></svg>");
    background-size:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}
  #vk.c::after{content:'';position:absolute;left:-14px;top:-14px;width:36px;height:36px;border-radius:50%;
    border:3px solid #ff7a59;animation:vr .5s ease-out forwards}
  @keyframes vr{from{opacity:1;transform:scale(.3)}to{opacity:0;transform:scale(1.3)}}\`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = 'vc'; c.className = 'h'; document.body.appendChild(c);
  const k = document.createElement('div'); k.id = 'vk'; k.style.left = '960px'; k.style.top = '600px'; document.body.appendChild(k);
  addEventListener('mousemove', (e) => { k.style.left = e.clientX + 'px'; k.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => { k.classList.remove('c'); void k.offsetWidth; k.classList.add('c'); }, true);
})()`;

function ffmpeg(args: string[]): void {
  const run = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (run.error || run.status !== 0) throw new Error(`ffmpeg ${args.at(-1)} failed — is ffmpeg with libx264 on PATH?`);
}

function duration(file: string): number {
  const run = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(run.stdout.toString().trim());
}

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.on('error', fail);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? done(address.port) : fail(new Error('no port'))));
    });
  });
}

async function startDemo(): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/demo.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 120; i++) {
    const up = await fetch(url).then(
      (r) => r.ok,
      () => false,
    );
    if (up) return { url, stop: () => child.kill() };
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('the demo cockpit did not start');
}

async function renderStory(page: Page, outro: boolean, dir: string): Promise<string> {
  await page.goto(STORY);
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

function driver(page: Page) {
  let mx = 960;
  let my = 600;
  const wait = (ms: number) => page.waitForTimeout(ms);
  const glide = async (x: number, y: number, ms = 900) => {
    const steps = Math.max(10, Math.round(ms / 16));
    const [x0, y0] = [mx, my];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      await wait(16);
    }
    [mx, my] = [x, y];
  };
  const to = async (loc: Locator, ms?: number) => {
    const box = await loc.boundingBox();
    if (box) await glide(box.x + box.width / 2, box.y + box.height / 2, ms);
  };
  const click = async (loc: Locator, ms?: number) => {
    await to(loc, ms);
    await wait(250);
    await page.mouse.down();
    await page.mouse.up();
  };
  const say = async (html: string) => {
    await page.evaluate(`document.getElementById('vc').classList.add('h')`);
    await wait(450);
    await page.evaluate(
      `(() => { const c = document.getElementById('vc'); c.innerHTML = ${JSON.stringify(html)}; c.classList.remove('h'); })()`,
    );
  };
  const scroll = async (dy: number, ms = 1400) => {
    const n = Math.round(ms / 20);
    for (let i = 0; i < n; i++) {
      await page.mouse.wheel(0, dy / n);
      await wait(20);
    }
  };
  const tab = (name: string) =>
    page
      .locator('header button, nav button')
      .filter({ hasText: new RegExp('^' + name) })
      .first();

  return { wait, glide, to, click, say, scroll, tab };
}

async function tour(page: Page): Promise<void> {
  const { wait, glide, to, click, say, scroll, tab } = driver(page);
  await click(tab('Needs you'), 900);
  await say('<b>Needs you</b> — every ask, ranked. And why it’s first.');
  await wait(1200);
  await to(page.getByText('Why first:').first(), 1000);
  await wait(1400);
  await to(page.getByText('IF YOU SAY MERGE').first(), 900);
  await wait(1200);
  await to(page.getByRole('button', { name: 'Approve merge' }).first(), 900);
  await wait(1600);
  await say('Every goal, from <b>plan</b> to <b>watch</b>, in one view.');
  await page.keyboard.press('Escape');
  await wait(900);
  await glide(560, 300, 900);
  await glide(1500, 560, 1800);
  await wait(1500);

  await click(tab('Sources'), 900);
  await say('Drop in a call note. It’s <b>sorted into work</b> on the right story.');
  await click(page.locator('textarea').first(), 800);
  await page.keyboard.type('Call with Priya: customers want to save a book without logging in.', { delay: 24 });
  await wait(900);
  await glide(700, 800, 700);
  await scroll(560, 1600);
  await wait(600);
  await to(page.getByRole('button', { name: 'Add to its discussion' }).first(), 900);
  await wait(2200);

  await click(tab('Tickets'), 1000);
  await say('The <b>agreed work</b>, by feature — with what each one costs.');
  await to(page.getByText('Finding a book').first(), 900);
  await wait(800);
  await scroll(420, 1500);
  await wait(800);
  await glide(1190, 560, 900);
  await wait(1800);

  await click(tab('PRs'), 1000);
  await say('Stacked pull requests. <b>Merging is always your call.</b>');
  await to(page.getByText('Take card payment through the new provider').first(), 1000);
  await wait(1800);
  await to(page.getByText('Held: #414 CI failing').first(), 900);
  await wait(2200);

  await click(tab('Insights'), 1000);
  await say('<b>What should you change?</b> Findings ranked by the time they cost.');
  await to(page.getByText('The weekly allowance runs out').first(), 900);
  await wait(1500);
  await to(page.getByText('Bug fixes in billing rose').first(), 900);
  await wait(1000);
  await to(page.getByRole('button', { name: 'Open a goal to clean up billing' }).first(), 900);
  await wait(2400);
  await page.evaluate(`document.getElementById('vc').classList.add('h')`);
  await wait(800);
}

async function recordTour(page: Page, url: string, dir: string): Promise<string> {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.evaluate(OVERLAY);
  const frames = join(dir, 'tour');
  mkdirSync(frames);
  const stamps: number[] = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', (f) => {
    writeFileSync(join(frames, `${String(stamps.length).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
    stamps.push(f.metadata.timestamp ?? 0);
    void cdp
      .send('Page.screencastFrameAck', { sessionId: f.sessionId })
      .catch((err: unknown) => console.warn(`[video] frame ack failed: ${String(err)}`));
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080 });
  await page.waitForTimeout(300);
  await tour(page);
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
  return mp4;
}

const work = mkdtempSync(join(tmpdir(), 'lubbdubb-video-'));
const demo = await startDemo();
const browser = await chromium.launch(process.env.VIDEO_CHROMIUM ? { executablePath: process.env.VIDEO_CHROMIUM } : {});
try {
  const page = await browser.newPage({ viewport: VIEWPORT });
  console.log('[video] rendering the story');
  const story = await renderStory(page, false, work);
  const outro = await renderStory(page, true, work);
  console.log('[video] recording the cockpit tour');
  const tour = await recordTour(page, demo.url, work);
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
  console.log(`[video] ${OUT}`);
} finally {
  await browser.close();
  demo.stop();
  rmSync(work, { recursive: true, force: true });
}
