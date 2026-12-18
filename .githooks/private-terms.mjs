#!/usr/bin/env node
// Refuses text that names a customer. Terms come from the gitignored .private-terms file and the
// LUBBDUBB_PRIVATE_TERMS env var, never from the repo. → docs/spec/development.md#customer-names
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

function terms(root) {
  let text = process.env.LUBBDUBB_PRIVATE_TERMS ?? '';
  try {
    text += '\n' + readFileSync(join(root, '.private-terms'), 'utf8');
  } catch {
    // no file: the env var alone
  }
  return [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((t) => t.trim())
        .filter((t) => t && !t.startsWith('#')),
    ),
  ];
}

function found(text, list) {
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return list.filter((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(t)}($|[^\\p{L}\\p{N}])`, 'iu').test(text));
}

const root = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  } catch {
    return process.cwd();
  }
})();
const list = terms(root);
const mode = process.argv[2];
if (list.length === 0) process.exit(0);

if (mode === 'staged' || mode === 'message') {
  const text =
    mode === 'staged'
      ? execFileSync('git', ['diff', '--cached', '-U0', '--no-color'], { encoding: 'utf8', maxBuffer: 1 << 28 })
          .split('\n')
          .filter((l) => (l.startsWith('+') && !l.startsWith('+++')) || l.startsWith('diff --git'))
          .join('\n')
      : readFileSync(process.argv[3], 'utf8');
  const hits = found(text, list);
  if (hits.length === 0) process.exit(0);
  console.error(`private-terms: this ${mode === 'staged' ? 'commit' : 'commit message'} names ${hits.join(', ')}.`);
  console.error('Generalise it: describe the shape of the problem with neutral placeholders (Acme, example.com).');
  process.exit(1);
}

if (mode === 'tool') {
  let s = '';
  process.stdin
    .on('data', (d) => (s += d))
    .on('end', () => {
      const { tool_name: tool, tool_input: input = {} } = JSON.parse(s);
      if (tool === 'Bash') {
        const cmd = input.command ?? '';
        const writes = /\bgit\s+(commit|tag)\b|\bgh\s+(pr|issue|release|api)\b|\bcreate_pull_request\b/.test(cmd);
        if (!writes) return;
      }
      const hits = found(JSON.stringify(input), list);
      if (hits.length === 0) return;
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: `This names a customer (${hits.join(', ')}). Code, tests, docs, commits and pull requests stay generic: describe the shape of the problem with neutral placeholders (Acme, example.com) and leave out who hit it.`,
          },
        }),
      );
    });
}
