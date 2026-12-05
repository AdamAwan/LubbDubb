import type { WebSocket } from 'ws';
import type { System } from '../system/system.js';
import type { StateSection } from '../wire.js';
import type { AgentFlag, FeedKind, FeedRow, WorldEvent } from '../types.js';

// → docs/spec/16-http-api.md

export type ServerEvent =
  | { type: 'cycle:start'; cycleId: string; source: string }
  | { type: 'cycle:end'; cycleId: string; rationale: string; summary: unknown }
  | { type: 'agent:output'; agentId: string; delta: string }
  | { type: 'agent:flag'; flag: AgentFlag }
  | { type: 'agent:status'; agentId: string; taskId: string; status: string }
  | { type: 'agent:waiting'; agentId: string; taskId: string; reason: string }
  | { type: 'agent:done'; agentId: string; taskId: string; status: string }
  | { type: 'escalation:created'; escalation: unknown }
  | { type: 'escalation:answered'; escalation: unknown; routing: string }
  | { type: 'escalation:dismissed'; escalation: unknown }
  | { type: 'world:changed' }
  | { type: 'control:changed'; cap: number; paused: boolean }
  | { type: 'config:changed' }
  | { type: 'world:events'; events: unknown[] }
  | { type: 'error:logged'; error: unknown }
  | { type: 'supervisor:feed'; row: FeedRow }
  | { type: 'dirty'; sections?: StateSection[] };

const LOCAL_RUN_COALESCE_MS = 400;

/** The feed rows that mark a supervisor's line changing: its status, its timers or its picks. → docs/spec/06-feed.md#streaming */
const MOVES_LINE: ReadonlySet<FeedKind> = new Set(['woke', 'action', 'decided', 'error', 'slept']);

/** The sections whose every change can move the ask queue. → docs/spec/16-http-api.md#the-asks-section */
const FEEDS_ASKS: ReadonlySet<StateSection> = new Set(['goals', 'plans', 'queue', 'inbox']);

function withAsks(event: ServerEvent): ServerEvent {
  if (event.type !== 'dirty' || event.sections === undefined) return event;
  const asks = event.sections.includes('asks') || event.sections.some((s) => FEEDS_ASKS.has(s));
  if (!asks) return event;
  const sections = new Set([...event.sections, 'asks', 'listener'] as const);
  return { ...event, sections: [...sections] };
}

export class Hub {
  private readonly sockets = new Set<WebSocket>();
  private readonly subscriptions = new Map<WebSocket, Set<string>>();

  private localRunPending: NodeJS.Timeout | null = null;

