import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { ErrorRecorder } from '../errorLog.js';
import type { PreparedAttachment } from '../jobs/attachments.js';
import { failure } from '../primitives.js';
import type { InboxDrop, InboxItemKind, LaterItem, LaterJudgement, TeamsScanState } from '../types.js';
import { appendLater, parseLater, rewriteLater } from './later.js';

// → docs/spec/16-inbox.md#where-it-is-kept

const DROP_FILE = 'drop.json';
const LATER_FILE = 'later.md';
const TEAMS_FILE = 'teams.json';
const MATCHES_FILE = 'matches.json';
const NO_TEAMS_STATE: TeamsScanState = { lastScanAt: null, lastTriedAt: null, failure: null, seen: [] };
const DROP_ID = /^\d{8}-\d{6}-[0-9a-f]{4}$/;

export interface InboxFilesDeps {
  dir: string | undefined;
  repo: string;
  errors: ErrorRecorder;
  now?: () => Date;
}

export interface NewDrop {
  text: string;
  from: string | null;
  about: number | null;
  images: readonly PreparedAttachment[];
  teams?: { chat: string };
}

export interface NewLaterItem {
  kind: InboxItemKind;
  title: string;
  body: string;
  from: string | null;
  about: number | null;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function localDate(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function stamp(now: Date): string {
  return `${localDate(now).replaceAll('-', '')}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function isDropShaped(drop: Partial<InboxDrop> | null): drop is InboxDrop {
  return (
    typeof drop === 'object' &&
    drop !== null &&
    typeof drop.createdAt === 'string' &&
    typeof drop.text === 'string' &&
    Array.isArray(drop.images) &&
    Array.isArray(drop.items)
  );
}

function unused(taken: (id: string) => boolean, mint: () => string): string {
  for (;;) {
    const id = mint();
    if (!taken(id)) return id;
  }
}

/** The inbox's drops and its Later file, kept beside the discussion files. Off where `discussionsDir` is. */
export class InboxFiles {
  private readonly folder: string | null;
  private readonly now: () => Date;

  constructor(private readonly deps: InboxFilesDeps) {
    this.folder = deps.dir === undefined || deps.dir.trim() === '' ? null : join(deps.dir, deps.repo);
    this.now = deps.now ?? ((): Date => new Date());
  }

  get enabled(): boolean {
    return this.folder !== null;
  }

  /** The folder the drops live in, which the sorting turn is let read. */
  get dropsFolder(): string | null {
    return this.folder === null ? null : join(this.folder, 'inbox');
  }

  list(): InboxDrop[] {
    const root = this.dropsFolder;
    if (root === null || !existsSync(root)) return [];
    try {
      return readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && DROP_ID.test(d.name))
        .map((d) => this.get(d.name))
        .filter((drop): drop is InboxDrop => drop !== null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    } catch (error) {
      this.deps.errors.record({
        source: 'server',
        message: 'The inbox folder could not be read.',
        detail: failure(error),
      });
      return [];
    }
  }

  get(id: string): InboxDrop | null {
    const root = this.dropsFolder;
    if (root === null || !DROP_ID.test(id)) return null;
    const path = join(root, id, DROP_FILE);
    if (!existsSync(path)) return null;
    try {
      const drop = JSON.parse(readFileSync(path, 'utf8')) as Partial<InboxDrop> | null;
      if (!isDropShaped(drop)) throw new Error('drop.json is not a drop: createdAt, text, images or items is missing');
      return drop;
    } catch (error) {
      this.deps.errors.record({
        source: 'server',
        message: `The inbox drop ${id} could not be read; it is left out.`,
        detail: failure(error),
      });
      return null;
    }
  }

  imagePath(drop: InboxDrop, file: string): string {
    return join(this.dropsFolder!, drop.id, basename(file));
  }

  /** Throws where the folder cannot be written; the caller records it. */
  create(input: NewDrop): InboxDrop {
    const root = this.requireDrops();
    const now = this.now();
    const id = unused(
      (n) => existsSync(join(root, n)),
      () => `${stamp(now)}-${randomBytes(2).toString('hex')}`,
    );
    const folder = join(root, id);
    mkdirSync(folder, { recursive: true });
    const images = input.images.map((image, n) => {
      const file = `image-${n + 1}.${image.ext}`;
      writeFileSync(join(folder, file), image.data);
      return { name: image.label, mime: image.mime, file };
    });
    const drop: InboxDrop = {
      id,
      createdAt: now.toISOString(),
      from: input.from,
      about: input.about,
      text: input.text,
      images,
      status: 'new',
      failure: null,
      items: [],
      ...(input.teams === undefined ? {} : { teams: input.teams }),
    };
    this.save(drop);
    return drop;
  }

  save(drop: InboxDrop): void {
    this.replace(join(this.requireDrops(), drop.id, DROP_FILE), `${JSON.stringify(drop, null, 2)}\n`);
  }

  remove(id: string): boolean {
    const root = this.requireDrops();
    if (!DROP_ID.test(id) || !existsSync(join(root, id))) return false;
    rmSync(join(root, id), { recursive: true, force: true });
    return true;
  }

  readLater(): LaterItem[] {
    const path = this.laterPath();
    if (path === null || !existsSync(path)) return [];
    try {
      return parseLater(readFileSync(path, 'utf8'));
    } catch (error) {
      this.deps.errors.record({
        source: 'server',
        message: 'The Later file could not be read.',
        detail: failure(error),
      });
      return [];
    }
  }

  park(input: NewLaterItem): LaterItem {
    const path = this.requireLater();
    const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const taken = new Set(parseLater(before).map((item) => item.id));
    const id = unused(
      (n) => taken.has(n),
      () => `l-${randomBytes(2).toString('hex')}`,
    );
    const item: LaterItem = { id, date: localDate(this.now()), notRelated: [], ...input };
    this.replace(path, appendLater(before, item));
    return item;
  }

  /** Takes an item out of Later; false where it is not there. */
  unpark(id: string): boolean {
    return this.rewrite(id, () => null);
  }

  notRelated(id: string, goal: number): boolean {
    return this.rewrite(id, (item) => ({ ...item, notRelated: [...new Set([...item.notRelated, goal])] }));
  }

  private rewrite(id: string, change: (item: LaterItem) => LaterItem | null): boolean {
    const path = this.requireLater();
    if (!existsSync(path)) return false;
    const text = readFileSync(path, 'utf8');
    const item = parseLater(text).find((i) => i.id === id);
    if (item === undefined) return false;
    const next = rewriteLater(text, id, change(item));
    if (next === null) return false;
    this.replace(path, next);
    return true;
  }

  readTeamsState(): TeamsScanState {
    if (this.folder === null) return NO_TEAMS_STATE;
    const path = join(this.folder, TEAMS_FILE);
    if (!existsSync(path)) return NO_TEAMS_STATE;
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<TeamsScanState> | null;
      const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
      return {
        lastScanAt: text(raw?.lastScanAt),
        lastTriedAt: text(raw?.lastTriedAt),
        failure: text(raw?.failure),
        seen: Array.isArray(raw?.seen) ? raw.seen.filter((id): id is string => typeof id === 'string') : [],
      };
    } catch (error) {
      this.deps.errors.record({
        source: 'server',
        message: 'The Teams scan state could not be read; the scan starts over.',
        detail: failure(error),
      });
      return NO_TEAMS_STATE;
    }
  }

  saveTeamsState(state: TeamsScanState): void {
    const folder = this.require();
    mkdirSync(folder, { recursive: true });
    this.replace(join(folder, TEAMS_FILE), `${JSON.stringify(state)}\n`);
  }

  /** The match turns' verdicts by goal number; an unreadable file reads as none, so every goal is judged again. */
  readJudgements(): Record<number, LaterJudgement> {
    if (this.folder === null) return {};
    const path = join(this.folder, MATCHES_FILE);
    if (!existsSync(path)) return {};
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, LaterJudgement> | null;
      return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (error) {
      this.deps.errors.record({
        source: 'server',
        message: 'The inbox match verdicts could not be read; every goal is judged again.',
        detail: failure(error),
      });
      return {};
    }
  }

  saveJudgement(goal: number, judgement: LaterJudgement): void {
    const folder = this.require();
    mkdirSync(folder, { recursive: true });
    const all = { ...this.readJudgements(), [goal]: judgement };
    this.replace(join(folder, MATCHES_FILE), `${JSON.stringify(all)}\n`);
  }

  private laterPath(): string | null {
    return this.folder === null ? null : join(this.folder, LATER_FILE);
  }

  private require(): string {
    if (this.folder === null) throw new Error('the inbox is off: discussionsDir is not set');
    return this.folder;
  }

  private requireDrops(): string {
    return join(this.require(), 'inbox');
  }

  private requireLater(): string {
    mkdirSync(this.require(), { recursive: true });
    return join(this.require(), LATER_FILE);
  }

  private replace(path: string, text: string): void {
    const temp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
    writeFileSync(temp, text, 'utf8');
    try {
      renameSync(temp, path);
    } catch (error) {
      rmSync(temp, { force: true });
      throw error;
    }
  }
}
