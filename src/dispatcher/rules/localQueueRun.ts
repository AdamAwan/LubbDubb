import { join } from 'node:path';
import { issueOriginRef } from '../../issueOrigins.js';
import { localQueueOrigin } from '../../localQueue/desk.js';
import { validationGoalDir } from '../../validation/resources.js';
import type { LocalQueueEntry, ProofItem } from '../../types.js';
import type { RawAction, StageContext } from './context.js';
import { readOnlyDispatch } from './readOnlyDispatch.js';

// → docs/spec/37-the-local-queue.md#running-the-head

export function localQueueRun(s: StageContext): void {
  const run = s.localQueueRun;
  if (run === null) return;
  const { entry, items, title } = run;
  const origin = localQueueOrigin(entry);
  if (s.activeOrigins.has(origin) || entry.commit === null) return;
  const branch = `local/issue/${entry.goal}/${entry.runId ?? entry.id}`;
  const name = `Test #${entry.goal} locally`;
  const reason = `#${entry.goal} is at the head of the local queue: ${entry.why}`;
  s.candidates.push({
    origin,
    rule: 'local-queue-run',
    title: name,
    kind: 'code',
    branch,
    reason,
    action: {
      type: 'dispatch_code_agent',
      ...readOnlyDispatch(branch, entry.commit),
      title: name,
      prompt: localQueueBrief(entry, items, validationGoalDir(s.validationRoot, issueOriginRef('root', entry.goal))),
      originRef: origin,
      originTitle: title,
      rule: 'local-queue-run',
      reason,
    } satisfies RawAction,
  });
}

function localQueueBrief(entry: LocalQueueEntry, items: readonly ProofItem[], captures: string): string {
  const id = entry.runId ?? entry.id;
  const merged = entry.commit !== entry.head && entry.integration !== null;
  const list =
    items.length === 0
      ? ['- The goal has no `local` proof items named. Drive the change the way its diff suggests, and report.']
      : items.map((i) => `- \`${i.id}\`: ${i.what}. How: ${i.how}. Passes when: ${i.passWhen}.`);
  return [
    `You are testing goal #${entry.goal} on this machine's one local environment, for LubbDubb's local queue.`,
    '',
    `Your checkout is detached at \`${entry.commit ?? ''}\`: \`${entry.ref}\`${merged ? ` with the integration branch (\`${entry.integration ?? ''}\`) merged in` : ''}. Do not commit or push.`,
    '',
    "Run the project's `test-local` skill against these items:",
    '',
    ...list,
    '',
    '## The rules of the run',
    '',
    '- There is only one environment and you hold it. Start the product on the port the project uses, never a second copy.',
    '- Report each step as you reach it with `local_queue_step` (check out, start, sign in, driving the plan, report). ' +
      'The harness kills a run that goes quiet, so a long wait is a step worth reporting.',
    '- Record each item with `evidence_record`, one call per item, whether it passed or not.',
    `- Save each item's video and screenshots under \`${join(captures, id, '<item id>')}\` (the \`test-local\` script's \`--out\`; create it). ` +
      'The Local tab shows everything saved there, so take a screenshot at each point worth seeing, not only the end.',
    `- Pass the item's video, named relative to \`${captures}\` (\`${id}/<item id>/<file>\`), as \`capture\`.`,
    '- Finish with `local_queue_report`: `passed`, `failed`, or `skipped` when nothing a user can see changed. Then stop what you started and end your turn.',
  ].join('\n');
}
