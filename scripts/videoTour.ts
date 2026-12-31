import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright';

// The demo video's tour: one goal, #333, walked through its life on the demo cockpit.
// → docs/spec/development.md#the-demo-video

const ROOT = resolve(import.meta.dirname, '..');

/** Something on the page: its visible text, a button by its name, or an image by its alt text. */
type Target = string | { button: string } | { alt: string };

/** One moment of a step: a caption, then the cursor to a target, a scroll, a key or a pause. */
type Beat = { say?: string; to?: Target; click?: boolean; scroll?: number; key?: string; wait?: number };

/** Where a step opens: a top-bar tab, or a cockpit address such as `?goal=issue%3A333`. */
type Opens = { tab: string } | { query: string; then?: Target };

export type StoryStep = {
  label: string;
  icon: string;
  title: string;
  line: string;
  you?: string;
  opens: Opens;
  beats: Beat[];
};

/** The story, in order. Step n shows the demo world with `lubbdubb-story=n` (`test/support/demoStory.ts`). */
export const STORY: readonly StoryStep[] = [
  {
    label: 'Inbox',
    icon: '📥',
    title: 'It starts with a call.',
    line: 'Priya in support drops in a note: three customers lost their saved books when they logged out.',
    opens: { tab: 'Sources' },
    beats: [
      { say: 'A note from support, <b>sorted onto the story</b> it belongs to.', to: 'Three customers this morning' },
      { wait: 1200, to: 'Let a guest save books without an account' },
      { wait: 1400, to: { button: 'Add to its discussion' } },
      { wait: 1800 },
    ],
  },
  {
    label: 'Ranked',
    icon: '📊',
    title: 'It’s weighed against everything else.',
    line: 'Ranked with the case for it, from the goals and the usage the project reads.',
    opens: { tab: 'Orchestrator' },
    beats: [
      { say: 'First in <b>Up next</b> — and why.', to: 'Up next' },
      { wait: 900, to: 'Q4 goal: repeat visits' },
      { wait: 2400 },
    ],
  },
  {
    label: 'Owner',
    icon: '🧭',
    title: 'The feature’s owner suggests a change.',
    line: '“Finding a book” proposes that #333 covers guests too.',
    you: '✋ You approve',
    opens: { tab: 'Needs you' },
    beats: [
      { say: 'A change to the story, with its source. <b>Nothing changes unless you accept.</b>', to: 'Why first:' },
      { wait: 1000, to: 'Change the description of' },
      { wait: 1600, to: { button: 'Accept' } },
      { wait: 1800 },
    ],
  },
  {
    label: 'Ready?',
    icon: '❓',
    title: 'Not enough to go on? It says so.',
    line: 'It asks what it needs on the ticket, and waits.',
    you: '✋ You answer',
    opens: { tab: 'Needs you' },
    beats: [
      { say: 'Not enough to go on — <b>it says what’s missing</b>, and waits.', to: 'could not say this is workable' },
      { wait: 1000, to: 'How long a guest’s saved list' },
      { wait: 2400 },
    ],
  },
  {
    label: 'Plan',
    icon: '📝',
    title: 'A plan, and how it will be proved.',
    line: 'What it is for, what changes, and the one decision that is yours.',
    you: '✋ You accept',
    opens: { query: '?tab=needs&ask=esc-3' },
    beats: [
      { say: 'A plan in parts. <b>Nothing runs until you approve it.</b>', to: 'A customer who isn’t ready to buy' },
      { wait: 1600, to: 'Today' },
      { wait: 1400, to: 'Ask them to sign in', click: true },
      { wait: 1200, to: 'How it gets built' },
      { wait: 1200, to: 'Leave it out', click: true },
      { wait: 1200, to: { button: 'Build this' } },
      { wait: 1800 },
    ],
  },
  {
    label: 'Build',
    icon: '⚙️',
    title: 'Agents build it, a part at a time.',
    line: 'Each part on its own branch, every decision on the record.',
    opens: { tab: 'Needs you' },
    beats: [
      {
        key: 'Escape',
        say: 'Approved — the first part is <b>out with an agent</b>.',
        to: 'Let customers save books for later',
      },
      { wait: 800, to: 'Add the saved-books list, which nothing writes to yet (#333 · list)' },
      { wait: 2600 },
    ],
  },
  {
    label: 'Review',
    icon: '🔍',
    title: 'Review tells you where to look.',
    line: 'The few places the risk sits — not forty lines that don’t matter.',
    you: '✋ You merge',
    opens: { query: '?pr=440' },
    beats: [
      { say: 'The fleet review says <b>where to look</b>.', to: 'Fleet review' },
      { wait: 1000, to: 'A guest’s list has no expiry' },
      { wait: 1400, to: 'their list is copied into the account' },
      { wait: 2000 },
    ],
  },
  {
    label: 'Local',
    icon: '🧪',
    title: 'Before it merges, it’s tried for real.',
    line: 'Run on this machine with the latest code merged in, and recorded.',
    opens: { tab: 'Local' },
    beats: [
      { say: 'One environment, <b>one run at a time</b>, in order.', to: 'Now running' },
      { wait: 900, say: 'Its branch, with <b>the latest code merged in</b>.', to: 'merged in' },
      { wait: 1000, say: 'Every step <b>reported as it happens</b>.', to: 'guest-save-local passed' },
      {
        wait: 1200,
        say: 'What it saw, <b>saved as screenshots</b>.',
        to: { alt: 'Screenshot guest-save/3-list-moved.png' },
      },
      { wait: 1400, say: 'The queue’s order, <b>with a reason for each</b>.', to: 'A customer escalation is waiting' },
      { wait: 1800 },
    ],
  },
  {
    label: 'Release',
    icon: '🚀',
    title: 'Merged, and released.',
    line: 'Each part lands in order, and the goal moves on to proving itself.',
    opens: { query: '?goal=issue%3A333' },
    beats: [
      { say: 'All three parts <b>merged and released</b>.', to: '3/3 parts merged' },
      { wait: 1000, to: 'Show the list from the account menu' },
      { wait: 2000 },
    ],
  },
  {
    label: 'Proof',
    icon: '👀',
    title: 'Then it shows that it worked.',
    line: 'Tests, logs over a window, a check somebody ran. Silence never counts.',
    you: '✋ You sign off',
    opens: { query: '?goal=issue%3A333', then: 'Supervisor' },
    beats: [
      { say: 'The proof plan, and what was <b>read against it</b>.', to: 'Proof plan' },
      { wait: 800, scroll: 640 },
      { wait: 600, to: '212 books saved by guests' },
      { wait: 1400, scroll: -640 },
      { say: 'Done when <b>you sign off</b> — not when an agent says so.', to: 'Sign off the verdict' },
      { wait: 2200 },
    ],
  },
  {
    label: 'Standup',
    icon: '☕',
    title: 'Tomorrow’s standup writes itself.',
    line: 'What shipped, what’s in flight, what needs a person.',
    opens: { tab: 'Home' },
    beats: [
      { say: 'The standup, <b>written from what happened</b>.', to: 'Today’s standup' },
      { wait: 800, to: 'guests can save books for later' },
      { wait: 2600 },
    ],
  },
  {
    label: 'Insights',
    icon: '💡',
    title: 'And next time, it already knows.',
    line: 'A question asked twice is a missing source. Connect it once.',
    opens: { tab: 'Insights' },
    beats: [
      { say: 'A question asked twice is <b>a missing source</b>.', to: '2 questions reached you' },
      { wait: 1200, to: { button: 'Connect the support FAQ' } },
      { wait: 2600 },
    ],
  },
];

