import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { readLabel } from '../../sources/condition.js';
import { promotionPlace } from '../../sources/promotePrompt.js';
import type { SourceScript } from '../../types.js';
import type { ScriptPromoteStarted, SourceHistoryPage, SourceReadsPage } from '../../wire.js';
import { checked, integerParam, positiveInteger } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/26-source-reads.md#in-the-cockpit

const READS_SHOWN = 200;

const HISTORY_MAX = 500;
const HistoryQuery = z.object({
  limit: positiveInteger('limit', HISTORY_MAX),
  owner: z
    .string()
    .regex(/^-?\d+$/, 'owner must be a supervisor key')
    .transform(Number)
    .optional(),
});
const ReadParams = z.object({ id: integerParam('standing read') });
const ScriptParams = z.object({ name: z.string().min(1).max(100) });

/** What a promoting worker is handed after its prompt: the manifest entry, then the code. */
function promotion(script: SourceScript, code: string): string {
  const entry = {
    name: script.name,
    description: script.description,
    kind: script.kind,
    args: script.args,
    personal: script.personal,
    freshMinutes: script.freshMinutes,
    path: `scripts/${script.name}.mjs`,
  };
  const by = `Written by supervisor ${String(script.author)} on ${script.writtenAt ?? 'an unknown day'}: ${script.reason ?? 'no reason was given'}`;
  return [
    '## The manifest entry',
    '',
    '```json',
    JSON.stringify(entry, null, 2),
    '```',
    '',
    by,
    '',
    '## The code',
    '',
    '```js',
    code.trimEnd(),
    '```',
  ].join('\n');
}

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const reads = system.supervisor.deps.reads;

  app.get('/api/source-reads', (): SourceReadsPage => {
    const counts = new Map(store.reads.scriptRunCounts().map((c) => [c.script, c]));
    return {
      scripts: reads.scripts().map((s) => {
        const c = counts.get(s.name);
        return { ...s, runs: c?.runs ?? 0, unknown: c?.unknown ?? 0, lastRunAt: c?.lastAt ?? null };
      }),
      reads: store.reads
        .listStanding(READS_SHOWN)
        .sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'))
        .map((r) => ({ ...r, last: r.lastRunId === null ? null : store.reads.getRun(r.lastRunId) })),
    };
  });

  app.get(
    '/api/source-history',
    checked({ query: HistoryQuery }, ({ query }): SourceHistoryPage => {
      const limit = query.limit ?? 100;
      const owner = query.owner ?? null;
      const askedFeature = store.features.recentQuestions(limit, owner);
      const askedModule = store.modules.recentQuestions(limit, owner);
      const cardIds = new Set([...askedFeature, ...askedModule].flatMap((q) => q.escalationId ?? []));
      return {
        askedFeature,
        askedModule,
        cards: [...cardIds].flatMap((id) => store.escalations.getEscalation(id) ?? []),
        askedSource: store.readQuestions.recent(limit, owner),
        reads: store.reads.recentRuns(limit, owner).map((r) => ({ ...r, rows: null })),
        modules: store.modules.list(),
      };
    }),
  );

  app.post(
    '/api/source-reads/:id/stop',
    checked({ params: ReadParams }, ({ params, reply }) => {
      const read = store.reads.getStanding(params.id);
      if (read === null) return reply.code(404).send({ error: 'standing read not found' });
      if (!store.reads.endStanding(read.id, 'stopped', 'stopped by the operator'))
        return reply.code(409).send({ error: `standing read #${String(read.id)} is already ${read.status}` });
      system.supervisor.events.enqueue({
        goal: read.owner,
        kind: 'read_ended',
        summary: `read #${String(read.id)} ${readLabel(read.spec)} was stopped by the operator`,
        payload: { read: read.id, reason: read.reason, stoppedBy: 'operator' },
        dedupeKey: `read_ended:${String(read.id)}`,
        held: true,
      });
      hub.broadcast({ type: 'dirty' });
      return { ok: true, read: read.id };
    }),
  );

  app.post(
    '/api/source-scripts/:name/promote',
    checked({ params: ScriptParams }, ({ params, reply }) => {
      const script = reads.library.get(params.name);
      if (script === null) return reply.code(404).send({ error: `no script is named ${params.name}` });
      if (script.origin === 'project')
        return reply.code(409).send({ error: `${script.name} is already the project’s` });
      const prompt = [
        system.prompts.render('source-script-promote', { name: script.name }),
        promotionPlace(system.config.sources),
        promotion(script, reads.library.code(script)),
      ].join('\n\n');
      const job = store.jobs.createJob({ title: `Promote the ${script.name} source script`, prompt, kind: 'code' });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return reply.code(202).send({ job: job.id } satisfies ScriptPromoteStarted);
    }),
  );
}
