import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, resolve, sep } from 'node:path';
import { mintArtifactCapability, verifyArtifactCapability } from '../artifactCapability.js';
import { parseByteRange } from '../byteRange.js';
import { z } from 'zod';
import { checked, IdParams } from '../validation.js';
import { localValidationOutputDir } from '../../validation/local/origin.js';
import { validationGoalDir, validationResourcePath } from '../../validation/resources.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { listRunCaptures, runCaptureDir } from '../../localQueue/captures.js';
import type { RouteContext } from './context.js';

// → docs/spec/16-http-api.md

export function register(app: FastifyInstance, ctx: RouteContext): void {
  registerArtifactFiles(app, ctx);
  registerLocalValidationFiles(app, ctx);
  registerValidationCaptures(app, ctx);
}

function registerArtifactFiles(app: FastifyInstance, { system, artifactKey }: RouteContext): void {
  const { store, config } = system;

  const artifactRoots = absolutePrefixes(config.docsFolderPrefix);

  app.get(
    '/artifacts/:id',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    checked({ params: IdParams }, async ({ params, req, reply }) => {
      const { id } = params;
      if (artifactKey) {
        const tk = (req.query as { tk?: unknown })?.tk;
        if (typeof tk !== 'string' || !verifyArtifactCapability(artifactKey, tk, id, Date.now()))
          return reply.code(401).send({ error: 'missing or invalid artifact capability' });
      }
      const flag = store.agents.getFlag(id);
      if (!flag) return reply.code(404).send({ error: 'artifact not found' });
      if (/^https?:\/\//i.test(flag.ref))
        return reply.code(400).send({ error: 'url refs are linked directly, not served' });
      const agent = store.agents.getAgent(flag.agentId);
      if (!agent) return reply.code(404).send({ error: 'agent not found' });
      const file = resolveConfinedArtifact(agent.cwd, flag.ref, artifactRoots);
      if (!file) return reply.code(404).send({ error: 'artifact not found' });
      reply
        .header('content-type', artifactMime(file))
        .header('content-security-policy', 'sandbox allow-scripts allow-downloads')
        .header('x-content-type-options', 'nosniff');
      return reply.send(readFileSync(file));
    }),
  );

  app.get(
    '/attachments/:id',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: IdParams }, async ({ params, req, reply }) => {
      const { id } = params;
      if (artifactKey) {
        const tk = (req.query as { tk?: unknown })?.tk;
        if (typeof tk !== 'string' || !verifyArtifactCapability(artifactKey, tk, attachmentSubject(id), Date.now()))
          return reply.code(401).send({ error: 'missing or invalid attachment capability' });
      }
      const attachment = store.jobs.getAttachment(id);
      if (!attachment) return reply.code(404).send({ error: 'attachment not found' });
      const file = confinedTo(config.attachmentRoot, attachment.path);
      if (!file) return reply.code(404).send({ error: 'attachment not found' });
      reply
        .header('content-type', attachment.mime)
        .header('content-security-policy', 'sandbox')
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, max-age=300, immutable');
      return reply.send(readFileSync(file));
    }),
  );
}

function registerLocalValidationFiles(app: FastifyInstance, { system, artifactKey }: RouteContext): void {
  const { store, config } = system;
  app.get(
    '/local-validations/:id/files/:name',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: LocalValidationFileParams }, async ({ params, req, reply }) => {
      const { id, name } = params;
      if (artifactKey) {
        const tk = (req.query as { tk?: unknown })?.tk;
        if (
          typeof tk !== 'string' ||
          !verifyArtifactCapability(artifactKey, tk, localValidationFileSubject(id, name), Date.now())
        )
          return reply.code(401).send({ error: 'missing or invalid screenshot capability' });
      }
      const row = store.localValidations.getLocalValidation(id);
      if (!row) return reply.code(404).send({ error: 'validation not found' });
      const dir = localValidationOutputDir(config.validationRoot, row.originRef, row.id);
      const file = confinedTo(dir, resolve(dir, name));
      if (!file) return reply.code(404).send({ error: 'screenshot not found' });
      return streamFile(req, reply, file);
    }),
  );
}

