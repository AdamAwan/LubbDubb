import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// → docs/spec/08-runtime.md#one-runtime

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test('nothing in the tree depends on a terminal emulator', () => {
  assert.equal(existsSync('src/pty'), false, 'the terminal runtime is gone');
  const offenders = [...sources('src'), ...sources('scripts'), ...sources('test')].filter((file) =>
    /from ['"](?:node-pty|[./]+(?:src\/)?pty\/)/.test(readFileSync(file, 'utf8')),
  );
  assert.deepEqual(offenders, [], 'these import node-pty or the removed src/pty runtime');

  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, Record<string, unknown> | undefined>;
  for (const block of ['dependencies', 'devDependencies', 'optionalDependencies', 'allowScripts'])
    assert.equal(Object.hasOwn(pkg[block] ?? {}, 'node-pty'), false, `package.json ${block} names node-pty`);
});
