import type { ErrorRecorder } from '../../errorLog.js';
import type { Issue } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { isReserved } from '../fleet.js';
import type { FeatureOf } from './featureOf.js';
import { passOnQuestion } from '../module/questions.js';
import { featureLive, forwardQuestion, isFeature, QUESTION_WAIT_MS } from './features.js';
import { askForBrief, settleBriefs } from './briefs.js';
import { flagStalePlans } from './stalePlans.js';
import { passOnStaleReviews, relayDepartures, startFeatureReviews } from './featureReviews.js';

// → docs/spec/feature-supervisor.md#which-feature

/** How long an answer to "which feature" stands before a goal is asked about again. */
const REASK_MS = 60 * 60_000;

interface FeatureDeskDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'feed' | 'escalations' | 'now' | 'triggerCycle'>;
  featureOf: FeatureOf;
  errors: ErrorRecorder;
}

/** At the end of each cycle: places each supervised goal under its feature, and passes on questions left too long. */
export class FeatureDesk {
  private readonly asking = new Set<number>();
  private readonly inflight = new Set<Promise<void>>();

  constructor(private readonly d: FeatureDeskDeps) {}

  run(): void {
    try {
      if (!this.d.deps.config.supervisor.feature) {
        this.passOnAll('feature supervisors are off');
        startFeatureReviews(this.d.deps);
        return;
      }
      this.place();
      this.passOnStale();
      settleBriefs(this.d.deps);
      startFeatureReviews(this.d.deps);
      passOnStaleReviews(this.d.deps);
      relayDepartures(this.d.deps);
      flagStalePlans(this.d.deps);
    } catch (err) {
      this.record('The feature desk could not run.', err);
    }
  }

  async settled(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  private place(): void {
    const { store, now } = this.d.deps;
    const issues = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i]));
    const due = now().getTime() - REASK_MS;
    for (const s of store.supervisor.list()) {
      if (isReserved(s.goal) || isFeature(this.d.deps, s.goal) || this.asking.has(s.goal)) continue;
      const issue = issues.get(s.goal);
      if (issue === undefined) continue;
      const held = store.features.featureOf(s.goal);
      if (held !== undefined && Date.parse(held.askedAt) > due) continue;
      this.ask(issue);
    }
  }

  private ask(issue: Issue): void {
    this.asking.add(issue.number);
    const running = this.d.featureOf
      .featureOf(issue)
      .then((answer) => {
        if (answer === 'unknown' || !this.d.deps.store.open) return;
        this.placed(issue, answer.feature);
      })
      .catch((err: unknown) => this.record(`Placing #${issue.number} under its feature failed.`, err))
      .finally(() => {
        this.asking.delete(issue.number);
        this.inflight.delete(running);
      });
    this.inflight.add(running);
  }

  private placed(issue: Issue, feature: number | null): void {
    const { store, events } = this.d.deps;
    const own = feature === issue.number ? null : feature;
    const changed = store.features.setFeatureOf(issue.number, own);
    if (own === null) return;
    const goalOwn = store.supervisor.get(own) !== null && !store.features.isFeature(own);
    if (goalOwn) return;
    store.features.mark(own);
    if (!changed && store.supervisor.get(own) !== null) return;
    askForBrief(this.d.deps, own, issue.number);
    events.enqueue({
      goal: own,
      kind: 'goal_joined',
      summary: `#${issue.number} ${issue.title} is a goal of this feature`,
      payload: { goal: issue.number },
      dedupeKey: `goal_joined:${own}:${issue.number}:${store.features.featureOf(issue.number)?.askedAt ?? ''}`,
    });
  }

  private passOnStale(): void {
    const { store, now } = this.d.deps;
    const due = now().getTime() - QUESTION_WAIT_MS;
    for (const q of store.features.allOpenQuestions()) {
      if (!featureLive(this.d.deps, q.feature)) forwardQuestion(this.d.deps, q, 'the feature has no live supervisor');
      else if (Date.parse(q.createdAt) <= due)
        passOnQuestion(
          this.d.deps,
          q,
          `its feature supervisor did not answer within ${QUESTION_WAIT_MS / 60_000} minutes`,
        );
    }
  }

  private passOnAll(why: string): void {
    for (const q of this.d.deps.store.features.allOpenQuestions()) forwardQuestion(this.d.deps, q, why);
  }

  private record(message: string, err: unknown): void {
    this.d.errors.record({
      source: 'runtime',
      message,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
}
