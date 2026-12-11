import { existsSync } from 'node:fs';
import { join } from 'node:path';

// → docs/spec/31-setup-health.md#the-setup-skill

const SETUP_SKILL_PROMPT = '/setup-lubbdubb ';

export interface SetupSkill {
  folder: string;
  prompt: string;
}

export function setupSkillIn(installRoot: string | null): SetupSkill | null {
  if (installRoot === null) return null;
  if (!existsSync(join(installRoot, '.claude', 'skills', 'setup-lubbdubb', 'SKILL.md'))) return null;
  return { folder: installRoot, prompt: SETUP_SKILL_PROMPT };
}

export function setupBootLine(configFileExists: boolean, skill: SetupSkill | null): string | null {
  if (configFileExists || skill === null) return null;
  return `[lubbdubb] no config file yet — for a guided setup, open Claude Code in ${skill.folder} and run ${skill.prompt.trim()}`;
}
