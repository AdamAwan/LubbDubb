import { z } from 'zod';
import { supervisorMark } from '../../escalation/context.js';
import type { EscalationInbox } from '../../escalation/escalationInbox.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type { IssueCommentInput, IssueField, IssueFieldInput, SendResult } from '../../sink/actionSink.js';
import type { Store } from '../../store/store.js';
import type { Escalation } from '../../types.js';
import type { SupervisorEvents } from '../events.js';

// → docs/spec/22-feature-supervisor.md#suggesting-a-change

interface StoryWriter {
  canSetIssueField(field: IssueField): boolean;
  setIssueField(input: IssueFieldInput): Promise<SendResult>;
  upsertIssueComment(input: IssueCommentInput): Promise<SendResult>;
}

interface StoryChange {
  story: number;
  type: string | null;
  before: string;
  beforeTitle: string | null;
  title: string | null;
  description: string | null;
  acceptanceCriteria: string | null;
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

const FIELD_NAMES: Record<IssueField, string> = {
  title: 'title',
  description: 'description',
  acceptanceCriteria: 'acceptance criteria',
};

/** The fields a change replaces, in the order they are written. */
export function changedFields(change: Pick<StoryChange, IssueField>): Array<{ field: IssueField; value: string }> {
  return (['title', 'description', 'acceptanceCriteria'] as const)
    .filter((field) => change[field] !== null)
    .map((field) => ({ field, value: change[field]! }));
}

export function fieldList(fields: readonly IssueField[]): string {
  const names = fields.map((f) => FIELD_NAMES[f]);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

const text = z.string();
const optional = z
  .string()
  .nullish()
  .transform((v) => v ?? null);

const changeSchema = z.object({
  story: z.number(),
  type: optional,
  before: text,
  beforeTitle: optional,
  title: optional,
  description: optional,
  acceptanceCriteria: optional,
  source: text,
  reason: text,
});

function changeOf(escalation: Escalation): { feature: number; change: StoryChange } | null {
  const mark = supervisorMark(escalation.context);
  if (mark?.kind !== 'story_change') return null;
  const parsed = changeSchema.safeParse(escalation.context.change);
  if (!parsed.success || changedFields(parsed.data).length === 0) return null;
  return { feature: mark.goal, change: parsed.data };
}

function changeComment(change: StoryChange): string {
  const fields = fieldList(changedFields(change).map((f) => f.field));
  return [
    `The ${fields} ${fields.includes(' and ') ? 'were' : 'was'} updated, at the operator’s word, on a suggestion from the feature’s supervisor.`,
    '',
    `Why: ${change.reason}`,
    `Source: ${change.source}`,
  ].join('\n');
}

/** Why an accepted change cannot be written now, or null. */
function refusal(deps: StoryChangeDeps, change: StoryChange): string | null {
  const cannot = changedFields(change).find((f) => !deps.writer.canSetIssueField(f.field));
  if (cannot !== undefined)
    return `the tracker cannot write a ticket's ${FIELD_NAMES[cannot.field]} on this deployment`;
  const issue = (deps.store.world.getWorldBaseline()?.issues ?? []).find((i) => i.number === change.story);
  if (issue === undefined) return `#${change.story} is not in the tracker's current reading`;
  if (issue.body.trim() !== change.before.trim()) return `#${change.story}'s description changed since the suggestion`;
  if (change.beforeTitle !== null && issue.title.trim() !== change.beforeTitle.trim())
    return `#${change.story}'s title changed since the suggestion`;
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
  const written: IssueField[] = [];
  for (const { field, value } of changedFields(change)) {
    try {
      await deps.writer.setIssueField({ number: change.story, type: change.type, field, value });
      written.push(field);
    } catch (err) {
      deps.errors.record({
        source: 'runtime',
        message: `Writing the accepted change to #${change.story}'s ${FIELD_NAMES[field]} failed.`,
        detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
      });
      const partly =
        written.length > 0 ? ` (its ${fieldList(written)} ${written.length > 1 ? 'were' : 'was'} written)` : '';
      tell(
        'failed',
        `the change to #${change.story} was accepted but writing its ${FIELD_NAMES[field]} failed${partly}: ${(err as Error).message}`,
      );
      return;
    }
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
