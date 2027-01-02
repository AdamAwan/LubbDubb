import type { Config } from './config.js';

// → docs/spec/configuration.md

export function envLayer(): Partial<Config> {
  const fromEnv: Partial<Config> = {};
  if (process.env.PORT) fromEnv.port = Number(process.env.PORT);
  if (process.env.LUBBDUBB_HOST) fromEnv.host = process.env.LUBBDUBB_HOST;
  if (process.env.LUBBDUBB_DB) fromEnv.dbPath = process.env.LUBBDUBB_DB;
  if (process.env.LUBBDUBB_REPO_ROOT) fromEnv.repoRoot = process.env.LUBBDUBB_REPO_ROOT;
  return fromEnv;
}

export function readFileLayer(text: string, filePath: string): Partial<Config> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Failed to parse ${filePath}: ${(err as Error).message}`, { cause: err });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Failed to parse ${filePath}: the config file must hold a JSON object`);
  }
  return parsed as Partial<Config>;
}

export const DEEP_MERGED_BLOCKS = [
  'integrations',
  'planning',
  'pets',
  'town',
  'listen',
  'supervisor',
  'priorities',
  'standup',
  'prAnswers',
  'signals',
  'sources',
  'inbox',
  'spendBurn',
  'runway',
  'selfUpdate',
  'validation',
  'review',
  'botPrs',
  'localRun',
  'localValidation',
  'localQueue',
  'skillPlugin',
  'lessons',
  'insights',
  'remoteValidation',
  'auth',
  'ci',
  'github',
  'azureDevOps',
  'pool',
  'inboxTeams',
] as const;

const DEEP_MERGED_SUBBLOCKS: Partial<Record<(typeof DEEP_MERGED_BLOCKS)[number], readonly string[]>> = {
  azureDevOps: ['filters', 'fields'],
};

export function mergeLayers(lower: Partial<Config>, upper: Partial<Config>): Partial<Config> {
  const merged: Partial<Config> = { ...lower, ...upper };
  for (const key of DEEP_MERGED_BLOCKS) {
    if (lower[key] === undefined && upper[key] === undefined) continue;
    const block: Record<string, unknown> = { ...lower[key], ...upper[key] };
    for (const sub of DEEP_MERGED_SUBBLOCKS[key] ?? []) {
      const below = (lower[key] as Record<string, unknown> | undefined)?.[sub];
      const above = (upper[key] as Record<string, unknown> | undefined)?.[sub];
      if (below === undefined && above === undefined) continue;
      block[sub] = { ...(below as object), ...(above as object) };
    }
    (merged as Record<string, unknown>)[key] = block;
  }
  return merged;
}
