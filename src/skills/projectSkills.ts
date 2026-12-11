import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { firstLine } from '../primitives.js';
import type { PluginCli } from '../plugin/desk.js';

// → docs/spec/07-project-knowledge.md#where-a-skill-lives

export interface SkillPluginPolicy {
  /** The Claude Code plugin the project's skills come from; empty for none. */
  name: string;
  /** The marketplace that plugin is installed from. */
  marketplace: string;
  /** What `claude plugin marketplace add` takes to add that marketplace; empty when it is already known. */
  source: string;
}

export const DEFAULT_SKILL_PLUGIN: SkillPluginPolicy = { name: '', marketplace: '', source: '' };

const PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function validateSkillName(key: string, value: unknown): void {
  const parts = typeof value === 'string' ? value.split(':') : [];
  if (parts.length < 1 || parts.length > 2 || !parts.every((p) => PART.test(p)))
    throw new Error(
      `${key}: must be a skill name, or plugin:skill for one a plugin supplies. Got ${JSON.stringify(value)}.`,
    );
}

export function validateSkillPluginPolicy(policy: SkillPluginPolicy): void {
  for (const key of ['name', 'marketplace', 'source'] as const)
    if (typeof policy[key] !== 'string')
      throw new Error(`skillPlugin.${key}: must be a string. Got ${JSON.stringify(policy[key])}.`);
  if (policy.name === '') {
    if (policy.marketplace !== '' || policy.source !== '')
      throw new Error('skillPlugin.name: is empty, so skillPlugin.marketplace and skillPlugin.source say nothing.');
    return;
  }
  if (!PART.test(policy.name))
    throw new Error(`skillPlugin.name: must be a plugin name. Got ${JSON.stringify(policy.name)}.`);
  if (!PART.test(policy.marketplace))
    throw new Error(
      `skillPlugin.marketplace: must name the marketplace ${policy.name} is installed from. Got ${JSON.stringify(policy.marketplace)}.`,
    );
}

/** A folder inside the repository, given relative to it. */
export function validateRepoFolder(key: string, value: unknown): void {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    normalize(value).split(/[\\/]/).includes('..')
  )
    throw new Error(`${key}: must be a folder inside the repository, relative to it. Got ${JSON.stringify(value)}.`);
}

interface InstalledPlugin {
  name: string;
  root: string;
}

/**
 * The skills the project supplies: its folders under `.claude/skills`, and the declared plugin's, named
 * `plugin:skill` as Claude Code names them.
 */
export class ProjectSkills {
  constructor(
    private readonly repoRoot: string,
    private readonly plugin: InstalledPlugin | null = null,
  ) {}

  list(): string[] {
    const own = skillFolders(join(this.repoRoot, '.claude', 'skills'));
    const plugin = this.plugin;
    const theirs = plugin === null ? [] : pluginSkills(plugin.root).map((s) => `${plugin.name}:${s}`);
    return [...own, ...theirs].sort();
  }

  has(name: string): boolean {
    return this.list().includes(name);
  }
}

function skillFolders(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'SKILL.md')))
    .map((e) => e.name);
}

function pluginSkills(root: string): string[] {
  const dirs = ['skills', ...declaredSkillPaths(root)];
  const out = new Set<string>();
  for (const rel of dirs) {
    const dir = resolve(root, rel);
    if (existsSync(join(dir, 'SKILL.md'))) out.add(dir.split(/[\\/]/).at(-1) ?? rel);
    for (const name of skillFolders(dir)) out.add(name);
  }
  return [...out];
}

function declaredSkillPaths(root: string): string[] {
  const manifest = join(root, '.claude-plugin', 'plugin.json');
  if (!existsSync(manifest)) return [];
  const skills = (JSON.parse(readFileSync(manifest, 'utf8')) as { skills?: unknown }).skills;
  if (typeof skills === 'string') return [skills];
  return Array.isArray(skills) ? skills.filter((s): s is string => typeof s === 'string') : [];
}

interface ListedPlugin {
  id?: string;
  scope?: string;
  enabled?: boolean;
  installPath?: string;
}

/**
 * Where the project declares a skill plugin, finds it installed for the user the harness and its agents run
 * as, and throws a refusal naming the install command when it is not. → docs/spec/07-project-knowledge.md#a-skill-plugin
 */
export async function resolveProjectSkills(
  repoRoot: string,
  policy: SkillPluginPolicy,
  cli: PluginCli,
): Promise<ProjectSkills> {
  if (policy.name === '') return new ProjectSkills(repoRoot);
  const id = `${policy.name}@${policy.marketplace}`;
  const install = [
    ...(policy.source === '' ? [] : [`claude plugin marketplace add ${policy.source}`]),
    `claude plugin install ${id} --scope user`,
  ].join(' && ');
  const refuse = (why: string): Error =>
    new Error(
      `Refusing to start: skillPlugin names ${id}, the plugin this project's skills come from, and ${why}. ` +
        `Install it as the user LubbDubb runs as: ${install}`,
    );
  const result = await cli.run(['plugin', 'list', '--json']);
  if (result.code !== 0)
    throw refuse(
      `claude plugin list failed, so it cannot be checked (${firstLine(result.stderr) ?? `exit ${result.code ?? 'without a code'}`})`,
    );
  let rows: ListedPlugin[];
  try {
    rows = JSON.parse(result.stdout) as ListedPlugin[];
    if (!Array.isArray(rows)) throw new Error('expected a list');
  } catch (err) {
    throw refuse(`claude plugin list did not answer a list (${(err as Error).message})`);
  }
  const row = rows.find((r) => r.id === id && r.scope !== 'local');
  if (row === undefined) throw refuse('it is not installed for this user');
  if (row.enabled === false) throw refuse(`it is installed but disabled; enable it with claude plugin enable ${id}`);
  if (typeof row.installPath !== 'string' || !existsSync(row.installPath))
    throw refuse('claude plugin list does not say where it is installed');
  return new ProjectSkills(repoRoot, { name: policy.name, root: row.installPath });
}
