import { buildFixtureState } from '../test/support/cockpitFixtures.js';
import { fixtureSupervisorGoal } from '../test/support/supervisorFixtures.js';
import { demoAnswer } from './demoWorld.js';

// The static demo's backend, run in the page before the cockpit loads.
// → docs/spec/10-development.md#the-hosted-demo

const fixtures = { buildFixtureState, fixtureSupervisorGoal };
const realFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  const { status, body } = demoAnswer(fixtures, method.toUpperCase(), url);
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
};

class SilentSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = SilentSocket.CONNECTING;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(readonly url: string) {
    super();
    setTimeout(() => {
      this.readyState = SilentSocket.OPEN;
      const ev = new Event('open');
      this.dispatchEvent(ev);
      this.onopen?.(ev);
    }, 0);
  }

  send(): void {}

  close(): void {
    this.readyState = SilentSocket.CLOSED;
  }
}

globalThis.WebSocket = SilentSocket as unknown as typeof WebSocket;
