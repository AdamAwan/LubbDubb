import type { McpCall } from '../types.js';

// → docs/spec/25-insights.md

/** Tools refused on more than half of their calls, by channel and name. */
export function mostlyRefusedTools(calls: readonly McpCall[]): string[] {
  const tally = new Map<string, { calls: number; refused: number }>();
  for (const call of calls) {
    const key = `${call.channel}:${call.tool}`;
    const t = tally.get(key) ?? { calls: 0, refused: 0 };
    t.calls += 1;
    if (!call.ok) t.refused += 1;
    tally.set(key, t);
  }
  return [...tally]
    .filter(([, t]) => t.refused * 2 > t.calls)
    .map(([key]) => key)
    .sort();
}
