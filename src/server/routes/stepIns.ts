import type { FastifyInstance } from 'fastify';
import { readStepIns } from '../../supervisor/stepIns/causes.js';
import type { StepInsPayload } from '../../wire.js';
import type { RouteContext } from './context.js';

// → docs/spec/step-ins.md#in-the-cockpit

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get('/api/step-ins', (): StepInsPayload => readStepIns(system.supervisor.deps));
}
