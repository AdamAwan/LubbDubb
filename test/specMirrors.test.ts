import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_TOOL_NAMES, MCP_TOOL_NAMES } from '../src/mcp/names.js';
import { SUPERVISOR_TOOL_NAMES } from '../src/supervisor/tools.js';
import { CONFIG_FIELDS } from '../src/config/configFields.js';
import { defaultConfig } from '../src/config/config.js';
import { NAV_TABS, TAB_LABEL } from '../web/src/console/TopBar.js';
import { repoText } from './support/paths.js';

function cells(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|\s*$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

interface Table {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

function tables(spec: string, heading?: string): Table[] {
  const lines = repoText('docs/spec', spec).split('\n');
  let from = 0;
  let to = lines.length;
  if (heading !== undefined) {
    from = lines.indexOf(heading);
    assert.notEqual(from, -1, `${spec} has no "${heading}" heading`);
    const level = heading.indexOf(' ');
    const next = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && l.indexOf(' ') <= level);
    if (next !== -1) to = next;
  }
  const found: Table[] = [];
  let current: { header: string[]; rows: string[][] } | null = null;
  for (const line of lines.slice(from, to)) {
    if (!line.startsWith('|')) current = null;
    else if (current === null) found.push((current = { header: cells(line), rows: [] }));
    else if (!/^\|[\s|:-]+\|?$/.test(line)) current.rows.push(cells(line));
  }
  return found;
}

function ticked(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
}

function firstColumn(spec: string, heading: string): string[] {
  const table = tables(spec, heading)[0];
  assert.ok(table, `${spec} has no table under "${heading}"`);
  return table.rows.flatMap((row) => ticked(row[0]!));
}

function union(module: string, type: string): string[] {
  const body = new RegExp(`export type ${type} =([^;]+);`).exec(repoText(module))?.[1];
  assert.ok(body, `${module} declares no ${type} union`);
  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

function sameSet(spec: readonly string[], code: readonly string[], what: string): void {
  const missing = code.filter((n) => !spec.includes(n));
  const extra = spec.filter((n) => !code.includes(n));
  assert.deepEqual(
    { missing, extra },
    { missing: [], extra: [] },
    `${what}: the spec's list and the code's disagree — "missing" are in the code and not the spec, "extra" in the spec and not the code. Fix the spec in the same change.`,
  );
}

test('the tool table in tool-channel lists exactly the fleet tools', () => {
  sameSet(firstColumn('tool-channel.md', '## The tools'), MCP_TOOL_NAMES, 'MCP_TOOL_NAMES');
});

test('the desktop tool table in tool-channel lists exactly the desktop tools', () => {
  sameSet(firstColumn('tool-channel.md', '## The desktop channel'), DESKTOP_TOOL_NAMES, 'DESKTOP_TOOL_NAMES');
});

test("the supervisor spec's tool table lists exactly the supervisor's tools", () => {
  sameSet(firstColumn('supervisor.md', '## Tools'), SUPERVISOR_TOOL_NAMES, 'SUPERVISOR_TOOL_NAMES');
});

test("the supervisor spec's event table lists exactly the event kinds", () => {
  sameSet(
    firstColumn('supervisor.md', '## Events'),
    union('src/types/supervisor.ts', 'SupervisorEventKind'),
    'SupervisorEventKind',
  );
});

test("the feed spec's row table lists exactly the feed kinds", () => {
  sameSet(firstColumn('feed.md', '## Rows'), union('src/types/supervisor.ts', 'FeedKind'), 'FeedKind');
});

test('the top bar offers the tabs the feed spec names, in its order', () => {
  const text = repoText('docs/spec/feed.md').replace(/\s+/g, ' ');
  const sentence = /The top bar offers (.+?), in that order\./.exec(text)?.[1];
  assert.ok(sentence, 'feed.md#navigation no longer says "The top bar offers …, in that order."');
  const named = sentence
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s*\([^)]*\)/g, '')
    .split(/, | and /)
    .map((s) => s.trim());

  assert.deepEqual(
    named,
    NAV_TABS.map((tab) => TAB_LABEL[tab]),
  );
});

type Literal = { readonly value: unknown } | null;

function literal(cell: string): Literal {
  const raw = /^`([^`]+)`(?: \([^)]*\))?$/.exec(cell)?.[1];
  if (raw === undefined) return null;
  try {
    return { value: JSON.parse(raw.replace(/'/g, '"')) as unknown };
  } catch {
    return /^[\w./-]+$/.test(raw) ? { value: raw } : null;
  }
}

function keysOf(cell: string): string[] {
  let block = '';
  return ticked(cell).flatMap((written) => {
    const key = written.startsWith('.') ? block + written : written;
    const dot = key.lastIndexOf('.');
    block = key.slice(0, dot);
    return key
      .slice(dot + 1)
      .split('/')
      .map((leaf) => key.slice(0, dot + 1) + leaf);
  });
}

function readKey(config: unknown, key: string): { value: unknown } | null {
  let at: unknown = config;
  for (const part of key.split('.')) {
    if (at === null || typeof at !== 'object' || !(part in at)) return null;
    at = (at as Record<string, unknown>)[part];
  }
  return { value: at };
}

function configRows(): { key: string; stated: Literal }[] {
  return tables('configuration.md').flatMap((table) => {
    const k = table.header.indexOf('Key');
    const d = table.header.indexOf('Default');
    if (k === -1) return [];
    return table.rows.flatMap((row) =>
      keysOf(row[k]!).map((key) => ({ key, stated: d === -1 ? null : literal(row[d]!) })),
    );
  });
}

function agrees(stated: unknown, actual: unknown): boolean {
  if (typeof stated === 'string' && typeof actual === 'string' && actual.startsWith('/') && !stated.startsWith('/')) {
    return actual.endsWith(`/${stated}`);
  }
  return JSON.stringify(stated) === JSON.stringify(actual);
}

test('every key in the configuration reference is a config key, and its stated default is the code’s', () => {
  const defaults = defaultConfig();
  const fields = new Set(CONFIG_FIELDS.map((f) => f.path));
  const problems = configRows().flatMap(({ key, stated }) => {
    const actual = readKey(defaults, key);
    if (actual === null) return fields.has(key) ? [] : [`${key}: not a config key`];
    if (stated === null || actual.value === undefined || agrees(stated.value, actual.value)) return [];
    return [`${key}: the spec says ${JSON.stringify(stated.value)}, DEFAULTS say ${JSON.stringify(actual.value)}`];
  });

  assert.deepEqual(problems, [], 'docs/spec/configuration.md#reference disagrees with src/config/config.ts');
});

test('every top-level config key is named in the configuration reference', () => {
  const headings = [...repoText('docs/spec/configuration.md').matchAll(/^#+ `?([A-Za-z]+)[\w.]*`?$/gm)];
  const named = new Set(
    [...configRows().map(({ key }) => key), ...headings.map((m) => m[1]!)].map((k) => k.split('.')[0]!),
  );
  const missing = Object.keys(defaultConfig()).filter((key) => !named.has(key));

  assert.deepEqual(missing, [], 'A config key has no row or heading in docs/spec/configuration.md.');
});
