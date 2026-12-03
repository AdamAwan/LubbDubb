import type { ErrorRecorder } from '../../errorLog.js';
import type { LoadedExtension } from '../../extensions/contract.js';
import type { ExtensionHost } from '../../extensions/host.js';
import type { ExtensionSlots } from '../../extensions/slots.js';
import type { Issue } from '../../types.js';

// → docs/spec/24-module-supervisor.md#which-module

/** An answer, or `unknown` where the extension could not give one: an unknown never moves a feature. */
type ModuleAnswer = { module: string; doc: string } | { module: null } | 'unknown';

/** Which module a feature belongs to. Only a project's extension answers it: there is no built-in default. */
export interface ModuleOf {
  moduleOf(feature: Issue): Promise<ModuleAnswer>;
}

type ModuleHost = Pick<ExtensionHost<ExtensionSlots>, 'call'>;

class ExtensionModuleOf implements ModuleOf {
  constructor(
    private readonly host: ModuleHost,
    private readonly errors: ErrorRecorder,
  ) {}

  async moduleOf(feature: Issue): Promise<ModuleAnswer> {
    const parent = feature.parent ?? null;
    const answer = await this.host.call('moduleOf', {
      item: {
        number: feature.number,
        title: feature.title,
        type: feature.issueType ?? null,
        labels: [...feature.labels],
        parent: parent === null ? null : { number: parent.number, title: parent.title, type: parent.issueType },
      },
    });
    if (answer.ok) return answer.value;
    this.errors.record({
      source: 'runtime',
      message: `The project's extension could not say which module feature #${feature.number} belongs to.`,
      detail: answer.detail,
    });
    return 'unknown';
  }
}

/** The project's extension where `supervisor.moduleExtension` is set; otherwise none, and there are no modules. */
export function routedModuleOf(optIn: boolean, deps: { host: ModuleHost; errors: ErrorRecorder }): ModuleOf | null {
  return optIn ? new ExtensionModuleOf(deps.host, deps.errors) : null;
}

export function checkModuleExtension(optIn: boolean, loaded: readonly LoadedExtension[] = []): void {
  if (!optIn || loaded.some((extension) => extension.slots.has('moduleOf'))) return;
  throw new Error(
    'Refusing to start: "supervisor.moduleExtension" is set and no extension fills the "moduleOf" slot. Add the ' +
      'extension to "extensions", or drop "supervisor.moduleExtension".',
  );
}