function registerValidationCaptures(app: FastifyInstance, { system, artifactKey }: RouteContext): void {
  const { store, config } = system;

  /**
   * The screen a `screenshot` step handed back. The file **name** is never a parameter: it is read
   * off the check's own row, so the only thing a caller can name is a check — a capture is held with
   * the goal's validation directory, which also holds its resources, and a route that took a name
   * would serve any of them. → docs/spec/36-remote-validation.md#handing-a-screen-back-to-look-at
   */
  app.get(
    '/validation-captures/:originRef/:checkId',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: ValidationCaptureParams }, async ({ params, req, reply }) => {
      const { originRef, checkId } = params;
      if (capabilityRefused(artifactKey, req, validationCaptureSubject(originRef, checkId)))
        return reply.code(401).send({ error: 'missing or invalid capture capability' });
      const check = store.validation.getValidationCheck(originRef, checkId);
      if (!check?.capture) return reply.code(404).send({ error: 'capture not found' });
      return (
        sendGoalFile(req, reply, config.validationRoot, originRef, check.capture) ??
        reply.code(404).send({ error: 'capture not found' })
      );
    }),
  );

  /**
   * The same screen, on the row that actually holds it. A run that declined to overwrite a check
   * somebody else settled keeps its reading on the sheet, and the capture with it — so the sheet row
   * is served on its **own** key, `(run, row)`, rather than borrowing the check's. Nothing here reads
   * or writes the check row: this is about where an image is shown, never about whose reading it is.
   *
   * The file name is no more a parameter here than it is on the check's route — it is read off the
   * reading, and the goal it resolves against comes off the reading too.
   * → docs/spec/36-remote-validation.md#where-a-sheet-kept-capture-is-looked-at
   */
  app.get(
    '/validation-captures/run/:runId/:rowId',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: RemoteCaptureParams }, async ({ params, req, reply }) => {
      const { runId, rowId } = params;
      if (capabilityRefused(artifactKey, req, remoteCaptureSubject(runId, rowId)))
        return reply.code(401).send({ error: 'missing or invalid capture capability' });
      const reading = store.remoteValidation.getRemoteReading(runId, rowId);
      if (!reading?.capture) return reply.code(404).send({ error: 'capture not found' });
      return (
        sendGoalFile(req, reply, config.validationRoot, reading.goalRef, reading.capture) ??
        reply.code(404).send({ error: 'capture not found' })
      );
    }),
  );

  /**
   * A remote run's video. The file name is never a parameter: it is read off the run's own row, so
   * the only thing a caller can name is a run. → docs/spec/36-remote-validation.md#the-runs-recording
   */
  app.get(
    '/validation-captures/recording/:runId',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: RemoteRecordingParams }, async ({ params, req, reply }) => {
      const { runId } = params;
      if (capabilityRefused(artifactKey, req, remoteRecordingSubject(runId)))
        return reply.code(401).send({ error: 'missing or invalid recording capability' });
      const run = store.remoteValidation.getRemoteRun(runId);
      if (!run?.recording) return reply.code(404).send({ error: 'recording not found' });
      return (
        sendGoalFile(req, reply, config.validationRoot, run.goalRef, run.recording) ??
        reply.code(404).send({ error: 'recording not found' })
      );
    }),
  );

  /**
   * A supervisor worker's capture, a screenshot or a video. The file name is read off the evidence
   * row, so a caller names only a goal and a row. → docs/spec/04-post-merge.md#evidence
   */
  app.get(
    '/validation-captures/evidence/:goal/:id',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: EvidenceCaptureParams }, async ({ params, req, reply }) => {
      const { goal, id } = params;
      if (capabilityRefused(artifactKey, req, evidenceCaptureSubject(goal, id)))
        return reply.code(401).send({ error: 'missing or invalid capture capability' });
      const capture = store.supervisor.evidenceCapture(goal, id);
      if (!capture) return reply.code(404).send({ error: 'capture not found' });
      return (
        sendGoalFile(req, reply, config.validationRoot, issueOriginRef('root', goal), capture) ??
        reply.code(404).send({ error: 'capture not found' })
      );
    }),
  );

  /**
   * A local queue run's video or screenshot. The name must be one the run's own capture folder lists,
   * which holds only media, so nothing else in the goal's directory can be named.
   * → docs/spec/37-the-local-queue.md#what-a-run-records
   */
  app.get(
    '/validation-captures/local/:entry/:name',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: LocalCaptureParams }, async ({ params, req, reply }) => {
      const { entry: id, name } = params;
      if (capabilityRefused(artifactKey, req, localCaptureSubject(id)))
        return reply.code(401).send({ error: 'missing or invalid capture capability' });
      const entry = store.localQueue.get(id);
      const dir = entry === null ? null : runCaptureDir(config.validationRoot, entry);
      if (entry === null || dir === null || !listRunCaptures(config.validationRoot, entry).some((c) => c.name === name))
        return reply.code(404).send({ error: 'capture not found' });
      const file = confinedTo(dir, resolve(dir, name));
      return file === null ? reply.code(404).send({ error: 'capture not found' }) : streamFile(req, reply, file);
    }),
  );
}

