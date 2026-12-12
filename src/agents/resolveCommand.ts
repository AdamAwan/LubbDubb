import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, dirname, extname, isAbsolute, join } from 'node:path';

// → docs/spec/runtime.md

/** A path or a relative reference is resolved as-is; anything else is searched on `PATH`. */
export function isBareCommandName(command: string): boolean {
  return !(isAbsolute(command) || command.includes('/') || command.includes('\\'));
}

export function resolveExecutable(command: string, env: NodeJS.ProcessEnv = process.env): string {
  const bare = isBareCommandName(command);
  const found = findCandidate(command, bare, env);
  if (found) return unwrapShim(found);
  if (!bare) throw new Error(`Agent command not found or not executable: ${command}`);
  throw new Error(
    `Agent command '${command}' was not found on PATH. ` +
      `Install it, or set "claudeCommand" in the config to its absolute path.`,
  );
}

function findCandidate(command: string, bare: boolean, env: NodeJS.ProcessEnv): string | undefined {
  const bases = bare
    ? (envValue(env, 'PATH') ?? '')
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => join(dir, command))
    : [command];
  for (const base of bases) {
    const hit = withExecExtensions(base, env).find(isExecutableFile);
    if (hit) return hit;
  }
  return undefined;
}

function withExecExtensions(base: string, env: NodeJS.ProcessEnv): string[] {
  if (process.platform !== 'win32') return [base];
  const exts = (envValue(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((e) => e.trim())
    .filter(Boolean);
  return extname(base) ? [base, ...exts.map((e) => base + e)] : exts.map((e) => base + e);
}

function unwrapShim(candidate: string): string {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(candidate)) return candidate;
  const target = /"%(?:dp0%|~dp0)\\([^"%]+\.exe)"[ \t]+%\*/i.exec(readFileSync(candidate, 'utf8'))?.[1];
  if (!target) return candidate;
  const exe = join(dirname(candidate), target);
  return isExecutableFile(exe) ? exe : candidate;
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const direct = env[name];
  if (direct !== undefined) return direct;
  if (process.platform !== 'win32') return undefined;
  const lower = name.toLowerCase();
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === lower) return env[key];
  }
  return undefined;
}

function isExecutableFile(p: string): boolean {
  try {
    if (!statSync(p).isFile()) return false;
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
