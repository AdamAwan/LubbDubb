import type { Config } from '../../src/config/config.js';
import { buildSystem as buildProductSystem, type System } from '../../src/system/system.js';
import type { BuildOptions } from '../../src/system/systemFoundation.js';
import { FakeStreamSpawner } from './fakeStream.js';

export type { System };

// The one door a test builds a system through: an agent it launches is a fake child unless it brings its own.
export function buildSystem(config: Config, opts: BuildOptions = {}): System {
  return buildProductSystem(config, { ...opts, streamSpawner: opts.streamSpawner ?? new FakeStreamSpawner().spawn });
}
