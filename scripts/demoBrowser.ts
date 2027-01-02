import { buildFixtureState } from '../test/support/cockpitFixtures.js';
import {
  fixtureOrchestration,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureTrace,
} from '../test/support/supervisorFixtures.js';
import { demoReading, demoRoutes, demoStory } from '../test/support/demoRoutes.js';
import { demoAnswer, storyStep } from './demoWorld.js';

// The static demo's backend, run in the page before the cockpit loads.
// → docs/spec/development.md#the-hosted-demo

const fixtures = {
  buildFixtureState,
  fixtureSupervisorGoal,
  fixtureSupervisorTranscript,
  fixtureOrchestration,
  fixtureTrace,
  routes: demoRoutes,
  reading: demoReading,
  story: demoStory,
  town: false,
};
const realFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  const { status, body } = demoAnswer(fixtures, method.toUpperCase(), url, storyStep(document.cookie));
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
};

class SilentSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;

  constructor() {
    setTimeout(() => {
      this.readyState = SilentSocket.OPEN;
      this.onopen?.(new Event('open'));
    }, 0);
  }

  send(): void {}

  close(): void {}
}

globalThis.WebSocket = SilentSocket as unknown as typeof WebSocket;
