import { useSyncExternalStore } from 'react';

// → docs/spec/17-cockpit.md#live-agent-output

const OUTPUT_KEPT = 1_000_000;

interface StreamEvent {
  type: string;
  agentId?: string;
  delta?: string;
}

export class LiveFeed {
  private readonly outputs = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  /** Takes an `agent:output` frame; false for any other frame. */
  apply(e: StreamEvent): boolean {
    if (e.type !== 'agent:output' || !e.agentId || !e.delta) return false;
    const cur = this.outputs.get(e.agentId) ?? '';
    this.outputs.set(e.agentId, (cur + e.delta).slice(-OUTPUT_KEPT));
    for (const listener of this.listeners) listener();
    return true;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  output(agentId: string | null): string | undefined {
    return agentId === null ? undefined : this.outputs.get(agentId);
  }
}

export const liveFeed = new LiveFeed();

export function useAgentOutput(agentId: string | null): string | undefined {
  return useSyncExternalStore(liveFeed.subscribe, () => liveFeed.output(agentId));
}