const LocalCaptureParams = z.object({ entry: z.string().min(1).max(100), name: z.string().min(1).max(500) });

function localCaptureSubject(entry: string): string {
  return `local-capture:${entry}`;
}

export function localCaptureSignerFor(key: Buffer): (entry: string) => string {
  return (entry) => bucketedCapability(key, localCaptureSubject(entry));
}

const EvidenceCaptureParams = z.object({
  goal: z.coerce.number().int().positive(),
  id: z.coerce.number().int().positive(),
});

function evidenceCaptureSubject(goal: number, id: number): string {
  return `evidence-capture:${goal}:${id}`;
}

export type EvidenceCaptureSigner = (goal: number, id: number) => string;

export function evidenceCaptureSignerFor(key: Buffer): EvidenceCaptureSigner {
  return (goal, id) => bucketedCapability(key, evidenceCaptureSubject(goal, id));
}

const RemoteRecordingParams = z.object({ runId: z.string().min(1).max(200) });

function remoteRecordingSubject(runId: string): string {
  return `remote-recording:${runId}`;
}

export function remoteRecordingSignerFor(key: Buffer): (runId: string) => string {
  return (runId) => bucketedCapability(key, remoteRecordingSubject(runId));
}

const RemoteCaptureParams = z.object({
  runId: z.string().min(1).max(200),
  rowId: z.string().min(1).max(200),
});

function remoteCaptureSubject(runId: string, rowId: string): string {
  return `remote-capture:${runId}:${rowId}`;
}

export function remoteCaptureSignerFor(key: Buffer): (runId: string, rowId: string) => string {
  return (runId, rowId) => bucketedCapability(key, remoteCaptureSubject(runId, rowId));
}

/**
 * The same capability, minted for a **ticket comment** rather than for a cockpit that reloads its
 * snapshot every few seconds. Five minutes is a dead link by the time anybody reads a ticket, so the
 * posted one is minted against the capture's own retention horizon instead.
 *
 * Two things about it are stated in the spec rather than worked around here: the artifact key is
 * minted per boot (`src/server/app.ts`), so a posted link stops verifying at the next restart — which
 * is why the comment's **prose** is what it really carries — and the URL is a bearer capability, which
 * is why its subject is this one `(run, row)` and nothing wider.
 * → docs/spec/36-remote-validation.md#posting-the-screen-to-the-ticket
 */
export function remoteCaptureLinkSignerFor(key: Buffer): (runId: string, rowId: string) => string {
  return (runId, rowId) =>
    mintArtifactCapability(key, remoteCaptureSubject(runId, rowId), Date.now() + CAPTURE_LINK_TTL_MS);
}

const CAPTURE_LINK_TTL_MS = 30 * 24 * 60 * 60_000;

const ValidationCaptureParams = z.object({
  originRef: z.string().min(1).max(200),
  checkId: z.string().min(1).max(200),
});

function validationCaptureSubject(originRef: string, checkId: string): string {
  return `validation-capture:${originRef}:${checkId}`;
}

export function validationCaptureSignerFor(key: Buffer): (originRef: string, checkId: string) => string {
  return (originRef, checkId) => bucketedCapability(key, validationCaptureSubject(originRef, checkId));
}

function attachmentSubject(id: string): string {
  return `attachment:${id}`;
}

