import type { Config } from '../config/config.js';
import { featureRecords } from '../featureSummaries/featureRecord.js';
import type { Store } from '../store/store.js';
import { configuredRemoteRunBriefs } from '../validation/remote/briefing.js';
import type { Fleet } from './systemFleet.js';
import type { BundledPlaywright } from '../validation/local/policy.js';
import { standingMoves } from '../featureSummaries/featureSummary.js';

export function harnessReads(
  config: Config,
  store: Store,
  featureBoard: Fleet['featureBoard'],
  browserBundle?: () => BundledPlaywright | string,
) {
  let lastStanding = new Map<number, { key: string; lines: string[] }>();
  return {
    featureStandings: (): { number: number; title: string; key: string; lines: string[] }[] => {
      const facts = featureBoard();
      if (!facts) return [];
      const records = featureRecords(store, facts);
      for (const f of records) {
        const before = lastStanding.get(f.number);
        if (before && before.key !== f.key) logStandingMove(f.number, before.lines, f.lines);
      }
      lastStanding = new Map(records.map((f) => [f.number, f]));
      return records.map((f) => ({ number: f.number, title: f.title, key: f.key, lines: f.lines }));
    },
    // Computed here rather than in the rule: `src/validation/remote/` is a lens as far as the
    // dispatcher is concerned, so what reaches it is a run row and a rendered string.
    remoteRuns: () => configuredRemoteRunBriefs(config, store, browserBundle),
  };
}

function logStandingMove(feature: number, before: string[], after: string[]): void {
  const moves = standingMoves(before, after, { gone: '  - ', came: '  + ' });
  console.log(`[lubbdubb] feature #${feature} standing moved\n${moves.join('\n')}`);
}
