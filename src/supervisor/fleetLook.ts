import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { ErrorRecorder } from '../errorLog.js';
import { fleetSubject, FLEET_TARGETS, HARNESS_AREAS, isHarnessArea } from '../insights/fleetLook.js';
import { toolSchema } from '../mcp/schema.js';
import { DAY_MS } from '../primitives.js';
import type { UpstreamIssue, UpstreamIssues } from '../tickets/upstream.js';
import type { SupervisorEvent } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { FLEET_GOAL } from './fleet.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './tools/context.js';

// → docs/spec/19-fleet-supervisor.md#the-daily-look

/** Suggestions the fleet may file in any day. */
const SUGGESTIONS_PER_DAY = 3;
const WHY_MAX = 600;
const EPOCH = new Date(0).toISOString();

/** The payload of a look's `timer`, and the open issues on LubbDubb's own tracker it was handed. */
interface LookPayload {
  look: true;
  upstream: UpstreamIssue[] | null;
  upstreamError: string | null;
}

export function lookEvent(events: readonly SupervisorEvent[]): LookPayload | null {
  const event = events.find((e) => e.kind === 'timer' && e.payload.look === true);
  return event === undefined ? null : (event.payload as unknown as LookPayload);
}

/** The project's own skills, by folder name under `.claude/skills`. */
export function projectSkills(repoRoot: string): string[] {
  try {
    return readdirSync(join(repoRoot, '.claude', 'skills'), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** The open issues on LubbDubb's tracker, as the look's wake carries them, so a suggestion adds to one rather than repeating it. */
export function upstreamLines(look: LookPayload): string[] {
  const head = ['### Open issues on LubbDubb’s own tracker', ''];
  if (look.upstream === null)
    return [
      ...head,
      `- Could not be read (${look.upstreamError ?? 'no reason given'}); file without checking them.`,
      '',
    ];
  return [
    ...head,
    'Before you suggest a harness change, read these. Where one already asks for it, or your suggestion would ' +
      'contradict one, pass its number as upstreamIssue: the operator is then offered a comment on it, not a new issue.',
    '',
    ...(look.upstream.length === 0 ? ['- None open.'] : look.upstream.map((i) => `- #${i.number} ${i.title}`)),
    '',
  ];
}

interface FleetLookDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'now'>;
  upstream: Pick<UpstreamIssues, 'listOpen'>;
  errors: ErrorRecorder;
}

/** Wakes the fleet supervisor once a day, or when the operator asks, to look across the fleet's counts. */
export class FleetLook {
  private starting = false;
  private lastDay: number | null = null;

  constructor(private readonly d: FleetLookDeps) {}

  /** At the end of a cycle: the day's look, once there is more than a day of wakes and some supervisor woke in the last. */
  run(): void {
    const { config, store, now } = this.d.deps;
    if (!config.supervisor.fleet || this.starting) return;
    const at = now().getTime();
    const day = Math.floor(at / DAY_MS);
    if (this.lastDay === day) return;
    const wakes = store.supervisor;
    const since = new Date(at - DAY_MS).toISOString();
    const woke = wakes.countWakesSince(null, since) > wakes.countWakesSince(FLEET_GOAL, since);
    const dayOfRecord = wakes.countWakesSince(null, EPOCH) > wakes.countWakesSince(null, since);
    if (!woke || !dayOfRecord) return;
    this.lastDay = day;
    void this.start(`fleet_look:${day}`);
  }

  /** The operator's “look now”: refused while the fleet supervisor is off or a look is being started. */
  async now(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!this.d.deps.config.supervisor.fleet) return { ok: false, error: 'the fleet supervisor is off' };
    if (this.starting) return { ok: false, error: 'a look is already being started' };
    return (await this.start(`fleet_look:now:${this.d.deps.now().getTime()}`))
      ? { ok: true }
      : { ok: false, error: 'the look could not be queued' };
  }

  private async start(dedupeKey: string): Promise<boolean> {
    this.starting = true;
    try {
      let upstream: UpstreamIssue[] | null = null;
      let upstreamError: string | null = null;
      try {
        upstream = await this.d.upstream.listOpen();
      } catch (err) {
        upstreamError = (err as Error).message;
        this.d.errors.record({
          source: 'provider',
          message: `reading LubbDubb's open issues for the fleet's look failed: ${upstreamError}`,
        });
      }
      const payload: LookPayload = { look: true, upstream, upstreamError };
      return this.d.deps.events.enqueue({
        goal: FLEET_GOAL,
        kind: 'timer',
        summary: 'the daily look: read the fleet’s counts for what would make it run better or cost less',
        payload: { ...payload },
        dedupeKey,
      });
    } catch (err) {
      this.d.errors.record({ source: 'cycle', message: `starting the fleet's look failed: ${(err as Error).message}` });
      return false;
    } finally {
      this.starting = false;
    }
  }
}

/** Whether `path` names a value in the config: a setting the operator could change. */
function isSetting(config: unknown, path: string): boolean {
  let at: unknown = config;
  for (const part of path.split('.')) {
    if (at === null || typeof at !== 'object' || Array.isArray(at) || !Object.hasOwn(at, part)) return false;
    at = (at as Record<string, unknown>)[part];
  }
  return at === null || typeof at !== 'object' || Array.isArray(at);
}

const schema = z.object({
  target: z
    .enum(FLEET_TARGETS)
    .describe(
      'What would change: `setting` a configuration key, `skill` one of this project’s skills, `harness` LubbDubb itself.',
    ),
  area: z
    .string()
    .trim()
    .min(1)
    .describe(
      'For a setting, its key (`supervisor.featureWakesPerHour`); for a skill, its name; for the harness, one of ' +
        Object.keys(HARNESS_AREAS).join(', ') +
        '.',
    ),
  why: z
    .string()
    .trim()
    .min(1)
    .max(WHY_MAX)
    .describe(
      `What to change and why, from the counts, in one paragraph of at most ${WHY_MAX} characters. For the harness, ` +
        'about LubbDubb alone: it may be sent to LubbDubb’s authors, and anything naming this project is left out.',
    ),
  upstreamIssue: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('For the harness only: the open LubbDubb issue this adds to or contradicts, from the look’s list.'),
  reason: reasonField,
});

export const fleetSuggest: SupervisorToolFactory = (ctx) => ({
  description:
    'File a suggestion from the daily look: a setting, a skill or a part of LubbDubb that would make the fleet run ' +
    `better or cost less. It is drawn on Insights under your name, beside LubbDubb’s numbers. At most ${SUGGESTIONS_PER_DAY} a day.`,
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'fleet_suggest', schema, args);
    if (!parsed.ok) return parsed.result;
    const { target, area, why, upstreamIssue, reason } = parsed.value;
    const { deps, caller } = ctx;
    if (/\n\s*\n/.test(why)) return refuse(ctx, 'fleet_suggest', 'why is one paragraph');
    if (target === 'setting' && !isSetting(deps.config, area))
      return refuse(ctx, 'fleet_suggest', `${area} is not a setting in this install's config`);
    if (target === 'skill' && !projectSkills(deps.config.repoRoot).includes(area))
      return refuse(ctx, 'fleet_suggest', `${area} is not one of this project's skills`);
    if (target === 'harness' && !isHarnessArea(area))
      return refuse(ctx, 'fleet_suggest', `${area} is not a part of LubbDubb; name one of the look's list`);
    if (upstreamIssue !== undefined && target !== 'harness')
      return refuse(ctx, 'fleet_suggest', 'upstreamIssue goes with a harness suggestion only');
    const since = new Date(deps.now().getTime() - DAY_MS).toISOString();
    const today = deps.store.findings
      .filingsSince(since)
      .filter((f) => f.filer === caller.goal && f.subject.startsWith('fleet:')).length;
    if (today >= SUGGESTIONS_PER_DAY)
      return refuse(ctx, 'fleet_suggest', `you have filed ${SUGGESTIONS_PER_DAY} suggestions today`);
    const subject = fleetSubject(target, area);
    const filing = deps.store.findings.recordFiling({
      filer: caller.goal,
      subject,
      why,
      actions: upstreamIssue === undefined ? [] : [`comment:${upstreamIssue}`],
    });
    feedRow(ctx, 'action', `fleet_suggest ${subject}: ${why} — ${reason}`);
    return done({ filed: filing.id, subject });
  },
});
