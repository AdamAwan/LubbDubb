import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked, integerParam, optionalText, positiveInteger } from '../validation.js';
import { bossLive, NOTES_MAX, writeBossNotes } from '../../supervisor/bossNotes.js';
import { answerWaiting } from '../../supervisor/module/questions.js';
import { recordStepIn } from '../../supervisor/stepIns/record.js';
import type { RouteContext } from './context.js';
import type {
  NotesCorrectedPayload,
  SupervisorFeedPage,
  SupervisorGoalPayload,
  SupervisorTranscriptPayload,
  TracePayload,
  WakeBudgetResetPayload,
} from '../../wire.js';
import { resetWakeBudget } from '../../supervisor/wakeBudget.js';
import { buildTrace } from '../trace.js';
import { watchBoard } from '../watchBoard.js';
import { evidenceCaptureSignerFor, localCaptureSignerFor } from './artifacts.js';
import { goalSessions, SECTION_FEED_ROWS, supervisorGoal } from '../stateSupervisor.js';

// → docs/spec/feed.md#streaming

const FeedQuery = z.object({
  goal: positiveInteger('goal'),
  before: positiveInteger('before'),
  limit: positiveInteger('limit', SECTION_FEED_ROWS),
});

const GoalParams = z.object({
  goal: z
    .string()
    .refine((raw) => /^\d+$/.test(raw) && Number(raw) >= 1, 'invalid goal number')
    .transform(Number),
});

const BossParams = z.object({ key: integerParam('supervisor key') });

const NotesBody = z.object({
  notes: z.string({ error: 'notes must be a string' }),
  reason: optionalText('reason'),
});

const QuestionParams = z.object({ key: integerParam('supervisor key'), id: integerParam('question id') });

const AnswerBody = z.object({
  answer: z.string({ error: 'answer must be a string' }).trim().min(1, 'answer must not be empty'),
});

const TraceQuery = z.object({
  of: z
    .string({ error: 'of must name task:<id>, decision:<id> or pick:<id>' })
    .regex(/^(task|decision|pick):.+$/, 'of must name task:<id>, decision:<id> or pick:<id>'),
});

const TranscriptQuery = z.object({
  session: z.string().optional(),
});

export function register(app: FastifyInstance, { system, artifactKey, hub }: RouteContext): void {
  const { store } = system;
  const evidenceCaptureSigner = artifactKey ? evidenceCaptureSignerFor(artifactKey) : undefined;
  const localFiles = {
    validationRoot: system.config.validationRoot,
    sign: artifactKey ? localCaptureSignerFor(artifactKey) : undefined,
  };

  app.get(
    '/api/supervisor/feed',
    checked({ query: FeedQuery }, ({ query }): SupervisorFeedPage => {
      const limit = query.limit ?? SECTION_FEED_ROWS;
      const rows = store.supervisor.listFeed({ limit: limit + 1, goal: query.goal, before: query.before });
      return { rows: rows.slice(0, limit), more: rows.length > limit };
    }),
  );

  app.get('/api/watch', () => watchBoard(store));

  app.get(
    '/api/supervisor/goal/:goal',
    checked({ params: GoalParams }, ({ params }): SupervisorGoalPayload =>
      supervisorGoal(store, params.goal, evidenceCaptureSigner, localFiles),
    ),
  );

  app.get(
    '/api/supervisor/goal/:goal/transcript',
    checked({ params: GoalParams, query: TranscriptQuery }, async ({ params, query, reply }) => {
      const sessions = goalSessions(store, params.goal);
      const session = query.session ?? sessions[0]?.sessionId ?? null;
      if (query.session !== undefined && !sessions.some((s) => s.sessionId === query.session)) {
        return reply.code(400).send({ error: `session ${query.session} is not one of goal #${params.goal}'s` });
      }
      const entries = session === null ? null : await system.supervisor.transcripts.read(session);
      const payload: SupervisorTranscriptPayload = { goal: params.goal, session, entries };
      return payload;
    }),
  );

  app.put(
    '/api/supervisor/:key/notes',
    checked({ params: BossParams, body: NotesBody }, ({ params, body, reply }) => {
      const { deps } = system.supervisor;
      if (!bossLive(deps, params.key))
        return reply.code(404).send({ error: `no live feature or module supervisor under ${params.key}` });
      const write = writeBossNotes(deps, params.key, body.notes, body.reason ?? 'no reason given', 'operator');
      if (!write.written && write.why === 'too_long')
        return reply
          .code(400)
          .send({ error: `the notes are ${body.notes.length} characters; the most is ${NOTES_MAX}` });
      const payload: NotesCorrectedPayload = { written: write.written, told: write.written ? write.told : [] };
      if (!write.written) return payload;
      recordStepIn(system.store, {
        owner: params.key,
        goal: params.key > 0 ? params.key : null,
        kind: 'corrected',
        subject: `notes:${params.key}:${new Date().toISOString()}`,
        asked: 'Its notes',
        said: body.reason ?? 'The notes were rewritten; no reason given.',
      });
      system.supervisor.feed.append({
        goal: params.key,
        wakeId: null,
        kind: 'decided',
        text: `notes corrected by the operator${body.reason === undefined ? '' : `: ${body.reason}`}`,
      });
      hub.broadcast({ type: 'dirty' });
      return payload;
    }),
  );

  registerQuestionAnswer(app, { system, hub });
  registerBudgetReset(app, { system, hub });

  app.get(
    '/api/trace',
    checked({ query: TraceQuery }, ({ query, reply }) => {
      const trace: TracePayload | null = buildTrace(store, query.of);
      if (trace === null) return reply.code(404).send({ error: `nothing to trace for ${query.of}` });
      return trace;
    }),
  );
}

/** → docs/spec/module-supervisor.md#waiting-questions */
function registerQuestionAnswer(app: FastifyInstance, { system, hub }: Pick<RouteContext, 'system' | 'hub'>): void {
  app.post(
    '/api/supervisor/:key/questions/:id/answer',
    checked({ params: QuestionParams, body: AnswerBody }, ({ params, body, reply }) => {
      if (!answerWaiting(system.supervisor.deps, params.key, params.id, body.answer))
        return reply
          .code(409)
          .send({ error: `question ${params.id} no longer waits on ${params.key}: it was answered or passed on` });
      hub.broadcast({ type: 'dirty' });
      return { answered: params.id };
    }),
  );
}

/** → docs/spec/supervisor.md#budget */
function registerBudgetReset(app: FastifyInstance, { system, hub }: Pick<RouteContext, 'system' | 'hub'>): void {
  app.post('/api/supervisor/budget/reset', () => {
    const payload: WakeBudgetResetPayload = resetWakeBudget(system.supervisor.deps);
    system.supervisor.desk.run();
    hub.broadcast({ type: 'dirty' });
    return payload;
  });
}
