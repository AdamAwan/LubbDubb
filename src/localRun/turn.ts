import type { AgentSession } from '../agents/session.js';

// → docs/spec/23-local-runs.md#stopping-is-a-turn-not-a-signal

export const TURN_ENDED = ['done', 'waiting', 'stalled', 'limited'] as const;

/** How a session's turn ends: a turn-ending event, a failure or exit, or the timeout. */
export function turnEnds(session: AgentSession, timeoutMs: number): Promise<'ended' | 'failed' | 'timeout'> {
  return new Promise((resolve) => {
    const settle = (how: 'ended' | 'failed' | 'timeout') => () => {
      clearTimeout(timer);
      for (const event of TURN_ENDED) session.off(event, onEnded);
      session.off('failed', onFailed);
      session.off('exit', onFailed);
      resolve(how);
    };
    const onEnded = settle('ended');
    const onFailed = settle('failed');
    const timer = setTimeout(settle('timeout'), timeoutMs);
    for (const event of TURN_ENDED) session.on(event, onEnded);
    session.on('failed', onFailed);
    session.on('exit', onFailed);
  });
}
