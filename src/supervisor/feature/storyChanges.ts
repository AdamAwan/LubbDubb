import { supervisorMark } from '../../escalation/context.js';
import type { EscalationInbox } from '../../escalation/escalationInbox.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type { IssueBodyInput, IssueCommentInput, SendResult } from '../../sink/actionSink.js';
import type { Store } from '../../store/store.js';
import type { Escalation } from '../../types.js';
import type { SupervisorEvents } from '../events.js';

// → docs/spec/22-feature-supervisor.md#suggesting-a-change

interface StoryWriter {
  canSetIssueBody(): boolean;
  setIssueBody(input: IssueBodyInput): Promise<SendResult>;
  upsertIssueComment(input: IssueCommentInput): Promise<SendResult>;
}

interface StoryChange {
  story: number;
  type: string | null;
  before: string;
  description: string;
  source: string;
  reason: string;
}

interface StoryChangeDeps {
  store: Store;
  escalations: EscalationInbox;
  events: SupervisorEvents;
  writer: StoryWriter;
  errors: ErrorRecorder;
}

function changeOf(escalation: Escalation): { feature: number; change: StoryChange } | null {
  const mark = supervisorMark(escalation.context);
  if (mark?.kind !== 'story_change') return null;
  const change = escalation.context.change as Partial<StoryChange> | undefined;
  if (
    typeof change?.story !== 'number' ||
    typeof change.before !== 'string' ||
    typeof change.description !== 'string' ||
    typeof change.source !== 'string' ||
    typeof change.reason !== 'string'
  )
    return null;
  return { feature: mark.goal, change: { ...change, type: change.type ?? null } as StoryChange };
}

function changeComment(change: Pick<StoryChange, 'reason' | 'source'>): string {
  return [
    'The description was updated, at the operator’s word, on a suggestion from the feature’s supervisor.',
    '',
    `Why: ${change.reason}`,
    `Source: ${change.source}`,
  ].join('\n');
}

/** Why an accepted change cannot be written now, or null. */
function refusal(deps: StoryChangeDeps, change: StoryChange): string | null {
  if (!deps.writer.canSetIssueBody()) return 'the tracker cannot write a description on this deployment';
  const issue = (deps.store.world.getWorldBaseline()?.issues ?? []).find((i) => i.number === change.story);
  if (issue === undefined) return `#${change.story} is not in the tracker's current reading`;
  if (issue.body.trim() !== change.before.trim()) return `#${change.story}'s description changed since the suggestion`;
  return null;
}

async function apply(
  deps: StoryChangeDeps,
  escalation: Escalation,
  feature: number,
  change: StoryChange,
): Promise<void> {
  const tell = (outcome: string, summary: string): void => {
    deps.events.enqueue({
      goal: feature,
      kind: 'operator_answered',
      summary,
      payload: { kind: 'story_change', story: change.story, outcome },
      dedupeKey: `story_change:${escalation.id}:${outcome}`,
    });
  };
  const why = refusal(deps, change);
  if (why !== null) {
    tell('not_applied', `the change to #${change.story} was accepted but not written: ${why}`);
    return;
  }
  try {
    await deps.writer.setIssueBody({ number: change.story, type: change.type, body: change.description });
  } catch (err) {
    deps.errors.record({
      source: 'runtime',
      message: `Writing the accepted change to #${change.story}'s description failed.`,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
    tell('failed', `the change to #${change.story} was accepted but writing it failed: ${(err as Error).message}`);
    return;
  }
  try {
    await deps.writer.upsertIssueComment({ number: change.story, body: changeComment(change), commentRef: null });
  } catch (err) {
    deps.errors.record({
      source: 'runtime',
      message: `The comment explaining the change to #${change.story} could not be posted.`,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
  tell('applied', `the change to #${change.story} was accepted and written`);
}

/** Writes a feature supervisor's suggested change once the operator accepts it; nothing else does. */
export function wireStoryChanges(deps: StoryChangeDeps): void {
  deps.escalations.on('answered', ({ escalation }: { escalation: Escalation }) => {
    const found = changeOf(escalation);
    if (found === null || !/^\s*accept/i.test(escalation.response ?? '')) return;
    void apply(deps, escalation, found.feature, found.change);
  });
}
