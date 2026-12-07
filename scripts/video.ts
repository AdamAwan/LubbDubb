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
  document.documentElement.style.background = '#0e0f13';
  const mount = () => {
  const st = document.createElement('style');
  st.textContent = \`
  #vc{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:99999;pointer-events:none;
    background:rgba(14,15,19,.92);border:1px solid #ff7a59;border-radius:18px;padding:20px 36px;
    font:600 34px Inter,sans-serif;color:#e9eaee;box-shadow:0 12px 40px rgba(0,0,0,.6);
    transition:opacity .45s, transform .45s;white-space:nowrap}
  #vc b{color:#ff7a59;font-weight:700}
  #vc.h{opacity:0;transform:translateX(-50%) translateY(16px)}
  #vc i{font-style:normal;color:#a3a9b6;font-weight:600;margin-right:14px}
  #vk{position:fixed;z-index:100002;pointer-events:none;width:30px;height:30px;margin:-4px 0 0 -4px;
    background:no-repeat url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.6-7.4L20 11z' fill='white' stroke='black' stroke-width='1.4' stroke-linejoin='round'/></svg>");
    background-size:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}
  #vk.c::after{content:'';position:absolute;left:-14px;top:-14px;width:36px;height:36px;border-radius:50%;
    border:3px solid #ff7a59;animation:vr .5s ease-out forwards}
  @keyframes vr{from{opacity:1;transform:scale(.3)}to{opacity:0;transform:scale(1.3)}}
  #vs{position:fixed;inset:0;z-index:100001;pointer-events:none;background:radial-gradient(1200px 700px at 50% 45%,#171a22 0%,#0e0f13 70%);
    font-family:Inter,sans-serif;color:#e9eaee;transition:opacity .5s;opacity:0}
  #vs.on{opacity:1}
  #vs .goal{position:absolute;top:150px;left:50%;transform:translateX(-50%);padding:12px 26px;border-radius:999px;background:#1d2027;border:1px solid #262a33;font-size:26px;font-weight:600;color:#a3a9b6;white-space:nowrap}
  #vs .track{position:absolute;left:170px;top:290px;width:1580px;height:80px}
  #vs .rail{position:absolute;left:0;top:18px;height:4px;border-radius:2px;background:#262a33;width:100%}
  #vs .fill{position:absolute;left:0;top:18px;height:4px;border-radius:2px;background:#4cc38a}
  #vs .dot{position:absolute;top:8px;width:24px;height:24px;margin-left:-12px;border-radius:50%;background:#1d2027;border:3px solid #262a33}
  #vs .dot.done{background:#14331f;border-color:#4cc38a}
  #vs .dot.on{background:#ff7a59;border-color:#ff7a59}
  #vs .lbl{position:absolute;top:44px;transform:translateX(-50%);font-size:21px;font-weight:600;color:#a3a9b6;white-space:nowrap}
  #vs .lbl.on{color:#e9eaee}
  #vs .card{position:absolute;left:50%;top:470px;width:1300px;margin-left:-650px;display:flex;gap:44px;align-items:flex-start;background:#16181d;border:1px solid #262a33;border-radius:28px;padding:52px 60px}
  #vs .ic{font-size:96px;line-height:1}
  #vs .n{font-size:22px;font-weight:700;color:#ff7a59;letter-spacing:2px}
  #vs .card b{display:block;font-size:52px;margin:10px 0 18px;letter-spacing:-1px}
  #vs .card span{display:block;font-size:31px;color:#a3a9b6;line-height:1.4}
  #vs .you{position:absolute;right:-22px;top:-26px;padding:12px 24px;border-radius:14px;background:#14331f;border:2px solid #4cc38a;color:#4cc38a;font-size:28px;font-weight:700;white-space:nowrap}\`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = 'vc'; c.className = 'h'; document.body.appendChild(c);
  const k = document.createElement('div'); k.id = 'vk'; k.style.left = '960px'; k.style.top = '600px'; document.body.appendChild(k);
  const v = document.createElement('div'); v.id = 'vs'; document.body.appendChild(v);
  const held = sessionStorage.getItem('vs');
  if (held) { v.innerHTML = held; v.style.transition = 'none'; v.classList.add('on'); void v.offsetWidth; v.style.transition = ''; }
  addEventListener('mousemove', (e) => { k.style.left = e.clientX + 'px'; k.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => { k.classList.remove('c'); void k.offsetWidth; k.classList.add('c'); }, true);
  };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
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

  const hush = () => page.evaluate(`document.getElementById('vc').classList.add('h')`);
  const chapter = async (i: number, url: string, open: () => Promise<unknown>) => {
    const card = stepCard(i);
    await hush();
    await page.evaluate(
      `(() => { sessionStorage.setItem('vs', ${JSON.stringify(card)}); const v = document.getElementById('vs'); v.innerHTML = ${JSON.stringify(card)}; v.classList.add('on'); })()`,
    );
    await wait(3200);
    await page.context().addCookies([{ name: 'lubbdubb-story', value: String(i + 1), url }]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.mouse.move(mx, my);
    await wait(600);
    await open();
    await wait(900);
    await page.evaluate(
      `(() => { sessionStorage.removeItem('vs'); document.getElementById('vs').classList.remove('on'); })()`,
    );
    await wait(700);
  };

  return { wait, glide, to, click, say, scroll, tab, hush, chapter };
}

type Step = { label: string; icon: string; title: string; line: string; you?: string };

const STEPS: readonly Step[] = [
  {
    label: 'Inbox',
    icon: '📥',
    title: 'It starts with a call.',
    line: 'Priya in support drops in a note: three customers lost their saved books when they logged out.',
  },
  {
    label: 'Ranked',
    icon: '📊',
    title: 'It’s weighed against everything else.',
    line: 'Ranked with the case for it, from the goals and the usage the project reads.',
  },
  {
    label: 'Owner',
    icon: '🧭',
    title: 'The feature’s owner suggests a change.',
    line: '“Finding a book” proposes that #333 covers guests too.',
    you: '✋ You approve',
  },
  {
    label: 'Ready?',
    icon: '❓',
    title: 'Not enough to go on? It says so.',
    line: 'It asks what it needs on the ticket, and waits.',
    you: '✋ You answer',
  },
  {
    label: 'Plan',
    icon: '📝',
    title: 'A plan, and how it will be proved.',
    line: 'Parts, the order they land in, and the proof plan.',
    you: '✋ You accept',
  },
  {
    label: 'Build',
    icon: '⚙️',
    title: 'Agents build it. Every step in the feed.',
    line: 'Each part on its own branch, every decision on the record.',
  },
  {
    label: 'Review',
    icon: '🔍',
    title: 'Review tells you where to look.',
    line: 'The few places the risk sits, and what a merge would do.',
    you: '✋ You merge',
  },
  {
    label: 'Release',
    icon: '🚀',
    title: 'Shipped, and named.',
    line: '#333 is tagged with the release it went out in.',
  },
  {
    label: 'Proof',
    icon: '👀',
    title: 'Then it shows that it worked.',
    line: 'Tests, logs over a window, a check somebody ran. Silence never counts.',
    you: '✋ You sign off',
  },
  {
    label: 'Standup',
    icon: '☕',
    title: 'Tomorrow’s standup writes itself.',
    line: 'What shipped, what’s in flight, what needs a person.',
  },
  {
    label: 'Insights',
    icon: '💡',
    title: 'And next time, it already knows.',
    line: 'A question asked twice is a missing source. Connect it once.',
  },
];

const TRACK = 1580;

function stepCard(i: number): string {
  const x = (n: number) => (n / (STEPS.length - 1)) * TRACK;
  const dots = STEPS.map(
    (s, n) =>
      `<div class="dot ${n < i ? 'done' : n === i ? 'on' : ''}" style="left:${x(n)}px"></div>` +
      `<div class="lbl ${n === i ? 'on' : ''}" style="left:${x(n)}px">${s.label}</div>`,
  ).join('');
  const s = STEPS[i]!;
  return (
    `<div class="goal">#333 · Let customers save books for later</div>` +
    `<div class="track"><div class="rail"></div><div class="fill" style="width:${x(i)}px"></div>${dots}</div>` +
    `<div class="card"><div class="ic">${s.icon}</div><div><div class="n">${i + 1} / ${STEPS.length}</div>` +
    `<b>${s.title}</b><span>${s.line}</span></div>${s.you ? `<div class="you">${s.you}</div>` : ''}</div>`
  );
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
