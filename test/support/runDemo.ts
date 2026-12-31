import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright';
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

/** `npm run demo` on a free port, for a test that measures the drawn page. */
export async function startDemo(): Promise<{ url: string; stop: () => void }> {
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
export const NO_CHROMIUM = 'no Chromium for Playwright here: `npx playwright install chromium-headless-shell`';

/** Playwright's own Chromium, else a cloud session's; null where there is neither. */
export async function launchChromium(): Promise<Browser | null> {
  return chromium.launch().catch((err: Error) => {
    if (!err.message.includes("Executable doesn't exist")) throw err;
    return existsSync(SANDBOX_CHROMIUM) ? chromium.launch({ executablePath: SANDBOX_CHROMIUM }) : null;
  });
}