const LocalValidationFileParams = z.object({
  id: z.string().min(1),
  name: z
    .string()
    .min(1)
    .max(255)
    .refine((n) => !/[\\/]/.test(n) && n !== '.' && n !== '..', 'not a file name'),
});

function localValidationFileSubject(id: string, name: string): string {
  return `local-validation:${id}:${name}`;
}

export function localValidationFileSignerFor(key: Buffer): (id: string, name: string) => string {
  return (id, name) => bucketedCapability(key, localValidationFileSubject(id, name));
}

export function attachmentSignerFor(key: Buffer): (attachmentId: string) => string {
  return (id) => bucketedCapability(key, attachmentSubject(id));
}

function bucketedCapability(key: Buffer, subject: string): string {
  const bucket = Math.floor(Date.now() / ARTIFACT_CAP_TTL_MS) + 2;
  return mintArtifactCapability(key, subject, bucket * ARTIFACT_CAP_TTL_MS);
}

function capabilityRefused(artifactKey: Buffer | null, req: FastifyRequest, subject: string): boolean {
  if (!artifactKey) return false;
  const tk = (req.query as { tk?: unknown })?.tk;
  return typeof tk !== 'string' || !verifyArtifactCapability(artifactKey, tk, subject, Date.now());
}

/** A file held in a goal's validation directory, confined and streamed. Null where there is none. */
function sendGoalFile(
  req: FastifyRequest,
  reply: FastifyReply,
  root: string,
  goalRef: string,
  name: string,
): FastifyReply | null {
  const file = confinedTo(validationGoalDir(root, goalRef), validationResourcePath(root, goalRef, name));
  return file === null ? null : streamFile(req, reply, file);
}

/**
 * A validation file, sandboxed, or the one byte range asked for — what lets a `<video>` seek before
 * it has loaded. → docs/spec/16-http-api.md#byte-ranges
 */
function streamFile(req: FastifyRequest, reply: FastifyReply, file: string): FastifyReply {
  const size = statSync(file).size;
  reply
    .header('content-type', artifactMime(file))
    .header('content-security-policy', 'sandbox')
    .header('x-content-type-options', 'nosniff')
    .header('cache-control', 'private, max-age=300, immutable')
    .header('accept-ranges', 'bytes');
  const range = parseByteRange(req.headers.range, size);
  if (range === 'unsatisfiable') return reply.code(416).header('content-range', `bytes */${size}`).send();
  if (range === null) return reply.header('content-length', size).send(createReadStream(file));
  return reply
    .code(206)
    .header('content-range', `bytes ${range.start}-${range.end}/${size}`)
    .header('content-length', range.end - range.start + 1)
    .send(createReadStream(file, range));
}

function confinedTo(root: string, path: string): string | null {
  const target = resolve(path);
  const rootAbs = resolve(root);
  if (target !== rootAbs && !target.startsWith(rootAbs + sep)) return null;
  try {
    const real = realpathSync(target);
    const realRoot = realpathSync(rootAbs);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null;
    if (!statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}

export function artifactSignerFor(key: Buffer): (flagId: string) => string {
  return (flagId) => mintArtifactCapability(key, flagId, Date.now() + ARTIFACT_CAP_TTL_MS);
}

function resolveConfinedArtifact(cwd: string, ref: string, trustedRoots: string[]): string | null {
  const target = isAbsolute(ref) ? resolve(ref) : resolve(cwd, ref);
  const roots = [cwd, ...trustedRoots];
  if (!roots.some((root) => target === root || target.startsWith(root + sep))) return null;
  try {
    const real = realpathSync(target);
    const contained = roots.some((root) => {
      const realRoot = realpathSync(root);
      return real === realRoot || real.startsWith(realRoot + sep);
    });
    if (!contained) return null;
    if (!statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}

export function absolutePrefixes(docsFolderPrefix?: string | string[]): string[] {
  if (docsFolderPrefix === undefined) return [];
  const list = Array.isArray(docsFolderPrefix) ? docsFolderPrefix : [docsFolderPrefix];
  return list.filter((p) => isAbsolute(p)).map((p) => resolve(p));
}

const ARTIFACT_CAP_TTL_MS = 5 * 60_000;

const ARTIFACT_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

function artifactMime(file: string): string {
  return ARTIFACT_MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
}
