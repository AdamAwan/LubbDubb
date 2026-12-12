import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { defaultConfig } from '../src/config/config.js';
import { copyV1Database, V1_DB_PATH } from '../src/store/v1Database.js';

// Copies v1's database to v2's path, so v2 starts with the work v1 had in flight. The original is only
// read. → docs/spec/configuration.md#migrating-from-v1

function main(): void {
  const { values } = parseArgs({
    options: {
      from: { type: 'string', default: V1_DB_PATH },
      to: { type: 'string', default: defaultConfig().dbPath },
    },
  });
  const result = copyV1Database({ from: values.from!, to: values.to! });
  if (!result.ok) {
    process.stderr.write(`migrate:v1: refused — ${result.error}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    [
      `Copied ${result.from}`,
      `    to ${result.to}`,
      'The v1 file was only read; checking out main and starting v1 still uses it.',
      'Next: set "startPaused": true in lubbdubb.config.json, start v2, settle every orphaned run listed in',
      'the cockpit (the pulse is held until you do), read the Feed, then press Resume and remove the key.',
      '',
    ].join('\n'),
  );
}

const invoked = process.argv[1];
if (invoked !== undefined && realpathSync(invoked) === fileURLToPath(import.meta.url)) main();
