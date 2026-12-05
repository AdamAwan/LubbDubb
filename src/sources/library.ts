import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { ScriptArg, ScriptKind, SourceScript } from '../types.js';

// → docs/spec/26-source-reads.md#scripts

/** Where a project lists its scripts, relative to `repoRoot`. */
const PROJECT_SOURCES_DIR = '.claude/skills/lubbdubb-sources';
const PROJECT_MANIFEST = 'sources.json';

export const SCRIPT_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ARG_NAME = /^[a-z][a-z0-9_]*$/;
const DEFAULT_FRESH_MINUTES = 15;

export const scriptArgSchema = z.object({
  name: z.string().regex(ARG_NAME).describe('Lower case, letters, digits and underscores.'),
  type: z.enum(['string', 'number', 'boolean']),
  description: z.string().trim().min(1),
});

const manifestEntry = z.object({
  name: z.string().regex(SCRIPT_NAME).max(64),
  description: z.string().trim().min(1),
  kind: z.enum(['check', 'lookup']),
  args: z.array(scriptArgSchema).default([]),
  personal: z.boolean().default(false),
  freshMinutes: z.number().int().min(0).max(1440).default(DEFAULT_FRESH_MINUTES),
  author: z.number().int().nullable().default(null),
  reason: z.string().nullable().default(null),
  writtenAt: z.string().nullable().default(null),
  path: z.string().optional(),
});

type ManifestEntry = z.output<typeof manifestEntry>;

export interface ScriptDraft {
  name: string;
  description: string;
  kind: ScriptKind;
  args: ScriptArg[];
  personal: boolean;
  freshMinutes: number;
  code: string;
  author: number;
  reason: string;
}

/**
 * The scripts this harness may run: its own, written under `scriptsDir`, and the project's, listed in
 * `lubbdubb-sources/sources.json`. A project script replaces a local one of its name.
 */
export class ScriptLibrary {
  constructor(
    private readonly scriptsDir: string,
    private readonly repoRoot: string,
    private readonly onBad: (what: string) => void,
  ) {}

  list(): SourceScript[] {
    const byName = new Map<string, SourceScript>();
    for (const s of this.local()) byName.set(s.name, s);
    for (const s of this.project()) byName.set(s.name, s);
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(name: string): SourceScript | null {
    return this.list().find((s) => s.name === name) ?? null;
  }

  isProject(name: string): boolean {
    return this.project().some((s) => s.name === name);
  }

  /** Saves a local script and its manifest, replacing a local one of the same name. */
  write(draft: ScriptDraft, now: string): SourceScript {
    mkdirSync(this.scriptsDir, { recursive: true });
    const { code, ...rest } = draft;
    writeFileSync(join(this.scriptsDir, `${draft.name}.mjs`), code.endsWith('\n') ? code : `${code}\n`);
    const manifest: ManifestEntry = { ...rest, writtenAt: now };
    writeFileSync(join(this.scriptsDir, `${draft.name}.json`), `${JSON.stringify(manifest, null, 2)}\n`);
    return { ...manifest, origin: 'local', path: join(this.scriptsDir, `${draft.name}.mjs`) };
  }

  /** The code of a script, for promotion. */
  code(script: SourceScript): string {
    return readFileSync(script.path, 'utf8');
  }

  private local(): SourceScript[] {
    if (!existsSync(this.scriptsDir)) return [];
    const out: SourceScript[] = [];
    for (const file of readdirSync(this.scriptsDir)) {
      if (!file.endsWith('.json')) continue;
      const entry = this.parse(join(this.scriptsDir, file), () =>
        JSON.parse(readFileSync(join(this.scriptsDir, file), 'utf8')),
      );
      if (entry === null) continue;
      const path = join(this.scriptsDir, `${entry.name}.mjs`);
      if (`${entry.name}.json` !== file || !existsSync(path)) {
        this.onBad(`${join(this.scriptsDir, file)} names no script beside it`);
        continue;
      }
      out.push({ ...entry, origin: 'local', path });
    }
    return out;
  }

  private project(): SourceScript[] {
    const dir = resolve(this.repoRoot, PROJECT_SOURCES_DIR);
    const file = join(dir, PROJECT_MANIFEST);
    if (!existsSync(file)) return [];
    let listed: unknown;
    try {
      listed = (JSON.parse(readFileSync(file, 'utf8')) as { scripts?: unknown }).scripts;
    } catch (err) {
      this.onBad(`${file} is not JSON: ${(err as Error).message}`);
      return [];
    }
    if (!Array.isArray(listed)) {
      this.onBad(`${file} has no "scripts" list`);
      return [];
    }
    const out: SourceScript[] = [];
    for (const raw of listed) {
      const entry = this.parse(file, () => raw);
      if (entry === null) continue;
      const path = resolve(dir, entry.path ?? `scripts/${entry.name}.mjs`);
      if (!path.startsWith(dir + sep) || !existsSync(path)) {
        this.onBad(`${file}: ${entry.name} names no script inside ${PROJECT_SOURCES_DIR}`);
        continue;
      }
      out.push({ ...entry, author: null, origin: 'project', path });
    }
    return out;
  }

  private parse(file: string, read: () => unknown): ManifestEntry | null {
    try {
      const parsed = manifestEntry.safeParse(read());
      if (parsed.success) return parsed.data;
      this.onBad(`${file}: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    } catch (err) {
      this.onBad(`${file}: ${(err as Error).message}`);
    }
    return null;
  }
}