export const OVERLAY = `(() => {
  if (document.documentElement) document.documentElement.style.background = '#0e0f13';
  const mount = () => {
  const st = document.createElement('style');
  st.textContent = \`
  #vc{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:99999;pointer-events:none;
    background:rgba(14,15,19,.92);border:1px solid #ff7a59;border-radius:18px;padding:20px 36px;
    font:600 34px Inter,sans-serif;color:#e9eaee;box-shadow:0 12px 40px rgba(0,0,0,.6);
    transition:opacity .45s, transform .45s;white-space:nowrap}
  #vc b{color:#ff7a59;font-weight:700}
  #vc.h{opacity:0;transform:translateX(-50%) translateY(16px)}
  #vk{position:fixed;z-index:100002;pointer-events:none;width:30px;height:30px;margin:-4px 0 0 -4px;
    background:no-repeat url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.6-7.4L20 11z' fill='white' stroke='black' stroke-width='1.4' stroke-linejoin='round'/></svg>");
    background-size:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}
  #vk.c::after{content:'';position:absolute;left:-14px;top:-14px;width:36px;height:36px;border-radius:50%;
    border:3px solid #ff7a59;animation:vr .5s ease-out forwards}
  @keyframes vr{from{opacity:1;transform:scale(.3)}to{opacity:0;transform:scale(1.3)}}
  #vs{position:fixed;inset:0;z-index:100001;pointer-events:none;background:radial-gradient(1200px 700px at 50% 45%,#171a22 0%,#0e0f13 70%);
    font-family:Inter,sans-serif;color:#e9eaee;transition:opacity .5s;opacity:0}
  #vs.on{opacity:1}
  #vs .goal{position:absolute;top:178px;left:50%;transform:translateX(-50%);padding:12px 26px;border-radius:999px;background:#1d2027;border:1px solid #262a33;font-size:26px;font-weight:600;color:#a3a9b6;white-space:nowrap}
  #vs .track{position:absolute;left:170px;top:300px;width:1580px;height:80px}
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

const TRACK = 1580;

/** The full-screen card that names step `i` and covers the page while it changes. */
function stepCard(i: number): string {
  const x = (n: number) => (n / (STORY.length - 1)) * TRACK;
  const dots = STORY.map(
    (s, n) =>
      `<div class="dot ${n < i ? 'done' : n === i ? 'on' : ''}" style="left:${x(n)}px"></div>` +
      `<div class="lbl ${n === i ? 'on' : ''}" style="left:${x(n)}px">${s.label}</div>`,
  ).join('');
  const s = STORY[i]!;
  return (
    `<div class="goal">#333 · Let customers save books for later</div>` +
    `<div class="track"><div class="rail"></div><div class="fill" style="width:${x(i)}px"></div>${dots}</div>` +
    `<div class="card"><div class="ic">${s.icon}</div><div><div class="n">${i + 1} / ${STORY.length}</div>` +
    `<b>${s.title}</b><span>${s.line}</span></div>${s.you ? `<div class="you">${s.you}</div>` : ''}</div>`
  );
}

