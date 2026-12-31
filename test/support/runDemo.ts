import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright';
import type { TestContext } from 'node:test';
import { repoPath } from './paths.js';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port')),
      );
    });
  });
}

async function startDemo(): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const demo = spawn(process.execPath, ['--import', 'tsx', repoPath('scripts', 'demo.ts')], {
    cwd: repoPath(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    demo.stdout.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('[demo]')) resolve();
    });
    demo.on('exit', (code) => reject(new Error(`the demo exited with ${code}`)));
  });
  return { url: `http://localhost:${port}`, stop: () => void demo.kill() };
}

const SANDBOX_CHROMIUM = '/opt/pw-browsers/chromium';
const NO_CHROMIUM = 'no Chromium for Playwright here: `npx playwright install chromium-headless-shell`';

/** Playwright's own Chromium, else a cloud session's; null where there is neither. */
async function launchChromium(): Promise<Browser | null> {
  return chromium.launch().catch((err: Error) => {
    if (!err.message.includes("Executable doesn't exist")) throw err;
    return existsSync(SANDBOX_CHROMIUM) ? chromium.launch({ executablePath: SANDBOX_CHROMIUM }) : null;
  });
}

/** Runs `measure` against `npm run demo` in a real browser, or skips the test where there is no browser. */
export async function onDrawnDemo(
  t: TestContext,
  measure: (browser: Browser, url: string) => Promise<void>,
): Promise<void> {
  const browser = await launchChromium();
  if (browser === null) return t.skip(NO_CHROMIUM);
  try {
    const demo = await startDemo();
    try {
      await measure(browser, demo.url);
    } finally {
      demo.stop();
    }
  } finally {
    await browser.close();
  }
}
