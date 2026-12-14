import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC_DIR, isStub, listedPaths } from './specMap.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SPEC_FILE = /^docs\/spec\/([^/]+\.md)$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*(\([^()]*\))?$/;
const NOT_CODE = /(^docs\/|\.md$|\.(png|jpe?g|gif|ico|webp|mp4|webm|woff2?|ttf|sqlite|db|zip|gz|pdf)$)/i;
const WORD = /[A-Za-z_$][\w$]*/g;
const MAX_BYTES = 2_000_000;

export interface Mention {
  readonly spec: string;
  readonly ref: string;
  readonly name: string;
}

function codeLike(name: string): boolean {
  return (
    /^[a-z][a-z0-9]*[A-Z]/.test(name) || /^[A-Z][a-z0-9]+[A-Z]/.test(name) || /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(name)
  );
}

export function specMentions(spec: string, text: string): Mention[] {
  const seen = new Set<string>();
  const out: Mention[] = [];
  for (const [, raw] of text.matchAll(/`([^`\n]+)`/g)) {
    const ref = raw!.trim();
    if (!IDENTIFIER.test(ref)) continue;
    const name = ref
      .replace(/\(.*\)$/, '')
      .split('.')
      .at(-1)!;
    if (!codeLike(name) || seen.has(name)) continue;
    seen.add(name);
    out.push({ spec, ref, name });
  }
  return out;
}

export function wordsOf(texts: Iterable<string>): Set<string> {
  const words = new Set<string>();
  for (const text of texts) for (const [w] of text.matchAll(WORD)) words.add(w);
  return words;
}

export interface Baseline {
  readonly removed: ReadonlySet<string>;
  readonly mentions: readonly Mention[];
}

export function danglingMentions(mentions: readonly Mention[], code: ReadonlySet<string>, base?: Baseline): Mention[] {
  const before = new Set(base?.mentions.map((m) => `${m.spec}\0${m.name}`));
  return mentions.filter(
    (m) =>
      !code.has(m.name) && (base === undefined || (base.removed.has(m.name) && before.has(`${m.spec}\0${m.name}`))),
  );
}

function git(args: readonly string[], root: string): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
}

function specFile(path: string): string | null {
  const file = SPEC_FILE.exec(path)?.[1];
  return file === undefined || isStub(file) ? null : file;
}

function headCode(root: string, paths: readonly string[]): Set<string> {
  const texts = paths.flatMap((p) => {
    const st = NOT_CODE.test(p) ? undefined : statSync(join(root, p), { throwIfNoEntry: false });
    return st?.isFile() && st.size <= MAX_BYTES ? [readFileSync(join(root, p), 'utf8')] : [];
  });
  return wordsOf(texts);
}

function headMentions(root: string, paths: readonly string[]): Mention[] {
  return paths.flatMap((p) => {
    const file = specFile(p);
    return file === null || statSync(join(root, p), { throwIfNoEntry: false }) === undefined
      ? []
      : specMentions(file, readFileSync(join(root, p), 'utf8'));
  });
}

function baseline(root: string, base: string): Baseline {
  const removed = git(
    ['diff', '--no-color', '--no-ext-diff', '--unified=0', base, '--', '.', ':(exclude)docs', ':(exclude)*.md'],
    root,
  )
    .split('\n')
    .filter((l) => l.startsWith('-') && !/^--- (a\/|\/dev\/null)/.test(l));
  const mentions = git(['ls-tree', '--name-only', base, `${SPEC_DIR}/`], root)
    .split('\n')
    .flatMap((p) => {
      const file = specFile(p);
      return file === null ? [] : specMentions(file, git(['show', `${base}:${p}`], root));
    });
  return { removed: wordsOf(removed), mentions };
}

function findDangling(base: string | undefined): Mention[] {
  const paths = listedPaths(ROOT).sort();
  return danglingMentions(
    headMentions(ROOT, paths),
    headCode(ROOT, paths),
    base === undefined ? undefined : baseline(ROOT, base),
  );
}

function renderMarkdown(found: readonly Mention[], base: string | undefined): string {
  const head = '## Spec references';
  if (found.length === 0)
    return `${head}\n\n${base ? 'No spec names anything this change removes.' : 'Every name the specs give exists.'}\n`;
  const lead = base
    ? 'This pull request removes code a spec still names. Update the spec, or say in the description why the mention stays. This check reports and does not fail.'
    : 'Names the specs give that no code holds. Some are deliberate (a removed feature, an external API).';
  return [head, '', lead, '', ...found.map((m) => `- **${m.spec}** names \`${m.ref}\``), ''].join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  const at = args.indexOf('--base');
  const base = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && base === undefined) {
    process.stderr.write('usage: specRefs.ts [--base <commit>] [--markdown]\n');
    process.exitCode = 2;
    return;
  }
  const found = findDangling(base);
  process.stdout.write(
    args.includes('--markdown')
      ? renderMarkdown(found, base)
      : found.map((m) => `${SPEC_DIR}/${m.spec}\t${m.ref}\n`).join(''),
  );
}

const invoked = process.argv[1];
if (invoked !== undefined && realpathSync(invoked) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`specRefs: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}
