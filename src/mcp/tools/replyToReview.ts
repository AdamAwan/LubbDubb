import { z } from 'zod';
import { replyOrigin } from '../../dispatcher/reviewThreads.js';
import { lastWord, reopenedBaseline } from '../../pr/prThreads.js';
import type { Store } from '../../store/store.js';
import { toolSchema } from '../schema.js';
import { toolError } from '../protocol.js';
import type { ToolFactory } from './context.js';
import type { ReviewThreadLabelSubmission } from '../../review/threadLabels.js';
import {
  checkChoice,
  checkSource,
  labelChoiceFields,
  labelsText,
  settleChoice,
  threadSubject,
  type CheckedChoice,
  type LabelDeps,
} from '../../insights/labels.js';

// → docs/spec/tool-channel.md

const MAX_REPLY_CHARS = 600;

const REPLY_FIELDS = {
  body: z
    .string()
    .describe(
      `The reply, as the reviewer will read it — at most ${MAX_REPLY_CHARS} characters. Lead with the ` +
        'outcome ("Fixed in <sha>." or "Keeping it, because …"), then give one reason. Leave out ' +
        'verification logs, test counts, approaches you tried and dropped, apologies, and anything an ' +
        'earlier reply already said; evidence belongs in the commit message. Do not restate their ' +
        'comment back to them.',
    ),
  thread: z
    .string()
    .describe(
      'The id of the review thread you are answering — the "thread <id>" beside each comment in ' +
        'your prompt. Omit it only for a reply to the pull request itself rather than to a thread; ' +
        'an omitted id means nobody reading the thread sees your answer in it.',
    )
    .optional(),
  about_comment: z
    .boolean()
    .describe(
      'True if the reviewer’s point was about a code comment — that one is missing, stale, wrong, ' +
        'badly worded, or should not be there — rather than about the code itself. A thread asking ' +
        'you to rename a variable or restructure a function is not this; a thread asking you to ' +
        'explain that function in a comment is. Answer for what the reviewer raised, not for what ' +
        'you ended up changing.',
    ),
  changed_code: z
    .boolean()
    .describe(
      'True if you changed code for this thread, false if you are defending what is already there. ' +
        'Answer for this thread alone, even where one edit settled several.',
    ),
  resolved: z
    .boolean()
    .describe(
      'True if this thread is now dealt with — you made the change the reviewer asked for, or ' +
        'answered a question that needed no change — and the harness should mark it resolved. ' +
        'False (the default) leaves it open for the reviewer, which is what you want where you are ' +
        'defending an approach they may still disagree with, or where your answer raises something ' +
        'for them to decide. You cannot resolve a thread yourself: the reply goes out as the ' +
        'harness, so this flag is the only way one gets closed.',
    )
    .optional(),
  correction: z
    .boolean()
    .describe(
      'True to replace the fleet’s own last reply on this thread rather than add a new one — for ' +
        'when that reply was wrong or out of date and the reviewer has not written since. The body ' +
        'is the whole corrected reply, not a note about the correction. Needs `thread`.',
    )
    .optional(),
};

function replyInput(list: string, sources: string) {
  return z.object({
    ...REPLY_FIELDS,
    kind: kindSchema(list, sources).optional(),
  });
}

function kindSchema(list: string, sources: string) {
  return z
    .object({
      ...labelChoiceFields('review_comment', list),
      source: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe(
          'Where the agent that wrote the change could already have read what the comment points out, one of: ' +
            `${sources}. \`nowhere\` when nothing written said it. Leave it out when you cannot tell.`,
        ),
    })
    .describe(
      'What the reviewer’s comment asked for, so the kinds can be counted: `{label, line, source?}` with a label ' +
        'from the list and one line, or `{propose: {name, foldsInto, line}, source?}`. Required whenever `thread` ' +
        'is given; not allowed without it.',
    );
}

interface CheckedKind {
  choice: CheckedChoice;
  source: string | null;
}

function bodyRefusal(body: string): string | null {
  if (!body) return 'reply_to_review rejected: body is required and must not be empty.';
  if (body.length <= MAX_REPLY_CHARS) return null;
  return (
    `reply_to_review rejected: body is ${body.length} characters and the limit is ${MAX_REPLY_CHARS}. ` +
    'Lead with the outcome, give one reason, and leave the evidence to the commit message.'
  );
}

type ThreadRead = { ok: true; edits: string | null } | { ok: false; error: string };

function readThread(store: Store, prNumber: number, threadId: string | null, correction: boolean): ThreadRead {
  if (threadId === null) {
    return correction
      ? { ok: false, error: 'reply_to_review rejected: correction needs the thread whose earlier reply it replaces.' }
      : { ok: true, edits: null };
  }
  const last = lastWord(reopenedBaseline(store), prNumber, threadId);
  if (correction) {
    if (last?.ours === true) return { ok: true, edits: last.id };
    return {
      ok: false,
      error:
        `reply_to_review rejected: correction needs the fleet's own reply to be the last word on thread ` +
        `${threadId}, and it is not. Post an ordinary reply instead (correction: false).`,
    };
  }
  if (last === undefined) return { ok: true, edits: null };
  return {
    ok: false,
    error:
      `reply_to_review rejected: thread ${threadId} is already answered — the fleet's reply is the last ` +
      'word on it and the reviewer has not written since. It is waiting on them, not on you. Leave it ' +
      'alone; if that earlier reply was wrong, set correction: true to edit it instead of adding another.',
  };
}

