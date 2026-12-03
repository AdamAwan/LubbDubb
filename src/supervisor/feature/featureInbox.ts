import type { DiscussionFiles } from '../../discussions/discussionFile.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type { DiscussionEntry } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import type { FeatureOf } from './featureOf.js';
import { liveModuleOf } from '../module/modules.js';
import { featureLive } from './features.js';

// → docs/spec/22-feature-supervisor.md#inbox-entries, docs/spec/24-module-supervisor.md#what-wakes-it

const BODY_MAX = 2000;

interface FeatureInboxDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events'>;
  featureOf: FeatureOf;
  errors: ErrorRecorder;
}

async function featureOfStory(d: FeatureInboxDeps, number: number): Promise<number | null> {
  const { store } = d.deps;
  if (store.features.isFeature(number)) return number;
  const held = store.features.featureOf(number);
  if (held !== undefined) return held.feature;
  const issue = (store.world.getWorldBaseline()?.issues ?? []).find((i) => i.number === number);
  if (issue === undefined) return null;
  const answer = await d.featureOf.featureOf(issue);
  return answer === 'unknown' ? null : answer.feature;
}

function tell(d: FeatureInboxDeps, feature: number, number: number, entry: DiscussionEntry): void {
  if (!featureLive(d.deps, feature)) return;
  const module = liveModuleOf(d.deps, feature);
  if (module !== null)
    d.deps.events.enqueue({
      goal: module,
      kind: 'inbox_shared',
      summary: `${entry.kind} on #${number} (feature #${feature}), shared from the inbox: ${entry.heading}`,
      payload: { story: number, feature, entry: entry.id, kind: entry.kind, body: entry.body.slice(0, BODY_MAX) },
      dedupeKey: `inbox_shared:module:${number}:${entry.id ?? entry.heading}`,
    });
  d.deps.events.enqueue({
    goal: feature,
    kind: 'inbox_shared',
    summary: `${entry.kind} on #${number}, shared from the inbox: ${entry.heading}`,
    payload: { story: number, entry: entry.id, kind: entry.kind, body: entry.body.slice(0, BODY_MAX) },
    dedupeKey: `inbox_shared:${number}:${entry.id ?? entry.heading}`,
  });
}

/** An inbox entry reaches its story's feature supervisor once the operator shares it with agents, never before. */
export function wireFeatureInbox(discussions: Pick<DiscussionFiles, 'onShared'>, d: FeatureInboxDeps): void {
  discussions.onShared((number, entry) => {
    if (!d.deps.config.supervisor.feature) return;
    void featureOfStory(d, number)
      .then((feature) => {
        if (feature !== null) tell(d, feature, number, entry);
      })
      .catch((err: unknown) =>
        d.errors.record({
          source: 'runtime',
          message: `Telling the feature supervisor of #${number} about a shared entry failed.`,
          detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
        }),
      );
  });
}
