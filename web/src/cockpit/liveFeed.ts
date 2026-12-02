import { useSyncExternalStore } from 'react';

// → docs/spec/17-cockpit.md#live-agent-output

const OUTPUT_KEPT = 1_000_000;

interface StreamEvent {
  type: string;
  agentId?: string;
  delta?: string;
  line?: string;
}

/** Agent output and tail lines, held outside React state so a chunk redraws only what reads it. */
export class LiveFeed {
  private readonly outputs = new Map<string, string>();
  private readonly tails = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  /** Takes an `agent:output` or `agent:tail` frame; false for any other frame. */
  apply(e: StreamEvent): boolean {
    if (e.type === 'agent:output' && e.agentId && e.delta) {
      const cur = this.outputs.get(e.agentId) ?? '';
      this.outputs.set(e.agentId, (cur + e.delta).slice(-OUTPUT_KEPT));
    } else if (e.type === 'agent:tail' && e.agentId && e.line) {
      this.tails.set(e.agentId, e.line);
    } else return false;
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

  tail(agentId: string): string | undefined {
    return this.tails.get(agentId);
  }
}

export const liveFeed = new LiveFeed();

export function useAgentOutput(agentId: string | null): string | undefined {
  return useSyncExternalStore(liveFeed.subscribe, () => liveFeed.output(agentId));
}
