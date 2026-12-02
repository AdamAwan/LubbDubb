import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';

// → docs/spec/05-reaching-the-operator.md#a-conversation

export function conversationSkill(config: Pick<Config, 'supervisor'>, goal: number, own: string | undefined): string {
  const given = own?.trim();
  if (given) return given;
  const configured = config.supervisor.conversationSkill.trim();
  return configured === '' ? `/lubbdubb:ask ${goal}` : `${configured} ${goal}`;
}

/** A goal item stands while its goal's supervisor is not retired; the listener drops it after a day besides. */
export function goalItemStands(store: Pick<Store, 'supervisor'>, goal: number): boolean {
  const supervisor = store.supervisor.get(goal);
  return supervisor !== null && supervisor.status !== 'retired';
}
