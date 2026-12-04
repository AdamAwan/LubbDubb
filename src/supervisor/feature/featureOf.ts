import type { ErrorRecorder } from '../../errorLog.js';
import type { LoadedExtension } from '../../extensions/contract.js';
import type { ExtensionHost } from '../../extensions/host.js';
import type { ExtensionSlots } from '../../extensions/slots.js';
import type { Issue } from '../../types.js';

// → docs/spec/22-feature-supervisor.md#which-feature

/** An answer, or `unknown` where the extension could not give one: an unknown never moves a goal. */
type FeatureAnswer = { feature: number | null } | 'unknown';

/** Which feature a work item belongs to. */
export interface FeatureOf {
  featureOf(issue: Issue): Promise<FeatureAnswer>;
}

const FEATURE_TYPE = 'feature';

/** The built-in answer: the item's parent, where that parent is a Feature work item. */
export function parentFeature(issue: Issue): number | null {
  const parent = issue.parent ?? null;
  if (parent === null) return null;
  return parent.issueType.trim().toLowerCase() === FEATURE_TYPE ? parent.number : null;
}

class ParentFeatureOf implements FeatureOf {
  featureOf(issue: Issue): Promise<FeatureAnswer> {
    return Promise.resolve({ feature: parentFeature(issue) });
  }
}

type FeatureHost = Pick<ExtensionHost<ExtensionSlots>, 'call'>;

class ExtensionFeatureOf implements FeatureOf {
  constructor(
    private readonly host: FeatureHost,
    private readonly errors: ErrorRecorder,
  ) {}

  async featureOf(issue: Issue): Promise<FeatureAnswer> {
    const parent = issue.parent ?? null;
    const answer = await this.host.call('featureOf', {
      item: {
        number: issue.number,
        title: issue.title,
        type: issue.issueType ?? null,
        labels: [...issue.labels],
        parent: parent === null ? null : { number: parent.number, title: parent.title, type: parent.issueType },
      },
    });
    if (answer.ok) return { feature: answer.value.feature };
    this.errors.record({
      source: 'runtime',
      message: `The project's extension could not say which feature #${issue.number} belongs to.`,
      detail: answer.detail,
    });
    return 'unknown';
  }
}

/** The parent Feature, or the project's extension where `supervisor.featureExtension` is set. */
export function routedFeatureOf(optIn: boolean, deps: { host: FeatureHost; errors: ErrorRecorder }): FeatureOf {
  return optIn ? new ExtensionFeatureOf(deps.host, deps.errors) : new ParentFeatureOf();
}

export function checkFeatureExtension(optIn: boolean, loaded: readonly LoadedExtension[] = []): void {
  if (!optIn || loaded.some((extension) => extension.slots.has('featureOf'))) return;
  throw new Error(
    'Refusing to start: "supervisor.featureExtension" is set and no extension fills the "featureOf" slot. Add the ' +
      'extension to "extensions", or drop "supervisor.featureExtension".',
  );
}
