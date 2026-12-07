import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { locate, openStep, startDemo, STORY } from './videoTour.js';

// Checks the demo video's tour in seconds, without rendering it: each step's page as the tour
// opens it, a screenshot with every beat's target outlined, and every target it cannot find.
// → docs/spec/10-development.md#the-demo-video

const OUT = resolve(import.meta.dirname, '..', 'dist-video', 'steps');
const only = process.argv.slice(2).map(Number);

const demo = process.env.DEMO_URL ? { url: process.env.DEMO_URL, stop: () => {} } : await startDemo();
const browser = await chromium.launch(process.env.VIDEO_CHROMIUM ? { executablePath: process.env.VIDEO_CHROMIUM } : {});
const missing: string[] = [];
mkdirSync(OUT, { recursive: true });
try {
  for (const [i, step] of STORY.entries()) {
    if (only.length > 0 && !only.includes(i + 1)) continue;
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await openStep(page, demo.url, i);
    for (const beat of step.beats) {
      if (beat.key !== undefined) await page.keyboard.press(beat.key);
      if (beat.to === undefined) continue;
      const target = locate(page, beat.to);
      if ((await target.count()) === 0) missing.push(`${i + 1} ${step.label}: ${JSON.stringify(beat.to)}`);
      else await target.evaluate((el) => ((el as HTMLElement).style.outline = '3px solid #ff7a59'));
    }
    const file = join(OUT, `${String(i + 1).padStart(2, '0')}-${step.label.replace(/\W/g, '')}.png`);
    await page.screenshot({ path: file });
    console.log(
      `[steps] ${i + 1} ${step.label} → ${file}${errors.length > 0 ? `  page errors: ${errors.join('; ')}` : ''}`,
    );
    await page.close();
  }
} finally {
  await browser.close();
  demo.stop();
}
for (const line of missing) console.log(`[steps] not found — ${line}`);
if (missing.length > 0) process.exitCode = 1;
