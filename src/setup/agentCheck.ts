import type { Config } from '../config/config.js';
import type { SetupCheck } from './reading.js';
import type { SetupProbes } from './probes.js';

// → docs/spec/31-setup-health.md

export async function agentCheck(config: Config, probes: SetupProbes): Promise<SetupCheck> {
  const base = { id: 'agent', label: 'Agent runtime' } as const;
  const probe = await probes.agentVersion(config.claudeCommand);
  switch (probe.kind) {
    case 'ok':
      return { ...base, verdict: 'ok', detail: probe.version };
    case 'not-found':
      if (probe.bare) {
        return {
          ...base,
          verdict: 'bad',
          detail: `${config.claudeCommand} is not on this harness's PATH, so every dispatch will fail to launch.`,
          remedy: 'Install it, or point claudeCommand at it.',
          fix: {
            kind: 'shell',
            label: 'Copy',
            command: 'npm i -g @anthropic-ai/claude-code',
            why: `Installed elsewhere already? Point claudeCommand at it in Config instead — nothing here can install onto this machine's PATH.`,
          },
        };
      }
      return {
        ...base,
        verdict: 'bad',
        detail: `${config.claudeCommand} does not exist or is not executable, so every dispatch will fail to launch.`,
        remedy: 'Point claudeCommand at the real path.',
        fix: { kind: 'goto', label: 'Open Config', to: 'config', group: 'Integrations' },
      };
    case 'timed-out': {
      const seconds = (probe.afterMs / 1000).toFixed(probe.afterMs % 1000 === 0 ? 0 : 1);
      const detail = `${config.claudeCommand} --version did not answer within ${seconds}s. It may be starting cold or updating; dispatches may still work.`;
      return {
        ...base,
        verdict: 'warn',
        detail,
        remedy: 'Check again in a moment; this clears once the binary answers.',
      };
    }
    case 'failed':
      return {
        ...base,
        verdict: 'bad',
        detail: `${config.claudeCommand} --version failed: ${probe.detail}`,
        remedy: 'Run it in the shell that starts the harness and see what it says.',
      };
  }
}
