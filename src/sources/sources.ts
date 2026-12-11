import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { MCP_SERVER_ID } from '../mcp/names.js';
import { validateRepoFolder, validateSkillName } from '../skills/projectSkills.js';

// → docs/spec/22-feature-supervisor.md#sources, docs/spec/24-module-supervisor.md#sources

export interface SourcesPolicy {
  mcpConfig: string;
  tools: string[];
  /** Standing reads one supervisor may hold. → docs/spec/26-source-reads.md#standing-reads */
  readsPerOwner: number;
  /** Standing reads run in one pulse, oldest due first; the rest wait for the next. */
  readsPerPulse: number;
  /** The shortest cadence a standing read may have. */
  minEveryMinutes: number;
  /** The project's skill that says how to read its sources. */
  skill: string;
  /** Where the project keeps `sources.json` and its promoted scripts, relative to the repository. */
  folder: string;
}

export const DEFAULT_SOURCES: SourcesPolicy = {
  mcpConfig: '',
  tools: [],
  readsPerOwner: 10,
  readsPerPulse: 20,
  minEveryMinutes: 15,
  skill: 'lubbdubb-sources',
  folder: '.claude/skills/lubbdubb-sources',
};

const ONE_MCP_TOOL = /^mcp__([^*_][^*]*?)__[^*_][^*]*$/;

export function validateSourcesPolicy(policy: SourcesPolicy): void {
  if (typeof policy.mcpConfig !== 'string')
    throw new Error(`sources.mcpConfig: must be a path, or empty. Got ${JSON.stringify(policy.mcpConfig)}.`);
  if (!Array.isArray(policy.tools))
    throw new Error(`sources.tools: must be a list of MCP tool names. Got ${JSON.stringify(policy.tools)}.`);
  for (const key of ['readsPerOwner', 'readsPerPulse', 'minEveryMinutes'] as const) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`sources.${key}: must be a whole number of at least 1. Got ${JSON.stringify(value)}.`);
  }
  validateSkillName('sources.skill', policy.skill);
  validateRepoFolder('sources.folder', policy.folder);
  const seen = new Set<string>();
  for (const tool of policy.tools) {
    const server = typeof tool === 'string' ? ONE_MCP_TOOL.exec(tool)?.[1] : undefined;
    if (server === undefined)
      throw new Error(
        `sources.tools: may name only single MCP tools, mcp__<server>__<tool>, with no wildcard. Got ${JSON.stringify(tool)}.`,
      );
    if (server === MCP_SERVER_ID)
      throw new Error(`sources.tools: "${tool}" is on LubbDubb's own channel, not a project source.`);
    if (seen.has(tool)) throw new Error(`sources.tools: lists "${tool}" more than once.`);
    seen.add(tool);
  }
}

/** The servers an MCP config file declares; throws where it has none. */
export function mcpServersIn(path: string): string[] {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mcpServers?: unknown };
  const servers = parsed.mcpServers;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers))
    throw new Error(`${path} has no "mcpServers" object`);
  return Object.keys(servers);
}

export function mcpConfigPath(mcpConfig: string, repoRoot: string): string {
  return isAbsolute(mcpConfig) ? mcpConfig : join(repoRoot, mcpConfig);
}

export interface ProjectSources {
  configPath: string;
  tools: readonly string[];
}

/** Which supervisors query the project's sources themselves. */
export type SupervisorKind = 'goal' | 'feature' | 'module' | 'fleet' | 'environment';

const QUERIES_SOURCES: Record<SupervisorKind, boolean> = {
  goal: false,
  feature: true,
  module: true,
  fleet: false,
  environment: false,
};

/** The project's sources a supervisor of this kind may read, or null: none for its kind, or none configured. */
export function sourcesFor(
  kind: SupervisorKind,
  policy: Pick<SourcesPolicy, 'mcpConfig' | 'tools'>,
  repoRoot: string,
): ProjectSources | null {
  if (!QUERIES_SOURCES[kind]) return null;
  if (policy.mcpConfig.trim() === '' || policy.tools.length === 0) return null;
  return { configPath: mcpConfigPath(policy.mcpConfig.trim(), repoRoot), tools: policy.tools };
}
