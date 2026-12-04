import type { ErrorRecorder } from '../errorLog.js';
import { conditionMatches, conditionText, eachReadingIsNews, readLabel } from '../sources/condition.js';
import type { ReadQuestion, ReadRun, StandingRead } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { FLEET_GOAL } from './fleet.js';
import { recordProofReading, setUpProofReads } from './proofReads.js';
import { isFeature } from './feature/features.js';
import { isModuleKey } from './module/moduleKey.js';

// → docs/spec/26-source-reads.md#standing-reads

/** `unknown` readings in a row before the read is news as failing. */
const FAILING_STREAK = 3;

type Deps = Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'reads' | 'questions' | 'now'>;

/** Whether a supervisor is there to hear about its reads: not retired, and its kind still on. */
function ownerLive(deps: Pick<SupervisorDeps, 'store' | 'config'>, owner: number): boolean {
  const row = deps.store.supervisor.get(owner);
  if (row === null || row.status === 'retired') return false;
  if (isModuleKey(owner)) return deps.config.supervisor.module;
  if (isFeature(deps, owner)) return deps.config.supervisor.feature;
  return true;
}

/**
 * Runs the standing reads that are due, oldest due first and at most `sources.readsPerPulse` a pulse;
 * the rest wait for the next. Starts the readings and never waits on them, so a slow script never holds
 * a cycle.
 */
export class StandingReadDesk {
  private running: Promise<void> | null = null;

  constructor(
    private readonly deps: Deps,
    private readonly errors: ErrorRecorder,
  ) {}

  run(): void {
    if (this.running !== null) return;
    const { store, config } = this.deps;
    const now = this.deps.now();
    try {
      setUpProofReads(this.deps, now);
    } catch (err) {
      this.errors.record({ source: 'cycle', message: `setting up proof reads failed: ${(err as Error).message}` });
    }
    const due = store.reads.dueStanding(now.toISOString(), config.sources.readsPerPulse);
    if (due.length === 0) return;
    this.running = this.readAll(due, now)
      .catch((err: unknown) => {
        this.errors.record({ source: 'cycle', message: `running standing reads failed: ${(err as Error).message}` });
      })
      .finally(() => (this.running = null));
  }

  /** @public resolves once the readings a pass started have landed; tests read the store after it */
  async settled(): Promise<void> {
    await this.running;
  }

  private async readAll(due: readonly StandingRead[], now: Date): Promise<void> {
    for (const read of due) {
      if (!this.deps.store.open) return;
      if (this.ended(read, now)) continue;
      const { run } = await this.deps.reads.run(read.owner, read.spec, { standing: read.id, reuse: false });
      const question =
        read.prompt !== null && run.status === 'answered'
          ? await this.deps.questions.askOf(read.owner, read.id, read.prompt, read.reason, run)
          : null;
      this.afterReading(read, run, question);
    }
  }

  /** Ends a read past its end, or whose owner retired; true where it no longer runs. */
  private ended(read: StandingRead, now: Date): boolean {
    const { store, events } = this.deps;
    const owner = store.supervisor.get(read.owner);
    if (owner?.status === 'retired') {
      store.reads.endStanding(read.id, 'ended', 'its owner retired');
      return true;
    }
    if (read.untilAt === null || Date.parse(read.untilAt) > now.getTime()) return false;
    if (!store.reads.endStanding(read.id, 'ended', `it ran until ${read.untilAt}`)) return true;
    if (read.proofItem !== null) return true;
    const last = read.lastRunId === null ? null : store.reads.getRun(read.lastRunId);
    events.enqueue({
      goal: read.owner,
      kind: 'read_ended',
      summary: `read #${String(read.id)} ${readLabel(read.spec)} ended; last reading: ${last?.summary ?? 'none'}`,
      payload: { read: read.id, reason: read.reason, untilAt: read.untilAt, lastRun: last?.id ?? null },
      dedupeKey: `read_ended:${String(read.id)}`,
    });
    return true;
  }

  /** A prompt's `unknown` neither matches nor clears, as an `unknown` reading does not. */
  private afterReading(read: StandingRead, run: ReadRun, question: ReadQuestion | null): void {
    const { store } = this.deps;
    if (read.proofItem !== null) recordProofReading(this.deps, read, run);
    const matched =
      read.proofItem === null && conditionMatches(read.condition, run, read.lastAnswered, question?.answer ?? null);
    const clears = run.status === 'answered' && (read.prompt === null || question?.answer === 'no');
    const { episodeOpen, episodes } = this.episode(read, run, question, matched, clears);
    const unknownStreak = run.status === 'unknown' ? read.unknownStreak + 1 : 0;
    if (unknownStreak === FAILING_STREAK) this.failing(read, run);
    store.reads.progressStanding(read.id, {
      lastRunId: run.id,
      nextDueAt: new Date(this.deps.now().getTime() + read.everyMinutes * 60_000).toISOString(),
      unknownStreak,
      episodeOpen,
      episodes,
      lastAnswered: run.status === 'answered' ? run.summary : read.lastAnswered,
    });
  }

  /** Tells a match: every one for `always` and `changed`, else once per episode until a reading clears it. */
  private episode(
    read: StandingRead,
    run: ReadRun,
    question: ReadQuestion | null,
    matched: boolean,
    clears: boolean,
  ): { episodeOpen: boolean; episodes: number } {
    let { episodeOpen, episodes } = read;
    if (matched && eachReadingIsNews(read.condition))
      this.tell(read, run, question, `read:${String(read.id)}:run:${String(run.id)}`);
    else if (matched && !episodeOpen) {
      episodes += 1;
      episodeOpen = true;
      this.tell(read, run, question, `read:${String(read.id)}:episode:${String(episodes)}`);
    } else if (!matched && clears) episodeOpen = false;
    return { episodeOpen, episodes };
  }

  private tell(read: StandingRead, run: ReadRun, question: ReadQuestion | null, dedupeKey: string): void {
    const said = question === null ? run.summary : `"${question.question}" yes — ${question.why ?? ''}`;
    this.deps.events.enqueue({
      goal: read.owner,
      kind: 'read_matched',
      summary: `read #${String(read.id)} ${readLabel(read.spec)} (${conditionText(read.condition)}): ${said}`,
      payload: {
        read: read.id,
        run: run.id,
        reason: read.reason,
        verdict: run.verdict,
        seen: run.seen,
        rowCount: run.rowCount,
        values: run.values,
        at: run.startedAt,
        ...(question === null ? {} : { question: question.id, quotes: question.quotes, why: question.why }),
      },
      dedupeKey,
      held: read.deliver === 'next',
    });
  }

  /** Three `unknown` in a row: news for its owner, or for the fleet supervisor where its owner is not live. */
  private failing(read: StandingRead, run: ReadRun): void {
    const { config } = this.deps;
    const live = ownerLive(this.deps, read.owner);
    if (!live && !config.supervisor.fleet) return;
    const goal = live ? read.owner : FLEET_GOAL;
    this.deps.events.enqueue({
      goal,
      kind: 'read_failing',
      summary: `read #${String(read.id)} ${readLabel(read.spec)} answered unknown ${String(FAILING_STREAK)} times in a row: ${run.detail ?? run.summary}`,
      payload: { read: read.id, owner: read.owner, run: run.id, detail: run.detail, ownerLive: live },
      dedupeKey: `read_failing:${String(read.id)}:${String(run.id)}`,
    });
  }
}
