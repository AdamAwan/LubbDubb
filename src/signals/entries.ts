import type { SignalEntry } from '../types.js';

// → docs/spec/20-signals.md#the-answer

/** What an entry is told apart by within its signal: its feature, its module, or everyone. */
export function entryScope(entry: Pick<SignalEntry, 'feature' | 'module'>): string {
  if (entry.feature !== null) return `feature:${entry.feature}`;
  if (entry.module !== null) return `module:${entry.module}`;
  return 'everyone';
}

export function scopeLabel(entry: Pick<SignalEntry, 'feature' | 'module'>): string {
  if (entry.feature !== null) return `feature #${entry.feature}`;
  if (entry.module !== null) return `module ${entry.module}`;
  return 'everyone';
}