  constructor(system: System) {
    const { harness, agents, escalations, errors, localRun, localRunWatch } = system;

    errors.on('logged', (error) => {
      this.broadcast({ type: 'error:logged', error });
      this.broadcast({ type: 'dirty', sections: ['activity'] });
    });

    harness.on('cycle:start', (e: { cycleId: string; source: string }) =>
      this.broadcast({ type: 'cycle:start', ...e }),
    );
    harness.on('cycle:end', (r: { cycleId: string; rationale: string; summary: unknown }) => {
      this.broadcast({ type: 'cycle:end', cycleId: r.cycleId, rationale: r.rationale, summary: r.summary });
      this.broadcast({ type: 'dirty' });
    });
    harness.on('world:events', ({ events }: { events: WorldEvent[] }) => {
      this.broadcast({ type: 'world:events', events });
      this.broadcast({ type: 'dirty' });
    });

    agents.on('output', (e) => this.handleOutput(e.agentId, e.delta));
    agents.on('flag', (e) => {
      this.broadcast({ type: 'agent:flag', flag: e.flag });
      this.broadcast({ type: 'dirty', sections: ['fleet'] });
    });
    agents.on('progress', () => this.broadcast({ type: 'dirty', sections: ['fleet'] }));
    system.readying.on('changed', () => this.broadcast({ type: 'dirty', sections: ['fleet'] }));
    agents.on('conclusion', () => this.broadcast({ type: 'dirty', sections: ['goals'] }));
    agents.on('goalMet', () => this.broadcast({ type: 'dirty', sections: ['goals'] }));
    agents.on('scratch', () => this.broadcast({ type: 'dirty', sections: ['goals'] }));
    agents.on('retrospective', () => this.broadcast({ type: 'dirty', sections: ['goals'] }));
    agents.on('files', () => this.broadcast({ type: 'dirty', sections: ['fleet'] }));
    agents.on('usage', () => this.broadcast({ type: 'dirty', sections: ['fleet'] }));
    agents.on('resumed', () => this.broadcast({ type: 'dirty', sections: ['fleet', 'asks'] }));
    agents.on('status', (e) => {
      this.broadcast({ type: 'agent:status', ...e });
      this.broadcast({ type: 'dirty' });
    });
    agents.on('waiting', (e) => {
      this.broadcast({ type: 'agent:waiting', ...e });
      this.broadcast({ type: 'dirty', sections: ['fleet', 'asks'] });
    });
    agents.on('done', (e) => {
      this.broadcast({ type: 'agent:done', ...e });
      this.broadcast({ type: 'dirty' });
    });

    escalations.on('created', (escalation) => {
      this.broadcast({ type: 'escalation:created', escalation });
      this.broadcast({ type: 'dirty', sections: ['inbox'] });
    });
    escalations.on('answered', ({ escalation, routing }: { escalation: unknown; routing: string }) => {
      this.broadcast({ type: 'escalation:answered', escalation, routing });
      this.broadcast({ type: 'dirty', sections: ['inbox'] });
    });
    escalations.on('dismissed', (escalation) => {
      this.broadcast({ type: 'escalation:dismissed', escalation });
      this.broadcast({ type: 'dirty', sections: ['inbox'] });
    });
    escalations.on('restated', () => this.broadcast({ type: 'dirty', sections: ['inbox'] }));

    const refetchLocalRun = (): void => {
      if (this.localRunPending !== null) return;
      this.localRunPending = setTimeout(() => {
        this.localRunPending = null;
        this.broadcast({ type: 'dirty', sections: ['harness'] });
      }, LOCAL_RUN_COALESCE_MS);
    };
    localRun.on('changed', refetchLocalRun);
    localRunWatch.on('changed', refetchLocalRun);
    system.desktop.on('changed', (change) => this.broadcast(change));
    system.listener.on('changed', () => this.broadcast({ type: 'dirty', sections: ['listener'] }));
    system.localValidations.on('changed', () => this.broadcast({ type: 'dirty', sections: ['goals'] }));
    system.remoteRuns.on('tenantSettled', () => this.broadcast({ type: 'dirty', sections: ['goals', 'harness'] }));
    system.supervisor.feed.on('appended', (row) => {
      this.broadcast({ type: 'supervisor:feed', row });
      if (MOVES_LINE.has(row.kind)) this.broadcast({ type: 'dirty', sections: ['supervisor'] });
    });
    system.supervisor.events.on('enqueued', () => this.broadcast({ type: 'dirty', sections: ['supervisor'] }));
  }

  add(socket: WebSocket): void {
    this.sockets.add(socket);
    this.subscriptions.set(socket, new Set());
    socket.on('close', () => {
      this.sockets.delete(socket);
      this.subscriptions.delete(socket);
    });
  }

  handleClientMessage(socket: WebSocket, raw: string): void {
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const { type, agentId } = msg as { type?: unknown; agentId?: unknown };
    if (typeof agentId !== 'string') return;
    const subs = this.subscriptions.get(socket);
    if (!subs) return;
    if (type === 'subscribe') subs.add(agentId);
    else if (type === 'unsubscribe') subs.delete(agentId);
  }

  broadcast(event: ServerEvent): void {
    const payload = JSON.stringify(withAsks(event));
    for (const socket of this.sockets) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  }

  private handleOutput(agentId: string, delta: string): void {
    let payload: string | null = null;
    for (const socket of this.sockets) {
      if (socket.readyState !== socket.OPEN) continue;
      if (!this.subscriptions.get(socket)?.has(agentId)) continue;
      payload ??= JSON.stringify({ type: 'agent:output', agentId, delta } satisfies ServerEvent);
      socket.send(payload);
    }
  }
}