export function locate(page: Page, target: Target): Locator {
  if (typeof target === 'string') return page.getByText(target).first();
  if ('alt' in target) return page.getByAltText(target.alt).first();
  return page.getByRole('button', { name: target.button }).first();
}

function tab(page: Page, name: string): Locator {
  return page
    .locator('header button, nav button')
    .filter({ hasText: new RegExp('^' + name) })
    .first();
}

/** Puts the demo world at step `i` and opens the step's page, without moving the drawn cursor. */
export async function openStep(page: Page, base: string, i: number): Promise<void> {
  await page.context().addCookies([{ name: 'lubbdubb-story', value: String(i + 1), url: base }]);
  const opens = STORY[i]!.opens;
  await page.goto(base + ('query' in opens ? opens.query : ''), { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if ('tab' in opens) await tab(page, opens.tab).click();
  if ('then' in opens && opens.then !== undefined) await locate(page, opens.then).click();
  await page.waitForTimeout(900);
}

/** The cursor, captions and step cards, driven over a page the overlay is installed on. `loading` brackets each reload. */
export function driver(page: Page, base: string, loading: (on: boolean) => void = () => {}) {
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
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (box) await glide(box.x + Math.min(box.width / 2, 260), box.y + box.height / 2, ms);
  };
  const hush = () => page.$eval('#vc', (c) => c.classList.add('h'));
  const say = async (html: string) => {
    await hush();
    await wait(450);
    await page.$eval(
      '#vc',
      (c, h) => {
        c.innerHTML = h;
        c.classList.remove('h');
      },
      html,
    );
  };
  const scroll = async (dy: number, ms = 1200) => {
    const n = Math.round(ms / 20);
    for (let i = 0; i < n; i++) {
      await page.mouse.wheel(0, dy / n);
      await wait(20);
    }
  };

  const step = async (i: number) => {
    const card = stepCard(i);
    await hush();
    await page.$eval(
      '#vs',
      (v, h) => {
        sessionStorage.setItem('vs', h);
        v.innerHTML = h;
        v.classList.add('on');
      },
      card,
    );
    await wait(3400);
    loading(true);
    await openStep(page, base, i);
    await page.mouse.move(mx, my);
    await page.waitForFunction(() => document.querySelector('#vs.on') !== null);
    loading(false);
    await page.$eval('#vs', (v) => {
      sessionStorage.removeItem('vs');
      v.classList.remove('on');
    });
    await wait(700);
    for (const beat of STORY[i]!.beats) {
      if (beat.wait !== undefined) await wait(beat.wait);
      if (beat.key !== undefined) await page.keyboard.press(beat.key);
      if (beat.say !== undefined) await say(beat.say);
      if (beat.scroll !== undefined) await scroll(beat.scroll);
      if (beat.to !== undefined) await to(locate(page, beat.to));
      if (beat.click === true) {
        await page.mouse.down();
        await page.mouse.up();
      }
    }
  };

  return { step, hush, wait };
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

/** `npm run demo` on a free port, ready to be driven. */
export async function startDemo(): Promise<{ url: string; stop: () => void }> {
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

const FALLBACK_CHROMIUM = '/opt/pw-browsers/chromium';

/** Chromium: `VIDEO_CHROMIUM` if set, else Playwright's own, else the one a Claude cloud session has. */
export function launchBrowser(): Promise<Browser> {
  const named = process.env.VIDEO_CHROMIUM;
  if (named) return chromium.launch({ executablePath: named });
  if (!existsSync(chromium.executablePath()) && existsSync(FALLBACK_CHROMIUM))
    return chromium.launch({ executablePath: FALLBACK_CHROMIUM });
  return chromium.launch();
}