function describe(list: string): string {
  return (
    'Post your reply to a review thread on the pull request you were dispatched for — a defence of ' +
    'the approach the reviewer questioned, an answer to what they asked, or a note saying what you ' +
    'changed for them. One call per thread, and none on a thread whose last word is already the ' +
    'fleet’s: that one is waiting on the reviewer. To fix an earlier reply, set `correction` to edit it.\n\n' +
    '**Do not post to the thread yourself.** Not with `gh`, not with `az`, not with the provider’s ' +
    'REST API, not from a shell of any kind, even where your credentials would let you. A reply the ' +
    'harness sends is signed as the harness, recorded against the pull request, and shown to the ' +
    'operator; one you post is unsigned, unrecorded, and attributed to the person whose credential ' +
    'is on this machine, who did not write it.\n\n' +
    'The harness may put your reply to the operator before it goes out — that is their setting, not ' +
    'a fault, and the call tells you which happened. Either way your work here is done when you have ' +
    'called this; nothing is waiting on you afterwards.\n\n' +
    'Two of the arguments are not part of the reply and the reviewer never sees them: `about_comment` ' +
    'and `changed_code` are what this fleet knows about the thread and nothing else records. Answer ' +
    'them for the thread in front of you, not for the dispatch as a whole. Nor is `kind`, which says what the ' +
    `comment asked for and is required on every reply to a thread — one of: ${list}. Inside it, give ` +
    '`source` where the agent that wrote the change could already have read what the comment points out ' +
    '(a spec, a test, the plan…), or `nowhere`.'
  );
}

/** Records what the worker said of the thread, and its kind as a label where it gave one; the refusal, or null. */
function recordThread(
  deps: Parameters<ToolFactory>[0]['deps'],
  labels: LabelDeps,
  agentId: string,
  thread: ReviewThreadLabelSubmission & { kind: CheckedKind | null },
): string | null {
  const { kind, ...submission } = thread;
  const labelled = deps.agents.recordThreadLabel(agentId, submission);
  if (!labelled.ok) return labelled.error;
  if (kind === null) return null;
  const subject = threadSubject(thread.prNumber, thread.threadId);
  const by = `agent ${agentId}`;
  const { line } = kind.choice;
  deps.store.labels.use({
    question: 'review_comment',
    label: settleChoice(labels, kind.choice),
    line,
    goal: null,
    subject,
    by,
  });
  if (kind.source === null) deps.store.labels.dropUse('source', subject);
  else deps.store.labels.use({ question: 'source', label: kind.source, line, goal: null, subject, by });
  return null;
}

export const replyToReview: ToolFactory = ({ deps, agent, task, ok }) => {
  const labels: LabelDeps = { store: deps.store, projectLabels: deps.projectLabels ?? {} };
  const list = labelsText(labels, 'review_comment');
  return {
    description: describe(list),
    inputSchema: toolSchema(replyInput(list, labelsText(labels, 'source'))),
    handler: async (args) => {
      const scope = replyOrigin(task.originRef);
      if (!scope.ok) return toolError(scope.error);

      const body = typeof args.body === 'string' ? args.body.trim() : '';
      const refused = bodyRefusal(body);
      if (refused !== null) return toolError(refused);
      const thread = typeof args.thread === 'string' && args.thread.trim() ? args.thread.trim() : null;
      const resolve = args.resolved === true && thread !== null;
      const read = readThread(deps.store, scope.prNumber, thread, args.correction === true);
      if (!read.ok) return toolError(read.error);
      const { edits } = read;
      const kind = checkKind(labels, args.kind, thread, agent.id);
      if (!kind.ok) return toolError(kind.error);

      const desk = deps.prReply;
      if (!desk) {
        return toolError(
          'Replying is not wired on this harness. Say what you would have replied, and to which thread, ' +
            'in the summary you finish with — do not post it to the thread yourself.',
        );
      }

      const outcome = await desk.proposeReply({
        agentId: agent.id,
        prNumber: scope.prNumber,
        commentId: thread,
        edits,
        draft: body,
        resolve,
        originRef: scope.originRef,
        reason: `agent reply on ${scope.originRef}${thread ? ` (thread ${thread})` : ''}`,
      });
      if (thread !== null) {
        const recorded = recordThread(deps, labels, agent.id, {
          prNumber: scope.prNumber,
          threadId: thread,
          aboutComment: args.about_comment === true,
          changedCode: args.changed_code === true,
          resolved: resolve,
          kind: kind.value,
        });
        if (recorded !== null) return toolError(recorded);
      }

      return ok({
        handedOver: true,
        thread,
        resolveRequested: resolve,
        correction: edits !== null,
        pullRequest: scope.prNumber,
        note: outcome.detail,
        kind: kind.value?.choice.label ?? null,
      });
    },
  };
};

type KindRead = { ok: true; value: CheckedKind | null } | { ok: false; error: string };

function checkKind(labels: LabelDeps, raw: unknown, thread: string | null, agentId: string): KindRead {
  if (raw === undefined || raw === null) {
    if (thread === null) return { ok: true, value: null };
    return {
      ok: false,
      error:
        `reply_to_review rejected: kind is required on a reply to thread ${thread} — say what the ` +
        `reviewer's comment asked for, one of: ${labelsText(labels, 'review_comment')}.`,
    };
  }
  if (thread === null) return { ok: false, error: 'reply_to_review rejected: kind needs the thread it labels.' };
  const parsed = kindSchema('', '').safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: `reply_to_review rejected: kind: ${parsed.error.issues[0]?.message}` };
  const { source, ...choice } = parsed.data;
  const checked = checkChoice(labels, 'review_comment', choice, `agent ${agentId}`);
  if (!checked.ok) return { ok: false, error: `reply_to_review rejected: kind: ${checked.error}.` };
  if (source === undefined) return { ok: true, value: { choice: checked.value, source: null } };
  const named = checkSource(labels, source);
  if (!named.ok) return { ok: false, error: `reply_to_review rejected: kind: ${named.error}.` };
  return { ok: true, value: { choice: checked.value, source: named.value } };
}
