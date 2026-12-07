import { AutoSend, readAutoSendMemo } from '../listen/autoSend.js';
import { openPrs } from '../server/askReads.js';
import { cycleRan } from '../harness.js';
import type { System } from './system.js';

import { Listener, readListenerMemo, type ListenClock } from '../listen/listener.js';
import type { Store } from '../store/store.js';

export type { Listener };

export function buildListener(store: Store, clock: ListenClock | undefined): Listener {
  return new Listener(clock, {
    load: () => readListenerMemo(store.listen.read('listener')),
    save: (memo) => store.listen.write('listener', memo),
  });
}

// → docs/spec/44-needs-you.md#sending-by-itself

export function wireAutoSend(system: System): void {
  const autoSend = new AutoSend(system.listener, () => system.config.listen, {
    load: () => readAutoSendMemo(system.store.listen.read('autoSend')),
    save: (memo) => system.store.listen.write('autoSend', memo),
  });
  system.harness.on('cycle:end', (report) => {
    if (!cycleRan(report)) return;
    try {
      autoSend.observe(() => {
        const world = system.store.world.getWorldBaseline();
        return world === null || (world.staleSources ?? []).length > 0 ? null : openPrs(system);
      });
    } catch (err) {
      system.errors.record({ source: 'cycle', message: `Listen auto-send failed: ${(err as Error).message}` });
    }
  });
}
